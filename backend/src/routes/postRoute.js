import express from "express";
import {
  createPost,
  deletePost,
  updatePost,
  getPosts,
  getPostById,
  sharePost,
  toggleLike,
  getComments,
  createComment,
  updateComment,
  toggleHideComment,
  togglePinComment,
  reactComment,
  deleteComment,
} from "../controllers/postController.js";
import upload, { cleanupOnFinish } from "../middlewares/multer.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const postMutationRateLimit = createRateLimit(60, 15 * 60 * 1000);

// Rate-limit BEFORE Multer so spam requests are rejected before writing to disk
router.post(
  "/",
  createRateLimit(10),
  upload.array("media", 10),
  cleanupOnFinish,
  createPost,
);

router.put("/:postId/update", postMutationRateLimit, updatePost);

router.delete("/:postId/delete", postMutationRateLimit, deletePost);

router.post("/:postId/like", postMutationRateLimit, toggleLike);

router.post("/:postId/share", postMutationRateLimit, sharePost);

router.get("/:postId/comments", getComments);

router.post(
  "/:postId/comments",
  postMutationRateLimit,
  upload.array("media", 4),
  cleanupOnFinish,
  createComment,
);

router.post(
  "/:postId/comments/:commentId/react",
  postMutationRateLimit,
  reactComment,
);

router.put(
  "/:postId/comments/:commentId",
  postMutationRateLimit,
  updateComment,
);

router.patch(
  "/:postId/comments/:commentId/hide",
  postMutationRateLimit,
  toggleHideComment,
);

router.patch(
  "/:postId/comments/:commentId/pin",
  postMutationRateLimit,
  togglePinComment,
);

router.delete("/:postId/comments/:commentId", postMutationRateLimit, deleteComment);

router.get("/:postId", getPostById);

router.get("/", getPosts);

export default router;
