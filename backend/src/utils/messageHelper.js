import Conversation from "../models/Conversation.js";

export const findOrCreateDirectConversation = async (userId, participantId) => {
  const existing = await Conversation.findOne({
    type: "direct",
    "participants.userId": { $all: [userId, participantId] },
  });
  if (existing) return existing;

  return Conversation.create({
    type: "direct",
    participants: [{ userId }, { userId: participantId }],
    lastMessageAt: new Date(),
  });
};

export const updateConversationAfterCreateMessage = (
  conversation,
  message,
  senderId,
) => {
  const senderStr = senderId.toString();
  const incUnread = {};

  for (const p of conversation.participants) {
    const memberId = p.userId.toString();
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
        content: message.content,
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

  const senderObj =
    message.senderId && typeof message.senderId === "object"
      ? {
          _id: message.senderId._id,
          username: message.senderId.username,
          fullName: message.senderId.fullName,
          avatarUrl: message.senderId.avatarUrl ?? null,
        }
      : { _id: message.senderId };

  io.to(participantIds).emit("new-message", {
    message,
    conversation: {
      _id: conversation._id,
      lastMessage: {
        _id: message._id,
        content: message.content,
        messageType: message.messageType || "text",
        createdAt: message.createdAt,
        senderId: senderObj,
      },
      lastMessageAt: conversation.lastMessageAt,
      seenBy: conversation.seenBy ?? [],
    },
    unreadCounts: conversation.unreadCounts ?? {},
  });
};
