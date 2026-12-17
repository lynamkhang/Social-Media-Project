import mongoose from "mongoose";

const postSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    caption: {
      type: String,
      default: "",
      trim: true,
      maxlength: 5000,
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
    mediaType: {
      type: String,
      enum: ["none", "image", "video", "mixed"],
      default: "none",
    },
    location: {
      type: new mongoose.Schema(
        {
          name: { type: String, trim: true, maxlength: 200 },
        },
        { _id: false }
      ),
      default: null,
    },
    tags: {
      type: [{ type: String, trim: true, maxlength: 50 }],
      default: [],
      validate: {
        validator: (arr) => !arr || arr.length <= 20,
        message: "At most 20 tags are allowed",
      },
    },
    likesCount: {
      type: Number,
      default: 0,
    },
    commentsCount: {
      type: Number,
      default: 0,
    },
    sharesCount: {
      type: Number,
      default: 0,
    },
    visibility: {
      type: String,
      enum: ["public", "private", "friends"],
      default: "public",
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    scheduleNoticeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ScheduleNotice",
      default: null,
    },
  },
  {
    timestamps: true, // This creates createdAt and updatedAt automatically
  }
);

// Indexes for performance
postSchema.index({ isArchived: 1, visibility: 1, createdAt: -1, _id: -1 });
postSchema.index({ userId: 1, isArchived: 1, createdAt: -1, _id: -1 });
postSchema.index({ tags: 1 });

const Post = mongoose.model("Post", postSchema);
export default Post;
