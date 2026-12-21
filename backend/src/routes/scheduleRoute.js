import express from "express";
import multer from "multer";
import {
  applyScheduleNotice,
  approveScheduleNotice,
  createPersonalOverride,
  createScheduleEntry,
  createScheduleNotice,
  deleteScheduleEntry,
  deleteScheduleOverride,
  dismissScheduleNotice,
  getClassmates,
  getFreeSlots,
  getSchedule,
  importSchedule,
  parseScheduleUpload,
  rejectScheduleNotice,
  searchLecturers,
  updateScheduleEntry,
  updateScheduleVisibility,
} from "../controllers/scheduleController.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();

const scheduleUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB
    files: 1,
  },
});

const parseImportRateLimit = createRateLimit(20, 15 * 60 * 1000);
const noticeRateLimit = createRateLimit(5, 60 * 60 * 1000);

router.get("/", getSchedule);
router.post(
  "/parse",
  parseImportRateLimit,
  scheduleUpload.single("file"),
  parseScheduleUpload,
);
router.post("/import", parseImportRateLimit, importSchedule);
router.post("/entries", createScheduleEntry);
router.put("/entries/:entryId", updateScheduleEntry);
router.delete("/entries/:entryId", deleteScheduleEntry);
router.patch("/visibility", updateScheduleVisibility);
router.get("/classmates", getClassmates);
router.get("/free-slots", getFreeSlots);
router.get("/lecturers", searchLecturers);
router.post("/notices", noticeRateLimit, createScheduleNotice);
router.post("/notices/:noticeId/approve", approveScheduleNotice);
router.post("/notices/:noticeId/reject", rejectScheduleNotice);
router.post("/notices/:noticeId/apply", applyScheduleNotice);
router.post("/notices/:noticeId/dismiss", dismissScheduleNotice);
router.post("/overrides", createPersonalOverride);
router.delete("/overrides/:overrideId", deleteScheduleOverride);

export default router;
