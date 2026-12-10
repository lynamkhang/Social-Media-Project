import jwt from "jsonwebtoken";
import User from "../models/User.js";

export const verifyUserFromToken = async (token) => {
  const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
    algorithms: ["HS256"],
  });
  return User.findById(decoded.userId)
    .select("-passwordHash -avatarId -coverPhotoId -__v")
    .lean();
};

export const protectedRoute = async (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token =
    typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

  if (!token) {
    return res.status(401).json({ message: "Access token not found" });
  }

  let user;
  try {
    user = await verifyUserFromToken(token);
  } catch (err) {
    if (err?.name !== "TokenExpiredError") {
      console.error(
        JSON.stringify({
          level: "warn",
          event: "jwt_verify_failed",
          name: err?.name,
          path: req.originalUrl,
        }),
      );
    }
    return res
      .status(401)
      .json({ message: "Access token expired or incorrect" });
  }

  if (!user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  req.user = user;
  return next();
};
