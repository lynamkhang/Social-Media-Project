import mongoose from "mongoose";

const scheduleOverrideSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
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
    noticeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ScheduleNotice",
      default: null,
    },
    type: {
      type: String,
      enum: ["cancel", "makeup"],
      required: true,
    },
    date: {
      type: String,
      required: true,
    },
    dayOfWeek: {
      type: Number,
      required: true,
      min: 2,
      max: 8,
    },
    startPeriod: {
      type: Number,
      required: true,
      min: 1,
      max: 11,
    },
    endPeriod: {
      type: Number,
      required: true,
      min: 1,
      max: 11,
    },
    room: {
      type: String,
      default: "",
      trim: true,
      maxlength: 60,
    },
    reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 300,
    },
  },
  { timestamps: true },
);

scheduleOverrideSchema.index({ userId: 1, semester: 1, date: 1 });
scheduleOverrideSchema.index(
  { userId: 1, noticeId: 1, type: 1 },
  { unique: true, partialFilterExpression: { noticeId: { $type: "objectId" } } },
);

const ScheduleOverride = mongoose.model("ScheduleOverride", scheduleOverrideSchema);
export default ScheduleOverride;
