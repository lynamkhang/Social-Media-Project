import mongoose from "mongoose";

const scheduleEntrySchema = new mongoose.Schema(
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
    courseCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 20,
    },
    classCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    courseName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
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
    lecturer: {
      type: String,
      default: "",
      trim: true,
      maxlength: 120,
    },
    startDate: {
      type: String,
      default: null,
    },
    endDate: {
      type: String,
      default: null,
    },
    intervalWeeks: {
      type: Number,
      default: 1,
      enum: [1, 2],
    },
    externalUid: {
      type: String,
      default: null,
      trim: true,
      maxlength: 160,
    },
    source: {
      type: String,
      enum: ["ics", "csv", "xlsx", "manual"],
      default: "manual",
    },
  },
  { timestamps: true },
);

scheduleEntrySchema.index({ userId: 1, semester: 1, dayOfWeek: 1, startPeriod: 1 });
scheduleEntrySchema.index({ classCode: 1, semester: 1, userId: 1 });
scheduleEntrySchema.index({ courseCode: 1, semester: 1, userId: 1 });
scheduleEntrySchema.index(
  { userId: 1, semester: 1, externalUid: 1 },
  { unique: true, partialFilterExpression: { externalUid: { $type: "string" } } },
);

const ScheduleEntry = mongoose.model("ScheduleEntry", scheduleEntrySchema);
export default ScheduleEntry;
