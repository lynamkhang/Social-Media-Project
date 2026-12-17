export type UserRole = "student" | "lecturer";

export type ScheduleVisibility = "friends_summary" | "friends_full" | "private";

export type ScheduleSource = "ics" | "csv" | "xlsx" | "manual";

export type ScheduleNoticeStatus = "pending_approval" | "approved" | "rejected";

export type ScheduleOverrideType = "cancel" | "makeup";

export interface ScheduleUserSummary {
  _id: string;
  username?: string;
  fullName: string;
  avatarUrl?: string | null;
}

export interface ScheduleEntry {
  _id: string;
  userId: string;
  semester: string;
  courseCode: string;
  classCode: string;
  courseName: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  room: string;
  lecturer: string;
  startDate: string | null;
  endDate: string | null;
  intervalWeeks: 1 | 2;
  externalUid?: string | null;
  source: ScheduleSource;
  createdAt?: string;
  updatedAt?: string;
}

export interface ScheduleEntryInput {
  semester?: string;
  courseCode?: string;
  classCode: string;
  courseName: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  room?: string;
  lecturer?: string;
  startDate?: string | null;
  endDate?: string | null;
  intervalWeeks?: 1 | 2;
  externalUid?: string | null;
  source?: ScheduleSource;
}

export interface ScheduleOverride {
  _id: string;
  userId: string;
  semester: string;
  classCode: string;
  courseCode: string;
  courseName: string;
  noticeId: string | null;
  type: ScheduleOverrideType;
  date: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  room: string;
  reason: string;
  createdAt?: string;
}

export interface ScheduleNoticeMakeup {
  date: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  room: string;
}

export interface ScheduleNotice {
  _id: string;
  authorId: ScheduleUserSummary | string;
  lecturerId: ScheduleUserSummary | string;
  status: ScheduleNoticeStatus;
  reviewedAt: string | null;
  reviewNote: string;
  semester: string;
  classCode: string;
  courseCode: string;
  courseName: string;
  cancelDate: string | null;
  cancelStartPeriod: number | null;
  cancelEndPeriod: number | null;
  makeup: ScheduleNoticeMakeup | null;
  reason: string;
  wantPost: boolean;
  postId: string | null;
  createdAt?: string;
}

export interface ScheduleNoticeMeta {
  isEnrolled: boolean;
  isApplied: boolean;
}

export interface GetScheduleResponse {
  entries: ScheduleEntry[];
  overrides: ScheduleOverride[];
  pendingNotices: ScheduleNotice[];
  myPendingProposals: ScheduleNotice[];
  pendingApprovals: ScheduleNotice[];
  semesters: string[];
  activeSemester: string | null;
  scheduleVisibility: ScheduleVisibility;
}

export interface ParsedScheduleResponse {
  source: "ics" | "csv" | "xlsx";
  detectedSemester: string;
  entries: ScheduleEntryInput[];
  warnings: string[];
  errors: string[];
}

export interface ClassmateItem extends ScheduleUserSummary {
  classCode: string;
  courseCode: string;
  dayOfWeek: number;
  startPeriod: number;
  endPeriod: number;
  room: string;
  lecturer: string;
}

export interface ClassmatesResponse {
  exactClassFriends: ClassmateItem[];
  sameCourseFriends: ClassmateItem[];
}

export interface FreeSlotCell {
  freeCount: number;
  totalCount: number;
  allFree: boolean;
  busyUserIds: string[];
}

export interface FreeSlotsResponse {
  semester: string;
  weekStart: string | null;
  participants: ScheduleUserSummary[];
  skippedPrivateOrNonFriendCount: number;
  skippedNoScheduleUsers: ScheduleUserSummary[];
  grid: Record<number, Record<number, FreeSlotCell>>;
}

export interface LecturerOption {
  _id: string;
  username?: string;
  fullName: string;
  avatarUrl?: string | null;
  matchesClass: boolean;
}

export const UIT_PERIODS = [
  { period: 1, start: "07:30", end: "08:15" },
  { period: 2, start: "08:15", end: "09:00" },
  { period: 3, start: "09:00", end: "09:45" },
  { period: 4, start: "10:00", end: "10:45" },
  { period: 5, start: "10:45", end: "11:30" },
  { period: 6, start: "13:00", end: "13:45" },
  { period: 7, start: "13:45", end: "14:30" },
  { period: 8, start: "14:30", end: "15:15" },
  { period: 9, start: "15:30", end: "16:15" },
  { period: 10, start: "16:15", end: "17:00" },
  { period: 11, start: "17:00", end: "17:45" },
] as const;

export const DAYS_OF_WEEK = [
  { day: 2, label: "Thứ 2", shortLabel: "T2" },
  { day: 3, label: "Thứ 3", shortLabel: "T3" },
  { day: 4, label: "Thứ 4", shortLabel: "T4" },
  { day: 5, label: "Thứ 5", shortLabel: "T5" },
  { day: 6, label: "Thứ 6", shortLabel: "T6" },
  { day: 7, label: "Thứ 7", shortLabel: "T7" },
  { day: 8, label: "Chủ nhật", shortLabel: "CN" },
] as const;

export const SEMESTER_TERMS = ["HK1", "HK2", "HK3"] as const;
export type SemesterTerm = (typeof SEMESTER_TERMS)[number];

export const parseCanonicalSemester = (
  sem?: string | null,
): { term: SemesterTerm; year: number } => {
  const m = sem ? /^(HK[123]) (\d{4})-(\d{4})$/.exec(sem) : null;
  if (m && Number(m[3]) === Number(m[2]) + 1) {
    return { term: m[1] as SemesterTerm, year: Number(m[2]) };
  }
  const now = new Date();
  const y = now.getFullYear();
  const mo = now.getMonth() + 1;
  if (mo >= 9) return { term: "HK1", year: y };
  if (mo === 1) return { term: "HK1", year: y - 1 };
  if (mo >= 2 && mo <= 6) return { term: "HK2", year: y - 1 };
  return { term: "HK3", year: y - 1 };
};

export const formatCanonicalSemester = (
  term: SemesterTerm,
  startYear: number,
): string => `${term} ${startYear}-${startYear + 1}`;

export const getSemesterYearOptions = (selectedYear: number): number[] => {
  const currentYear = new Date().getFullYear();
  return Array.from(
    new Set([
      ...Array.from({ length: 7 }, (_, i) => currentYear - 4 + i),
      selectedYear,
    ]),
  ).sort((a, b) => b - a);
};

const DATE_STR_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const pad2 = (n: number): string => String(n).padStart(2, "0");

const parseUtcDate = (dateStr: string): Date | null => {
  const m = DATE_STR_RE.exec(dateStr);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
};

export const getTodayDateStr = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
};

export const getDayOfWeekFromDate = (dateStr: string): number => {
  const dt = parseUtcDate(dateStr);
  if (!dt) return 0;
  const dow = dt.getUTCDay();
  return dow === 0 ? 8 : dow + 1;
};

export const addDaysToDateStr = (dateStr: string, days: number): string => {
  const dt = parseUtcDate(dateStr);
  if (!dt || !Number.isFinite(days)) return dateStr;
  const next = new Date(
    Date.UTC(
      dt.getUTCFullYear(),
      dt.getUTCMonth(),
      dt.getUTCDate() + Math.trunc(days),
    ),
  );
  return `${String(next.getUTCFullYear()).padStart(4, "0")}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
};

export const getMondayOfWeek = (dateStr: string): string => {
  const dow = getDayOfWeekFromDate(dateStr);
  return dow ? addDaysToDateStr(dateStr, -(dow - 2)) : dateStr;
};

export const daysBetween = (startDate: string, endDate: string): number => {
  const start = parseUtcDate(startDate);
  const end = parseUtcDate(endDate);
  if (!start || !end) return NaN;
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
};

export const formatDateDMY = (dateStr: string): string => {
  if (!parseUtcDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
};

export const formatDateShortDM = (dateStr: string): string => {
  if (!parseUtcDate(dateStr)) return dateStr;
  const [, m, d] = dateStr.split("-");
  return `${d}/${m}`;
};

export const isEntryActiveOnDate = (
  entry: Pick<ScheduleEntry, "dayOfWeek" | "startDate" | "endDate" | "intervalWeeks">,
  colDateStr: string,
): boolean => {
  if (!parseUtcDate(colDateStr)) return false;
  if (entry.dayOfWeek !== getDayOfWeekFromDate(colDateStr)) return false;
  if (
    entry.startDate &&
    (!parseUtcDate(entry.startDate) || colDateStr < entry.startDate)
  ) {
    return false;
  }
  if (
    entry.endDate &&
    (!parseUtcDate(entry.endDate) || colDateStr > entry.endDate)
  ) {
    return false;
  }
  if (entry.intervalWeeks === 2 && entry.startDate) {
    return Math.floor(daysBetween(entry.startDate, colDateStr) / 7) % 2 === 0;
  }
  return true;
};

export const downloadSampleScheduleCsv = (): void => {
  const rows = [
    [
      "Mã lớp",
      "Mã môn",
      "Tên môn",
      "Thứ",
      "Tiết BĐ",
      "Tiết KT",
      "Phòng",
      "Giảng viên",
      "Ngày BĐ",
      "Ngày KT",
      "Cách tuần",
    ],
    [
      "IE224.P11.CNCL",
      "IE224",
      "Kiến trúc hướng dịch vụ",
      "Thứ 2",
      "1",
      "3",
      "B2.04",
      "TS. Nguyễn Văn A",
      "02/09/2024",
      "07/12/2024",
      "1",
    ],
    [
      "SE104.P12",
      "SE104",
      "Nhập môn Công nghệ phần mềm",
      "Thứ 4",
      "6",
      "8",
      "C1.02",
      "ThS. Trần Thị B",
      "04/09/2024",
      "04/12/2024",
      "2",
    ],
  ];
  const csv = rows.map((row) => row.join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "TKB_UITSocial_Mau.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
