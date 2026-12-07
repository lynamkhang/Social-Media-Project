import bcrypt from "bcrypt";
import User from "../models/User.js";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import Session from "../models/Session.js";

const ACCESS_TOKEN_TTL = "15m";
const REFRESH_TOKEN_TTL = 14 * 24 * 60 * 60 * 1000; // 14 days
const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
};

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

export const signUp = async (req, res) => {
  try {
    const { username, email, password, fullName } = req.body ?? {};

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

    const existingUser = await User.findOne({
      $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
    });

    if (existingUser) {
      return res.status(409).json({
        message:
          existingUser.email === normalizedEmail
            ? "Email already registered"
            : "Username already taken",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      passwordHash,
      fullName: fullName.trim(),
    });

    return res.sendStatus(204);
  } catch (error) {
    console.error("Error when calling signUp", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const signIn = async (req, res) => {
  try {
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

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        message: "Username/email or password is incorrect",
      });
    }

    const accessToken = jwt.sign(
      { userId: user._id },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: ACCESS_TOKEN_TTL }
    );

    const refreshToken = crypto.randomBytes(64).toString("hex");

    await Session.create({
      userId: user._id,
      refreshToken: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL),
    });

    res.cookie("refreshToken", refreshToken, {
      ...REFRESH_COOKIE_OPTIONS,
      maxAge: REFRESH_TOKEN_TTL,
    });

    return res
      .status(200)
      .json({ message: `User ${user.username} has logged in!`, accessToken });
  } catch (error) {
    console.error("Error when calling signIn", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const signOut = async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;

    if (token) {
      await Session.deleteOne({ refreshToken: hashToken(token) });
      res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);
    }

    return res.sendStatus(204);
  } catch (error) {
    console.error("Error when calling signOut", error);
    return res.status(500).json({ message: "System error" });
  }
};

export const refreshToken = async (req, res) => {
  try {
    const token = req.cookies?.refreshToken;
    if (!token) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const session = await Session.findOne({ refreshToken: hashToken(token) });

    if (!session) {
      return res.status(403).json({ message: "Token not valid or expires" });
    }

    if (session.expiresAt < new Date()) {
      await Session.deleteOne({ _id: session._id });
      res.clearCookie("refreshToken", REFRESH_COOKIE_OPTIONS);
      return res.status(403).json({ message: "Token expires" });
    }

    // Rotate refresh token on every refresh
    const newRefreshToken = crypto.randomBytes(64).toString("hex");
    session.refreshToken = hashToken(newRefreshToken);
    session.expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL);
    await session.save();

    res.cookie("refreshToken", newRefreshToken, {
      ...REFRESH_COOKIE_OPTIONS,
      maxAge: REFRESH_TOKEN_TTL,
    });

    const accessToken = jwt.sign(
      { userId: session.userId },
      process.env.ACCESS_TOKEN_SECRET,
      { expiresIn: ACCESS_TOKEN_TTL }
    );
    return res.status(200).json({ accessToken });
  } catch (error) {
    console.error("Error when calling refreshToken", error);
    return res.status(500).json({ message: "System error" });
  }
};
