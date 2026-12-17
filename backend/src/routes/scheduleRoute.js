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

export default router;
