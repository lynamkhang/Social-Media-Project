import mongoose from "mongoose";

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
    clientMessageId: {
      type: String,
      trim: true,
      maxlength: 100,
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
