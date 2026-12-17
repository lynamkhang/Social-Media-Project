import Notification from "../models/Notification.js";
import { io } from "../socket/index.js";

const DEFAULT_ACTOR = { _id: "", fullName: "Thành viên UITSocial" };

export const formatNotification = (doc, fallbackActor = DEFAULT_ACTOR) => ({
  _id: doc._id,
  type: doc.type,
  actor:
    doc.actorId &&
    typeof doc.actorId === "object" &&
    typeof doc.actorId.fullName === "string"
      ? {
          _id: doc.actorId._id,
          username: doc.actorId.username,
          fullName: doc.actorId.fullName,
          avatarUrl: doc.actorId.avatarUrl ?? null,
        }
      : fallbackActor,
  postId: doc.postId ?? null,
  commentId: doc.commentId ?? null,
  conversationId: doc.conversationId ?? null,
  scheduleNoticeId: doc.scheduleNoticeId ?? null,
  preview: doc.preview || "",
  status: doc.status ?? null,
  read: Boolean(doc.read),
  createdAt: doc.createdAt,
});

/**
 * Persist a notification and emit `notification:new` to the recipient's personal socket room.
 * Silently skips self-notifications and duplicate post_like / pending group_invite rows.
 * Returns the formatted notification (or null if skipped/duplicated).
 */
export const notifyUser = async ({
  recipientId,
  actor,
  type,
  postId = null,
  commentId = null,
  conversationId = null,
  scheduleNoticeId = null,
  preview = "",
  status,
}) => {
  if (!recipientId || !actor?._id) return null;
  const recipientStr = recipientId.toString();
  const actorStr = actor._id.toString();
  if (recipientStr === actorStr) return null;

  const trimmedPreview =
    typeof preview === "string" ? preview.trim().slice(0, 140) : "";

  let created;
  try {
    created = await Notification.create({
      recipientId,
      actorId: actor._id,
      type,
      postId,
      commentId,
      conversationId,
      scheduleNoticeId,
      preview: trimmedPreview,
      ...(status ? { status } : {}),
    });
  } catch (err) {
    // Duplicate post_like or already-pending group_invite
    if (err?.code === 11000) return null;
    throw err;
  }

  const formatted = formatNotification(created, {
    _id: actor._id,
    username: actor.username,
    fullName: actor.fullName,
    avatarUrl: actor.avatarUrl ?? null,
  });

  io.to(recipientStr).emit("notification:new", { notification: formatted });
  return formatted;
};
