import express from "express";
import {
  signUp,
  signIn,
  signOut,
  refreshToken,
  changePassword,
} from "../controllers/authController.js";
import { protectedRoute } from "../middlewares/authMiddleware.js";
import { createRateLimit } from "../middlewares/rateLimit.js";

const router = express.Router();

// Reject cross-site form POSTs on cookie-authenticated endpoints (AUD-01)
const requireCsrfHeader = (req, res, next) => {
  const origin = req.headers.origin;
  if (
    req.headers["x-requested-with"] !== "XMLHttpRequest" ||
    (origin && origin !== process.env.CLIENT_URL)
  ) {
    return res.status(403).json({ message: "Forbidden" });
  }
  return next();
};

const authRateLimit = createRateLimit(20);
const refreshRateLimit = createRateLimit(60);

router.post("/signup", authRateLimit, signUp);

router.post("/signin", authRateLimit, signIn);

router.post("/signout", refreshRateLimit, requireCsrfHeader, signOut);

router.post("/refresh", refreshRateLimit, requireCsrfHeader, refreshToken);

router.patch("/password", protectedRoute, authRateLimit, changePassword);

export default router;
