import Conversation from "../models/Conversation.js";
import { toPair } from "./friendHelper.js";

export const findOrCreateDirectConversation = async (userId, participantId) => {
  const [a, b] = toPair(userId, participantId);
  const directKey = `${a}_${b}`;

  const existing = await Conversation.findOne({
    $or: [
      { directKey },
      {
        type: "direct",
        "participants.userId": { $all: [userId, participantId] },
      },
    ],
  });

  if (existing) {
    if (!existing.directKey) {
      // Backfill canonical key on legacy direct conversations
      Conversation.updateOne(
        { _id: existing._id, directKey: { $exists: false } },
        { $set: { directKey } },
      ).catch(() => {});
    }
    return existing;
  }

  try {
    return await Conversation.findOneAndUpdate(
      { directKey },
      {
        $setOnInsert: {
          type: "direct",
          directKey,
          participants: [{ userId }, { userId: participantId }],
          lastMessageAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );
  } catch (error) {
    // Concurrent upsert race on unique directKey
    if (error?.code === 11000) {
      return Conversation.findOne({ directKey });
    }
    throw error;
  }
};

const formatLastMessagePreview = (message) =>
  message.content ||
  (message.messageType === "video"
    ? "[Video]"
    : message.messageType === "image"
      ? "[Hình ảnh]"
      : "");

export const updateConversationAfterCreateMessage = (
  conversation,
  message,
  senderId,
) => {
  const senderStr = senderId.toString();
  const incUnread = {};

  for (const p of conversation.participants) {
    const memberId = (p.userId?._id ?? p.userId).toString();
    if (memberId !== senderStr) {
      incUnread[`unreadCounts.${memberId}`] = 1;
    }
  }

  const update = {
    $set: {
      seenBy: [senderId],
      lastMessageAt: message.createdAt,
      lastMessage: {
        _id: message._id,
        content: formatLastMessagePreview(message),
        senderId,
        messageType: message.messageType || "text",
        createdAt: message.createdAt,
      },
      [`unreadCounts.${senderStr}`]: 0,
    },
  };

  if (Object.keys(incUnread).length > 0) {
    update.$inc = incUnread;
  }

  return Conversation.findByIdAndUpdate(conversation._id, update, {
    new: true,
  }).lean();
};

export const emitNewMessage = (io, conversation, message) => {
  if (!conversation) return;

  const participantIds = (conversation.participants || [])
    .map((p) => (p.userId?._id ?? p.userId ?? p._id)?.toString())
    .filter(Boolean);
  if (participantIds.length === 0) return;

  const isPopulatedSender =
    message.senderId &&
    typeof message.senderId === "object" &&
    "username" in message.senderId;

  const senderObj = isPopulatedSender
    ? {
        _id: message.senderId._id,
        username: message.senderId.username,
        fullName: message.senderId.fullName,
        avatarUrl: message.senderId.avatarUrl ?? null,
      }
    : { _id: message.senderId };

  // Emit SeenUser[] shape matching `read-message` (avoid raw ObjectId[] mismatch)
  const seenBy = isPopulatedSender ? [senderObj] : [];

  io.to(participantIds).emit("new-message", {
    message,
    conversation: {
      _id: conversation._id,
      lastMessage: {
        _id: message._id,
        content: formatLastMessagePreview(message),
        messageType: message.messageType || "text",
        createdAt: message.createdAt,
        senderId: senderObj,
      },
      lastMessageAt: conversation.lastMessageAt,
      seenBy,
    },
    unreadCounts: conversation.unreadCounts ?? {},
  });
};
