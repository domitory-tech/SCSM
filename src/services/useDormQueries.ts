import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDorm,
  addStudent,
  addUser,
  batchDeleteStudents,
  batchSetAttendanceDateRange,
  BatchSetAttendanceDateRangePayload,
  batchTransferStudentsDorm,
  bulkSetHomeBreakAllDorms,
  clearStudentsDatabase,
  deleteNotice,
  deleteSampleData,
  DeleteSampleDataOptions,
  deleteStudent,
  deleteUser,
  exportToGoogleSheets,
  fetchAllAttendanceRecords,
  fetchAttendance,
  fetchDailyReport,
  fetchDorms,
  fetchNotices,
  fetchStudents,
  fetchSystemSettings,
  fetchUsers,
  getRealtimeDatabaseState,
  importStudents,
  postNotice,
  RealtimeDatabaseState,
  saveAttendance,
  startRealtimePrimaryDatabase,
  subscribeRealtimeDatabaseState,
  updateDorm,
  updateNotice,
  updateStudent,
  updateSystemSettings,
  updateUser
} from "./api";
import { DailyAttendance, DailyReportData, Dormitory, Student, SystemSettings, UserProfile } from "../types";

export function recordLastDbSave() {
  try {
    const now = new Date();
    const thaiMonths = [
      "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
      "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
    ];
    const day = now.getDate();
    const month = thaiMonths[now.getMonth()];
    const year = now.getFullYear() + 543;
    const hours = now.getHours().toString().padStart(2, "0");
    const minutes = now.getMinutes().toString().padStart(2, "0");
    const seconds = now.getSeconds().toString().padStart(2, "0");
    const timeStr = `${day} ${month} ${year} เวลา ${hours}:${minutes}:${seconds} น.`;
    localStorage.setItem("dorm_last_db_save", timeStr);
  } catch (e) {
    console.error(e);
  }
}

export function useUsersQuery(enabled: boolean = true) {
  return useQuery({
    queryKey: ["users"],
    queryFn: () => fetchUsers(),
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}

export function useAddUserMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userData: Partial<UserProfile> & { password?: string }) => addUser(userData),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
    }
  });
}

export function useUpdateUserMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<UserProfile> }) => updateUser(id, data),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
    }
  });
}

export function useDeleteUserMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteUser,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
    }
  });
}

export function useDormsQuery(enabled: boolean = true) {
  return useQuery({
    queryKey: ["dorms"],
    queryFn: fetchDorms,
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}

export function useAddDormMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addDorm,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
    }
  });
}

export function useUpdateDormMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Dormitory> & { assignedTeacherId?: string } }) =>
      updateDorm(id, data),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
    }
  });
}

export function useStudentsQuery(params?: { dormId?: string; grade?: string; room?: number }, enabled: boolean = true) {
  return useQuery({
    queryKey: ["students", params],
    queryFn: () => fetchStudents(params),
    staleTime: 1000 * 60 * 5,
    enabled,
  });
}

export function useImportStudentsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ dormId, students }: { dormId: string; students: Partial<Student>[] }) =>
      importStudents(dormId, students),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
    }
  });
}

export function useAddStudentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: addStudent,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
    }
  });
}

export function useUpdateStudentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Student> }) =>
      updateStudent(id, data),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
    }
  });
}

export function useDeleteStudentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteStudent,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
    }
  });
}

export function useBatchDeleteStudentsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: batchDeleteStudents,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
    }
  });
}

export function useClearStudentsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { mode: "BY_DORM" | "ALL"; dormId?: string }) =>
      clearStudentsDatabase(payload),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
    }
  });
}

export function useBatchTransferStudentsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ studentIds, targetDormId, targetDormRoom }: { studentIds: string[]; targetDormId: string; targetDormRoom?: string }) =>
      batchTransferStudentsDorm(studentIds, targetDormId, targetDormRoom),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
    }
  });
}

export function useNoticesQuery(date?: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ["notices", date],
    queryFn: () => fetchNotices(date),
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}

export function usePostNoticeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: postNotice,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["notices"] });
    }
  });
}

export function useUpdateNoticeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateNotice,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["notices"] });
    }
  });
}

export function useDeleteNoticeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteNotice,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["notices"] });
    }
  });
}

export function useAttendanceQuery(date: string, dormId?: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ["attendance", date, dormId],
    queryFn: () => fetchAttendance(date, dormId),
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}

export function useAllAttendanceRecordsQuery(enabled: boolean = true) {
  return useQuery({
    queryKey: ["allAttendanceRecords"],
    queryFn: fetchAllAttendanceRecords,
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled,
  });
}

export function useSaveAttendanceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveAttendance,
    onSuccess: (savedRecord) => {
      recordLastDbSave();
      if (savedRecord?.date && savedRecord?.dormId) {
        queryClient.setQueryData(["attendance", savedRecord.date, savedRecord.dormId], savedRecord);
      }
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      queryClient.invalidateQueries({ queryKey: ["allAttendanceRecords"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
    }
  });
}

export function useBulkHomeBreakMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      targetDate,
      dorms,
      students,
      operatorName,
      mode
    }: {
      targetDate: string;
      dorms: Dormitory[];
      students: Student[];
      operatorName: string;
      mode: "SET_HOME_BREAK" | "REVERT_NORMAL";
    }) => bulkSetHomeBreakAllDorms(targetDate, dorms, students, operatorName, mode),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      queryClient.invalidateQueries({ queryKey: ["allAttendanceRecords"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      queryClient.invalidateQueries({ queryKey: ["checkedDates"] });
    }
  });
}

export function useBatchSetAttendanceDateRangeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: BatchSetAttendanceDateRangePayload) =>
      batchSetAttendanceDateRange(payload),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      queryClient.invalidateQueries({ queryKey: ["allAttendanceRecords"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      queryClient.invalidateQueries({ queryKey: ["checkedDates"] });
    }
  });
}

export function useDailyReportQuery(date?: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ["dailyReport", date],
    queryFn: () => fetchDailyReport(date),
    staleTime: 1000 * 60 * 5,
    enabled,
  });
}

export function useExportGoogleSheetsMutation() {
  return useMutation({
    mutationFn: ({ reportData, accessToken }: { reportData: DailyReportData; accessToken?: string }) =>
      exportToGoogleSheets(reportData, accessToken)
  });
}

export function useSystemSettingsQuery(enabled: boolean = true) {
  return useQuery({
    queryKey: ["systemSettings"],
    queryFn: fetchSystemSettings,
    staleTime: 1000 * 60 * 10, // 10 minutes
    enabled,
  });
}

export function useUpdateSystemSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateSystemSettings,
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["systemSettings"] });
    }
  });
}

export function useDeleteSampleDataMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options?: DeleteSampleDataOptions) => deleteSampleData(options),
    onSuccess: () => {
      recordLastDbSave();
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["dorms"] });
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["notices"] });
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      queryClient.invalidateQueries({ queryKey: ["allAttendanceRecords"] });
      queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
    }
  });
}

export function useRealtimePrimaryDatabaseSync(enabled: boolean = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;

    const stop = startRealtimePrimaryDatabase({
      onDorms: (dorms) => {
        queryClient.setQueryData(["dorms"], dorms);
        queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      },
      onStudents: (students) => {
        queryClient.setQueryData(["students", undefined], students);
        queryClient.invalidateQueries({
          queryKey: ["students"],
          predicate: (q) => q.queryKey[1] !== undefined
        });
        queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      },
      onUsers: (users) => {
        queryClient.setQueryData(["users"], users);
      },
      onNotices: (notices) => {
        queryClient.setQueryData(["notices", undefined], notices);
        queryClient.invalidateQueries({
          queryKey: ["notices"],
          predicate: (q) => q.queryKey[1] !== undefined
        });
        queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
      },
      onAttendance: (records) => {
        queryClient.setQueryData(["allAttendanceRecords"], records);
        queryClient.invalidateQueries({ queryKey: ["attendance"] });
        queryClient.invalidateQueries({ queryKey: ["dailyReport"] });
        queryClient.invalidateQueries({ queryKey: ["checkedDates"] });
      },
      onSystemSettings: (settings) => {
        queryClient.setQueryData(["systemSettings"], settings);
      }
    });

    return () => {
      stop();
    };
  }, [enabled, queryClient]);
}

export function useRealtimeDatabaseState(autoConnect: boolean = true): RealtimeDatabaseState {
  const [state, setState] = useState<RealtimeDatabaseState>(() => getRealtimeDatabaseState());
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubState = subscribeRealtimeDatabaseState((nextState) => {
      setState(nextState);
    });

    let stopStream: (() => void) | undefined;
    if (autoConnect) {
      stopStream = startRealtimePrimaryDatabase({
        onDorms: (dorms) => queryClient.setQueryData(["dorms"], dorms),
        onStudents: (students) => queryClient.setQueryData(["students", undefined], students),
        onUsers: (users) => queryClient.setQueryData(["users"], users),
        onNotices: (notices) => queryClient.setQueryData(["notices", undefined], notices),
        onAttendance: (records) => queryClient.setQueryData(["allAttendanceRecords"], records),
        onSystemSettings: (settings) => queryClient.setQueryData(["systemSettings"], settings)
      });
    }

    return () => {
      unsubState();
      if (stopStream) stopStream();
    };
  }, [autoConnect, queryClient]);

  return state;
}
