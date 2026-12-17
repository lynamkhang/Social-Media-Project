import mongoose from "mongoose";

export const NOTIFICATION_TYPES = [
  "post_like",
  "post_comment",
  "friend_accepted",
  "group_invite",
  "group_invite_accepted",
  "group_removed",
  "schedule_approval_request",
  "schedule_change",
  "schedule_notice_reviewed",
];

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      default: null,
    },
    commentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Comment",
      default: null,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    scheduleNoticeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ScheduleNotice",
      default: null,
    },
    preview: {
      type: String,
      trim: true,
      maxlength: 140,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "declined"],
      default: undefined,
    },
    read: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, read: 1 });
// Auto-prune notifications after 30 days
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 30 * 24 * 60 * 60 },
);
// Prevent duplicate pending invites for the same user & group
notificationSchema.index(
  { recipientId: 1, conversationId: 1, type: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "group_invite", status: "pending" },
  },
);
// Prevent like/unlike spam notifications for the same actor & post
notificationSchema.index(
  { recipientId: 1, actorId: 1, postId: 1, type: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "post_like" },
  },
);
// Prevent duplicate pending schedule_change notifications on retry
notificationSchema.index(
  { recipientId: 1, scheduleNoticeId: 1, type: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "schedule_change", status: "pending" },
  },
);

const Notification = mongoose.model("Notification", notificationSchema);
export default Notification;
