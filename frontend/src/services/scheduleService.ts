import api from "@/lib/axios";
import type { Post } from "@/types/post";
import type {
  ClassmatesResponse,
  FreeSlotsResponse,
  GetScheduleResponse,
  LecturerOption,
  ParsedScheduleResponse,
  ScheduleEntry,
  ScheduleEntryInput,
  ScheduleNotice,
  ScheduleOverride,
  ScheduleOverrideType,
  ScheduleSource,
  ScheduleVisibility,
} from "@/types/schedule";

export const scheduleService = {
  async getSchedule(semester?: string): Promise<GetScheduleResponse> {
    const res = await api.get("/schedule", {
      params: semester ? { semester } : undefined,
    });
    return res.data;
  },

  async parseFile(file: File): Promise<ParsedScheduleResponse> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await api.post("/schedule/parse", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },

  async importEntries(payload: {
    semester: string;
    mode: "merge" | "replace";
    entries: ScheduleEntryInput[];
    source?: ScheduleSource;
  }): Promise<{
    semester: string;
    importedCount: number;
    entries: ScheduleEntry[];
    semesters: string[];
  }> {
    const res = await api.post("/schedule/import", payload);
    return res.data;
  },

  async createEntry(
    payload: ScheduleEntryInput & { semester: string },
  ): Promise<ScheduleEntry> {
    const res = await api.post("/schedule/entries", payload);
    return res.data.entry;
  },

  async updateEntry(
    entryId: string,
    payload: ScheduleEntryInput,
  ): Promise<ScheduleEntry> {
    const res = await api.put(`/schedule/entries/${entryId}`, payload);
    return res.data.entry;
  },

  async deleteEntry(entryId: string): Promise<{ deletedId: string }> {
    const res = await api.delete(`/schedule/entries/${entryId}`);
    return res.data;
  },

  async updateVisibility(
    scheduleVisibility: ScheduleVisibility,
  ): Promise<ScheduleVisibility> {
    const res = await api.patch("/schedule/visibility", { scheduleVisibility });
    return res.data.scheduleVisibility;
  },

  async getClassmates(params: {
    classCode: string;
    semester: string;
    courseCode?: string;
  }): Promise<ClassmatesResponse> {
    const res = await api.get("/schedule/classmates", { params });
    return res.data;
  },

  async getFreeSlots(params: {
    semester: string;
    weekStart?: string;
    friendIds?: string[];
    conversationId?: string;
  }): Promise<FreeSlotsResponse> {
    const res = await api.get("/schedule/free-slots", {
      params: {
        semester: params.semester,
        ...(params.weekStart ? { weekStart: params.weekStart } : {}),
        ...(params.friendIds?.length
          ? { friendIds: params.friendIds.join(",") }
          : {}),
        ...(params.conversationId
          ? { conversationId: params.conversationId }
          : {}),
      },
    });
    return res.data;
  },

  async searchLecturers(params?: {
    q?: string;
    classCode?: string;
    semester?: string;
  }): Promise<LecturerOption[]> {
    const res = await api.get("/schedule/lecturers", { params });
    return res.data.lecturers;
  },

  async createNotice(payload: {
    semester: string;
    classCode: string;
    courseCode?: string;
    courseName?: string;
    lecturerId?: string;
    cancelDate?: string | null;
    cancelStartPeriod?: number | null;
    cancelEndPeriod?: number | null;
    makeup?: {
      date: string;
      startPeriod: number;
      endPeriod: number;
      room?: string;
    } | null;
    reason?: string;
    wantPost?: boolean;
  }): Promise<{ notice: ScheduleNotice; post: Post | null }> {
    const res = await api.post("/schedule/notices", payload);
    return res.data;
  },

  async approveNotice(
    noticeId: string,
  ): Promise<{ notice: ScheduleNotice; post: Post | null }> {
    const res = await api.post(`/schedule/notices/${noticeId}/approve`);
    return res.data;
  },

  async rejectNotice(
    noticeId: string,
    reviewNote?: string,
  ): Promise<{ notice: ScheduleNotice }> {
    const res = await api.post(
      `/schedule/notices/${noticeId}/reject`,
      reviewNote !== undefined ? { reviewNote } : {},
    );
    return res.data;
  },

  async applyNotice(
    noticeId: string,
  ): Promise<{ overrides: ScheduleOverride[] }> {
    const res = await api.post(`/schedule/notices/${noticeId}/apply`);
    return res.data;
  },

  async dismissNotice(noticeId: string): Promise<{ dismissed: boolean }> {
    const res = await api.post(`/schedule/notices/${noticeId}/dismiss`);
    return res.data;
  },

  async createPersonalOverride(payload: {
    semester: string;
    classCode: string;
    courseCode?: string;
    courseName?: string;
    type: ScheduleOverrideType;
    date: string;
    startPeriod: number;
    endPeriod: number;
    room?: string;
    reason?: string;
  }): Promise<ScheduleOverride> {
    const res = await api.post("/schedule/overrides", payload);
    return res.data.override;
  },

  async deleteOverride(overrideId: string): Promise<{ deletedId: string }> {
    const res = await api.delete(`/schedule/overrides/${overrideId}`);
    return res.data;
  },
};
