import express from "express";
import mongoose from "mongoose";
import cookieParser from "cookie-parser";
import cors from "cors";
import authRoute from "./routes/authRoute.js";
import userRoute from "./routes/userRoute.js";
import friendRoute from "./routes/friendRoute.js";
import messageRoute from "./routes/messageRoute.js";
import conversationRoute from "./routes/conversationRoute.js";
import postRoute from "./routes/postRoute.js";
import notificationRoute from "./routes/notificationRoute.js";
import scheduleRoute from "./routes/scheduleRoute.js";
import { protectedRoute } from "./middlewares/authMiddleware.js";
import { errorHandler, notFound } from "./middlewares/errorHandler.js";
import { createRateLimit } from "./middlewares/rateLimit.js";
import { cleanupStaleUploads } from "./middlewares/multer.js";
import { app, io, server } from "./socket/index.js";

const REQUIRED_ENV = [
  "MONGODB_CONNECTIONSTRING",
  "ACCESS_TOKEN_SECRET",
  "CLIENT_URL",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missingEnv.length > 0) {
  console.error(
    `Missing required environment variables: ${missingEnv.join(", ")}`,
  );
  process.exit(1);
}

const PORT = process.env.PORT || 5001;

app.disable("x-powered-by");

// Only trust proxy headers when explicitly configured for the deployment topology
if (process.env.TRUST_PROXY !== undefined && process.env.TRUST_PROXY !== "") {
  const raw = process.env.TRUST_PROXY.trim().toLowerCase();
  if (raw === "true") {
    app.set("trust proxy", true);
  } else if (raw === "false") {
    app.set("trust proxy", false);
  } else {
    const hops = Number(raw);
    app.set("trust proxy", Number.isNaN(hops) ? process.env.TRUST_PROXY : hops);
  }
}

// Baseline HTTP security headers (no extra dependency needed)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }
  next();
});

// Core middlewares
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));

// Health check (public, before rate limiter & auth)
app.get("/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  return res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "degraded",
    db: connected ? "connected" : "disconnected",
  });
});

// Global API rate limit
app.use("/api", createRateLimit(300, 15 * 60 * 1000, { perRoute: false }));

// Public routes
app.use("/api/auth", authRoute);

// Private routes (scoped per prefix so unknown paths return 404 instead of 401)
app.use("/api/users", protectedRoute, userRoute);
app.use("/api/friends", protectedRoute, friendRoute);
app.use("/api/messages", protectedRoute, messageRoute);
app.use("/api/conversations", protectedRoute, conversationRoute);
app.use("/api/posts", protectedRoute, postRoute);
app.use("/api/notifications", protectedRoute, notificationRoute);
app.use("/api/schedule", protectedRoute, scheduleRoute);

// Must be registered after all routes
app.use(notFound);
app.use(errorHandler);

let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down gracefully...`);

  const forceExit = setTimeout(() => {
    console.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  io.close(() => {
    server.close(async () => {
      try {
        await mongoose.connection.close();
      } finally {
        process.exit(0);
      }
    });
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

cleanupStaleUploads();
setInterval(() => {
  void cleanupStaleUploads();
}, 30 * 60 * 1000).unref();

mongoose
  .connect(process.env.MONGODB_CONNECTIONSTRING, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
  })
  .then(() => {
    console.log("DB Connected!");
    server.listen(PORT, () => {
      console.log(`server started ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to connect to MongoDB:", error);
    process.exit(1);
  });
