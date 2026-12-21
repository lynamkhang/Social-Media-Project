import ScheduleEntry from "../models/ScheduleEntry.js";
import ScheduleNotice from "../models/ScheduleNotice.js";
import ScheduleOverride from "../models/ScheduleOverride.js";
import Notification from "../models/Notification.js";
import Post from "../models/Post.js";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import {
  getFriendIds,
  getBlockedUserIdsBidirectional,
  isBlockedBetween,
  isValidObjectIdString,
} from "../utils/friendHelper.js";
import { escapeRegex } from "../utils/pagination.js";
import { notifyUser } from "../utils/notificationHelper.js";
import {
  isValidSemester,
  isValidDateStr,
  getDayOfWeekFromDate,
  addDaysToDateStr,
  isEntryActiveOnDate,
  parseScheduleFile,
} from "../utils/scheduleParser.js";

const MAX_ENTRIES_PER_SEMESTER = 100;
const MAX_SEMESTERS_PER_USER = 20;
const MAX_FREE_SLOT_FRIENDS = 15;
const VALID_VISIBILITIES = new Set(["friends_summary", "friends_full", "private"]);
const VALID_SOURCES = new Set(["ics", "csv", "xlsx", "manual"]);
const VALID_IMPORT_MODES = new Set(["merge", "replace"]);
const VALID_OVERRIDE_TYPES = new Set(["cancel", "makeup"]);
const MAX_LECTURERS = 20;
const USER_BRIEF_FIELDS = "username fullName avatarUrl";

const isValidPeriod = (p) => Number.isInteger(p) && p >= 1 && p <= 11;

const stripLecturerTitle = (value) =>
  typeof value === "string"
    ? value
        .trim()
        .replace(
          /^(?:(?:P?GS|TS|ThS|KS|CN|GV|Dr|Prof|Thầy|Cô)(?:\.?\s*:\s*|\.\s*|\s+))+/i,
          "",
        )
        .trim()
    : "";

const normalizeName = (value) =>
  typeof value === "string"
    ? value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[đĐ]/g, "d")
        .toLowerCase()
        .trim()
        .replace(/\s+/g, " ")
    : "";

const formatDateVN = (dateStr) => {
  if (typeof dateStr !== "string") return "";
  const [y, m, d] = dateStr.split("-");
  return d && m && y ? `${d}/${m}/${y}` : dateStr;
};

const formatPeriodRange = (start, end) =>
  start && end ? (start === end ? `Tiết ${start}` : `Tiết ${start}-${end}`) : "";

const formatNoticePreview = (notice) => {
  const parts = [];
  if (notice.cancelDate) {
    const periods = formatPeriodRange(notice.cancelStartPeriod, notice.cancelEndPeriod);
    parts.push(`Nghỉ ${formatDateVN(notice.cancelDate)}${periods ? ` (${periods})` : ""}`);
  }
  if (notice.makeup?.date) {
    const periods = formatPeriodRange(notice.makeup.startPeriod, notice.makeup.endPeriod);
    const room = notice.makeup.room ? `, ${notice.makeup.room}` : "";
    parts.push(`Học bù ${formatDateVN(notice.makeup.date)} (${periods}${room})`);
  }
  return `${notice.classCode}: ${parts.join(" • ")}`.slice(0, 140);
};

const buildNoticePostCaption = (notice) => {
  const lines = [`📢 Thông báo lịch học lớp ${notice.classCode} — ${notice.courseName}`];
  if (notice.cancelDate) {
    const periods = formatPeriodRange(notice.cancelStartPeriod, notice.cancelEndPeriod);
    lines.push(`• Nghỉ học: ${formatDateVN(notice.cancelDate)}${periods ? ` (${periods})` : ""}`);
  }
  if (notice.makeup?.date) {
    const periods = formatPeriodRange(notice.makeup.startPeriod, notice.makeup.endPeriod);
    const room = notice.makeup.room ? `, phòng ${notice.makeup.room}` : "";
    lines.push(`• Học bù: ${formatDateVN(notice.makeup.date)} (${periods}${room})`);
  }
  if (notice.reason) {
    lines.push(`• Lý do: ${notice.reason}`);
  }
  return lines.join("\n");
};

const publishApprovedNotice = async (notice, lecturerUser) => {
  let post = null;
  if (notice.wantPost) {
    post = await Post.create({
      userId: lecturerUser._id,
      caption: buildNoticePostCaption(notice),
      tags: [...new Set([notice.courseCode, notice.classCode].filter(Boolean))],
      visibility: "public",
      scheduleNoticeId: notice._id,
    });
    await ScheduleNotice.updateOne(
      { _id: notice._id },
      { $set: { postId: post._id } },
    );
    notice.postId = post._id;
  }

  // Notify all non-blocked enrolled users (including scheduleVisibility === "private")
  // without exposing recipient identities or counts in the API response.
  const [enrolledIds, blockedIds] = await Promise.all([
    ScheduleEntry.distinct("userId", {
      classCode: notice.classCode,
      semester: notice.semester,
    }),
    getBlockedUserIdsBidirectional(lecturerUser._id),
  ]);

  const lecturerIdStr = lecturerUser._id.toString();
  const blockedSet = new Set(blockedIds.map(String));
  const recipientIds = [...new Set(enrolledIds.map(String))].filter(
    (id) => id !== lecturerIdStr && !blockedSet.has(id),
  );

  if (recipientIds.length > 0) {
    const preview = formatNoticePreview(notice);
    await Promise.allSettled(
      recipientIds.map((recipientId) =>
        notifyUser({
          recipientId,
          actor: lecturerUser,
          type: "schedule_change",
          postId: post?._id ?? null,
          scheduleNoticeId: notice._id,
          preview,
          status: "pending",
        }),
      ),
    );
  }

  return { notice, post };
};

const respondNoticeReviewMiss = async (noticeId, lecturerId, res) => {
  const existing = await ScheduleNotice.findById(noticeId)
    .select("lecturerId status")
    .lean();
  if (!existing) {
    return res.status(404).json({ message: "Không tìm thấy thông báo lịch học" });
  }
  if (existing.lecturerId.toString() !== lecturerId.toString()) {
    return res.status(403).json({ message: "Bạn không có quyền duyệt thông báo này" });
  }
  return res.status(409).json({ message: "Thông báo này đã được xử lý trước đó" });
};

const upsertNoticeOverride = async (filter, doc) => {
  try {
    return await ScheduleOverride.findOneAndUpdate(
      filter,
      { $setOnInsert: doc },
      { upsert: true, new: true },
    ).lean();
  } catch (err) {
    if (err?.code === 11000) {
      return ScheduleOverride.findOne(filter).lean();
    }
    throw err;
  }
};

const semesterRank = (sem) => {
  const m = /^HK([123]) (\d{4})-(\d{4})$/.exec(sem);
  return m ? Number(m[2]) * 10 + Number(m[1]) : -1;
};

export const sortSemestersDesc = (semesters) =>
  [...new Set(semesters.filter((s) => typeof s === "string"))].sort(
    (a, b) => semesterRank(b) - semesterRank(a),
  );

const compositeMergeKey = (e) =>
  `${e.classCode}|${e.dayOfWeek}|${e.startPeriod}|${e.endPeriod}`;

export const validateEntryPayload = (raw, { requireSemester = false } = {}) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "Dữ liệu môn học không hợp lệ" };
  }

  let semester;
  if (requireSemester || raw.semester !== undefined) {
    if (!isValidSemester(raw.semester)) {
      return { error: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" };
    }
    semester = raw.semester;
  }

  if (typeof raw.classCode !== "string") {
    return { error: "Mã lớp không hợp lệ" };
  }
  const classCode = raw.classCode.trim().toUpperCase();
  if (!classCode || classCode.length > 40) {
    return { error: "Mã lớp không hợp lệ (1-40 ký tự)" };
  }

  let courseCode;
  if (
    raw.courseCode === undefined ||
    raw.courseCode === null ||
    (typeof raw.courseCode === "string" && raw.courseCode.trim() === "")
  ) {
    courseCode = classCode.split(".")[0].slice(0, 20);
  } else if (typeof raw.courseCode === "string") {
    courseCode = raw.courseCode.trim().toUpperCase();
  } else {
    return { error: "Mã môn không hợp lệ" };
  }
  if (!courseCode || courseCode.length > 20) {
    return { error: "Mã môn không hợp lệ (1-20 ký tự)" };
  }

  if (typeof raw.courseName !== "string") {
    return { error: "Tên môn học không hợp lệ" };
  }
  const courseName = raw.courseName.trim();
  if (!courseName || courseName.length > 160) {
    return { error: "Tên môn học không hợp lệ (1-160 ký tự)" };
  }

  if (!Number.isInteger(raw.dayOfWeek) || raw.dayOfWeek < 2 || raw.dayOfWeek > 8) {
    return { error: "Thứ học phải từ 2 đến 8" };
  }
  if (!Number.isInteger(raw.startPeriod) || raw.startPeriod < 1 || raw.startPeriod > 11) {
    return { error: "Tiết bắt đầu phải từ 1 đến 11" };
  }
  if (!Number.isInteger(raw.endPeriod) || raw.endPeriod < 1 || raw.endPeriod > 11) {
    return { error: "Tiết kết thúc phải từ 1 đến 11" };
  }
  if (raw.startPeriod > raw.endPeriod) {
    return { error: "Tiết kết thúc phải lớn hơn hoặc bằng tiết bắt đầu" };
  }

  let room = "";
  if (raw.room !== undefined && raw.room !== null) {
    if (typeof raw.room !== "string") return { error: "Phòng học không hợp lệ" };
    room = raw.room.trim();
    if (room.length > 60) return { error: "Phòng học tối đa 60 ký tự" };
  }

  let lecturer = "";
  if (raw.lecturer !== undefined && raw.lecturer !== null) {
    if (typeof raw.lecturer !== "string") return { error: "Tên giảng viên không hợp lệ" };
    lecturer = raw.lecturer.trim();
    if (lecturer.length > 120) return { error: "Tên giảng viên tối đa 120 ký tự" };
  }

  let startDate = null;
  if (raw.startDate !== undefined && raw.startDate !== null && raw.startDate !== "") {
    if (!isValidDateStr(raw.startDate)) {
      return { error: "Ngày bắt đầu không hợp lệ (YYYY-MM-DD)" };
    }
    startDate = raw.startDate;
  }

  let endDate = null;
  if (raw.endDate !== undefined && raw.endDate !== null && raw.endDate !== "") {
    if (!isValidDateStr(raw.endDate)) {
      return { error: "Ngày kết thúc không hợp lệ (YYYY-MM-DD)" };
    }
    endDate = raw.endDate;
  }
  if (startDate && endDate && endDate < startDate) {
    return { error: "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu" };
  }

  let intervalWeeks = 1;
  if (raw.intervalWeeks !== undefined && raw.intervalWeeks !== null) {
    if (raw.intervalWeeks !== 1 && raw.intervalWeeks !== 2) {
      return { error: "Chu kỳ học chỉ hỗ trợ 1 hoặc 2 tuần" };
    }
    intervalWeeks = raw.intervalWeeks;
  }

  let externalUid = null;
  if (raw.externalUid !== undefined && raw.externalUid !== null && raw.externalUid !== "") {
    if (typeof raw.externalUid !== "string") {
      return { error: "externalUid không hợp lệ" };
    }
    const trimmedUid = raw.externalUid.trim();
    if (trimmedUid.length > 160) {
      return { error: "externalUid tối đa 160 ký tự" };
    }
    externalUid = trimmedUid || null;
  }

  const value = {
    courseCode,
    classCode,
    courseName,
    dayOfWeek: raw.dayOfWeek,
    startPeriod: raw.startPeriod,
    endPeriod: raw.endPeriod,
    room,
    lecturer,
    startDate,
    endDate,
    intervalWeeks,
    externalUid,
  };
  if (semester !== undefined) {
    value.semester = semester;
  }
  return { value };
};

export const getSchedule = async (req, res) => {
  const userId = req.user._id;
  const rawSemester = req.query?.semester;
  let requestedSemester = null;
  if (rawSemester !== undefined && rawSemester !== "") {
    if (!isValidSemester(rawSemester)) {
      return res
        .status(400)
        .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
    }
    requestedSemester = rawSemester;
  }

  const rawSemesters = await ScheduleEntry.distinct("semester", { userId });
  const semesters = sortSemestersDesc(rawSemesters);
  const activeSemester = requestedSemester ?? semesters[0] ?? null;
  const isLecturer = req.user.role === "lecturer";

  const [entries, overrides, myPendingProposals, pendingApprovals] =
    await Promise.all([
      activeSemester
        ? ScheduleEntry.find({ userId, semester: activeSemester })
            .sort({ dayOfWeek: 1, startPeriod: 1 })
            .lean()
        : Promise.resolve([]),
      activeSemester
        ? ScheduleOverride.find({ userId, semester: activeSemester })
            .sort({ date: 1, startPeriod: 1 })
            .lean()
        : Promise.resolve([]),
      activeSemester
        ? ScheduleNotice.find({
            authorId: userId,
            semester: activeSemester,
            status: "pending_approval",
          })
            .sort({ createdAt: -1 })
            .populate("lecturerId", USER_BRIEF_FIELDS)
            .lean()
        : Promise.resolve([]),
      isLecturer
        ? ScheduleNotice.find({
            lecturerId: userId,
            status: "pending_approval",
          })
            .sort({ createdAt: -1 })
            .populate("authorId", USER_BRIEF_FIELDS)
            .lean()
        : Promise.resolve([]),
    ]);

  let pendingNotices = [];
  const enrolledClassCodes = [
    ...new Set(entries.map((e) => e.classCode).filter(Boolean)),
  ];
  if (activeSemester && enrolledClassCodes.length > 0) {
    const approvedNotices = await ScheduleNotice.find({
      semester: activeSemester,
      classCode: { $in: enrolledClassCodes },
      status: "approved",
    })
      .sort({ createdAt: -1 })
      .populate("authorId", USER_BRIEF_FIELDS)
      .populate("lecturerId", USER_BRIEF_FIELDS)
      .lean();

    const appliedNoticeIds = new Set(
      overrides.map((o) => o.noticeId?.toString()).filter(Boolean),
    );
    const unappliedNotices = approvedNotices.filter(
      (n) => !appliedNoticeIds.has(n._id.toString()),
    );

    if (unappliedNotices.length > 0) {
      const declinedNotifs = await Notification.find({
        recipientId: userId,
        scheduleNoticeId: { $in: unappliedNotices.map((n) => n._id) },
        type: "schedule_change",
        status: "declined",
      })
        .select("scheduleNoticeId")
        .lean();
      const declinedIds = new Set(
        declinedNotifs
          .map((n) => n.scheduleNoticeId?.toString())
          .filter(Boolean),
      );
      pendingNotices = unappliedNotices.filter(
        (n) => !declinedIds.has(n._id.toString()),
      );
    }
  }

  return res.status(200).json({
    entries,
    overrides,
    pendingNotices,
    myPendingProposals,
    pendingApprovals,
    semesters,
    activeSemester,
    scheduleVisibility: req.user.scheduleVisibility || "friends_summary",
  });
};

export const parseScheduleUpload = async (req, res) => {
  if (!req.file?.buffer) {
    return res
      .status(400)
      .json({ message: "Vui lòng chọn file lịch học (.ics, .csv hoặc .xlsx)" });
  }
  try {
    const parsed = parseScheduleFile(req.file.buffer, req.file.originalname);
    return res.status(200).json(parsed);
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ message: err.message });
    }
    throw err;
  }
};

export const importSchedule = async (req, res) => {
  const userId = req.user._id;
  const { semester, mode = "merge", entries: rawEntries, source } = req.body ?? {};

  if (!isValidSemester(semester)) {
    return res
      .status(400)
      .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
  }
  if (typeof mode !== "string" || !VALID_IMPORT_MODES.has(mode)) {
    return res.status(400).json({ message: "Chế độ nhập phải là merge hoặc replace" });
  }
  if (
    source !== undefined &&
    source !== null &&
    (typeof source !== "string" || !VALID_SOURCES.has(source))
  ) {
    return res.status(400).json({ message: "Nguồn nhập lịch không hợp lệ" });
  }
  if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
    return res.status(400).json({ message: "Danh sách lớp học không được để trống" });
  }
  if (rawEntries.length > MAX_ENTRIES_PER_SEMESTER) {
    return res.status(400).json({
      message: `Tối đa ${MAX_ENTRIES_PER_SEMESTER} lớp học mỗi học kỳ`,
    });
  }

  const validated = [];
  const incomingUids = new Set();
  for (let i = 0; i < rawEntries.length; i++) {
    const parsed = validateEntryPayload(rawEntries[i]);
    if (parsed.error) {
      return res.status(400).json({ message: `Dòng ${i + 1}: ${parsed.error}` });
    }
    const { externalUid } = parsed.value;
    if (externalUid) {
      if (incomingUids.has(externalUid)) {
        return res
          .status(400)
          .json({ message: `Dòng ${i + 1}: trùng mã sự kiện externalUid` });
      }
      incomingUids.add(externalUid);
    }
    validated.push(parsed.value);
  }

  const existingSemesters = await ScheduleEntry.distinct("semester", { userId });
  const hasSemester = existingSemesters.includes(semester);
  if (!hasSemester && existingSemesters.length >= MAX_SEMESTERS_PER_USER) {
    return res.status(400).json({
      message: `Tối đa ${MAX_SEMESTERS_PER_USER} học kỳ cho mỗi tài khoản`,
    });
  }

  const resolvedSource = source || "manual";

  if (mode === "replace") {
    await ScheduleEntry.deleteMany({ userId, semester });
    await ScheduleEntry.insertMany(
      validated.map((item) => ({
        ...item,
        userId,
        semester,
        source: resolvedSource,
      })),
    );
  } else {
    if (hasSemester) {
      const existingEntries = await ScheduleEntry.find({ userId, semester })
        .select("externalUid classCode dayOfWeek startPeriod endPeriod")
        .lean();
      const existingUids = new Set(
        existingEntries.map((e) => e.externalUid).filter(Boolean),
      );
      const existingKeys = new Set(existingEntries.map(compositeMergeKey));

      let newInserts = 0;
      for (const item of validated) {
        if (item.externalUid) {
          if (!existingUids.has(item.externalUid)) {
            existingUids.add(item.externalUid);
            newInserts++;
          }
        } else {
          const k = compositeMergeKey(item);
          if (!existingKeys.has(k)) {
            existingKeys.add(k);
            newInserts++;
          }
        }
      }
      if (existingEntries.length + newInserts > MAX_ENTRIES_PER_SEMESTER) {
        return res.status(400).json({
          message: `Tổng số lớp học vượt quá giới hạn ${MAX_ENTRIES_PER_SEMESTER} lớp/học kỳ`,
        });
      }
    }

    const ops = validated.map((item) => {
      const { externalUid, ...fields } = item;
      const filter = externalUid
        ? { userId, semester, externalUid }
        : {
            userId,
            semester,
            classCode: item.classCode,
            dayOfWeek: item.dayOfWeek,
            startPeriod: item.startPeriod,
            endPeriod: item.endPeriod,
          };
      const $set = {
        ...fields,
        userId,
        semester,
        source: resolvedSource,
      };
      if (externalUid) {
        $set.externalUid = externalUid;
      }
      const update = externalUid
        ? { $set }
        : { $set, $setOnInsert: { externalUid: null } };
      return {
        updateOne: {
          filter,
          update,
          upsert: true,
        },
      };
    });
    await ScheduleEntry.bulkWrite(ops, { ordered: true });
  }

  const entries = await ScheduleEntry.find({ userId, semester })
    .sort({ dayOfWeek: 1, startPeriod: 1 })
    .lean();
  const semesters = sortSemestersDesc(
    hasSemester ? existingSemesters : [...existingSemesters, semester],
  );

  return res.status(200).json({
    semester,
    importedCount: validated.length,
    entries,
    semesters,
  });
};

export const createScheduleEntry = async (req, res) => {
  const userId = req.user._id;
  const parsed = validateEntryPayload(req.body, { requireSemester: true });
  if (parsed.error) {
    return res.status(400).json({ message: parsed.error });
  }

  const { semester } = parsed.value;
  const [existingSemesters, countInSemester] = await Promise.all([
    ScheduleEntry.distinct("semester", { userId }),
    ScheduleEntry.countDocuments({ userId, semester }),
  ]);

  if (
    !existingSemesters.includes(semester) &&
    existingSemesters.length >= MAX_SEMESTERS_PER_USER
  ) {
    return res.status(400).json({
      message: `Tối đa ${MAX_SEMESTERS_PER_USER} học kỳ cho mỗi tài khoản`,
    });
  }
  if (countInSemester >= MAX_ENTRIES_PER_SEMESTER) {
    return res.status(400).json({
      message: `Tối đa ${MAX_ENTRIES_PER_SEMESTER} lớp học mỗi học kỳ`,
    });
  }

  const entry = await ScheduleEntry.create({
    ...parsed.value,
    userId,
    source: "manual",
    externalUid: null,
  });

  return res.status(201).json({ entry });
};

export const updateScheduleEntry = async (req, res) => {
  const userId = req.user._id;
  const { entryId } = req.params ?? {};

  if (!isValidObjectIdString(entryId)) {
    return res.status(400).json({ message: "ID lịch học không hợp lệ" });
  }

  const parsed = validateEntryPayload(req.body, { requireSemester: false });
  if (parsed.error) {
    return res.status(400).json({ message: parsed.error });
  }

  const updateFields = { ...parsed.value };
  delete updateFields.externalUid;

  if (updateFields.semester !== undefined) {
    const [existingSemesters, otherCount] = await Promise.all([
      ScheduleEntry.distinct("semester", { userId }),
      ScheduleEntry.countDocuments({
        userId,
        semester: updateFields.semester,
        _id: { $ne: entryId },
      }),
    ]);
    if (
      !existingSemesters.includes(updateFields.semester) &&
      existingSemesters.length >= MAX_SEMESTERS_PER_USER
    ) {
      return res.status(400).json({
        message: `Tối đa ${MAX_SEMESTERS_PER_USER} học kỳ cho mỗi tài khoản`,
      });
    }
    if (otherCount >= MAX_ENTRIES_PER_SEMESTER) {
      return res.status(400).json({
        message: `Tối đa ${MAX_ENTRIES_PER_SEMESTER} lớp học mỗi học kỳ`,
      });
    }
  }

  const entry = await ScheduleEntry.findOneAndUpdate(
    { _id: entryId, userId },
    { $set: updateFields },
    { new: true, runValidators: true },
  ).lean();

  if (!entry) {
    return res.status(404).json({ message: "Không tìm thấy lịch học" });
  }

  return res.status(200).json({ entry });
};

export const deleteScheduleEntry = async (req, res) => {
  const { entryId } = req.params ?? {};
  if (!isValidObjectIdString(entryId)) {
    return res.status(400).json({ message: "ID lịch học không hợp lệ" });
  }

  const deleted = await ScheduleEntry.findOneAndDelete({
    _id: entryId,
    userId: req.user._id,
  });

  if (!deleted) {
    return res.status(404).json({ message: "Không tìm thấy lịch học" });
  }

  return res.status(200).json({ deletedId: entryId });
};

export const updateScheduleVisibility = async (req, res) => {
  const { scheduleVisibility } = req.body ?? {};
  if (
    typeof scheduleVisibility !== "string" ||
    !VALID_VISIBILITIES.has(scheduleVisibility)
  ) {
    return res.status(400).json({ message: "Quyền riêng tư lịch học không hợp lệ" });
  }

  await User.findByIdAndUpdate(req.user._id, {
    $set: { scheduleVisibility },
  });

  return res.status(200).json({ scheduleVisibility });
};

const formatClassmate = (friend, entry) => {
  const isFull = friend.scheduleVisibility === "friends_full";
  return {
    _id: friend._id,
    username: friend.username,
    fullName: friend.fullName,
    avatarUrl: friend.avatarUrl ?? null,
    classCode: entry.classCode,
    courseCode: entry.courseCode,
    dayOfWeek: entry.dayOfWeek,
    startPeriod: entry.startPeriod,
    endPeriod: entry.endPeriod,
    room: isFull ? entry.room || "" : "",
    lecturer: isFull ? entry.lecturer || "" : "",
  };
};

export const getClassmates = async (req, res) => {
  const userId = req.user._id;
  const {
    semester,
    classCode: rawClassCode,
    courseCode: rawCourseCode,
  } = req.query ?? {};

  if (!isValidSemester(semester)) {
    return res
      .status(400)
      .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
  }
  if (typeof rawClassCode !== "string") {
    return res.status(400).json({ message: "Mã lớp không hợp lệ" });
  }
  const classCode = rawClassCode.trim().toUpperCase();
  if (!classCode || classCode.length > 40) {
    return res.status(400).json({ message: "Mã lớp không hợp lệ (1-40 ký tự)" });
  }

  let courseCode;
  if (rawCourseCode !== undefined && rawCourseCode !== "") {
    if (typeof rawCourseCode !== "string") {
      return res.status(400).json({ message: "Mã môn không hợp lệ" });
    }
    courseCode = rawCourseCode.trim().toUpperCase();
  } else {
    courseCode = classCode.split(".")[0].slice(0, 20);
  }
  if (!courseCode || courseCode.length > 20) {
    return res.status(400).json({ message: "Mã môn không hợp lệ" });
  }

  const [friendIds, blockedIds] = await Promise.all([
    getFriendIds(userId),
    getBlockedUserIdsBidirectional(userId),
  ]);
  const blockedSet = new Set(blockedIds.map(String));
  const allowedFriendIds = friendIds
    .map(String)
    .filter((id) => !blockedSet.has(id));

  if (allowedFriendIds.length === 0) {
    return res.status(200).json({ exactClassFriends: [], sameCourseFriends: [] });
  }

  const visibleFriends = await User.find({
    _id: { $in: allowedFriendIds },
    scheduleVisibility: { $ne: "private" },
  })
    .select("_id username fullName avatarUrl scheduleVisibility")
    .lean();

  if (visibleFriends.length === 0) {
    return res.status(200).json({ exactClassFriends: [], sameCourseFriends: [] });
  }

  const friendMap = new Map(visibleFriends.map((u) => [u._id.toString(), u]));
  const entries = await ScheduleEntry.find({
    userId: { $in: [...friendMap.keys()] },
    semester,
    $or: [{ classCode }, { courseCode }],
  })
    .select("userId classCode courseCode dayOfWeek startPeriod endPeriod room lecturer")
    .lean();

  const exactMap = new Map();
  for (const entry of entries) {
    const uid = entry.userId.toString();
    const friend = friendMap.get(uid);
    if (friend && entry.classCode === classCode && !exactMap.has(uid)) {
      exactMap.set(uid, formatClassmate(friend, entry));
    }
  }

  const sameCourseMap = new Map();
  for (const entry of entries) {
    const uid = entry.userId.toString();
    if (exactMap.has(uid) || sameCourseMap.has(uid)) continue;
    const friend = friendMap.get(uid);
    if (friend && entry.courseCode === courseCode) {
      sameCourseMap.set(uid, formatClassmate(friend, entry));
    }
  }

  return res.status(200).json({
    exactClassFriends: [...exactMap.values()],
    sameCourseFriends: [...sameCourseMap.values()],
  });
};

export const getFreeSlots = async (req, res) => {
  const userId = req.user._id;
  const viewerIdStr = userId.toString();
  const {
    semester,
    weekStart: rawWeekStart,
    friendIds: rawFriendIds,
    conversationId: rawConversationId,
  } = req.query ?? {};

  if (!isValidSemester(semester)) {
    return res
      .status(400)
      .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
  }

  let weekStart = null;
  if (rawWeekStart !== undefined && rawWeekStart !== "") {
    if (!isValidDateStr(rawWeekStart) || getDayOfWeekFromDate(rawWeekStart) !== 2) {
      return res
        .status(400)
        .json({ message: "weekStart phải là ngày Thứ 2 hợp lệ (YYYY-MM-DD)" });
    }
    weekStart = rawWeekStart;
  }

  const hasFriendIds = rawFriendIds !== undefined && rawFriendIds !== "";
  const hasConversationId =
    rawConversationId !== undefined && rawConversationId !== "";

  if (!hasFriendIds && !hasConversationId) {
    return res
      .status(400)
      .json({ message: "Vui lòng chọn bạn bè hoặc nhóm chat" });
  }
  if (hasFriendIds && hasConversationId) {
    return res
      .status(400)
      .json({ message: "Chỉ chọn friendIds hoặc conversationId" });
  }

  let targetIds = [];
  if (hasFriendIds) {
    if (typeof rawFriendIds !== "string") {
      return res.status(400).json({ message: "Danh sách friendIds không hợp lệ" });
    }
    const splitIds = rawFriendIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (splitIds.length === 0 || splitIds.length > MAX_FREE_SLOT_FRIENDS) {
      return res.status(400).json({
        message: `Vui lòng chọn từ 1 đến ${MAX_FREE_SLOT_FRIENDS} người bạn`,
      });
    }
    for (const id of splitIds) {
      if (!isValidObjectIdString(id)) {
        return res.status(400).json({ message: "friendIds chứa ID không hợp lệ" });
      }
    }
    targetIds = [...new Set(splitIds)].filter((id) => id !== viewerIdStr);
    if (targetIds.length === 0) {
      return res.status(400).json({ message: "Vui lòng chọn ít nhất 1 người bạn" });
    }
  } else {
    if (!isValidObjectIdString(rawConversationId)) {
      return res.status(400).json({ message: "conversationId không hợp lệ" });
    }
    const conv = await Conversation.findById(rawConversationId)
      .select("type participants.userId")
      .lean();
    if (!conv) {
      return res.status(404).json({ message: "Không tìm thấy cuộc trò chuyện" });
    }
    const memberIds = (conv.participants || []).map((p) => p.userId.toString());
    if (!memberIds.includes(viewerIdStr)) {
      return res.status(403).json({ message: "Bạn không thuộc cuộc trò chuyện này" });
    }
    if (conv.type !== "group") {
      return res
        .status(400)
        .json({ message: "Chỉ hỗ trợ tìm giờ rảnh cho nhóm chat" });
    }
    targetIds = [...new Set(memberIds.filter((id) => id !== viewerIdStr))];
  }

  const [friendIds, blockedIds] = await Promise.all([
    getFriendIds(userId),
    getBlockedUserIdsBidirectional(userId),
  ]);
  const friendSet = new Set(friendIds.map(String));
  const blockedSet = new Set(blockedIds.map(String));
  const allowedTargetIds = targetIds.filter(
    (id) => friendSet.has(id) && !blockedSet.has(id),
  );

  const visibleFriends =
    allowedTargetIds.length > 0
      ? await User.find({
          _id: { $in: allowedTargetIds },
          scheduleVisibility: { $ne: "private" },
        })
          .select("_id fullName avatarUrl")
          .lean()
      : [];

  const skippedPrivateOrNonFriendCount = targetIds.length - visibleFriends.length;
  const queryUserIds = [viewerIdStr, ...visibleFriends.map((u) => u._id.toString())];

  const [entries, overrides] = await Promise.all([
    ScheduleEntry.find({ userId: { $in: queryUserIds }, semester })
      .select("userId classCode dayOfWeek startPeriod endPeriod startDate endDate intervalWeeks")
      .lean(),
    weekStart
      ? ScheduleOverride.find({
          userId: { $in: queryUserIds },
          semester,
          date: { $gte: weekStart, $lte: addDaysToDateStr(weekStart, 6) },
        })
          .select("userId classCode type date startPeriod endPeriod")
          .lean()
      : Promise.resolve([]),
  ]);

  const entriesByUser = new Map();
  for (const entry of entries) {
    const uid = entry.userId.toString();
    if (!entriesByUser.has(uid)) entriesByUser.set(uid, []);
    entriesByUser.get(uid).push(entry);
  }

  const participants = [
    {
      _id: req.user._id,
      fullName: req.user.fullName ?? "",
      avatarUrl: req.user.avatarUrl ?? null,
    },
  ];
  const skippedNoScheduleUsers = [];

  for (const friend of visibleFriends) {
    const fid = friend._id.toString();
    const summary = {
      _id: friend._id,
      fullName: friend.fullName ?? "",
      avatarUrl: friend.avatarUrl ?? null,
    };
    if ((entriesByUser.get(fid)?.length ?? 0) === 0) {
      skippedNoScheduleUsers.push(summary);
    } else {
      participants.push(summary);
    }
  }

  const participantIds = participants.map((p) => p._id.toString());
  const busySets = {};
  for (let d = 2; d <= 8; d++) {
    busySets[d] = {};
    for (let p = 1; p <= 11; p++) {
      busySets[d][p] = new Set();
    }
  }

  if (!weekStart) {
    for (const pid of participantIds) {
      for (const entry of entriesByUser.get(pid) || []) {
        const daySlots = busySets[entry.dayOfWeek];
        if (!daySlots) continue;
        const start = Math.max(1, entry.startPeriod);
        const end = Math.min(11, entry.endPeriod);
        for (let p = start; p <= end; p++) {
          daySlots[p].add(pid);
        }
      }
    }
  } else {
    const overridesByUserDate = new Map();
    for (const ov of overrides) {
      const key = `${ov.userId.toString()}|${ov.date}`;
      if (!overridesByUserDate.has(key)) overridesByUserDate.set(key, []);
      overridesByUserDate.get(key).push(ov);
    }

    for (let d = 2; d <= 8; d++) {
      const colDate = addDaysToDateStr(weekStart, d - 2);
      for (const pid of participantIds) {
        const dayOverrides = overridesByUserDate.get(`${pid}|${colDate}`) || [];
        const cancelOverrides = dayOverrides.filter((o) => o.type === "cancel");
        const makeupOverrides = dayOverrides.filter((o) => o.type === "makeup");

        for (const entry of entriesByUser.get(pid) || []) {
          if (!isEntryActiveOnDate(entry, colDate)) continue;
          const entryClass = (entry.classCode || "").toUpperCase();
          const start = Math.max(1, entry.startPeriod);
          const end = Math.min(11, entry.endPeriod);
          for (let p = start; p <= end; p++) {
            const isCancelled = cancelOverrides.some(
              (ov) =>
                (ov.classCode || "").toUpperCase() === entryClass &&
                p >= ov.startPeriod &&
                p <= ov.endPeriod,
            );
            if (!isCancelled) {
              busySets[d][p].add(pid);
            }
          }
        }

        for (const ov of makeupOverrides) {
          const start = Math.max(1, ov.startPeriod);
          const end = Math.min(11, ov.endPeriod);
          for (let p = start; p <= end; p++) {
            busySets[d][p].add(pid);
          }
        }
      }
    }
  }

  const totalCount = participants.length;
  const grid = {};
  for (let d = 2; d <= 8; d++) {
    grid[d] = {};
    for (let p = 1; p <= 11; p++) {
      const busyUserIds = participantIds.filter((id) => busySets[d][p].has(id));
      const freeCount = totalCount - busyUserIds.length;
      grid[d][p] = {
        freeCount,
        totalCount,
        allFree: busyUserIds.length === 0,
        busyUserIds,
      };
    }
  }

  return res.status(200).json({
    semester,
    weekStart,
    participants,
    skippedPrivateOrNonFriendCount,
    skippedNoScheduleUsers,
    grid,
  });
};

export const searchLecturers = async (req, res) => {
  const userId = req.user._id;
  const { q: rawQ, classCode: rawClassCode, semester: rawSemester } =
    req.query ?? {};

  let trimmedQ = "";
  if (rawQ !== undefined && rawQ !== "") {
    if (typeof rawQ !== "string" || rawQ.trim().length > 100) {
      return res
        .status(400)
        .json({ message: "Từ khóa tìm kiếm tối đa 100 ký tự" });
    }
    trimmedQ = rawQ.trim();
  }

  let classCode = null;
  if (rawClassCode !== undefined && rawClassCode !== "") {
    if (typeof rawClassCode !== "string") {
      return res.status(400).json({ message: "Mã lớp không hợp lệ" });
    }
    const normalized = rawClassCode.trim().toUpperCase();
    if (normalized.length > 40) {
      return res.status(400).json({ message: "Mã lớp tối đa 40 ký tự" });
    }
    classCode = normalized || null;
  }

  let semester = null;
  if (rawSemester !== undefined && rawSemester !== "") {
    if (!isValidSemester(rawSemester)) {
      return res
        .status(400)
        .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
    }
    semester = rawSemester;
  }

  const semFilter = semester ? { semester } : {};
  const [blockedIds, viewerEntries, classEntryUserIds] = await Promise.all([
    getBlockedUserIdsBidirectional(userId),
    classCode
      ? ScheduleEntry.find({ userId, classCode, ...semFilter })
          .select("lecturer")
          .lean()
      : Promise.resolve([]),
    classCode
      ? ScheduleEntry.distinct("userId", { classCode, ...semFilter })
      : Promise.resolve([]),
  ]);

  const blockedSet = new Set(blockedIds.map(String));
  const qOr = trimmedQ
    ? [
        { fullName: new RegExp(escapeRegex(trimmedQ), "i") },
        { username: new RegExp(escapeRegex(trimmedQ), "i") },
      ]
    : null;

  const buildBaseFilter = (extraExcludeIds = []) => {
    const excludeIds = [...new Set([...blockedIds, ...extraExcludeIds])];
    const filter = { role: "lecturer" };
    if (excludeIds.length > 0) {
      filter._id = { $nin: excludeIds };
    }
    if (qOr) {
      filter.$or = qOr;
    }
    return filter;
  };

  if (!classCode) {
    const users = await User.find(buildBaseFilter())
      .select(`_id ${USER_BRIEF_FIELDS}`)
      .limit(MAX_LECTURERS)
      .lean();
    return res.status(200).json({
      lecturers: users.map((u) => ({
        _id: u._id,
        username: u.username,
        fullName: u.fullName,
        avatarUrl: u.avatarUrl ?? null,
        matchesClass: false,
      })),
    });
  }

  const teachingIds = [...new Set(classEntryUserIds.map(String))].filter(
    (id) => !blockedSet.has(id),
  );
  const teachingSet = new Set(teachingIds);

  const strippedNames = [
    ...new Set(
      viewerEntries
        .map((e) => stripLecturerTitle(e.lecturer))
        .filter((name) => name.length >= 2),
    ),
  ];
  const viewerLecturerNames = viewerEntries
    .map((e) => normalizeName(e.lecturer))
    .filter((name) => name.length >= 2);

  const matchOr = [];
  if (teachingIds.length > 0) {
    matchOr.push({ _id: { $in: teachingIds } });
  }
  for (const name of strippedNames) {
    matchOr.push({ fullName: new RegExp(escapeRegex(name), "i") });
  }

  let matchedUsers = [];
  if (matchOr.length > 0) {
    matchedUsers = await User.find({
      $and: [buildBaseFilter(), { $or: matchOr }],
    })
      .select(`_id ${USER_BRIEF_FIELDS}`)
      .limit(MAX_LECTURERS)
      .lean();
  }

  const remaining = MAX_LECTURERS - matchedUsers.length;
  const otherUsers =
    remaining > 0
      ? await User.find(
          buildBaseFilter(matchedUsers.map((u) => u._id.toString())),
        )
          .select(`_id ${USER_BRIEF_FIELDS}`)
          .limit(remaining)
          .lean()
      : [];

  const isNameMatched = (fullName) => {
    const normFull = normalizeName(fullName);
    return (
      normFull.length >= 2 &&
      viewerLecturerNames.some(
        (entryName) =>
          entryName.includes(normFull) || normFull.includes(entryName),
      )
    );
  };

  const formatLecturer = (u, forceMatched = false) => ({
    _id: u._id,
    username: u.username,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl ?? null,
    matchesClass:
      forceMatched ||
      teachingSet.has(u._id.toString()) ||
      isNameMatched(u.fullName),
  });

  const lecturers = [
    ...matchedUsers.map((u) => formatLecturer(u, true)),
    ...otherUsers.map((u) => formatLecturer(u, false)),
  ].sort((a, b) => Number(b.matchesClass) - Number(a.matchesClass));

  return res.status(200).json({ lecturers });
};

export const createScheduleNotice = async (req, res) => {
  const userId = req.user._id;
  const isLecturer = req.user.role === "lecturer";
  const {
    semester,
    classCode: rawClassCode,
    courseCode: rawCourseCode,
    courseName: rawCourseName,
    lecturerId,
    cancelDate: rawCancelDate,
    cancelStartPeriod: rawCancelStart,
    cancelEndPeriod: rawCancelEnd,
    makeup: rawMakeup,
    reason: rawReason,
    wantPost = false,
  } = req.body ?? {};

  if (!isValidSemester(semester)) {
    return res
      .status(400)
      .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
  }
  if (typeof rawClassCode !== "string") {
    return res.status(400).json({ message: "Mã lớp không hợp lệ" });
  }
  const classCode = rawClassCode.trim().toUpperCase();
  if (!classCode || classCode.length > 40) {
    return res.status(400).json({ message: "Mã lớp không hợp lệ (1-40 ký tự)" });
  }

  let courseCode = null;
  if (rawCourseCode !== undefined && rawCourseCode !== null && rawCourseCode !== "") {
    if (typeof rawCourseCode !== "string") {
      return res.status(400).json({ message: "Mã môn không hợp lệ" });
    }
    const normalized = rawCourseCode.trim().toUpperCase();
    if (normalized.length > 20) {
      return res.status(400).json({ message: "Mã môn tối đa 20 ký tự" });
    }
    courseCode = normalized || null;
  }

  let courseName = null;
  if (rawCourseName !== undefined && rawCourseName !== null && rawCourseName !== "") {
    if (typeof rawCourseName !== "string") {
      return res.status(400).json({ message: "Tên môn học không hợp lệ" });
    }
    const trimmed = rawCourseName.trim();
    if (trimmed.length > 160) {
      return res.status(400).json({ message: "Tên môn học tối đa 160 ký tự" });
    }
    courseName = trimmed || null;
  }

  let cancelDate = null;
  if (rawCancelDate !== undefined && rawCancelDate !== null && rawCancelDate !== "") {
    if (!isValidDateStr(rawCancelDate)) {
      return res.status(400).json({ message: "Ngày nghỉ không hợp lệ (YYYY-MM-DD)" });
    }
    cancelDate = rawCancelDate;
  }

  let cancelStartPeriod = null;
  let cancelEndPeriod = null;
  const hasCancelStart = rawCancelStart !== undefined && rawCancelStart !== null;
  const hasCancelEnd = rawCancelEnd !== undefined && rawCancelEnd !== null;
  if (hasCancelStart || hasCancelEnd) {
    if (!cancelDate) {
      return res.status(400).json({ message: "Vui lòng nhập ngày nghỉ khi chọn tiết nghỉ" });
    }
    if (
      !hasCancelStart ||
      !hasCancelEnd ||
      !isValidPeriod(rawCancelStart) ||
      !isValidPeriod(rawCancelEnd) ||
      rawCancelStart > rawCancelEnd
    ) {
      return res.status(400).json({ message: "Tiết nghỉ không hợp lệ (1-11)" });
    }
    cancelStartPeriod = rawCancelStart;
    cancelEndPeriod = rawCancelEnd;
  }

  let makeup = null;
  if (rawMakeup !== undefined && rawMakeup !== null) {
    if (typeof rawMakeup !== "object" || Array.isArray(rawMakeup)) {
      return res.status(400).json({ message: "Thông tin học bù không hợp lệ" });
    }
    if (!isValidDateStr(rawMakeup.date)) {
      return res.status(400).json({ message: "Ngày học bù không hợp lệ (YYYY-MM-DD)" });
    }
    if (
      !isValidPeriod(rawMakeup.startPeriod) ||
      !isValidPeriod(rawMakeup.endPeriod) ||
      rawMakeup.startPeriod > rawMakeup.endPeriod
    ) {
      return res.status(400).json({ message: "Tiết học bù không hợp lệ (1-11)" });
    }
    let makeupRoom = "";
    if (rawMakeup.room !== undefined && rawMakeup.room !== null) {
      if (typeof rawMakeup.room !== "string") {
        return res.status(400).json({ message: "Phòng học bù không hợp lệ" });
      }
      makeupRoom = rawMakeup.room.trim();
      if (makeupRoom.length > 60) {
        return res.status(400).json({ message: "Phòng học bù tối đa 60 ký tự" });
      }
    }
    makeup = {
      date: rawMakeup.date,
      dayOfWeek: getDayOfWeekFromDate(rawMakeup.date),
      startPeriod: rawMakeup.startPeriod,
      endPeriod: rawMakeup.endPeriod,
      room: makeupRoom,
    };
  }

  if (!cancelDate && !makeup) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập ngày nghỉ hoặc lịch học bù" });
  }

  let reason = "";
  if (rawReason !== undefined && rawReason !== null) {
    if (typeof rawReason !== "string") {
      return res.status(400).json({ message: "Lý do không hợp lệ" });
    }
    reason = rawReason.trim();
    if (reason.length > 300) {
      return res.status(400).json({ message: "Lý do tối đa 300 ký tự" });
    }
  }

  if (typeof wantPost !== "boolean") {
    return res.status(400).json({ message: "Trạng thái wantPost phải là boolean" });
  }

  if (isLecturer) {
    let existingEntry = null;
    if (!courseCode || !courseName || (cancelDate && cancelStartPeriod === null)) {
      existingEntry = await ScheduleEntry.findOne({ classCode, semester })
        .select("courseCode courseName dayOfWeek startPeriod endPeriod")
        .lean();
    }

    const resolvedCourseCode =
      courseCode || existingEntry?.courseCode || classCode.split(".")[0].slice(0, 20);
    const resolvedCourseName =
      courseName || existingEntry?.courseName || classCode;
    if (
      cancelDate &&
      cancelStartPeriod === null &&
      existingEntry?.dayOfWeek === getDayOfWeekFromDate(cancelDate)
    ) {
      cancelStartPeriod = existingEntry.startPeriod ?? null;
      cancelEndPeriod = existingEntry.endPeriod ?? null;
    }

    const notice = await ScheduleNotice.create({
      authorId: userId,
      lecturerId: userId,
      status: "approved",
      reviewedAt: new Date(),
      semester,
      classCode,
      courseCode: resolvedCourseCode,
      courseName: resolvedCourseName,
      cancelDate,
      cancelStartPeriod,
      cancelEndPeriod,
      makeup,
      reason,
      wantPost,
    });

    const published = await publishApprovedNotice(notice, req.user);
    return res.status(201).json(published);
  }

  // Student / class captain path: MUST route through lecturer approval
  if (!isValidObjectIdString(lecturerId)) {
    return res
      .status(400)
      .json({ message: "Vui lòng chọn giảng viên duyệt thông báo" });
  }

  const [studentEntries, lecturerUser, blocked] = await Promise.all([
    ScheduleEntry.find({ userId, classCode, semester })
      .select("courseCode courseName dayOfWeek startPeriod endPeriod")
      .lean(),
    User.findById(lecturerId).select("_id role").lean(),
    isBlockedBetween(userId, lecturerId),
  ]);

  if (studentEntries.length === 0) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc lớp học này trong học kỳ đã chọn" });
  }
  if (!lecturerUser) {
    return res.status(404).json({ message: "Không tìm thấy tài khoản giảng viên" });
  }
  if (lecturerUser.role !== "lecturer") {
    return res
      .status(400)
      .json({ message: "Người được chọn không phải là tài khoản giảng viên" });
  }
  if (blocked) {
    return res
      .status(403)
      .json({ message: "Không thể gửi đề xuất cho giảng viên này" });
  }

  const cancelDow = cancelDate ? getDayOfWeekFromDate(cancelDate) : null;
  const matchedByDow = cancelDow
    ? studentEntries.find((e) => e.dayOfWeek === cancelDow)
    : null;
  const courseEntry = matchedByDow || studentEntries[0];

  const resolvedCourseCode =
    courseCode || courseEntry.courseCode || classCode.split(".")[0].slice(0, 20);
  const resolvedCourseName =
    courseName || courseEntry.courseName || classCode;
  if (cancelDate && cancelStartPeriod === null && matchedByDow) {
    cancelStartPeriod = matchedByDow.startPeriod ?? null;
    cancelEndPeriod = matchedByDow.endPeriod ?? null;
  }

  const notice = await ScheduleNotice.create({
    authorId: userId,
    lecturerId: lecturerUser._id,
    status: "pending_approval",
    reviewedAt: null,
    semester,
    classCode,
    courseCode: resolvedCourseCode,
    courseName: resolvedCourseName,
    cancelDate,
    cancelStartPeriod,
    cancelEndPeriod,
    makeup,
    reason,
    wantPost,
  });

  await notifyUser({
    recipientId: lecturerUser._id,
    actor: req.user,
    type: "schedule_approval_request",
    scheduleNoticeId: notice._id,
    preview: formatNoticePreview(notice),
    status: "pending",
  }).catch(() => {});

  return res.status(201).json({ notice, post: null });
};

export const approveScheduleNotice = async (req, res) => {
  const { noticeId } = req.params ?? {};
  if (!isValidObjectIdString(noticeId)) {
    return res.status(400).json({ message: "ID thông báo không hợp lệ" });
  }
  if (req.user.role !== "lecturer") {
    return res
      .status(403)
      .json({ message: "Chỉ giảng viên mới có quyền duyệt thông báo lịch học" });
  }

  const notice = await ScheduleNotice.findOneAndUpdate(
    { _id: noticeId, lecturerId: req.user._id, status: "pending_approval" },
    { $set: { status: "approved", reviewedAt: new Date() } },
    { new: true },
  );

  if (!notice) {
    return respondNoticeReviewMiss(noticeId, req.user._id, res);
  }

  await Notification.updateMany(
    {
      recipientId: req.user._id,
      scheduleNoticeId: notice._id,
      type: "schedule_approval_request",
      status: "pending",
    },
    { $set: { status: "accepted", read: true } },
  );

  const published = await publishApprovedNotice(notice, req.user);
  return res.status(200).json(published);
};

export const rejectScheduleNotice = async (req, res) => {
  const { noticeId } = req.params ?? {};
  const { reviewNote: rawNote } = req.body ?? {};

  if (!isValidObjectIdString(noticeId)) {
    return res.status(400).json({ message: "ID thông báo không hợp lệ" });
  }
  if (req.user.role !== "lecturer") {
    return res
      .status(403)
      .json({ message: "Chỉ giảng viên mới có quyền từ chối thông báo lịch học" });
  }

  let reviewNote = "";
  if (rawNote !== undefined && rawNote !== null) {
    if (typeof rawNote !== "string") {
      return res.status(400).json({ message: "Ghi chú từ chối không hợp lệ" });
    }
    reviewNote = rawNote.trim();
    if (reviewNote.length > 200) {
      return res.status(400).json({ message: "Ghi chú từ chối tối đa 200 ký tự" });
    }
  }

  const notice = await ScheduleNotice.findOneAndUpdate(
    { _id: noticeId, lecturerId: req.user._id, status: "pending_approval" },
    { $set: { status: "rejected", reviewedAt: new Date(), reviewNote } },
    { new: true },
  );

  if (!notice) {
    return respondNoticeReviewMiss(noticeId, req.user._id, res);
  }

  await Notification.updateMany(
    {
      recipientId: req.user._id,
      scheduleNoticeId: notice._id,
      type: "schedule_approval_request",
      status: "pending",
    },
    { $set: { status: "declined", read: true } },
  );

  const preview =
    `${notice.classCode}: Giảng viên đã từ chối đề xuất${reviewNote ? ` (${reviewNote})` : ""}`.slice(
      0,
      140,
    );
  await notifyUser({
    recipientId: notice.authorId,
    actor: req.user,
    type: "schedule_notice_reviewed",
    scheduleNoticeId: notice._id,
    preview,
  }).catch((err) => {
    console.error("Failed to notify schedule notice rejection:", err);
  });

  return res.status(200).json({ notice });
};

export const applyScheduleNotice = async (req, res) => {
  const userId = req.user._id;
  const { noticeId } = req.params ?? {};

  if (!isValidObjectIdString(noticeId)) {
    return res.status(400).json({ message: "ID thông báo không hợp lệ" });
  }

  const notice = await ScheduleNotice.findById(noticeId).lean();
  if (!notice) {
    return res.status(404).json({ message: "Không tìm thấy thông báo lịch học" });
  }
  if (notice.status !== "approved") {
    return res.status(403).json({ message: "Thông báo chưa được giảng viên duyệt" });
  }

  const viewerEntries = await ScheduleEntry.find({
    userId,
    classCode: notice.classCode,
    semester: notice.semester,
  })
    .select("dayOfWeek startPeriod endPeriod")
    .lean();

  if (viewerEntries.length === 0) {
    return res
      .status(403)
      .json({ message: "Bạn không thuộc lớp học này trong học kỳ đã chọn" });
  }

  const ops = [];
  if (notice.cancelDate) {
    const cancelDow = getDayOfWeekFromDate(notice.cancelDate);
    let startPeriod = notice.cancelStartPeriod;
    let endPeriod = notice.cancelEndPeriod;
    if (!startPeriod || !endPeriod) {
      const matched = viewerEntries.find((e) => e.dayOfWeek === cancelDow);
      startPeriod = matched?.startPeriod ?? 1;
      endPeriod = matched?.endPeriod ?? 11;
    }
    ops.push(
      upsertNoticeOverride(
        { userId, noticeId: notice._id, type: "cancel" },
        {
          userId,
          semester: notice.semester,
          classCode: notice.classCode,
          courseCode: notice.courseCode,
          courseName: notice.courseName,
          noticeId: notice._id,
          type: "cancel",
          date: notice.cancelDate,
          dayOfWeek: cancelDow,
          startPeriod,
          endPeriod,
          room: "",
          reason: notice.reason || "",
        },
      ),
    );
  }

  if (notice.makeup?.date) {
    ops.push(
      upsertNoticeOverride(
        { userId, noticeId: notice._id, type: "makeup" },
        {
          userId,
          semester: notice.semester,
          classCode: notice.classCode,
          courseCode: notice.courseCode,
          courseName: notice.courseName,
          noticeId: notice._id,
          type: "makeup",
          date: notice.makeup.date,
          dayOfWeek:
            notice.makeup.dayOfWeek || getDayOfWeekFromDate(notice.makeup.date),
          startPeriod: notice.makeup.startPeriod,
          endPeriod: notice.makeup.endPeriod,
          room: notice.makeup.room || "",
          reason: notice.reason || "",
        },
      ),
    );
  }

  const overrides = await Promise.all(ops);

  await Notification.updateMany(
    {
      recipientId: userId,
      scheduleNoticeId: notice._id,
      type: "schedule_change",
      status: "pending",
    },
    { $set: { status: "accepted", read: true } },
  );

  return res.status(200).json({ overrides });
};

export const dismissScheduleNotice = async (req, res) => {
  const { noticeId } = req.params ?? {};
  if (!isValidObjectIdString(noticeId)) {
    return res.status(400).json({ message: "ID thông báo không hợp lệ" });
  }

  await Notification.updateMany(
    {
      recipientId: req.user._id,
      scheduleNoticeId: noticeId,
      type: "schedule_change",
      status: "pending",
    },
    { $set: { status: "declined", read: true } },
  );

  return res.status(200).json({ dismissed: true });
};

export const createPersonalOverride = async (req, res) => {
  const {
    semester,
    classCode: rawClassCode,
    courseCode: rawCourseCode,
    courseName: rawCourseName,
    type,
    date,
    startPeriod,
    endPeriod,
    room: rawRoom,
    reason: rawReason,
  } = req.body ?? {};

  if (!isValidSemester(semester)) {
    return res
      .status(400)
      .json({ message: "Học kỳ không hợp lệ (ví dụ: HK1 2024-2025)" });
  }
  if (typeof rawClassCode !== "string") {
    return res.status(400).json({ message: "Mã lớp không hợp lệ" });
  }
  const classCode = rawClassCode.trim().toUpperCase();
  if (!classCode || classCode.length > 40) {
    return res.status(400).json({ message: "Mã lớp không hợp lệ (1-40 ký tự)" });
  }

  let courseCode;
  if (rawCourseCode === undefined || rawCourseCode === null || rawCourseCode === "") {
    courseCode = classCode.split(".")[0].slice(0, 20);
  } else if (typeof rawCourseCode === "string") {
    courseCode = rawCourseCode.trim().toUpperCase();
  } else {
    return res.status(400).json({ message: "Mã môn không hợp lệ" });
  }
  if (!courseCode || courseCode.length > 20) {
    return res.status(400).json({ message: "Mã môn không hợp lệ (1-20 ký tự)" });
  }

  let courseName = classCode;
  if (rawCourseName !== undefined && rawCourseName !== null && rawCourseName !== "") {
    if (typeof rawCourseName !== "string") {
      return res.status(400).json({ message: "Tên môn học không hợp lệ" });
    }
    const trimmed = rawCourseName.trim();
    if (trimmed.length > 160) {
      return res.status(400).json({ message: "Tên môn học tối đa 160 ký tự" });
    }
    if (trimmed) courseName = trimmed;
  }

  if (typeof type !== "string" || !VALID_OVERRIDE_TYPES.has(type)) {
    return res.status(400).json({ message: "Loại thay đổi phải là cancel hoặc makeup" });
  }
  if (!isValidDateStr(date)) {
    return res.status(400).json({ message: "Ngày không hợp lệ (YYYY-MM-DD)" });
  }
  if (!isValidPeriod(startPeriod) || !isValidPeriod(endPeriod) || startPeriod > endPeriod) {
    return res.status(400).json({ message: "Tiết học không hợp lệ (1-11)" });
  }

  let room = "";
  if (rawRoom !== undefined && rawRoom !== null) {
    if (typeof rawRoom !== "string") {
      return res.status(400).json({ message: "Phòng học không hợp lệ" });
    }
    room = rawRoom.trim();
    if (room.length > 60) {
      return res.status(400).json({ message: "Phòng học tối đa 60 ký tự" });
    }
  }

  let reason = "";
  if (rawReason !== undefined && rawReason !== null) {
    if (typeof rawReason !== "string") {
      return res.status(400).json({ message: "Lý do không hợp lệ" });
    }
    reason = rawReason.trim();
    if (reason.length > 300) {
      return res.status(400).json({ message: "Lý do tối đa 300 ký tự" });
    }
  }

  const override = await ScheduleOverride.create({
    userId: req.user._id,
    semester,
    classCode,
    courseCode,
    courseName,
    noticeId: null,
    type,
    date,
    dayOfWeek: getDayOfWeekFromDate(date),
    startPeriod,
    endPeriod,
    room,
    reason,
  });

  return res.status(201).json({ override });
};

export const deleteScheduleOverride = async (req, res) => {
  const { overrideId } = req.params ?? {};
  if (!isValidObjectIdString(overrideId)) {
    return res.status(400).json({ message: "ID thay đổi lịch học không hợp lệ" });
  }

  const deleted = await ScheduleOverride.findOneAndDelete({
    _id: overrideId,
    userId: req.user._id,
  });

  if (!deleted) {
    return res.status(404).json({ message: "Không tìm thấy thay đổi lịch học" });
  }

  return res.status(200).json({ deletedId: overrideId });
};
