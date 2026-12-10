import express from "express";
import {
  sendFriendRequest,
  acceptFriendRequest,
  declineFriendRequest,
  getAllFriends,
  getFriendRequests,
  getFriendSuggestion,
  unfriend,
} from "../controllers/friendController.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();
const friendRequestRateLimit = createRateLimit(30, 15 * 60 * 1000);

router.post("/requests", friendRequestRateLimit, sendFriendRequest);
router.post("/requests/:requestId/accept", acceptFriendRequest);
router.post("/requests/:requestId/decline", declineFriendRequest);

router.get("/", getAllFriends);
router.get("/requests", getFriendRequests);
router.get("/suggestions", getFriendSuggestion);

router.delete("/:friendId", unfriend);

export default router;
