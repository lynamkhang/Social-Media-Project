import mongoose from "mongoose";

export const MESSAGE_REACTION_TYPES = [
  "like",
  "love",
  "haha",
  "wow",
  "sad",
  "angry",
];

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: 5000,
    },
    messageType: {
      type: String,
      enum: ["text", "image", "video", "system"],
      default: "text",
    },
    mediaUrls: {
      type: [{ type: String, maxlength: 2048 }],
      validate: {
        validator: (arr) => !arr || arr.length <= 10,
        message: "At most 10 media URLs are allowed",
      },
    },
    media: {
      type: [
        {
          url: { type: String, required: true },
          type: { type: String, enum: ["image", "video"], required: true },
          publicId: { type: String, required: true },
        },
      ],
      default: [],
    },
    clientMessageId: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    replyTo: {
      type: new mongoose.Schema(
        {
          messageId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Message",
            required: true,
          },
          senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },
          senderName: { type: String, trim: true, maxlength: 100, default: "" },
          content: { type: String, trim: true, maxlength: 200, default: "" },
          messageType: {
            type: String,
            enum: ["text", "image", "video", "system"],
            default: "text",
          },
        },
        { _id: false },
      ),
      default: null,
    },
    reactions: {
      type: [
        {
          userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
          },
          type: {
            type: String,
            enum: MESSAGE_REACTION_TYPES,
            required: true,
          },
        },
      ],
      default: [],
    },
    editedAt: {
      type: Date,
      default: null,
    },
    recalledAt: {
      type: Date,
      default: null,
    },
    deletedFor: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

messageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });
messageSchema.index(
  { conversationId: 1, senderId: 1, clientMessageId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientMessageId: { $type: "string" } },
  }
);

const Message = mongoose.model("Message", messageSchema);
export default Message;
