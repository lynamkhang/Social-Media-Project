import bcrypt from "bcrypt";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Session from "../models/Session.js";
import { disconnectUserSockets } from "../socket/index.js";

const ACCESS_TOKEN_TTL = "15m";
const REFRESH_TOKEN_TTL = 14 * 24 * 60 * 60 * 1000; // 14 days
const REFRESH_GRACE_WINDOW_MS = 10 * 1000; // 10s grace for concurrent multi-tab refresh
const MAX_SESSIONS_PER_USER = 10;

const isProd = process.env.NODE_ENV === "production";
export const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: process.env.COOKIE_SAME_SITE || (isProd ? "none" : "lax"),
};

// Valid 10-round bcrypt hash used when user is not found to equalize signIn response time
const DUMMY_PASSWORD_HASH =
  "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9._]{3,30}$/;

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const signAccessToken = (userId) =>
  jwt.sign({ userId }, process.env.ACCESS_TOKEN_SECRET, {
    expiresIn: ACCESS_TOKEN_TTL,
    algorithm: "HS256",
  });

export const signUp = async (req, res) => {
  const { username, email, password, fullName, role } = req.body ?? {};

  if (
    typeof username !== "string" ||
    typeof email !== "string" ||
    typeof password !== "string" ||
    typeof fullName !== "string" ||
    !username.trim() ||
    !email.trim() ||
    !password ||
    !fullName.trim()
  ) {
    return res.status(400).json({
      message: "Please provide all required fields",
    });
  }

  const normalizedUsername = username.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedFullName = fullName.trim();

  if (!USERNAME_RE.test(normalizedUsername)) {
    return res.status(400).json({
      message:
        "Username must be 3-30 characters and contain only letters, numbers, dots, or underscores",
    });
  }

  if (normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
    return res.status(400).json({ message: "Invalid email address" });
  }

  if (trimmedFullName.length > 100) {
    return res
      .status(400)
      .json({ message: "Full name must be at most 100 characters" });
  }

  // Match frontend minLength={6} while enforcing bcrypt's 72-byte ceiling
  if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({
      message: "Password must be between 6 and 72 bytes",
    });
  }

  let resolvedRole = "student";
  if (role !== undefined && role !== "") {
    if (typeof role !== "string" || (role !== "student" && role !== "lecturer")) {
      return res.status(400).json({ message: "Vai trò tài khoản không hợp lệ" });
    }
    resolvedRole = role;
  }

  const existingUser = await User.exists({
    $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
  });

  if (existingUser) {
    return res.status(409).json({
      message: "Email or username already exists",
    });
  }

  const passwordHash = await bcrypt.hash(password, 10);

  await User.create({
    username: normalizedUsername,
    email: normalizedEmail,
    passwordHash,
    fullName: trimmedFullName,
    role: resolvedRole,
  });

  return res.sendStatus(204);
};

export const signIn = async (req, res) => {
  const { identifier, password } = req.body ?? {};

  if (
    typeof identifier !== "string" ||
    typeof password !== "string" ||
    !identifier.trim() ||
    !password
  ) {
    return res.status(400).json({
      message: "Please provide all required fields",
    });
  }

  const normalized = identifier.trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ username: normalized }, { email: normalized }],
  });

  // Always run bcrypt.compare (unless password exceeds bcrypt 72-byte limit) to prevent timing enumeration
  const passwordTooLong = Buffer.byteLength(password, "utf8") > 72;
  const isMatch = passwordTooLong
    ? false
    : await bcrypt.compare(password, user ? user.passwordHash : DUMMY_PASSWORD_HASH);

  if (!user || !isMatch) {
    return res.status(401).json({
      message: "Username/email or password is incorrect",
    });
  }

  const accessToken = signAccessToken(user._id);
  const refreshTokenValue = crypto.randomBytes(64).toString("hex");

  await Session.create({
    userId: user._id,
    familyId: crypto.randomUUID(),
    refreshToken: hashToken(refreshTokenValue),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
  });

  // Cap concurrent active sessions per user by pruning oldest beyond limit
  const excessSessions = await Session.find({ userId: user._id })
    .sort({ createdAt: -1 })
    .skip(MAX_SESSIONS_PER_USER)
    .select("_id")
    .lean();
  if (excessSessions.length > 0) {
    await Session.deleteMany({
      _id: { $in: excessSessions.map((s) => s._id) },
    });
  }

  res.cookie("refreshToken", refreshTokenValue, {
    ...REFRESH_COOKIE_OPTIONS,
    maxAge: REFRESH_TOKEN_TTL,
  });

  return res
    .status(200)
    .json({ message: `User ${user.username} has logged in!`, accessToken });
};

export const signOut = async (req, res) => {
  const token = req.cookies?.refreshToken;

  if (typeof token === "string" && token) {
    const deleted = await Session.findOneAndDelete({
      refreshToken: hashToken(token),
    }).lean();
    res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);

    if (deleted?.userId) {
      const remaining = await Session.exists({
        userId: deleted.userId,
        expiresAt: { $gt: new Date() },
      });
      if (!remaining) {
        disconnectUserSockets(deleted.userId);
      }
    }
  }

  return res.sendStatus(204);
};

export const refreshToken = async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (typeof token !== "string" || !token) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const now = new Date();
  const tokenHash = hashToken(token);
  const newRefreshToken = crypto.randomBytes(64).toString("hex");
  const newRefreshHash = hashToken(newRefreshToken);
  const newExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL);

  // Atomic rotation prevents lost updates / spurious logouts on concurrent refreshes
  const rotated = await Session.findOneAndUpdate(
    { refreshToken: tokenHash, expiresAt: { $gt: now } },
    {
      $set: {
        refreshToken: newRefreshHash,
        previousRefreshToken: tokenHash,
        previousTokenExpiresAt: new Date(now.getTime() + REFRESH_GRACE_WINDOW_MS),
        expiresAt: newExpiresAt,
      },
    },
    { new: true },
  ).lean();

  if (rotated) {
    res.cookie("refreshToken", newRefreshToken, {
      ...REFRESH_COOKIE_OPTIONS,
      maxAge: REFRESH_TOKEN_TTL,
    });
    return res.status(200).json({ accessToken: signAccessToken(rotated.userId) });
  }

  // Check if this is an already-rotated token (concurrent tab vs token theft/reuse)
  const reused = await Session.findOne({ previousRefreshToken: tokenHash }).lean();
  if (reused) {
    if (
      reused.previousTokenExpiresAt &&
      reused.previousTokenExpiresAt > now &&
      reused.expiresAt > now
    ) {
      // Concurrent tab within grace window: keep the winning tab's rotated cookie intact
      return res
        .status(200)
        .json({ accessToken: signAccessToken(reused.userId) });
    }

    // Reuse outside grace window: revoke the entire token family
    await Session.deleteMany({ familyId: reused.familyId });
    res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);
    return res.status(403).json({ message: "Token not valid or expires" });
  }

  // Expired or unknown token
  await Session.deleteOne({ refreshToken: tokenHash });
  res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);
  return res.status(403).json({ message: "Token not valid or expires" });
};

export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  const userId = req.user._id;

  if (
    typeof currentPassword !== "string" ||
    typeof newPassword !== "string" ||
    !currentPassword ||
    !newPassword
  ) {
    return res
      .status(400)
      .json({ message: "Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới" });
  }

  if (newPassword.length < 6 || Buffer.byteLength(newPassword, "utf8") > 72) {
    return res
      .status(400)
      .json({ message: "Mật khẩu mới phải có từ 6 đến 72 byte" });
  }

  if (currentPassword === newPassword) {
    return res
      .status(400)
      .json({ message: "Mật khẩu mới phải khác mật khẩu hiện tại" });
  }

  const user = await User.findById(userId).select("passwordHash");
  if (!user) {
    return res.status(404).json({ message: "Người dùng không tồn tại" });
  }

  const currentTooLong = Buffer.byteLength(currentPassword, "utf8") > 72;
  const isMatch = currentTooLong
    ? false
    : await bcrypt.compare(currentPassword, user.passwordHash);

  if (!isMatch) {
    return res
      .status(401)
      .json({ message: "Mật khẩu hiện tại không chính xác" });
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();

  // Revoke sessions on other devices while preserving the current session cookie if present
  const currentToken = req.cookies?.refreshToken;
  if (typeof currentToken === "string" && currentToken) {
    await Session.deleteMany({
      userId,
      refreshToken: { $ne: hashToken(currentToken) },
    });
  } else {
    await Session.deleteMany({ userId });
  }

  return res.status(200).json({ message: "Đổi mật khẩu thành công" });
};
