import express from "express";
import {
  createPost,
  deletePost,
  updatePost,
  getPosts,
} from "../controllers/postController.js";
import upload from "../middlewares/multer.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const postMutationRateLimit = createRateLimit(60, 15 * 60 * 1000);

// Rate-limit BEFORE Multer so spam requests are rejected before writing to disk
router.post("/", createRateLimit(10), upload.array("media", 10), createPost);

router.put("/:postId/update", postMutationRateLimit, updatePost);

router.delete("/:postId/delete", postMutationRateLimit, deletePost);

router.get("/", getPosts);

export default router;
