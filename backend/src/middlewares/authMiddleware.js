import jwt from "jsonwebtoken";
import User from "../models/User.js";

export const verifyUserFromToken = async (token) => {
  const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
  return User.findById(decoded.userId).select("-passwordHash").lean();
};

// authorization
export const protectedRoute = async (req, res, next) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({ message: "Access token not found" });
    }

    let user;
    try {
      user = await verifyUserFromToken(token);
    } catch (err) {
      if (err?.name !== "TokenExpiredError") {
        console.error(err);
      }
      return res
        .status(401)
        .json({ message: "Access token expired or incorrect" });
    }

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    req.user = user;
    return next();
  } catch (error) {
    console.error("Error when JWT authorize in authMiddleware", error);
    return res.status(500).json({ message: "System error" });
  }
};
