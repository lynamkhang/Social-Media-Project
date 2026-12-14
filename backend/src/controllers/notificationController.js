import mongoose from "mongoose";
import Notification from "../models/Notification.js";
import Conversation from "../models/Conversation.js";
import { isValidObjectIdString } from "../utils/friendHelper.js";
import { formatNotification, notifyUser } from "../utils/notificationHelper.js";
import { MAX_GROUP_MEMBERS } from "../middlewares/friendMiddleware.js";
import {
  CONVO_POPULATE,
  formatConversation,
  saveWithSystemMessage,
} from "./conversationController.js";
import { io, refreshUserPresence } from "../socket/index.js";

const MAX_NOTIFICATIONS = 30;

export const getNotifications = async (req, res) => {
  const userId = req.user._id;

  const [docs, unreadCount] = await Promise.all([
    Notification.find({ recipientId: userId })
      .sort({ createdAt: -1 })
      .limit(MAX_NOTIFICATIONS)
      .populate("actorId", "username fullName avatarUrl")
      .lean(),
    Notification.countDocuments({ recipientId: userId, read: false }),
  ]);

  return res.status(200).json({
    notifications: docs.map((d) => formatNotification(d)),
    unreadCount,
  });
};

export const markNotificationsRead = async (req, res) => {
  const userId = req.user._id;
  const { notificationId } = req.body ?? {};

  if (notificationId !== undefined) {
    if (!isValidObjectIdString(notificationId)) {
      return res.status(400).json({ message: "ID thông báo không hợp lệ" });
    }
    await Notification.updateOne(
      { _id: notificationId, recipientId: userId, read: false },
      { $set: { read: true } },
    );
  } else {
    await Notification.updateMany(
      { recipientId: userId, read: false },
      { $set: { read: true } },
    );
  }

  const unreadCount = await Notification.countDocuments({
    recipientId: userId,
    read: false,
  });

  return res.status(200).json({ unreadCount });
};

export const acceptGroupInvite = async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(notificationId)) {
    return res.status(400).json({ message: "ID lời mời không hợp lệ" });
  }

  // Atomic claim prevents double-accept races
  const invite = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      recipientId: userId,
      type: "group_invite",
      status: "pending",
    },
    { $set: { status: "accepted", read: true } },
    { new: true },
  )
    .populate("actorId", "username fullName avatarUrl")
    .lean();

  if (!invite) {
    const existing = await Notification.findById(notificationId)
      .select("recipientId type status")
      .lean();
    if (!existing) {
      return res.status(404).json({ message: "Không tìm thấy lời mời" });
    }
    if (existing.recipientId.toString() !== userId.toString()) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền xử lý lời mời này" });
    }
    return res.status(409).json({ message: "Lời mời đã được xử lý trước đó" });
  }

  const conversationId = invite.conversationId;
  const convoCheck = await Conversation.findById(conversationId)
    .select("type group.name participants.userId")
    .lean();

  if (!convoCheck || convoCheck.type !== "group") {
    return res
      .status(404)
      .json({ message: "Nhóm trò chuyện không còn tồn tại" });
  }

  const alreadyInGroup = convoCheck.participants.some(
    (p) => p.userId.toString() === userId.toString(),
  );

  if (!alreadyInGroup && convoCheck.participants.length >= MAX_GROUP_MEMBERS) {
    // Roll back invite status if group is full
    await Notification.updateOne(
      { _id: notificationId },
      { $set: { status: "pending", read: false } },
    );
    return res
      .status(400)
      .json({ message: `Nhóm đã đạt tối đa ${MAX_GROUP_MEMBERS} thành viên` });
  }

  const newParticipant = {
    userId: new mongoose.Types.ObjectId(userId),
    joinedAt: new Date(),
  };

  // Atomic add without duplicate participants
  const updated = await Conversation.findOneAndUpdate(
    { _id: conversationId, type: "group" },
    [
      {
        $set: {
          participants: {
            $concatArrays: [
              "$participants",
              {
                $filter: {
                  input: [newParticipant],
                  as: "np",
                  cond: {
                    $not: { $in: ["$$np.userId", "$participants.userId"] },
                  },
                },
              },
            ],
          },
        },
      },
    ],
    { new: true },
  );

  if (!updated) {
    return res
      .status(404)
      .json({ message: "Nhóm trò chuyện không còn tồn tại" });
  }

  let formatted;
  if (!alreadyInGroup) {
    formatted = await saveWithSystemMessage(
      conversationId,
      userId,
      `${req.user.fullName} đã tham gia nhóm`,
    );
  } else {
    await updated.populate(CONVO_POPULATE);
    formatted = formatConversation(updated);
  }

  if (formatted) {
    const participantIds = formatted.participants
      .map((p) => p._id?.toString())
      .filter(Boolean);
    if (participantIds.length > 0) {
      io.to(participantIds).emit("conversation-updated", {
        conversation: formatted,
      });
      refreshUserPresence(participantIds);
    }
  }

  // Notify inviter that their group invite was accepted
  const inviterId = invite.actorId?._id ?? invite.actorId;
  if (inviterId) {
    notifyUser({
      recipientId: inviterId,
      actor: req.user,
      type: "group_invite_accepted",
      conversationId,
      preview: convoCheck.group?.name || invite.preview || "",
    }).catch(() => {});
  }

  return res.status(200).json({
    notification: formatNotification(invite),
    conversation: formatted,
  });
};

export const declineGroupInvite = async (req, res) => {
  const { notificationId } = req.params;
  const userId = req.user._id;

  if (!isValidObjectIdString(notificationId)) {
    return res.status(400).json({ message: "ID lời mời không hợp lệ" });
  }

  const invite = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      recipientId: userId,
      type: "group_invite",
      status: "pending",
    },
    { $set: { status: "declined", read: true } },
    { new: true },
  )
    .populate("actorId", "username fullName avatarUrl")
    .lean();

  if (!invite) {
    const existing = await Notification.findById(notificationId)
      .select("recipientId")
      .lean();
    if (!existing) {
      return res.status(404).json({ message: "Không tìm thấy lời mời" });
    }
    if (existing.recipientId.toString() !== userId.toString()) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền xử lý lời mời này" });
    }
    return res.status(409).json({ message: "Lời mời đã được xử lý trước đó" });
  }

  return res.status(200).json({ notification: formatNotification(invite) });
};
