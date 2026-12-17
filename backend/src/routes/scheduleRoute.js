import express from "express";
import multer from "multer";
import {
  createScheduleEntry,
  deleteScheduleEntry,
  getClassmates,
  getFreeSlots,
  getSchedule,
  importSchedule,
  parseScheduleUpload,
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
const scheduleMutationRateLimit = createRateLimit(60, 15 * 60 * 1000);

router.get("/", getSchedule);
router.post(
  "/parse",
  parseImportRateLimit,
  scheduleUpload.single("file"),
  parseScheduleUpload,
);
router.post("/import", parseImportRateLimit, importSchedule);
router.post("/entries", scheduleMutationRateLimit, createScheduleEntry);
router.put("/entries/:entryId", scheduleMutationRateLimit, updateScheduleEntry);
router.delete("/entries/:entryId", scheduleMutationRateLimit, deleteScheduleEntry);
router.patch("/visibility", scheduleMutationRateLimit, updateScheduleVisibility);
router.get("/classmates", getClassmates);
router.get("/free-slots", getFreeSlots);

export default router;
