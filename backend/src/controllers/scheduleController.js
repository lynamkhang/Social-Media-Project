import ScheduleEntry from "../models/ScheduleEntry.js";
import ScheduleOverride from "../models/ScheduleOverride.js";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import {
  getFriendIds,
  getBlockedUserIdsBidirectional,
  isValidObjectIdString,
} from "../utils/friendHelper.js";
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

  const [entries, overrides] = activeSemester
    ? await Promise.all([
        ScheduleEntry.find({ userId, semester: activeSemester })
          .sort({ dayOfWeek: 1, startPeriod: 1 })
          .lean(),
        ScheduleOverride.find({ userId, semester: activeSemester })
          .sort({ date: 1, startPeriod: 1 })
          .lean(),
      ])
    : [[], []];

  return res.status(200).json({
    entries,
    overrides,
    pendingNotices: [],
    myPendingProposals: [],
    pendingApprovals: [],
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
