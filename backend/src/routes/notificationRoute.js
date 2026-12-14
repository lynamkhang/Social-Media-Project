import express from "express";
import {
  acceptGroupInvite,
  declineGroupInvite,
  getNotifications,
  markNotificationsRead,
} from "../controllers/notificationController.js";

const router = express.Router();

router.get("/", getNotifications);
router.patch("/read", markNotificationsRead);
router.post("/:notificationId/accept", acceptGroupInvite);
router.post("/:notificationId/decline", declineGroupInvite);

export default router;
