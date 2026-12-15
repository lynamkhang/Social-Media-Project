import multer from "multer";
import path from "path";
import fs from "fs";
import fsp from "fs/promises";
import { fileURLToPath } from "url";
import { cleanupTempFiles } from "../utils/mediaHelper.js";

// backend/uploads — resolved from this file so it does not depend on the
// directory the server is started from. Multer does NOT create the folder
// when `destination` is a function, so we create it once at startup.
const UPLOAD_DIR = fileURLToPath(new URL("../../uploads", import.meta.url));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Remove orphaned temp files left behind by a previous crash
export const cleanupStaleUploads = async (maxAgeMs = 60 * 60 * 1000) => {
  try {
    const entries = await fsp.readdir(UPLOAD_DIR);
    const cutoff = Date.now() - maxAgeMs;
    await Promise.all(
      entries.map(async (name) => {
        const fullPath = path.join(UPLOAD_DIR, name);
        const stat = await fsp.stat(fullPath).catch(() => null);
        if (stat?.isFile() && stat.mtimeMs < cutoff) {
          await fsp.unlink(fullPath).catch(() => {});
        }
      }),
    );
  } catch {
    // Non-fatal startup housekeeping
  }
};

// Configure storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR); // temporary folder
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(
      null,
      file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname)
    );
  },
});

// File filter to accept only images and videos
const fileFilter = (req, file, cb) => {
  const allowedImageTypes = /^(jpeg|jpg|png|gif|webp)$/;
  const allowedVideoTypes = /^(mp4|mov|avi|mkv|webm)$/;

  const extname = path.extname(file.originalname).toLowerCase();
  const mimetype = file.mimetype;

  const isImage =
    allowedImageTypes.test(extname.slice(1)) && mimetype.startsWith("image/");
  const isVideo =
    allowedVideoTypes.test(extname.slice(1)) && mimetype.startsWith("video/");

  if (isImage || isVideo) {
    cb(null, true);
  } else {
    const error = new Error("Only image and video files are allowed!");
    error.status = 400; // handled by middlewares/errorHandler.js
    cb(error, false);
  }
};

// Configure multer
const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB per file
    files: 10,
  },
});

// Ensure temp files are cleaned up even if downstream middleware rejects or client aborts
export const cleanupOnFinish = (req, res, next) => {
  let cleaned = false;
  const runCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    const files = Array.isArray(req.files)
      ? req.files
      : req.file
        ? [req.file]
        : [];
    if (files.length > 0) void cleanupTempFiles(files);
  };
  res.on("finish", runCleanup);
  res.on("close", runCleanup);
  next();
};

export default upload;
