import express from "express";
import {
  signUp,
  signIn,
  signOut,
  refreshToken,
} from "../controllers/authController.js";

const router = express.Router();

// ponytail: in-memory fixed-window rate limiter; swap to Redis store when scaling horizontally
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;
const buckets = new Map();

const authRateLimit = (req, res, next) => {
  const now = Date.now();
  const key = `${req.ip}:${req.path}`;
  const entry = buckets.get(key);

  if (!entry || now > entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }

  if (entry.count >= MAX_ATTEMPTS) {
    return res
      .status(429)
      .json({ message: "Too many attempts, please try again later" });
  }

  entry.count += 1;
  return next();
};

router.post("/signup", authRateLimit, signUp);

router.post("/signin", authRateLimit, signIn);

router.post("/signout", signOut);

router.post("/refresh", refreshToken);

export default router;
