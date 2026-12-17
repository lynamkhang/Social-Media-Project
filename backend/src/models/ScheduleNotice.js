import mongoose from "mongoose";

const makeupSchema = new mongoose.Schema(
  {
    date: String,
    dayOfWeek: { type: Number, min: 2, max: 8 },
    startPeriod: { type: Number, min: 1, max: 11 },
    endPeriod: { type: Number, min: 1, max: 11 },
    room: { type: String, default: "", trim: true, maxlength: 60 },
  },
  { _id: false },
);

const scheduleNoticeSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    lecturerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["pending_approval", "approved", "rejected"],
      required: true,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNote: {
      type: String,
      default: "",
      trim: true,
      maxlength: 200,
    },
    semester: {
      type: String,
      required: true,
      trim: true,
      match: /^HK[123] \d{4}-\d{4}$/,
    },
    classCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    courseCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 20,
    },
    courseName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    cancelDate: {
      type: String,
      default: null,
    },
    cancelStartPeriod: {
      type: Number,
      default: null,
      min: 1,
      max: 11,
    },
    cancelEndPeriod: {
      type: Number,
      default: null,
      min: 1,
      max: 11,
    },
    makeup: {
      type: makeupSchema,
      default: null,
    },
    reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 300,
    },
    wantPost: {
      type: Boolean,
      default: false,
    },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Post",
      default: null,
    },
  },
  { timestamps: true },
);

scheduleNoticeSchema.index({ classCode: 1, semester: 1, status: 1, createdAt: -1 });
scheduleNoticeSchema.index({ lecturerId: 1, status: 1, createdAt: -1 });

const ScheduleNotice = mongoose.model("ScheduleNotice", scheduleNoticeSchema);
export default ScheduleNotice;
