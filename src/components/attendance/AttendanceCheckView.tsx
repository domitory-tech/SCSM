import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { DailyAttendance, Dormitory, Notice, Student, StudentAttendanceRecord, UserProfile, SystemSettings } from "../../types";
import { formatThaiFullDate, formatThaiMediumDate, getPreviousDateString, getTodayDateString, isDormAttendancePaused, isDormPresentStatus, isRealAttendanceCheck } from "../../utils/dateUtils";
import { formatStudentId } from "../../utils/studentUtils";
import { fetchAttendance } from "../../services/api";
import { ThaiDatePicker } from "../common/ThaiDatePicker";

// Helper parsers for sorting grade, room, and student number
const parseGradeNum = (grade: string | undefined): number => {
  if (!grade) return 999;
  const match = grade.match(/\d+/);
  return match ? parseInt(match[0], 10) : 999;
};

const parseRoomNum = (room: string | number | undefined): number => {
  if (room === undefined || room === null || room === "") return 999;
  const num = parseInt(String(room).replace(/\D/g, ""), 10);
  return isNaN(num) ? 999 : num;
};

const parseStudentNo = (no: string | number | undefined): number => {
  if (no === undefined || no === null || no === "") return 999999;
  const num = parseInt(String(no).replace(/\D/g, ""), 10);
  return isNaN(num) ? 999999 : num;
};
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Home,
  Loader2,
  Lock,
  Megaphone,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
  PauseCircle,
  PlayCircle,
  Unlock,
  Shield
} from "lucide-react";

interface AttendanceCheckViewProps {
  dorms: Dormitory[];
  selectedDormId: string;
  onDormChange: (dormId: string) => void;
  students: Student[];
  isLoadingStudents?: boolean;
  todayAttendance?: Record<string, DailyAttendance>;
  attendanceData?: DailyAttendance;
  notices: Notice[];
  onSaveAttendance: (payload: Partial<DailyAttendance>) => Promise<void>;
  currentUserName: string;
  currentUser?: UserProfile | null;
  selectedDate?: string;
  onDateChange?: (date: string) => void;
  onReturnToDashboard?: () => void;
  systemSettings?: SystemSettings;
  onUpdateSystemSettings?: (settings: SystemSettings) => Promise<void> | void;
  onNavigateToStudents?: () => void;
  onBulkHomeBreak?: (mode: "SET_HOME_BREAK" | "REVERT_NORMAL") => Promise<void>;
}

const getDraftStorageKey = (date: string, dormId: string) =>
  `dorm_attendance_draft_${date}_${dormId}`;

const STATUS_LABELS: Record<StudentAttendanceRecord["status"], string> = {
  ROUND_HOME: "รอบกลับบ้าน",
  PRESENT: "อยู่หอพัก",
  QUARANTINE: "อยู่หอพัก (กักตัว)",
  HOME: "กลับบ้าน",
  CAMP: "เข้าค่าย",
  SICK: "ป่วย",
  SKILL_COMP: "แข่งทักษะ",
  EXCHANGE: "แลกเปลี่ยน",
  WALK_STUDY: "เดินเรียน",
  SEMESTER_BREAK: "ปิดภาคเรียน",
  NOT_ARRIVED: "ยังไม่เข้าหอพัก",
  OTHER: "อื่น"
};

const sortStudentsByGradeRoomNo = (list: Student[]): Student[] => {
  return [...list].sort((a, b) => {
    const gradeA = parseGradeNum(a.grade);
    const gradeB = parseGradeNum(b.grade);
    if (gradeA !== gradeB) return gradeA - gradeB;

    const roomA = parseRoomNum(a.room);
    const roomB = parseRoomNum(b.room);
    if (roomA !== roomB) return roomA - roomB;

    const noA = parseStudentNo(a.no);
    const noB = parseStudentNo(b.no);
    if (noA !== noB) return noA - noB;

    return (a.studentId || "").localeCompare(b.studentId || "", "th", { numeric: true });
  });
};

const groupStudentsByClassRoom = (list: Student[]): { classRoom: string; items: Student[] }[] => {
  const groups: { classRoom: string; items: Student[] }[] = [];
  const indexMap = new Map<string, number>();
  list.forEach((s) => {
    const rawGrade = String(s.grade || "").trim();
    const gradeStr = rawGrade ? (rawGrade.startsWith("ม.") ? rawGrade : `ม.${rawGrade}`) : "ไม่ระบุชั้น";
    const roomStr = s.room !== undefined && s.room !== null && String(s.room).trim() !== "" ? String(s.room).trim() : "-";
    const key = `${gradeStr}/${roomStr}`;
    const existingIdx = indexMap.get(key);
    if (existingIdx !== undefined) {
      groups[existingIdx].items.push(s);
    } else {
      indexMap.set(key, groups.length);
      groups.push({ classRoom: key, items: [s] });
    }
  });
  return groups;
};

const getAttendanceDataSignature = (data?: DailyAttendance): string => {
  if (!data) return "NONE";
  return JSON.stringify({
    id: data.id,
    date: data.date,
    dormId: data.dormId,
    status: data.status,
    isHomeBreak: Boolean(data.isHomeBreak),
    checkedAt: data.checkedAt || "",
    checkedBy: data.checkedBy || "",
    notes: data.teacherOrientationNotes || [],
    recordsCount: data.records?.length || 0,
    records: (data.records || []).map((r) => `${formatStudentId(r.studentId)}:${r.status}:${r.reason || ""}`)
  });
};

export const AttendanceCheckView: React.FC<AttendanceCheckViewProps> = ({
  dorms,
  selectedDormId,
  onDormChange,
  students,
  isLoadingStudents = false,
  todayAttendance,
  attendanceData,
  notices,
  onSaveAttendance,
  currentUserName,
  currentUser,
  selectedDate: selectedDateProp,
  onDateChange,
  onReturnToDashboard,
  systemSettings,
  onUpdateSystemSettings,
  onNavigateToStudents,
  onBulkHomeBreak
}) => {
  const todayStr = getTodayDateString();
  const [internalSelectedDate, setInternalSelectedDate] = useState<string>(todayStr);
  const selectedDate = selectedDateProp || internalSelectedDate;

  const setSelectedDate = (newDate: string) => {
    setInternalSelectedDate(newDate);
    if (onDateChange) {
      onDateChange(newDate);
    }
  };

  // Editing Permissions Logic:
  // Level 1 (Admin) & Level 2 (Staff) can edit anytime
  // Level 3 (Teacher) can edit ONLY if selectedDate === todayStr AND this dorm is not paused
  const isToday = selectedDate === todayStr;
  const isGlobalPaused = Boolean(systemSettings?.isAttendancePaused);
  const isThisDormPaused = isDormAttendancePaused(selectedDormId, systemSettings);
  const isAdminOrStaff = Boolean(currentUser && (currentUser.roleLevel === 1 || currentUser.roleLevel === 2));
  const canEditAttendance = Boolean(
    currentUser &&
    (isAdminOrStaff || (currentUser.roleLevel === 3 && isToday && !isThisDormPaused))
  );

  const [isHomeBreak, setIsHomeBreak] = useState<boolean>(false);
  const [classRoomFilter, setClassRoomFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PRESENT" | "ABSENT">("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [reviewModalTab, setReviewModalTab] = useState<"BOTH" | "ABSENT" | "PRESENT" | null>(null);
  const [reviewClassRoomFilter, setReviewClassRoomFilter] = useState<string>("ALL");

  const availableClassRooms = React.useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.grade && s.room !== undefined && s.room !== null) {
        const gradeStr = String(s.grade).startsWith("ม.") ? String(s.grade) : `ม.${s.grade}`;
        set.add(`${gradeStr}/${s.room}`);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "th", { numeric: true }));
  }, [students]);

  // Records map: canonical formatStudentId(studentId) -> StudentAttendanceRecord
  const [recordsMap, setRecordsMap] = useState<Record<string, StudentAttendanceRecord>>({});
  // Orientation notes array
  const [orientationNotes, setOrientationNotes] = useState<string[]>([""]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [actionFeedbackMsg, setActionFeedbackMsg] = useState<{ type: "error" | "warning" | "info" | "success"; text: string } | null>(null);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);
  const [isBulkHomeBreakConfirmOpen, setIsBulkHomeBreakConfirmOpen] = useState<boolean>(false);
  const [isBulkSaving, setIsBulkSaving] = useState<boolean>(false);
  const [isCopyingYesterday, setIsCopyingYesterday] = useState<boolean>(false);
  const [copyNoticeMsg, setCopyNoticeMsg] = useState<{ type: "success" | "warning" | "info"; text: string } | null>(null);

  // Draft / Dirty protection refs & states so background syncs or parent re-renders NEVER wipe unsaved edits
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const isDirtyRef = useRef<boolean>(false);
  const [restoredFromDraft, setRestoredFromDraft] = useState<boolean>(false);
  const [hasRemoteUpdateNotice, setHasRemoteUpdateNotice] = useState<boolean>(false);
  const activeContextKeyRef = useRef<string>("");
  const syncedAttSignatureRef = useRef<string>("");
  const suppressDraftSaveRef = useRef<boolean>(false);

  const markDirty = useCallback((dirty: boolean) => {
    isDirtyRef.current = dirty;
    setIsDirty(dirty);
    if (!dirty) {
      setRestoredFromDraft(false);
      setHasRemoteUpdateNotice(false);
    }
  }, []);

  // Active notices for current selected date
  const activeDateNotices = useMemo(() => {
    return notices.filter((n) => n.date === selectedDate && n.topics && n.topics.length > 0);
  }, [notices, selectedDate]);

  // Head teacher notices auto popup states (persisted per day in sessionStorage so re-entering doesn't re-block)
  const [isAutoNoticePopupOpen, setIsAutoNoticePopupOpen] = useState<boolean>(false);
  const [hasDismissedPopupToday, setHasDismissedPopupToday] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(`dorm_notice_popup_dismissed_${todayStr}`) === "1";
    } catch {
      return false;
    }
  });

  const dismissNoticePopupToday = useCallback(() => {
    setIsAutoNoticePopupOpen(false);
    setHasDismissedPopupToday(true);
    try {
      sessionStorage.setItem(`dorm_notice_popup_dismissed_${todayStr}`, "1");
    } catch {}
  }, [todayStr]);

  // Auto trigger popup on page entry when today has head teacher notices
  useEffect(() => {
    if (isToday && activeDateNotices.length > 0 && !hasDismissedPopupToday) {
      setIsAutoNoticePopupOpen(true);
    } else if (!isToday) {
      // If date is changed to a past/future date, close popup immediately and show normal view
      setIsAutoNoticePopupOpen(false);
    }
  }, [isToday, activeDateNotices.length, hasDismissedPopupToday]);

  const accessibleDorms = React.useMemo(() => {
    if (!currentUser) return dorms;
    if (currentUser.roleLevel === 1) return dorms;
    if (currentUser.allowedDormIds && currentUser.allowedDormIds.length > 0) {
      return dorms.filter((d) => currentUser.allowedDormIds?.includes(d.id));
    }
    if (currentUser.dormId) {
      return dorms.filter((d) => d.id === currentUser.dormId);
    }
    return dorms;
  }, [dorms, currentUser]);

  // Auto enforce assigned dorms for user
  useEffect(() => {
    if (accessibleDorms.length > 0) {
      const hasAccess = accessibleDorms.some((d) => d.id === selectedDormId);
      if (!hasAccess) {
        onDormChange(accessibleDorms[0].id);
      }
    }
  }, [accessibleDorms, selectedDormId, onDormChange]);

  // Helper to build clean state from attendanceData + students
  const applyRemoteAttendanceState = useCallback(
    (sourceData: DailyAttendance | undefined, dormStudents: Student[]) => {
      suppressDraftSaveRef.current = true;
      if (sourceData && sourceData.records && sourceData.records.length > 0) {
        const isAllBreak =
          sourceData.status === "SEMESTER_BREAK" ||
          (Array.isArray(sourceData.records) &&
            sourceData.records.length > 0 &&
            sourceData.records.every((r) => r.status === "SEMESTER_BREAK"));
        const isAllHomeBreak =
          Boolean(sourceData.isHomeBreak) ||
          sourceData.status === "HOME_BREAK" ||
          sourceData.records.every((r) => r.status === "ROUND_HOME");

        setIsHomeBreak(isAllHomeBreak);

        if (sourceData.teacherOrientationNotes && sourceData.teacherOrientationNotes.length > 0) {
          const cleaned =
            isAllBreak || isAllHomeBreak
              ? sourceData.teacherOrientationNotes.filter(
                  (n) => n && n.trim().length > 0 && n.trim() !== "ปิดภาคเรียน" && n.trim() !== "รอบกลับบ้าน"
                )
              : sourceData.teacherOrientationNotes;
          setOrientationNotes(cleaned.length > 0 ? cleaned : [""]);
        } else {
          setOrientationNotes([""]);
        }

        const existingMap: Record<string, StudentAttendanceRecord> = {};
        sourceData.records.forEach((rec) => {
          const sid = formatStudentId(rec.studentId);
          existingMap[sid] = { ...rec, studentId: sid };
        });

        const map: Record<string, StudentAttendanceRecord> = {};
        if (dormStudents.length > 0) {
          dormStudents.forEach((s) => {
            const sid = formatStudentId(s.studentId);
            const existingRec = existingMap[sid];
            if (!existingRec) {
              map[sid] = {
                studentId: sid,
                status: isAllBreak ? "SEMESTER_BREAK" : isAllHomeBreak ? "ROUND_HOME" : "PRESENT",
                reason: isAllBreak ? "ปิดภาคเรียน" : isAllHomeBreak ? "รอบกลับบ้าน" : ""
              };
            } else {
              map[sid] = { ...existingRec, studentId: sid };
            }
          });
        } else {
          Object.assign(map, existingMap);
        }
        setRecordsMap(map);
      } else if (sourceData && sourceData.status === "SEMESTER_BREAK") {
        setIsHomeBreak(false);
        setOrientationNotes([""]);
        const map: Record<string, StudentAttendanceRecord> = {};
        dormStudents.forEach((s) => {
          const sid = formatStudentId(s.studentId);
          map[sid] = {
            studentId: sid,
            status: "SEMESTER_BREAK",
            reason: "ปิดภาคเรียน",
            note: "ปิดภาคเรียน"
          };
        });
        setRecordsMap(map);
      } else {
        setIsHomeBreak(false);
        setOrientationNotes([""]);
        const map: Record<string, StudentAttendanceRecord> = {};
        dormStudents.forEach((s) => {
          const sid = formatStudentId(s.studentId);
          map[sid] = { studentId: sid, status: "PRESENT" };
        });
        setRecordsMap(map);
      }
      syncedAttSignatureRef.current = getAttendanceDataSignature(sourceData);
      markDirty(false);
      setTimeout(() => {
        suppressDraftSaveRef.current = false;
      }, 0);
    },
    [markDirty]
  );

  // Initialize or safely sync records ONLY when context changes, draft exists, or clean state receives remote data
  useEffect(() => {
    const contextKey = `${selectedDormId}__${selectedDate}`;
    const isContextSwitch = activeContextKeyRef.current !== contextKey;
    const incomingSig = getAttendanceDataSignature(attendanceData);

    if (isContextSwitch) {
      activeContextKeyRef.current = contextKey;
      setSaveSuccessMsg(null);
      setCopyNoticeMsg(null);
      setActionFeedbackMsg(null);
      setHasRemoteUpdateNotice(false);
      setStatusFilter("ALL");
      setReviewModalTab(null);

      // Try restoring unsaved session draft for this dorm & date first
      try {
        const rawDraft = sessionStorage.getItem(getDraftStorageKey(selectedDate, selectedDormId));
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft);
          if (parsed && typeof parsed === "object" && parsed.recordsMap) {
            suppressDraftSaveRef.current = true;
            const normalizedMap: Record<string, StudentAttendanceRecord> = {};
            Object.entries(parsed.recordsMap as Record<string, StudentAttendanceRecord>).forEach(([k, v]) => {
              const sid = formatStudentId(v?.studentId || k);
              normalizedMap[sid] = { ...v, studentId: sid };
            });
            // Ensure any newly present students in dorm are included
            students.forEach((s) => {
              const sid = formatStudentId(s.studentId);
              if (!normalizedMap[sid]) {
                normalizedMap[sid] = { studentId: sid, status: parsed.isHomeBreak ? "ROUND_HOME" : "PRESENT" };
              }
            });
            setRecordsMap(normalizedMap);
            setIsHomeBreak(Boolean(parsed.isHomeBreak));
            setOrientationNotes(
              Array.isArray(parsed.orientationNotes) && parsed.orientationNotes.length > 0
                ? parsed.orientationNotes
                : [""]
            );
            syncedAttSignatureRef.current = incomingSig;
            isDirtyRef.current = true;
            setIsDirty(true);
            setRestoredFromDraft(true);
            setTimeout(() => {
              suppressDraftSaveRef.current = false;
            }, 0);
            return;
          }
        }
      } catch {}

      applyRemoteAttendanceState(attendanceData, students);
      return;
    }

    // Same context (selectedDormId & selectedDate did NOT change):
    // 1. If user has unsaved edits, NEVER overwrite recordsMap or orientationNotes!
    if (isDirtyRef.current) {
      if (incomingSig !== syncedAttSignatureRef.current && incomingSig !== "NONE") {
        setHasRemoteUpdateNotice(true);
      }
      // Still merge any newly loaded students into recordsMap without overwriting existing choices
      if (students.length > 0) {
        setRecordsMap((prev) => {
          let added = false;
          const next = { ...prev };
          students.forEach((s) => {
            const sid = formatStudentId(s.studentId);
            if (!next[sid]) {
              next[sid] = { studentId: sid, status: isHomeBreak ? "ROUND_HOME" : "PRESENT" };
              added = true;
            }
          });
          return added ? next : prev;
        });
      }
      return;
    }

    // 2. User has NO unsaved edits: sync if attendanceData changed OR if students finished loading/changed
    if (incomingSig !== syncedAttSignatureRef.current) {
      applyRemoteAttendanceState(attendanceData, students);
    } else if (students.length > 0) {
      setRecordsMap((prev) => {
        const expectedCount = students.length;
        const currentKeys = Object.keys(prev);
        const missingStudent = students.some((s) => !prev[formatStudentId(s.studentId)]);
        if (currentKeys.length !== expectedCount || missingStudent) {
          const defaultStatus: StudentAttendanceRecord["status"] =
            attendanceData?.status === "SEMESTER_BREAK"
              ? "SEMESTER_BREAK"
              : attendanceData?.isHomeBreak || attendanceData?.status === "HOME_BREAK"
              ? "ROUND_HOME"
              : "PRESENT";
          const next: Record<string, StudentAttendanceRecord> = {};
          students.forEach((s) => {
            const sid = formatStudentId(s.studentId);
            next[sid] = prev[sid] || { studentId: sid, status: defaultStatus };
          });
          return next;
        }
        return prev;
      });
    }
  }, [attendanceData, students, selectedDormId, selectedDate, applyRemoteAttendanceState, isHomeBreak]);

  // Persist unsaved edits to sessionStorage so temporary tab switches or accidental refreshes never lose progress
  useEffect(() => {
    if (suppressDraftSaveRef.current) return;
    if (!selectedDormId || !selectedDate) return;
    const key = getDraftStorageKey(selectedDate, selectedDormId);
    if (isDirty) {
      try {
        sessionStorage.setItem(
          key,
          JSON.stringify({
            recordsMap,
            orientationNotes,
            isHomeBreak,
            updatedAt: Date.now()
          })
        );
      } catch {}
    }
  }, [isDirty, recordsMap, orientationNotes, isHomeBreak, selectedDate, selectedDormId]);

  const currentDorm = dorms.find((d) => d.id === selectedDormId) || dorms[0];

  // Toggle Home Break Mode
  const handleToggleHomeBreak = () => {
    const nextState = !isHomeBreak;
    setIsHomeBreak(nextState);

    const updated: Record<string, StudentAttendanceRecord> = {};
    if (nextState) {
      // โหมดวันรอบกลับบ้าน เปิดอยู่ -> สถานะการเช็คยอดนักเรียนทุกคนเป็น "รอบกลับบ้าน" (ROUND_HOME)
      students.forEach((s) => {
        const sid = formatStudentId(s.studentId);
        updated[sid] = { studentId: sid, status: "ROUND_HOME", reason: "รอบกลับบ้าน" };
      });
      // เมื่อเลือก รอบกลับบ้าน ไม่ต้องกรอกข้อมูลใดๆ ปล่อยว่าง
      setOrientationNotes([""]);
    } else {
      // โหมด ปิด (วันปกติ) -> สถานะการเช็คยอดนักเรียนทุกคนเป็น "อยู่หอพัก" (PRESENT)
      students.forEach((s) => {
        const sid = formatStudentId(s.studentId);
        updated[sid] = { studentId: sid, status: "PRESENT", reason: "" };
      });
    }
    setRecordsMap(updated);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Mark all students present ("อยู่หอพัก")
  const handleMarkAllPresent = () => {
    const updated: Record<string, StudentAttendanceRecord> = {};
    students.forEach((s) => {
      const sid = formatStudentId(s.studentId);
      updated[sid] = { studentId: sid, status: "PRESENT", reason: "" };
    });
    setRecordsMap(updated);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Mark all students home ("กลับบ้าน")
  const handleMarkAllHome = () => {
    const updated: Record<string, StudentAttendanceRecord> = {};
    students.forEach((s) => {
      const sid = formatStudentId(s.studentId);
      updated[sid] = { studentId: sid, status: "HOME", reason: "กลับบ้าน" };
    });
    setRecordsMap(updated);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Mark all students semester break ("ปิดภาคเรียน")
  const handleMarkAllSemesterBreak = () => {
    const updated: Record<string, StudentAttendanceRecord> = {};
    students.forEach((s) => {
      const sid = formatStudentId(s.studentId);
      updated[sid] = { studentId: sid, status: "SEMESTER_BREAK", reason: "ปิดภาคเรียน" };
    });
    setRecordsMap(updated);
    setIsHomeBreak(false);
    // เมื่อเลือก ปิดภาคเรียน ไม่ต้องกรอกข้อมูลใดๆ ปล่อยว่าง
    setOrientationNotes([""]);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Mark all students not arrived ("ยังไม่เข้าหอพัก")
  const handleMarkAllNotArrived = () => {
    const updated: Record<string, StudentAttendanceRecord> = {};
    students.forEach((s) => {
      const sid = formatStudentId(s.studentId);
      updated[sid] = { studentId: sid, status: "NOT_ARRIVED", reason: "ยังไม่เข้าหอพัก" };
    });
    setRecordsMap(updated);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Apply bulk status from select box
  const handleBulkStatusSelect = (value: string) => {
    if (value === "PRESENT") {
      handleMarkAllPresent();
    } else if (value === "HOME") {
      handleMarkAllHome();
    } else if (value === "SEMESTER_BREAK") {
      handleMarkAllSemesterBreak();
    } else if (value === "NOT_ARRIVED") {
      handleMarkAllNotArrived();
    }
  };

  // Copy students who were marked out/home from previous day (เมื่อวาน)
  const handleCopyYesterdayOutStudents = async () => {
    if (!canEditAttendance) {
      setActionFeedbackMsg({ type: "warning", text: "ท่านไม่มีสิทธิ์แก้ไขการเช็คยอดย้อนหลัง" });
      return;
    }

    setIsCopyingYesterday(true);
    setCopyNoticeMsg(null);
    setActionFeedbackMsg(null);

    try {
      const prevDateStr = getPreviousDateString(selectedDate);
      const prevAttendance = await fetchAttendance(prevDateStr, selectedDormId);

      let prevRecords: StudentAttendanceRecord[] = [];
      let prevIsHomeBreak = false;

      if (prevAttendance && typeof prevAttendance === "object" && "records" in prevAttendance) {
        const attRec = prevAttendance as DailyAttendance;
        prevRecords = Array.isArray(attRec.records) ? attRec.records : [];
        prevIsHomeBreak = Boolean(attRec.isHomeBreak);
      }

      if (prevRecords.length === 0 && !prevIsHomeBreak) {
        setCopyNoticeMsg({
          type: "warning",
          text: `ไม่พบข้อมูลการเช็คยอดของวันที่ ${formatThaiFullDate(prevDateStr, false)} ในหอพักนี้`
        });
        setIsCopyingYesterday(false);
        return;
      }

      // Build map of previous day's out statuses keyed by normalized studentId
      const outStatusesMap = new Map<string, { status: StudentAttendanceRecord["status"]; reason?: string }>();
      let copiedCount = 0;

      prevRecords.forEach((r) => {
        // If student was NOT present (excluding PRESENT and QUARANTINE)
        if (!isDormPresentStatus(r.status)) {
          const sid = formatStudentId(r.studentId);
          outStatusesMap.set(sid, {
            status: r.status,
            reason:
              r.reason ||
              (r.status === "HOME"
                ? "กลับบ้าน"
                : r.status === "ROUND_HOME"
                ? "รอบกลับบ้าน"
                : r.status === "CAMP"
                ? "เข้าค่าย"
                : r.status === "WALK_STUDY"
                ? "เดินเรียน"
                : r.status === "SEMESTER_BREAK"
                ? "ปิดภาคเรียน"
                : r.status === "NOT_ARRIVED"
                ? "ยังไม่เข้าหอพัก"
                : "")
          });
          copiedCount++;
        }
      });

      // If yesterday was Home Break and had no individual records, or if homebreak
      if (prevIsHomeBreak && copiedCount === 0) {
        students.forEach((s) => {
          const sid = formatStudentId(s.studentId);
          outStatusesMap.set(sid, { status: "ROUND_HOME", reason: "รอบกลับบ้าน" });
          copiedCount++;
        });
      }

      // Update current recordsMap:
      const newRecordsMap: Record<string, StudentAttendanceRecord> = {};
      students.forEach((s) => {
        const sid = formatStudentId(s.studentId);
        const prevOut = outStatusesMap.get(sid);
        if (prevOut) {
          newRecordsMap[sid] = {
            studentId: sid,
            status: prevOut.status,
            reason: prevOut.reason || ""
          };
        } else {
          newRecordsMap[sid] = {
            studentId: sid,
            status: "PRESENT",
            reason: ""
          };
        }
      });

      setRecordsMap(newRecordsMap);
      setSaveSuccessMsg(null);
      markDirty(true);

      if (copiedCount > 0) {
        setCopyNoticeMsg({
          type: "success",
          text: `คัดลอกรายชื่อนักเรียนที่ออกบ้านจากวันที่ ${formatThaiFullDate(prevDateStr, false)} เรียบร้อยแล้ว (พบนักเรียนออกหอพัก ${copiedCount} คน)`
        });
      } else {
        setCopyNoticeMsg({
          type: "info",
          text: `ในวันที่ ${formatThaiFullDate(prevDateStr, false)} นักเรียนในหอพักนี้อยู่ครบทุกคน (ไม่มีนักเรียนออกบ้าน)`
        });
      }
    } catch (err: any) {
      console.error("Error copying yesterday out students:", err);
      setCopyNoticeMsg({
        type: "warning",
        text: `เกิดข้อผิดพลาดในการดึงข้อมูล: ${err?.message || "ไม่สามารถเชื่อมต่อได้"}`
      });
    } finally {
      setIsCopyingYesterday(false);
    }
  };

  // Change individual status
  const handleStatusChange = (
    studentId: string,
    status: StudentAttendanceRecord["status"],
    reason?: string
  ) => {
    const sSid = formatStudentId(studentId);
    setRecordsMap((prev) => {
      const rec = {
        studentId: sSid,
        status,
        reason: reason !== undefined ? reason : prev[sSid]?.reason || prev[studentId]?.reason || ""
      };
      return {
        ...prev,
        [sSid]: rec
      };
    });
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Orientation notes helpers
  const handleAddNoteField = () => {
    setOrientationNotes((prev) => [...prev, ""]);
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  const handleUpdateNote = (index: number, val: string) => {
    setOrientationNotes((prev) => {
      const copy = [...prev];
      copy[index] = val;
      return copy;
    });
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  const handleRemoveNote = (index: number) => {
    setOrientationNotes((prev) => prev.filter((_, i) => i !== index));
    setSaveSuccessMsg(null);
    markDirty(true);
  };

  // Discard draft & reload latest saved state from database
  const handleDiscardDraftAndReload = () => {
    try {
      sessionStorage.removeItem(getDraftStorageKey(selectedDate, selectedDormId));
    } catch {}
    applyRemoteAttendanceState(attendanceData, students);
    setActionFeedbackMsg({ type: "info", text: "โหลดข้อมูลการเช็คยอดล่าสุดจากระบบเรียบร้อยแล้ว" });
  };

  // Submit Handler - opens confirmation modal
  const handleSave = () => {
    setActionFeedbackMsg(null);
    if (isLoadingStudents && students.length === 0) {
      setActionFeedbackMsg({
        type: "warning",
        text: "กำลังโหลดรายชื่อนักเรียนจากฐานข้อมูล กรุณารอสักครู่ก่อนกดบันทึก"
      });
      return;
    }
    if (isThisDormPaused && !isAdminOrStaff) {
      setActionFeedbackMsg({
        type: "error",
        text: "ขณะนี้หอพักนี้ถูกหยุดการเช็คยอดชั่วคราว เนื่องจากอยู่ระหว่างการปรับปรุงข้อมูลรายชื่อนักเรียน ย้ายหอพัก และนำเข้านักเรียนใหม่ กรุณารอเจ้าหน้าที่เปิดระบบ"
      });
      return;
    }
    if (!canEditAttendance) {
      setActionFeedbackMsg({
        type: "warning",
        text: "ท่านไม่มีสิทธิ์แก้ไขการเช็คยอดย้อนหลัง (สิทธิ์แก้ไขย้อนหลังเฉพาะผู้ดูแล/เจ้าหน้าที่ หรือครูหอพักในวันที่ปัจจุบันเท่านั้น)"
      });
      return;
    }
    setIsConfirmModalOpen(true);
  };

  // Perform actual save after confirmation (stays on AttendanceCheckView without bouncing user out!)
  const executeSave = async () => {
    if (!canEditAttendance) {
      setActionFeedbackMsg({ type: "warning", text: "ท่านไม่มีสิทธิ์แก้ไขการเช็คยอดย้อนหลัง" });
      return;
    }
    setIsConfirmModalOpen(false);
    setIsSaving(true);
    setSaveSuccessMsg(null);
    setActionFeedbackMsg(null);
    try {
      // Build deduplicated 1-to-1 records array for all students in this dorm
      const normalizedRecords: StudentAttendanceRecord[] =
        students.length > 0
          ? students.map((s) => {
              const sid = formatStudentId(s.studentId);
              const existing = recordsMap[sid] || recordsMap[s.studentId];
              return {
                studentId: sid,
                studentName: `${s.title}${s.firstName} ${s.lastName}`,
                status: existing?.status || (isHomeBreak ? "ROUND_HOME" : "PRESENT"),
                reason: existing?.reason || "",
                ...(existing?.note ? { note: existing.note } : {})
              };
            })
          : Object.values(recordsMap).map((r) => ({
              ...r,
              studentId: formatStudentId(r.studentId)
            }));

      const allSemesterBreak =
        normalizedRecords.length > 0 &&
        normalizedRecords.every((r) => r.status === "SEMESTER_BREAK");

      // เมื่อเลือก ปิดภาคเรียน และ รอบกลับบ้าน ในช่องบันทึกเรื่องที่ครูประจำหอพักอบรมนักเรียนในวันนี้ ไม่ต้องกรอกข้อมูลใดๆ ปล่อยว่าง
      const notesToSave =
        isHomeBreak || allSemesterBreak
          ? orientationNotes.filter(
              (n) => n.trim().length > 0 && n.trim() !== "ปิดภาคเรียน" && n.trim() !== "รอบกลับบ้าน"
            )
          : orientationNotes.filter((n) => n.trim().length > 0);

      const payload: Partial<DailyAttendance> = {
        date: selectedDate,
        dormId: selectedDormId,
        isHomeBreak,
        status: allSemesterBreak ? "SEMESTER_BREAK" : isHomeBreak ? "HOME_BREAK" : "CHECKED",
        checkedBy: currentUserName,
        teacherOrientationNotes: notesToSave,
        records: normalizedRecords
      };

      await onSaveAttendance(payload);

      // Clear draft & mark clean without bouncing away from the attendance check page
      try {
        sessionStorage.removeItem(getDraftStorageKey(selectedDate, selectedDormId));
      } catch {}
      syncedAttSignatureRef.current = getAttendanceDataSignature({
        ...(attendanceData || {}),
        ...payload,
        id: `${selectedDate}_${selectedDormId}`,
        date: selectedDate,
        dormId: selectedDormId
      } as DailyAttendance);
      markDirty(false);

      const savedTimeLabel = new Date().toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
      setSaveSuccessMsg(
        `บันทึกการเช็คยอด ${currentDorm?.name || ""} วันที่ ${formatThaiMediumDate(selectedDate)} สำเร็จเรียบร้อยแล้ว (${savedTimeLabel} น.)`
      );
    } catch (err: any) {
      setActionFeedbackMsg({
        type: "error",
        text: `เกิดข้อผิดพลาดในการบันทึก: ${err?.message || "ไม่สามารถบันทึกข้อมูลได้ กรุณาลองใหม่อีกครั้ง"}`
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Filter & Sort students: เรียงจากน้อยไปหามาก: 1) ระดับชั้น 2) ห้อง 3) เลขที่ 4) รหัสนักเรียน
  const filteredStudents = useMemo(() => {
    const list = students.filter((s) => {
      if (classRoomFilter !== "ALL") {
        const gradeStr = String(s.grade).startsWith("ม.") ? String(s.grade) : `ม.${s.grade}`;
        const studentClassRoom = `${gradeStr}/${s.room}`;
        if (studentClassRoom !== classRoomFilter) return false;
      }
      if (statusFilter !== "ALL") {
        const sid = formatStudentId(s.studentId);
        const rec = recordsMap[sid] || recordsMap[s.studentId];
        const status = isHomeBreak ? "ROUND_HOME" : rec?.status || "PRESENT";
        const isPresent = isDormPresentStatus(status);
        if (statusFilter === "PRESENT" && !isPresent) return false;
        if (statusFilter === "ABSENT" && isPresent) return false;
      }
      if (searchQuery.trim() !== "") {
        const q = searchQuery.toLowerCase();
        const fullName = `${s.title}${s.firstName} ${s.lastName}`.toLowerCase();
        const nickname = (s.nickname || "").toLowerCase();
        return (
          fullName.includes(q) ||
          nickname.includes(q) ||
          s.studentId.includes(q) ||
          `ม.${s.grade}`.includes(q) ||
          `ห้อง ${s.room}`.includes(q) ||
          `${s.grade}/${s.room}`.includes(q)
        );
      }
      return true;
    });

    return sortStudentsByGradeRoomNo(list);
  }, [students, classRoomFilter, statusFilter, recordsMap, isHomeBreak, searchQuery]);

  // Calculate summary stats for current view (1 record per student)
  const effectiveSummaryRecords = useMemo(() => {
    if (students.length > 0) {
      return students.map((s) => {
        const sid = formatStudentId(s.studentId);
        return recordsMap[sid] || recordsMap[s.studentId] || { studentId: sid, status: "PRESENT" as const };
      });
    }
    return Object.values(recordsMap) as StudentAttendanceRecord[];
  }, [students, recordsMap]);

  const presentCount = effectiveSummaryRecords.filter((r) => isDormPresentStatus(r.status)).length;
  const absentCount = effectiveSummaryRecords.filter((r) => !isDormPresentStatus(r.status)).length;

  // Bulk select box current value (matches when all students share one of the 4 bulk statuses)
  const bulkStatusValue = useMemo(() => {
    if (effectiveSummaryRecords.length === 0) return "";
    const firstStatus = effectiveSummaryRecords[0]?.status;
    if (
      (firstStatus === "PRESENT" ||
        firstStatus === "HOME" ||
        firstStatus === "SEMESTER_BREAK" ||
        firstStatus === "NOT_ARRIVED") &&
      effectiveSummaryRecords.every((r) => r.status === firstStatus)
    ) {
      return firstStatus;
    }
    return "";
  }, [effectiveSummaryRecords]);

  // Pre-sorted and grouped lists for the Present/Absent review modal (sorted by Grade -> Room -> No.)
  const { presentReviewStudents, absentReviewStudents, presentReviewGroups, absentReviewGroups } = useMemo(() => {
    const sorted = sortStudentsByGradeRoomNo(students).filter((s) => {
      if (reviewClassRoomFilter === "ALL") return true;
      const gradeStr = String(s.grade).startsWith("ม.") ? String(s.grade) : `ม.${s.grade}`;
      return `${gradeStr}/${s.room}` === reviewClassRoomFilter;
    });
    const presentList: Student[] = [];
    const absentList: Student[] = [];
    sorted.forEach((s) => {
      const sid = formatStudentId(s.studentId);
      const rec = recordsMap[sid] || recordsMap[s.studentId];
      const status = isHomeBreak ? "ROUND_HOME" : rec?.status || "PRESENT";
      if (isDormPresentStatus(status)) {
        presentList.push(s);
      } else {
        absentList.push(s);
      }
    });
    return {
      presentReviewStudents: presentList,
      absentReviewStudents: absentList,
      presentReviewGroups: groupStudentsByClassRoom(presentList),
      absentReviewGroups: groupStudentsByClassRoom(absentList)
    };
  }, [students, recordsMap, isHomeBreak, reviewClassRoomFilter]);

  // Next unchecked dorm helper for multi-dorm users
  const nextDormToCheck = useMemo(() => {
    if (accessibleDorms.length <= 1) return null;
    const otherDorms = accessibleDorms.filter((d) => d.id !== selectedDormId);
    if (otherDorms.length === 0) return null;
    if (isToday && todayAttendance) {
      const unchecked = otherDorms.find((d) => !isRealAttendanceCheck(todayAttendance[d.id]));
      if (unchecked) return unchecked;
    }
    const currentIdx = accessibleDorms.findIndex((d) => d.id === selectedDormId);
    return accessibleDorms[(currentIdx + 1) % accessibleDorms.length] || otherDorms[0];
  }, [accessibleDorms, selectedDormId, isToday, todayAttendance]);

  const isAlreadyCheckedOnDate = Boolean(attendanceData && isRealAttendanceCheck(attendanceData));

  // ตรวจสอบว่ามีการเลือก ปิดภาคเรียน หรือ รอบกลับบ้าน หรือไม่
  const isSemesterBreakSelected = useMemo(() => {
    if (!isDirty && attendanceData?.status === "SEMESTER_BREAK") return true;
    return effectiveSummaryRecords.length > 0 && effectiveSummaryRecords.every((r) => r.status === "SEMESTER_BREAK");
  }, [isDirty, attendanceData?.status, effectiveSummaryRecords]);

  const isHomeBreakSelected = useMemo(() => {
    if (isHomeBreak) return true;
    if (!isDirty && (attendanceData?.isHomeBreak || attendanceData?.status === "HOME_BREAK")) return true;
    return effectiveSummaryRecords.length > 0 && effectiveSummaryRecords.every((r) => r.status === "ROUND_HOME");
  }, [isHomeBreak, isDirty, attendanceData?.isHomeBreak, attendanceData?.status, effectiveSummaryRecords]);

  const isBreakSelected = isSemesterBreakSelected || isHomeBreakSelected;

  return (
    <div className="space-y-6 pb-12 animate-fade-in">
      {/* Attendance Check Paused High-Visibility Banner */}
      {isThisDormPaused && (
        <div className="bg-gradient-to-r from-rose-500 via-rose-600 to-amber-600 text-white rounded-2xl p-4 sm:p-5 shadow-lg border border-rose-400 flex flex-col md:flex-row md:items-center justify-between gap-4 animate-fade-in">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <PauseCircle className="w-6 h-6 text-white animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="bg-white text-rose-700 text-xs font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                  {isGlobalPaused
                    ? "⛔ แจ้งเตือน: ระบบหยุดการเช็คยอดชั่วคราวทุกหอพัก"
                    : `⛔ แจ้งเตือน: หอพักนี้ (${currentDorm?.name}) อยู่ในสถานะหยุดการเช็คยอดชั่วคราว`}
                </span>
                {systemSettings?.attendancePausedAt && (
                  <span className="text-[11px] text-white/90">
                    (หยุดเมื่อ: {systemSettings.attendancePausedAt}{systemSettings.attendancePausedBy ? ` โดย ${systemSettings.attendancePausedBy}` : ""})
                  </span>
                )}
              </div>
              <p className="text-sm font-bold mt-1 text-white">
                {systemSettings?.attendancePauseReason || "ระบบปิดการเช็คยอดชั่วคราว เพื่อปรับปรุงข้อมูลรายชื่อนักเรียน ย้ายหอพัก และนำเข้านักเรียนใหม่"}
              </p>
              <p className="text-xs text-rose-100 mt-0.5">
                {isAdminOrStaff
                  ? "ท่านมีสิทธิ์ผู้ดูแล/เจ้าหน้าที่ สามารถจัดการและบันทึกข้อมูลได้ตามปกติ หรือเปิดระบบให้ครูหอพักได้ทันที"
                  : "ครูประจำหอพักไม่ต้องทำการเช็คยอดจนกว่าเจ้าหน้าที่จะปรับปรุงข้อมูลนักเรียนเสร็จสิ้นและเปิดระบบตามปกติ"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-start md:self-auto">
            {isAdminOrStaff && onUpdateSystemSettings && (
              <button
                type="button"
                onClick={async () => {
                  let newPausedList = systemSettings?.pausedDormIds || [];
                  if (isGlobalPaused) {
                    newPausedList = dorms.map((d) => d.id).filter((id) => id !== selectedDormId);
                  } else {
                    newPausedList = newPausedList.filter((id) => id !== selectedDormId);
                  }
                  await onUpdateSystemSettings({
                    ...systemSettings!,
                    isAttendancePaused: false,
                    pausedDormIds: newPausedList
                  });
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs shrink-0 transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Unlock className="w-4 h-4" />
                <span>เปิดระบบหอพักนี้</span>
              </button>
            )}
            {onNavigateToStudents && isAdminOrStaff && (
              <button
                type="button"
                onClick={onNavigateToStudents}
                className="px-4 py-2 bg-white text-rose-700 hover:bg-rose-50 font-black text-xs rounded-xl shadow-xs shrink-0 transition-all cursor-pointer flex items-center gap-1.5"
              >
                <span>ไปที่จัดการรายชื่อนักเรียน</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Header Card */}
      <div className="bg-white rounded-2xl p-5 border border-gray-200 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap text-xs font-bold text-[#A05AFF] uppercase tracking-wide">
              <Clock className="w-4 h-4" />
              <span>การเช็คยอดประจำวันเวลา 20.00 น.</span>
              {isDirty ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200 normal-case">
                  {restoredFromDraft ? "กู้คืนข้อมูลที่เช็คค้างไว้ (ยังไม่บันทึก)" : "กำลังแก้ไข (ยังไม่บันทึก)"}
                </span>
              ) : isAlreadyCheckedOnDate ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 normal-case">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>เช็คยอดแล้ว{attendanceData?.checkedAt ? ` (${attendanceData.checkedAt})` : ""}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 normal-case">
                  <span>รอเช็คยอด</span>
                </span>
              )}
            </div>
            <h2 className="text-xl font-black text-gray-900 mt-1">
              เช็ครายชื่อนักเรียน {currentDorm?.name}
            </h2>
            <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>ครูผู้เช็คยอด:</span>
              <strong className="text-gray-800">{currentDorm?.teacherName || currentUser?.name || "ยังไม่ระบุ"}</strong>
              {(currentDorm?.teacherPhone || (currentUser?.name === currentDorm?.teacherName ? currentUser?.phone : "")) && (
                <span className="text-purple-700 font-mono font-bold">
                  • โทร. {currentDorm?.teacherPhone || currentUser?.phone}
                </span>
              )}
              <span>• ความจุหอพัก: {currentDorm?.capacity || 80} คน</span>
            </p>
          </div>

          {/* Controls: Dorm Selector, Date Picker, Home Break Toggle */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Dorm Selector */}
            <div>
              <label className="block text-[10px] font-bold text-gray-400 mb-1 uppercase">
                {accessibleDorms.length === 1 ? "หอพักที่รับผิดชอบ" : "เลือกหอพัก"}
              </label>
              {accessibleDorms.length === 1 ? (
                <div className="bg-purple-50 border border-purple-200 text-purple-900 text-xs font-bold rounded-xl px-3 py-2 flex items-center gap-1.5 shadow-xs">
                  <Lock className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                  <span>{accessibleDorms[0]?.name || "หอพักของคุณ"}</span>
                </div>
              ) : (
                <select
                  value={selectedDormId}
                  onChange={(e) => onDormChange(e.target.value)}
                  className="bg-gray-50 border border-gray-300 text-gray-800 text-xs font-bold rounded-xl px-3 py-2 focus:ring-2 focus:ring-pink-500 outline-none cursor-pointer"
                >
                  {accessibleDorms.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Thai Date Picker */}
            <div>
              <label className="block text-[10px] font-bold text-gray-400 mb-1 uppercase">
                วันที่เช็คยอด (ปฏิทินไทย ไม่เกินวันนี้)
              </label>
              <div className="w-full sm:w-72">
                <ThaiDatePicker
                  value={selectedDate}
                  max={todayStr}
                  onChange={(val) => {
                    if (val > todayStr) {
                      setActionFeedbackMsg({ type: "warning", text: "ไม่สามารถเช็คยอดเกินวันที่ปัจจุบันได้" });
                      setSelectedDate(todayStr);
                    } else {
                      setSelectedDate(val || todayStr);
                    }
                  }}
                />
              </div>
            </div>

            {/* Home Break Toggle (ครูหอพักคงไว้แบบเดิม) */}
            <div>
              <label className="block text-[10px] font-bold text-gray-400 mb-1 uppercase">
                {isAdminOrStaff ? "รอบกลับบ้าน (หอพักนี้)" : "โหมดรอบวันกลับบ้าน"}
              </label>
              <button
                type="button"
                onClick={handleToggleHomeBreak}
                disabled={!canEditAttendance}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                  isHomeBreak
                    ? "bg-amber-500 text-white shadow-sm ring-2 ring-amber-400/50"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                <Home className="w-4 h-4" />
                <span>{isHomeBreak ? "วันรอบกลับบ้าน (เปิดอยู่)" : "ปิด (วันปกติ)"}</span>
              </button>
            </div>

            {/* ปุ่มสถานะรอบกลับบ้าน (ทุกหอพัก) สำหรับผู้ดูแลและเจ้าหน้าที่ (คลิกเดียวเปลี่ยนทุกหอพัก) */}
            {isAdminOrStaff && onBulkHomeBreak && (
              <div>
                <label className="block text-[10px] font-bold text-amber-700 mb-1 uppercase">
                  รอบกลับบ้าน (ทุกหอพัก)
                </label>
                <button
                  type="button"
                  onClick={() => setIsBulkHomeBreakConfirmOpen(true)}
                  disabled={isBulkSaving}
                  className="px-3 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-xs cursor-pointer flex items-center gap-1.5 transition-all disabled:opacity-50"
                  title="คลิกเดียวเปลี่ยนสถานะทุกหอพักเป็นรอบกลับบ้าน"
                >
                  <Home className="w-4 h-4" />
                  <span>{isBulkSaving ? "กำลังบันทึก..." : "รอบกลับบ้านทุกหอพัก"}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Non-blocking Draft / Remote Update / Action Feedback Banners */}
        {(restoredFromDraft || hasRemoteUpdateNotice) && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {hasRemoteUpdateNotice
                  ? "มีข้อมูลการเช็คยอดของหอพักนี้ถูกอัปเดตในระบบขณะที่คุณกำลังแก้ไข (ระบบยังคงข้อมูลที่คุณเช็คค้างไว้ให้)"
                  : "ระบบกู้คืนรายการเช็คยอดที่คุณทำค้างไว้ก่อนหน้านี้ให้อัตโนมัติ (ยังไม่ได้กดบันทึก)"}
              </span>
            </div>
            <button
              type="button"
              onClick={handleDiscardDraftAndReload}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>โหลดข้อมูลล่าสุดจากระบบ</span>
            </button>
          </div>
        )}

        {actionFeedbackMsg && (
          <div
            className={`mt-4 p-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-bold animate-fade-in ${
              actionFeedbackMsg.type === "error"
                ? "bg-rose-50 border-rose-300 text-rose-900"
                : actionFeedbackMsg.type === "warning"
                ? "bg-amber-50 border-amber-300 text-amber-900"
                : actionFeedbackMsg.type === "success"
                ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                : "bg-blue-50 border-blue-300 text-blue-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedbackMsg.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{actionFeedbackMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedbackMsg(null)}
              className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="bg-indigo-50/80 border border-indigo-200/80 rounded-2xl p-3.5 text-indigo-950 flex items-center justify-between gap-3 text-xs shadow-2xs">
        <div className="flex items-center gap-2 font-medium">
          <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            <strong>เงื่อนไขการแก้ไข:</strong> ครูหอพักสามารถกลับมาแก้ไขยอดของวันนี้ ({formatThaiFullDate(todayStr)}) ได้ตลอดเวลาภายในวันนี้ก่อนเวลา 24.00 น. (00.00 น.) หากขึ้นวันใหม่แล้วจะไม่สามารถแก้ไขย้อนหลังได้
          </span>
        </div>
      </div>

      {/* Head Notice Alert Banner */}
      {activeDateNotices.length > 0 && (
        <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-4 text-amber-950 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 pb-2">
            <div className="flex items-center gap-2 font-black text-sm text-amber-900">
              <Megaphone className="w-5 h-5 text-amber-600 shrink-0" />
              <span>เรื่องแจ้งเน้นย้ำจากหัวหน้างานหอพัก ({formatThaiFullDate(selectedDate)})</span>
              {isToday && (
                <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide">
                  วันนี้
                </span>
              )}
            </div>
            {isToday && (
              <button
                type="button"
                onClick={() => setIsAutoNoticePopupOpen(true)}
                className="self-start sm:self-auto px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>เปิดดูการแจ้งเตือน (Popup)</span>
              </button>
            )}
          </div>
          <div className="text-xs space-y-2.5">
            {activeDateNotices.map((n) => (
              <div key={n.id} className="bg-white/90 rounded-xl p-3.5 border border-amber-200 shadow-2xs space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-amber-100 pb-1.5">
                  <strong className="text-amber-950 font-bold text-sm flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{n.title}</span>
                  </strong>
                  {n.createdBy && (
                    <span className="text-[10px] text-amber-800 font-semibold bg-amber-100 px-2 py-0.5 rounded-md">
                      ผู้แจ้ง: {n.createdBy}
                    </span>
                  )}
                </div>
                <ul className="list-disc list-inside space-y-1 text-amber-900 font-medium pl-1">
                  {n.topics.map((tp, idx) => (
                    <li key={idx} className="leading-relaxed">{tp}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Teacher Orientation Notes Section (บันทึกเรื่องที่อบรมนักเรียนประจำวัน) */}
      <div className="bg-white rounded-2xl p-5 border border-gray-200 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-purple-600 shrink-0" />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-gray-800 text-sm">
                  บันทึกเรื่องที่ครูประจำหอพักอบรมนักเรียนในวันนี้
                </h3>
                {isBreakSelected ? (
                  <span className="px-2 py-0.5 bg-sky-100 text-sky-800 text-[11px] font-bold rounded-md flex items-center gap-1 border border-sky-200">
                    <Check className="w-3.5 h-3.5 text-sky-600" />
                    {isSemesterBreakSelected ? "ปิดภาคเรียน" : "รอบกลับบ้าน"}: ไม่ต้องกรอกข้อมูล ปล่อยว่าง
                  </span>
                ) : orientationNotes.filter((n) => n.trim().length > 0).length > 0 ? (
                  <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[11px] font-bold rounded-md">
                    ✓ ระบุแล้ว {orientationNotes.filter((n) => n.trim().length > 0).length} เรื่อง
                  </span>
                ) : (
                  <span className="px-2 py-0.5 bg-amber-100 text-amber-900 text-[11px] font-bold rounded-md flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 text-amber-600" />
                    ต้องระบุอย่างน้อย 1 เรื่อง
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400">
                {isBreakSelected
                  ? `อยู่ในช่วง${isSemesterBreakSelected ? "ปิดภาคเรียน" : "รอบกลับบ้าน"} ไม่ต้องกรอกข้อมูลใดๆ ในช่องนี้ สามารถปล่อยว่างได้`
                  : "ระบุหัวข้อหรือเรื่องที่ได้อบรมสั่งสอนนักเรียน (บันทึกได้มากกว่า 1 เรื่อง)"}
              </p>
            </div>
          </div>
          {canEditAttendance && (
            <button
              type="button"
              onClick={handleAddNoteField}
              className="flex items-center gap-1 bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-xs px-3 py-1.5 rounded-lg transition-colors cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มหัวข้ออบรม</span>
            </button>
          )}
        </div>

        <div className="space-y-2">
          {orientationNotes.map((note, index) => (
            <div key={index} className="flex items-center gap-2">
              <span className="text-xs font-bold text-purple-600 w-6 text-center">{index + 1}.</span>
              <input
                type="text"
                value={note}
                disabled={!canEditAttendance}
                onChange={(e) => handleUpdateNote(index, e.target.value)}
                placeholder={
                  isBreakSelected
                    ? "ไม่ต้องกรอกข้อมูลใดๆ ปล่อยว่าง..."
                    : `ระบุเรื่องที่อบรมนักเรียน เรื่องที่ ${index + 1}...`
                }
                className="flex-1 bg-gray-50 border border-gray-200 focus:bg-white text-xs text-gray-800 rounded-xl px-3 py-2 focus:ring-2 focus:ring-purple-500 outline-none disabled:bg-gray-100 disabled:text-gray-500"
              />
              {orientationNotes.length > 1 && canEditAttendance && (
                <button
                  type="button"
                  onClick={() => handleRemoveNote(index)}
                  className="p-2 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>



      {/* Main Attendance List Section */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        {/* Action Header Bar */}
        <div className="p-4 bg-gray-50 border-b border-gray-200 flex flex-col gap-3">
          {/* Row 1: Search Box, Counter & Top Save Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, รหัส, เลขที่, ห้อง..."
                className="w-full bg-white border border-gray-300 text-xs text-gray-800 rounded-xl pl-9 pr-3 py-2 focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
              <div className="text-xs font-bold text-gray-700 bg-white border border-gray-200 px-3.5 py-2 rounded-xl whitespace-nowrap shadow-2xs">
                <span className="text-emerald-600">อยู่หอ {presentCount}</span> / <span className="text-rose-600">ออกหอพัก {absentCount}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReviewClassRoomFilter(classRoomFilter);
                  setReviewModalTab("BOTH");
                }}
                className="px-3.5 py-2 bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 font-bold text-xs rounded-xl shadow-2xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                title="เปิดหน้าต่างทบทวนรายชื่อนักเรียนอยู่หอพักและออกหอพักเรียงตามระดับชั้น/ห้อง"
              >
                <Eye className="w-4 h-4" />
                <span>ทบทวนรายชื่อ (อยู่หอ / ออกหอ)</span>
              </button>
              {canEditAttendance && !(isThisDormPaused && !isAdminOrStaff) && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving || (isLoadingStudents && students.length === 0)}
                  className="px-5 py-2 bg-gradient-to-r from-[#A05AFF] to-[#9E58FF] hover:opacity-90 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {isSaving ? (
                    <span>กำลังบันทึก...</span>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>บันทึกการเช็คยอดประจำวัน</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Bulk Status Select Box, Copy Yesterday, Present/Absent Filter Buttons & Class/Room Dropdown */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2.5 border-t border-gray-200/70">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Bulk Status Select Box (อยู่ครบทุกคน / กลับบ้านทุกคน / ปิดภาคเรียนทุกคน / ยังไม่เข้าหอทุกคน) */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-600 shrink-0">กำหนดสถานะทุกคน:</span>
                <select
                  value={bulkStatusValue}
                  onChange={(e) => handleBulkStatusSelect(e.target.value)}
                  disabled={isHomeBreak || !canEditAttendance || isCopyingYesterday}
                  className={`text-xs font-bold rounded-xl px-3 py-2 border outline-none cursor-pointer transition-all shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed min-w-[180px] ${
                    bulkStatusValue === "PRESENT"
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800 focus:ring-2 focus:ring-emerald-500"
                      : bulkStatusValue === "HOME"
                      ? "bg-amber-50 border-amber-300 text-amber-800 focus:ring-2 focus:ring-amber-500"
                      : bulkStatusValue === "SEMESTER_BREAK"
                      ? "bg-neutral-800 border-neutral-900 text-white focus:ring-2 focus:ring-neutral-600"
                      : bulkStatusValue === "NOT_ARRIVED"
                      ? "bg-rose-50 border-rose-300 text-rose-800 focus:ring-2 focus:ring-rose-500"
                      : "bg-white border-gray-300 text-gray-800 focus:ring-2 focus:ring-purple-500"
                  }`}
                >
                  <option value="" disabled className="bg-white text-gray-500">
                    -- เลือกสถานะทุกคน --
                  </option>
                  <option value="PRESENT" className="bg-white text-emerald-800 font-bold">
                    อยู่ครบทุกคน
                  </option>
                  <option value="HOME" className="bg-white text-amber-800 font-bold">
                    กลับบ้านทุกคน
                  </option>
                  <option value="SEMESTER_BREAK" className="bg-neutral-800 text-white font-bold">
                    ปิดภาคเรียนทุกคน
                  </option>
                  <option value="NOT_ARRIVED" className="bg-white text-rose-800 font-bold">
                    ยังไม่เข้าหอทุกคน
                  </option>
                </select>
              </div>

              {/* Copy Yesterday Out Students Button */}
              <button
                type="button"
                onClick={handleCopyYesterdayOutStudents}
                disabled={isHomeBreak || !canEditAttendance || isCopyingYesterday}
                title={`คัดลอกรายชื่อนักเรียนที่ออกบ้านจากวันที่ ${formatThaiMediumDate(getPreviousDateString(selectedDate))} ของหอพักนี้`}
                className="bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
              >
                {isCopyingYesterday ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>คัดลอกรายชื่อนักเรียนออกบ้าน</span>
              </button>

              {/* Status Review Filter Buttons (แสดงรายชื่อ ทั้งหมด / อยู่หอพัก / ออกหอพัก เรียงตาม ระดับชั้น/ห้อง) */}
              <div className="inline-flex items-center bg-white border border-gray-200 rounded-xl p-1 shadow-2xs gap-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    statusFilter === "ALL"
                      ? "bg-slate-800 text-white shadow-2xs"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>ทั้งหมด ({effectiveSummaryRecords.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("PRESENT")}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    statusFilter === "PRESENT"
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "text-emerald-700 hover:bg-emerald-50"
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>อยู่หอพัก ({presentCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("ABSENT")}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    statusFilter === "ABSENT"
                      ? "bg-rose-600 text-white shadow-2xs"
                      : "text-rose-700 hover:bg-rose-50"
                  }`}
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>ออกหอพัก ({absentCount})</span>
                </button>
              </div>
            </div>

            {/* Combined Class & Room Filter */}
            <div className="flex items-center gap-2 self-start xl:self-auto">
              <span className="text-xs font-bold text-gray-600 shrink-0">ระดับชั้น/ห้อง:</span>
              <select
                value={classRoomFilter}
                onChange={(e) => setClassRoomFilter(e.target.value)}
                className="bg-white border border-gray-300 text-xs font-bold text-gray-800 rounded-xl px-3 py-2 outline-none cursor-pointer focus:ring-2 focus:ring-purple-500 min-w-[130px]"
              >
                <option value="ALL">ทั้งหมด</option>
                {availableClassRooms.map((cr) => (
                  <option key={cr} value={cr}>
                    {cr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Save Success Notification (Stays on page with next-dorm / dashboard quick actions) */}
        {saveSuccessMsg && (
          <div className="p-4 border-b bg-emerald-50 text-emerald-900 border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-fade-in">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {nextDormToCheck && (
                <button
                  type="button"
                  onClick={() => {
                    setSaveSuccessMsg(null);
                    onDormChange(nextDormToCheck.id);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <span>เช็คหอพักถัดไป: {nextDormToCheck.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {onReturnToDashboard && (
                <button
                  type="button"
                  onClick={onReturnToDashboard}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-xs cursor-pointer"
                >
                  กลับหน้าภาพรวม
                </button>
              )}
              <button
                type="button"
                onClick={() => setSaveSuccessMsg(null)}
                className="p-1 rounded-md text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                title="ปิดแถบแจ้งเตือน"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Copy Yesterday Out Students Result Alert */}
        {copyNoticeMsg && (
          <div
            className={`p-3.5 border-b flex items-center justify-between gap-3 text-xs animate-fade-in ${
              copyNoticeMsg.type === "success"
                ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                : copyNoticeMsg.type === "warning"
                ? "bg-amber-50 text-amber-900 border-amber-200"
                : "bg-blue-50 text-blue-900 border-blue-200"
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              {copyNoticeMsg.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span>{copyNoticeMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setCopyNoticeMsg(null)}
              className="text-[11px] font-semibold text-gray-600 hover:text-gray-900 px-2 py-0.5 rounded-md hover:bg-black/5 cursor-pointer transition-colors"
            >
              ปิด
            </button>
          </div>
        )}

        {/* If Home Break Mode Active Notice */}
        {isHomeBreak && (
          <div className="p-4 bg-amber-50 text-amber-900 border-b border-amber-200 flex items-center gap-3">
            <Home className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-xs">
              <strong className="font-bold">โหมดรอบวันกลับบ้านกำลังเปิดใช้งาน:</strong> นักเรียนทุกสังกัดหอพักถือว่ากลับบ้านโดยอัตโนมัติ ไม่จำเป็นต้องเช็ครายชื่อรายคน
            </div>
          </div>
        )}

        {/* Active Status Filter Banner */}
        {statusFilter !== "ALL" && (
          <div
            className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-bold ${
              statusFilter === "PRESENT"
                ? "bg-emerald-50/90 border-emerald-200 text-emerald-900"
                : "bg-rose-50/90 border-rose-200 text-rose-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {statusFilter === "PRESENT" ? (
                <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <UserMinus className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>
                กำลังแสดงเฉพาะรายชื่อ: {statusFilter === "PRESENT" ? "นักเรียนอยู่หอพัก" : "นักเรียนออกหอพัก"} ({filteredStudents.length} คน) เรียงตาม ระดับชั้น/ห้อง
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setReviewClassRoomFilter(classRoomFilter);
                  setReviewModalTab(statusFilter);
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 text-[11px] font-bold cursor-pointer flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>ดูแบบจัดกลุ่มทบทวน</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className="px-2.5 py-1 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-gray-800 text-[11px] font-bold cursor-pointer"
              >
                แสดงทั้งหมด
              </button>
            </div>
          </div>
        )}

        {/* Student Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-gray-700">
            <thead className="bg-gray-100/80 text-gray-600 font-bold uppercase tracking-wider text-[11px] border-b border-gray-200">
              <tr>
                <th className="py-3 px-4 w-12 text-center">เลขที่</th>
                <th className="py-3 px-4">รหัส / ชื่อ - นามสกุล</th>
                <th className="py-3 px-3">ชื่อเล่น</th>
                <th className="py-3 px-4">ระดับชั้น/ห้อง</th>
                <th className="py-3 px-4">ห้องหอ</th>
                <th className="py-3 px-4 min-w-[220px]">สถานะการเช็คยอด</th>
                <th className="py-3 px-4">เหตุผล/หมายเหตุเพิ่มเติม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {isLoadingStudents && students.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-purple-600 font-bold">
                    <div className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>กำลังโหลดรายชื่อนักเรียนในหอพัก...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-gray-400 font-medium">
                    ไม่พบรายชื่อนักเรียนตามเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                filteredStudents.map((student) => {
                  const sSid = formatStudentId(student.studentId);
                  const rec = recordsMap[sSid] || recordsMap[student.studentId] || { studentId: sSid, status: "PRESENT" };
                  const isPresent = isDormPresentStatus(rec.status);

                  return (
                    <tr
                      key={student.id}
                      className={`hover:bg-gray-50/80 transition-colors ${
                        !isPresent && !isHomeBreak ? "bg-rose-50/20" : ""
                      }`}
                    >
                      <td className="py-3 px-4 font-bold text-gray-900 text-center">{student.no}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-gray-900 text-sm">
                          {student.title}{student.firstName} {student.lastName}
                        </div>
                        <div className="text-[10px] text-gray-500 font-mono font-bold">รหัส: {sSid}</div>
                      </td>
                      <td className="py-3 px-3">
                        {student.nickname ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-200">
                            {student.nickname}
                          </span>
                        ) : (
                          <span className="text-gray-300 font-normal">-</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-semibold text-gray-700">
                        {student.grade}/{student.room}
                      </td>
                      <td className="py-3 px-4 font-medium text-purple-700">
                        ห้อง {student.dormRoom}
                      </td>

                      {/* Status Select Box */}
                      <td className="py-3 px-4">
                        <select
                          disabled={isHomeBreak || !canEditAttendance}
                          value={rec.status}
                          onChange={(e) => {
                            const newStatus = e.target.value as StudentAttendanceRecord["status"];
                            handleStatusChange(
                              student.studentId,
                              newStatus,
                              newStatus === "OTHER" ? rec.reason : ""
                            );
                          }}
                          className={`w-full max-w-[210px] font-bold text-xs rounded-xl px-3 py-2 border outline-none transition-all shadow-2xs disabled:opacity-75 disabled:cursor-not-allowed ${
                            rec.status === "ROUND_HOME"
                              ? "bg-slate-100 border-slate-300 text-slate-700 focus:ring-2 focus:ring-slate-400"
                              : rec.status === "PRESENT"
                              ? "bg-emerald-50 border-emerald-300 text-emerald-800 focus:ring-2 focus:ring-emerald-500"
                              : rec.status === "QUARANTINE"
                              ? "bg-emerald-200 border-emerald-500 text-red-700 font-extrabold focus:ring-2 focus:ring-emerald-500"
                              : rec.status === "HOME"
                              ? "bg-amber-50 border-amber-300 text-amber-800 focus:ring-2 focus:ring-amber-500"
                              : rec.status === "CAMP"
                              ? "bg-blue-50 border-blue-300 text-blue-800 focus:ring-2 focus:ring-blue-500"
                              : rec.status === "SICK"
                              ? "bg-rose-50 border-rose-300 text-rose-800 focus:ring-2 focus:ring-rose-500"
                              : rec.status === "SKILL_COMP"
                              ? "bg-purple-50 border-purple-300 text-purple-800 focus:ring-2 focus:ring-purple-500"
                              : rec.status === "EXCHANGE"
                              ? "bg-sky-50 border-sky-300 text-sky-800 focus:ring-2 focus:ring-sky-500"
                              : rec.status === "WALK_STUDY"
                              ? "bg-teal-50 border-teal-300 text-teal-800 focus:ring-2 focus:ring-teal-500"
                              : rec.status === "SEMESTER_BREAK"
                              ? "bg-neutral-800 border-neutral-950 text-white focus:ring-2 focus:ring-neutral-600"
                              : rec.status === "NOT_ARRIVED"
                              ? "bg-rose-50 border-rose-300 text-rose-800 focus:ring-2 focus:ring-rose-500"
                              : "bg-amber-950/10 border-amber-900/30 text-amber-950 focus:ring-2 focus:ring-amber-900"
                          }`}
                        >
                          <option value="ROUND_HOME" className="bg-white text-gray-800 font-medium">รอบกลับบ้าน</option>
                          <option value="PRESENT" className="bg-white text-gray-800 font-medium">อยู่หอพัก</option>
                          <option value="QUARANTINE" className="bg-emerald-200 text-red-700 font-bold">อยู่หอพัก (กักตัว)</option>
                          <option value="HOME" className="bg-white text-gray-800 font-medium">กลับบ้าน</option>
                          <option value="CAMP" className="bg-white text-gray-800 font-medium">เข้าค่าย</option>
                          <option value="SICK" className="bg-white text-gray-800 font-medium">ป่วย</option>
                          <option value="SKILL_COMP" className="bg-white text-gray-800 font-medium">แข่งทักษะ</option>
                          <option value="EXCHANGE" className="bg-white text-gray-800 font-medium">แลกเปลี่ยน</option>
                          <option value="WALK_STUDY" className="bg-white text-gray-800 font-medium">เดินเรียน</option>
                          <option value="SEMESTER_BREAK" className="bg-neutral-800 text-white font-medium">ปิดภาคเรียน</option>
                          <option value="NOT_ARRIVED" className="bg-white text-gray-800 font-medium">ยังไม่เข้าหอพัก</option>
                          <option value="OTHER" className="bg-white text-gray-800 font-medium">อื่น</option>
                        </select>
                      </td>

                      {/* Reason / Detail Input - Only for OTHER status */}
                      <td className="py-3 px-4">
                        {rec.status === "OTHER" && !isHomeBreak ? (
                          <input
                            type="text"
                            value={rec.reason || ""}
                            disabled={!canEditAttendance}
                            onChange={(e) =>
                              handleStatusChange(student.studentId, rec.status, e.target.value)
                            }
                            placeholder="ระบุเหตุผลเพิ่มเติม..."
                            className="w-full bg-white border border-purple-300 focus:border-purple-500 rounded-lg px-2.5 py-1.5 text-xs outline-none disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                          />
                        ) : (
                          <span className="text-gray-300 text-[11px]">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Bar with Save Button & Notification */}
        <div className="p-4 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-xs text-gray-500">
            {saveSuccessMsg ? (
              <span className="font-bold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{saveSuccessMsg}</span>
              </span>
            ) : isThisDormPaused ? (
              <span className="font-bold text-rose-600 flex items-center gap-1.5">
                <PauseCircle className="w-4 h-4 text-rose-600 animate-pulse" />
                {systemSettings?.attendancePauseReason || "ระบบหยุดการเช็คยอดชั่วคราว เพื่อปรับปรุงข้อมูลรายชื่อนักเรียน ย้ายหอพัก และนำเข้านักเรียนใหม่"}
              </span>
            ) : !canEditAttendance ? (
              <span className="text-amber-700 font-medium">
                ขณะนี้อยู่ในโหมดดูข้อมูลย้อนหลัง ไม่สามารถแก้ไขการเช็คยอดได้
              </span>
            ) : (
              <span>ระบบจะบันทึกผลไปยังฐานข้อมูลและอัปเดตรายงานสรุปทันที</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 w-full sm:w-auto">
            <div className="text-xs font-bold text-gray-700 bg-white border border-gray-200 px-3.5 py-2.5 rounded-xl whitespace-nowrap shadow-2xs">
              <span className="text-emerald-600">อยู่หอ {presentCount}</span> / <span className="text-rose-600">ออกหอพัก {absentCount}</span>
            </div>

            {isThisDormPaused && !isAdminOrStaff ? (
              <div className="w-full sm:w-auto px-4 py-2.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-xl text-xs font-bold flex items-center gap-2 shadow-2xs">
                <PauseCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>⛔ ระบบปิดการเช็คยอดชั่วคราว กรุณารอเจ้าหน้าที่เปิดระบบ</span>
              </div>
            ) : !canEditAttendance ? (
              <div className="w-full sm:w-auto px-4 py-2.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs font-bold flex items-center gap-2 shadow-2xs">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>โหมดดูข้อมูลย้อนหลัง (เฉพาะผู้ดูแล/เจ้าหน้าที่ หรือครูหอพักในวันที่ปัจจุบันเท่านั้นที่สามารถแก้ไขได้)</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || (isLoadingStudents && students.length === 0)}
                className="w-full sm:w-auto px-6 py-2.5 bg-gradient-to-r from-[#A05AFF] to-[#9E58FF] hover:opacity-90 disabled:opacity-50 text-white font-extrabold text-sm rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <span>กำลังบันทึก...</span>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>บันทึกการเช็คยอดประจำวัน</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Save Confirmation Alert Modal */}
      {isConfirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden border border-gray-200 space-y-4 p-5">
            <div className="flex items-center gap-3 border-b border-gray-100 pb-3">
              <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 font-bold">
                <CheckCircle2 className="w-6 h-6 text-purple-600" />
              </div>
              <div>
                <h3 className="font-extrabold text-gray-900 text-base">
                  ยืนยันการบันทึกการเช็คยอดประจำวัน
                </h3>
                <p className="text-xs text-gray-500 font-medium">
                  {currentDorm?.name} • วันที่ {selectedDate}
                </p>
              </div>
            </div>

            {/* Attendance Summary */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-center">
                <span className="text-[10px] font-bold text-emerald-700 uppercase block">อยู่หอพัก</span>
                <span className="text-xl font-black text-emerald-800">{presentCount} คน</span>
              </div>
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-center">
                <span className="text-[10px] font-bold text-rose-700 uppercase block">ออกหอพัก / ลา / ป่วย</span>
                <span className="text-xl font-black text-rose-800">{absentCount} คน</span>
              </div>
            </div>

            {/* Check Orientation Notes Validation */}
            {(() => {
              const validNotes = orientationNotes.filter(
                (n) => n.trim().length > 0 && n.trim() !== "ปิดภาคเรียน" && n.trim() !== "รอบกลับบ้าน"
              );
              if (isBreakSelected) {
                return (
                  <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl text-sky-950 text-xs flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-extrabold text-sky-950 block text-sm">
                        {isSemesterBreakSelected ? "สถานะปิดภาคเรียน" : "สถานะรอบกลับบ้าน"}
                      </strong>
                      <span className="text-sky-800 leading-relaxed block mt-0.5">
                        ช่องบันทึกเรื่องที่ครูประจำหอพักอบรมนักเรียนในวันนี้: ปล่อยว่างตามเงื่อนไข (ไม่ต้องกรอกข้อมูลใดๆ)
                        {validNotes.length > 0 ? ` (ระบุเพิ่มเติม: ${validNotes.join(", ")})` : ""}
                      </span>
                    </div>
                  </div>
                );
              }
              if (validNotes.length === 0) {
                return (
                  <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-extrabold text-amber-950 block text-sm">
                        ⚠️ ยังไม่ได้ระบุ "เรื่องที่อบรมนักเรียนในวันนี้"
                      </strong>
                      <span className="text-amber-800 leading-relaxed block mt-0.5">
                        ระบบกำหนดให้ระบุอย่างน้อย 1 เรื่องที่ครูประจำหอพักได้อบรมสั่งสอนนักเรียนในวันนี้ คุณต้องการยืนยันการบันทึกโดยไม่มีเรื่องแจ้งอบรมหรือไม่?
                      </span>
                    </div>
                  </div>
                );
              }
              return (
                <div className="p-3.5 bg-purple-50 border border-purple-200 rounded-xl text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 font-extrabold text-purple-950">
                    <BookOpen className="w-4 h-4 text-purple-700 shrink-0" />
                    <span>เรื่องที่ครูประจำหอพักอบรมนักเรียนในวันนี้ ({validNotes.length} เรื่อง):</span>
                  </div>
                  <ol className="list-decimal list-inside text-purple-900 font-medium space-y-1 pl-1">
                    {validNotes.map((note, idx) => (
                      <li key={idx} className="leading-relaxed">{note}</li>
                    ))}
                  </ol>
                </div>
              );
            })()}

            {/* Modal Action Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                กลับไปแก้ไข
              </button>
              <button
                type="button"
                onClick={executeSave}
                className="px-5 py-2 bg-gradient-to-r from-[#A05AFF] to-[#9E58FF] hover:opacity-90 text-white font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>ยืนยันบันทึกข้อมูล</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Home Break All Dorms Confirmation Modal */}
      {isBulkHomeBreakConfirmOpen && onBulkHomeBreak && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden border border-amber-200 space-y-4 p-5">
            <div className="flex items-center gap-3 border-b border-amber-100 pb-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Home className="w-6 h-6 text-amber-600" />
              </div>
              <div>
                <h3 className="font-extrabold text-gray-900 text-base">
                  ยืนยันเปลี่ยนสถานะ "รอบกลับบ้านทุกหอพัก"
                </h3>
                <p className="text-xs text-gray-500 font-medium">
                  วันที่ {formatThaiFullDate(selectedDate)}
                </p>
              </div>
            </div>
            <p className="text-xs text-gray-700 leading-relaxed">
              นักเรียนทุกคนในทุกหอพักจะถูกตั้งสถานะเป็น <strong>"รอบกลับบ้าน"</strong> และบันทึกลงฐานข้อมูลทันที ต้องการดำเนินการต่อหรือไม่?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsBulkHomeBreakConfirmOpen(false)}
                disabled={isBulkSaving}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isBulkSaving}
                onClick={async () => {
                  setIsBulkSaving(true);
                  setActionFeedbackMsg(null);
                  try {
                    await onBulkHomeBreak("SET_HOME_BREAK");
                    setIsHomeBreak(true);
                    const updated: Record<string, StudentAttendanceRecord> = {};
                    students.forEach((s) => {
                      const sid = formatStudentId(s.studentId);
                      updated[sid] = { studentId: sid, status: "ROUND_HOME", reason: "รอบกลับบ้าน" };
                    });
                    setRecordsMap(updated);
                    setOrientationNotes([""]);
                    try {
                      sessionStorage.removeItem(getDraftStorageKey(selectedDate, selectedDormId));
                    } catch {}
                    markDirty(false);
                    setIsBulkHomeBreakConfirmOpen(false);
                    setSaveSuccessMsg(`เปลี่ยนสถานะทุกหอพักเป็น "รอบกลับบ้าน" วันที่ ${formatThaiMediumDate(selectedDate)} เรียบร้อยแล้ว`);
                  } catch (err: any) {
                    setIsBulkHomeBreakConfirmOpen(false);
                    setActionFeedbackMsg({
                      type: "error",
                      text: `เกิดข้อผิดพลาด: ${err?.message || "ไม่สามารถเปลี่ยนสถานะทุกหอพักได้"}`
                    });
                  } finally {
                    setIsBulkSaving(false);
                  }
                }}
                className="px-5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-extrabold text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                <Home className="w-4 h-4" />
                <span>{isBulkSaving ? "กำลังบันทึก..." : "ยืนยันทุกหอพัก"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto Popup: Head Teacher Notices Modal (แสดงเตือนก่อนเช็คยอดเมื่อมีประกาศประจำวัน) */}
      {isAutoNoticePopupOpen && isToday && activeDateNotices.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border-2 border-amber-400 space-y-5 animate-scale-up relative overflow-hidden">
            {/* Background Glow */}
            <div className="absolute -top-12 -right-12 w-40 h-40 bg-amber-400/20 rounded-full blur-2xl pointer-events-none" />
            <div className="absolute -bottom-12 -left-12 w-40 h-40 bg-orange-400/20 rounded-full blur-2xl pointer-events-none" />

            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-amber-100 pb-3">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-md">
                  <Megaphone className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md border border-amber-300">
                      ⚡ เรื่องแจ้งเน้นย้ำด่วน
                    </span>
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                      {formatThaiFullDate(todayStr)}
                    </span>
                  </div>
                  <h3 className="text-base font-black text-gray-900 mt-1">
                    เรื่องแจ้งเน้นย้ำจากหัวหน้างานหอพัก
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissNoticePopupToday}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 hover:text-gray-700 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer shrink-0"
                title="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Notice Items List */}
            <div className="space-y-3.5 max-h-[55vh] overflow-y-auto pr-1">
              {activeDateNotices.map((n) => (
                <div key={n.id} className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2 border-b border-amber-200/70 pb-2">
                    <h4 className="font-black text-sm text-amber-950 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{n.title}</span>
                    </h4>
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-200/70 px-2.5 py-0.5 rounded-full">
                      ผู้แจ้ง: {n.createdBy || "หัวหน้างานหอพัก"}
                    </span>
                  </div>
                  <div className="space-y-2 pt-1">
                    {n.topics.map((topic, tIdx) => (
                      <div
                        key={tIdx}
                        className="flex items-start gap-2.5 p-3 rounded-xl bg-white/95 border border-amber-200/80 text-amber-950 font-semibold text-xs leading-relaxed shadow-2xs"
                      >
                        <span className="w-5 h-5 rounded-full bg-amber-500 text-white font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                          {tIdx + 1}
                        </span>
                        <span className="flex-1">{topic}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Teacher Guidance Note */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-2.5 text-slate-700 text-xs leading-relaxed">
              <span className="text-amber-500 text-lg leading-none shrink-0 mt-0.5">💡</span>
              <div>
                <strong>คำแนะนำสำหรับครูประจำหอพัก:</strong> โปรดนำหัวข้อที่ได้รับแจ้งเน้นย้ำไปอบรมสั่งสอนนักเรียนในหอพักประจำวันนี้ และบันทึกผลการอบรมในส่วน <em>"บันทึกเรื่องที่ครูประจำหอพักอบรมนักเรียน"</em> ก่อนกดยืนยันบันทึกยอด
              </div>
            </div>

            {/* Modal Primary Action Button */}
            <div className="pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={dismissNoticePopupToday}
                className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-black text-sm rounded-xl shadow-lg shadow-amber-500/25 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>รับทราบเรื่องแจ้งอบรม (เริ่มเช็คยอดนักเรียน)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Present & Absent Students Review Modal (Grouped & Sorted by Grade/Room) */}
      {reviewModalTab && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-gray-200 overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-200 bg-gray-50/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    ทบทวนรายชื่อนักเรียนอยู่หอพัก และ ออกหอพัก
                  </h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {currentDorm?.name} • วันที่ {formatThaiFullDate(selectedDate)} • เรียงตามระดับชั้น/ห้อง และเลขที่
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalTab(null)}
                className="self-end sm:self-auto p-2 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 text-gray-600 cursor-pointer"
                title="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Controls: Tabs & Class/Room Filter */}
            <div className="px-5 py-3 border-b border-gray-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReviewModalTab("BOTH")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    reviewModalTab === "BOTH"
                      ? "bg-purple-600 text-white shadow-xs"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>แสดงทั้ง 2 กลุ่ม</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewModalTab("ABSENT")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    reviewModalTab === "ABSENT"
                      ? "bg-rose-600 text-white shadow-xs"
                      : "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                  }`}
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>ออกหอพัก ({absentReviewStudents.length} คน)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReviewModalTab("PRESENT")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    reviewModalTab === "PRESENT"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>อยู่หอพัก ({presentReviewStudents.length} คน)</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-600 shrink-0">กรองระดับชั้น/ห้อง:</span>
                <select
                  value={reviewClassRoomFilter}
                  onChange={(e) => setReviewClassRoomFilter(e.target.value)}
                  className="bg-gray-50 border border-gray-300 text-xs font-bold text-gray-800 rounded-xl px-3 py-1.5 outline-none cursor-pointer focus:ring-2 focus:ring-purple-500"
                >
                  <option value="ALL">ทุกห้อง</option>
                  {availableClassRooms.map((cr) => (
                    <option key={cr} value={cr}>
                      {cr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 bg-[#f8fafc]">
              <div className={`grid gap-5 ${reviewModalTab === "BOTH" ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"}`}>
                {/* Absent / Out of Dorm Panel */}
                {(reviewModalTab === "BOTH" || reviewModalTab === "ABSENT") && (
                  <div className="bg-white rounded-2xl border border-rose-200 shadow-2xs overflow-hidden flex flex-col">
                    <div className="px-4 py-3 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-rose-900 font-black text-sm">
                        <UserMinus className="w-4 h-4 text-rose-600" />
                        <span>รายชื่อนักเรียนออกหอพัก</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-xs font-black">
                        {absentReviewStudents.length} คน
                      </span>
                    </div>
                    <div className="p-3 space-y-3 max-h-[55vh] overflow-y-auto">
                      {absentReviewGroups.length === 0 ? (
                        <div className="py-8 text-center text-xs text-gray-400 font-medium">
                          ไม่มีนักเรียนออกหอพักในเงื่อนไขที่เลือก
                        </div>
                      ) : (
                        absentReviewGroups.map((grp) => (
                          <div key={grp.classRoom} className="border border-rose-100 rounded-xl overflow-hidden">
                            <div className="px-3 py-1.5 bg-rose-50/70 border-b border-rose-100 flex items-center justify-between text-xs font-extrabold text-rose-900">
                              <span>ระดับชั้น/ห้อง: {grp.classRoom}</span>
                              <span>{grp.items.length} คน</span>
                            </div>
                            <div className="divide-y divide-gray-100">
                              {grp.items.map((st, idx) => {
                                const sid = formatStudentId(st.studentId);
                                const rec = recordsMap[sid] || recordsMap[st.studentId];
                                const stStatus: StudentAttendanceRecord["status"] = isHomeBreak
                                  ? "ROUND_HOME"
                                  : rec?.status || "HOME";
                                const statusLabel = STATUS_LABELS[stStatus] || stStatus;
                                return (
                                  <div key={st.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-rose-50/30">
                                    <div className="min-w-0">
                                      <div className="font-bold text-gray-900 truncate">
                                        {idx + 1}. {st.title}{st.firstName} {st.lastName}
                                        {st.nickname ? <span className="text-purple-700 ml-1">({st.nickname})</span> : null}
                                      </div>
                                      <div className="text-[11px] text-gray-500 font-medium">
                                        เลขที่ {st.no || "-"} • รหัส {sid} • ห้องหอ {st.dormRoom || "-"}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <span className="inline-block px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold text-[11px]">
                                        {statusLabel}
                                      </span>
                                      {rec?.reason && stStatus === "OTHER" && (
                                        <div className="text-[10px] text-gray-600 mt-0.5 max-w-[140px] truncate">
                                          {rec.reason}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Present / Staying in Dorm Panel */}
                {(reviewModalTab === "BOTH" || reviewModalTab === "PRESENT") && (
                  <div className="bg-white rounded-2xl border border-emerald-200 shadow-2xs overflow-hidden flex flex-col">
                    <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-emerald-900 font-black text-sm">
                        <UserCheck className="w-4 h-4 text-emerald-600" />
                        <span>รายชื่อนักเรียนอยู่หอพัก</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-xs font-black">
                        {presentReviewStudents.length} คน
                      </span>
                    </div>
                    <div className="p-3 space-y-3 max-h-[55vh] overflow-y-auto">
                      {presentReviewGroups.length === 0 ? (
                        <div className="py-8 text-center text-xs text-gray-400 font-medium">
                          ไม่มีนักเรียนอยู่หอพักในเงื่อนไขที่เลือก
                        </div>
                      ) : (
                        presentReviewGroups.map((grp) => (
                          <div key={grp.classRoom} className="border border-emerald-100 rounded-xl overflow-hidden">
                            <div className="px-3 py-1.5 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between text-xs font-extrabold text-emerald-900">
                              <span>ระดับชั้น/ห้อง: {grp.classRoom}</span>
                              <span>{grp.items.length} คน</span>
                            </div>
                            <div className="divide-y divide-gray-100">
                              {grp.items.map((st, idx) => {
                                const sid = formatStudentId(st.studentId);
                                const rec = recordsMap[sid] || recordsMap[st.studentId];
                                const stStatus: StudentAttendanceRecord["status"] = rec?.status || "PRESENT";
                                const statusLabel = STATUS_LABELS[stStatus] || stStatus;
                                return (
                                  <div key={st.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-emerald-50/30">
                                    <div className="min-w-0">
                                      <div className="font-bold text-gray-900 truncate">
                                        {idx + 1}. {st.title}{st.firstName} {st.lastName}
                                        {st.nickname ? <span className="text-purple-700 ml-1">({st.nickname})</span> : null}
                                      </div>
                                      <div className="text-[11px] text-gray-500 font-medium">
                                        เลขที่ {st.no || "-"} • รหัส {sid} • ห้องหอ {st.dormRoom || "-"}
                                      </div>
                                    </div>
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-lg font-bold text-[11px] shrink-0 ${
                                        stStatus === "QUARANTINE"
                                          ? "bg-emerald-200 text-red-700"
                                          : "bg-emerald-100 text-emerald-800"
                                      }`}
                                    >
                                      {statusLabel}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-gray-200 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-bold text-gray-600">
                สรุป: <span className="text-emerald-700">อยู่หอพัก {presentReviewStudents.length} คน</span> •{" "}
                <span className="text-rose-700">ออกหอพัก {absentReviewStudents.length} คน</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReviewModalTab(null)}
                  className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs cursor-pointer"
                >
                  ปิดหน้าต่างทบทวน
                </button>
                {canEditAttendance && !(isThisDormPaused && !isAdminOrStaff) && (
                  <button
                    type="button"
                    onClick={() => {
                      setReviewModalTab(null);
                      handleSave();
                    }}
                    disabled={isSaving || (isLoadingStudents && students.length === 0)}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#A05AFF] to-[#9E58FF] hover:opacity-90 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <Save className="w-4 h-4" />
                    <span>ดำเนินการบันทึกยอด</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
