import mongoose from "mongoose";
import Friend from "../models/Friend.js";
import User from "../models/User.js";
import FriendRequest from "../models/FriendRequest.js";
import ScheduleEntry from "../models/ScheduleEntry.js";
import { sortSemestersDesc } from "./scheduleController.js";
import {
  getBlockedUserIdsBidirectional,
  isBlockedBetween,
  isValidObjectIdString,
  toPair,
} from "../utils/friendHelper.js";
import { io, refreshUserPresence } from "../socket/index.js";
import { notifyUser } from "../utils/notificationHelper.js";

const MAX_REQUEST_MESSAGE_LENGTH = 300;

export const sendFriendRequest = async (req, res) => {
  const { to, message } = req.body ?? {};
  const from = req.user._id;

  if (!isValidObjectIdString(to)) {
    return res.status(400).json({ message: "ID người nhận không hợp lệ" });
  }

  if (message !== undefined && message !== null && typeof message !== "string") {
    return res.status(400).json({ message: "Lời nhắn không hợp lệ" });
  }

  const trimmedMessage =
    typeof message === "string" ? message.trim() : undefined;
  if (trimmedMessage && trimmedMessage.length > MAX_REQUEST_MESSAGE_LENGTH) {
    return res.status(400).json({
      message: `Lời nhắn tối đa ${MAX_REQUEST_MESSAGE_LENGTH} ký tự`,
    });
  }

  if (from.toString() === to) {
    return res
      .status(400)
      .json({ message: "Không thể gửi lời mời kết bạn cho chính mình" });
  }

  const userExists = await User.exists({ _id: to });
  if (!userExists) {
    return res.status(404).json({ message: "Người dùng không tồn tại" });
  }

  if (await isBlockedBetween(from, to)) {
    return res
      .status(403)
      .json({ message: "Không thể gửi lời mời kết bạn cho người dùng này" });
  }

  const [userA, userB] = toPair(from, to);

  const [alreadyFriend, existingRequest] = await Promise.all([
    Friend.exists({ userA, userB }),
    FriendRequest.exists({ pairKey: `${userA}_${userB}` }),
  ]);

  if (alreadyFriend) {
    return res.status(400).json({ message: "Hai người đã là bạn bè" });
  }

  if (existingRequest) {
    return res
      .status(400)
      .json({ message: "Đã có lời mời kết bạn đang chờ" });
  }

  let request;
  try {
    request = await FriendRequest.create({
      from,
      to,
      message: trimmedMessage,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res
        .status(409)
        .json({ message: "Đã có lời mời kết bạn đang chờ" });
    }
    throw error;
  }

  await request.populate("to", "_id username fullName avatarUrl");

  io.to(to).emit("friend-request-received", {
    request: {
      _id: request._id,
      from: {
        _id: req.user._id,
        username: req.user.username,
        fullName: req.user.fullName,
        avatarUrl: req.user.avatarUrl ?? null,
      },
      message: request.message,
      createdAt: request.createdAt,
    },
  });

  return res
    .status(200)
    .json({ message: "Gửi lời mời kết bạn thành công", request });
};

export const acceptFriendRequest = async (req, res) => {
  const { requestId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(requestId)) {
    return res.status(400).json({ message: "ID lời mời không hợp lệ" });
  }

  // Atomic claim prevents duplicate Friend creation / 500 on concurrent clicks
  const request = await FriendRequest.findOneAndDelete({
    _id: requestId,
    to: userId,
  }).lean();

  if (!request) {
    const exists = await FriendRequest.exists({ _id: requestId });
    return res.status(exists ? 403 : 404).json({
      message: exists
        ? "Bạn không có quyền chấp nhận lời mời này"
        : "Không tìm thấy lời mời kết bạn",
    });
  }

  const [userA, userB] = toPair(request.from, request.to);
  await Friend.updateOne(
    { userA, userB },
    { $setOnInsert: { userA, userB } },
    { upsert: true },
  );

  const from = await User.findById(request.from)
    .select("_id fullName avatarUrl")
    .lean();

  const pairIds = [userId.toString(), request.from.toString()];
  io.to(pairIds).emit("friends-updated");
  refreshUserPresence(pairIds);
  notifyUser({
    recipientId: request.from,
    actor: req.user,
    type: "friend_accepted",
  }).catch(() => {});

  return res.status(200).json({
    message: "Chấp nhận lời mời kết bạn thành công",
    newFriend: {
      _id: from?._id,
      fullName: from?.fullName,
      avatarUrl: from?.avatarUrl,
    },
  });
};

export const declineFriendRequest = async (req, res) => {
  const { requestId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(requestId)) {
    return res.status(400).json({ message: "ID lời mời không hợp lệ" });
  }

  const request = await FriendRequest.findOneAndDelete({
    _id: requestId,
    to: userId,
  }).lean();

  if (!request) {
    const exists = await FriendRequest.exists({ _id: requestId });
    return res.status(exists ? 403 : 404).json({
      message: exists
        ? "Bạn không có quyền từ chối lời mời này"
        : "Không tìm thấy lời mời kết bạn",
    });
  }

  io.to(request.from.toString()).emit("friend-request-declined", {
    requestId: request._id.toString(),
  });

  return res.sendStatus(204);
};

export const cancelFriendRequest = async (req, res) => {
  const { requestId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(requestId)) {
    return res.status(400).json({ message: "ID lời mời không hợp lệ" });
  }

  const request = await FriendRequest.findOneAndDelete({
    _id: requestId,
    from: userId,
  }).lean();

  if (!request) {
    const exists = await FriendRequest.exists({ _id: requestId });
    return res.status(exists ? 403 : 404).json({
      message: exists
        ? "Bạn không có quyền thu hồi lời mời này"
        : "Không tìm thấy lời mời kết bạn",
    });
  }

  io.to(request.to.toString()).emit("friend-request-cancelled", {
    requestId: request._id.toString(),
  });

  return res.sendStatus(204);
};

export const getAllFriends = async (req, res) => {
  const userId = req.user._id.toString();

  const friendships = await Friend.find({
    $or: [{ userA: userId }, { userB: userId }],
  })
    .populate("userA", "_id fullName avatarUrl")
    .populate("userB", "_id fullName avatarUrl")
    .lean();

  if (!friendships.length) {
    return res.status(200).json({ friends: [] });
  }

  // Guard against deleted user accounts whose populated ref is null
  const friends = friendships
    .filter((f) => f.userA && f.userB)
    .map((f) => (f.userA._id.toString() === userId ? f.userB : f.userA));

  return res.status(200).json({ friends });
};

export const getFriendRequests = async (req, res) => {
  const userId = req.user._id;
  const populateFields = "_id username fullName avatarUrl";

  const [sentRaw, receivedRaw] = await Promise.all([
    FriendRequest.find({ from: userId })
      .sort({ createdAt: -1 })
      .populate("to", populateFields)
      .lean(),
    FriendRequest.find({ to: userId })
      .sort({ createdAt: -1 })
      .populate("from", populateFields)
      .lean(),
  ]);

  const sent = sentRaw.filter((r) => Boolean(r.to));
  const received = receivedRaw.filter((r) => Boolean(r.from));

  return res.status(200).json({ sent, received });
};

export const getFriendSuggestion = async (req, res) => {
  const userId = req.user._id;
  const userIdStr = userId.toString();
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);

  const [friendships, pendingRequests, currentUser, blockedIds] =
    await Promise.all([
      Friend.find({ $or: [{ userA: userId }, { userB: userId }] })
        .select("userA userB")
        .lean(),
      FriendRequest.find({ $or: [{ from: userId }, { to: userId }] })
        .select("from to")
        .lean(),
      User.findById(userId).select("interests location scheduleVisibility").lean(),
      getBlockedUserIdsBidirectional(userId),
    ]);

  const myFriendIds = friendships.map((f) =>
    f.userA.toString() === userIdStr
      ? f.userB.toString()
      : f.userA.toString(),
  );

  const pendingIds = pendingRequests.map((r) =>
    r.from.toString() === userIdStr ? r.to.toString() : r.from.toString(),
  );

  const excludedIds = new Set([
    userIdStr,
    ...myFriendIds,
    ...pendingIds,
    ...blockedIds,
  ]);
  const excludedObjectIds = Array.from(excludedIds).map(
    (id) => new mongoose.Types.ObjectId(id),
  );

  // Aggregate top mutual-friend candidates inside MongoDB to avoid loading full FOF graph into RAM
  const mutualMap = new Map();
  if (myFriendIds.length > 0) {
    const myFriendObjectIds = myFriendIds.map(
      (id) => new mongoose.Types.ObjectId(id),
    );
    const mutualRows = await Friend.aggregate([
      {
        $match: {
          $or: [
            { userA: { $in: myFriendObjectIds } },
            { userB: { $in: myFriendObjectIds } },
          ],
        },
      },
      {
        $project: {
          candidateId: {
            $cond: [
              { $in: ["$userA", myFriendObjectIds] },
              "$userB",
              "$userA",
            ],
          },
        },
      },
      { $match: { candidateId: { $nin: excludedObjectIds } } },
      { $group: { _id: "$candidateId", mutualFriendsCount: { $sum: 1 } } },
      { $sort: { mutualFriendsCount: -1 } },
      { $limit: 100 },
    ]);

    for (const row of mutualRows) {
      mutualMap.set(row._id.toString(), row.mutualFriendsCount);
    }
  }

  const viewerScheduleVisibility =
    currentUser?.scheduleVisibility ??
    req.user?.scheduleVisibility ??
    "friends_summary";
  const sharedClassesMap = new Map();
  if (viewerScheduleVisibility !== "private") {
    const rawSemesters = await ScheduleEntry.distinct("semester", { userId });
    const activeSemester = sortSemestersDesc(rawSemesters)[0] ?? null;
    if (activeSemester) {
      const myClassCodes = await ScheduleEntry.distinct("classCode", {
        userId,
        semester: activeSemester,
      });
      if (myClassCodes.length > 0) {
        const sameClassRows = await ScheduleEntry.aggregate([
          {
            $match: {
              classCode: { $in: myClassCodes },
              semester: activeSemester,
              userId: { $nin: excludedObjectIds },
            },
          },
          {
            $group: {
              _id: "$userId",
              sharedClasses: { $addToSet: "$classCode" },
            },
          },
          { $addFields: { sharedCount: { $size: "$sharedClasses" } } },
          { $sort: { sharedCount: -1 } },
          { $limit: 100 },
        ]);

        for (const row of sameClassRows) {
          const sorted = [...(row.sharedClasses || [])].sort().slice(0, 5);
          if (sorted.length > 0) {
            sharedClassesMap.set(row._id.toString(), sorted);
          }
        }
      }
    }
  }

  const candidateFields =
    "_id username fullName avatarUrl interests location followersCount scheduleVisibility";
  const mutualCandidateIds = Array.from(mutualMap.keys()).map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const sameClassOnlyIds = Array.from(sharedClassesMap.keys())
    .filter((id) => !mutualMap.has(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  const [mutualUsers, sameClassUsers] = await Promise.all([
    mutualCandidateIds.length > 0
      ? User.find({ _id: { $in: mutualCandidateIds } })
          .select(candidateFields)
          .lean()
      : Promise.resolve([]),
    sameClassOnlyIds.length > 0
      ? User.find({
          _id: { $in: sameClassOnlyIds },
          scheduleVisibility: { $ne: "private" },
        })
          .select(candidateFields)
          .lean()
      : Promise.resolve([]),
  ]);

  const prioritizedUsers = [...mutualUsers, ...sameClassUsers];
  const mergedCandidateIds = [...mutualCandidateIds, ...sameClassOnlyIds];
  const targetPoolSize = Math.max(limit * 2, 30);
  let fallbackUsers = [];
  if (prioritizedUsers.length < targetPoolSize) {
    fallbackUsers = await User.find({
      _id: { $nin: [...excludedObjectIds, ...mergedCandidateIds] },
    })
      .select(candidateFields)
      .limit(targetPoolSize - prioritizedUsers.length)
      .lean();
  }

  const candidates = [...prioritizedUsers, ...fallbackUsers];

  const myCity = currentUser?.location?.city?.toLowerCase();
  const myInterests = new Set(currentUser?.interests || []);

  const scored = candidates.map((u) => {
    const uidStr = u._id.toString();
    const mutualFriendsCount = mutualMap.get(uidStr) || 0;
    const sharedClasses =
      u.scheduleVisibility === "private"
        ? []
        : sharedClassesMap.get(uidStr) || [];
    const sameCity =
      myCity && u.location?.city?.toLowerCase() === myCity ? 1 : 0;
    const commonInterests = (u.interests || []).filter((i) =>
      myInterests.has(i),
    ).length;

    const score =
      sharedClasses.length * 15 +
      mutualFriendsCount * 10 +
      sameCity * 3 +
      commonInterests * 2;

    return {
      _id: u._id,
      username: u.username,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl,
      mutualFriendsCount,
      sharedClasses,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return res.status(200).json({ suggestions: scored.slice(0, limit) });
};

export const unfriend = async (req, res) => {
  const userId = req.user._id.toString();
  const { friendId } = req.params;

  if (!isValidObjectIdString(friendId)) {
    return res.status(400).json({ message: "ID bạn bè không hợp lệ" });
  }

  const [userA, userB] = toPair(userId, friendId);
  const deleted = await Friend.findOneAndDelete({ userA, userB });
  if (!deleted) {
    return res.status(404).json({ message: "Hai người không phải bạn bè" });
  }

  const pairIds = [userId, friendId];
  io.to(pairIds).emit("friends-updated");
  refreshUserPresence(pairIds);

  return res.status(200).json({ message: "Đã hủy kết bạn" });
};
