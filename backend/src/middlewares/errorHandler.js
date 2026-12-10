import multer from "multer";

// Both handlers must be registered AFTER all routes.
export const notFound = (req, res) => {
  return res.status(404).json({ message: "Route not found" });
};

// Express recognises an error handler by its 4 parameters, so `next` must stay
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  // Upload errors (file too large, too many files, unexpected field...)
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ message: err.message, code: err.code });
  }

  // Malformed JSON body from express.json()
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Invalid JSON body" });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "Payload too large" });
  }

  if (err.name === "CastError") {
    return res.status(400).json({ message: `Invalid ${err.path}` });
  }

  if (err.name === "ValidationError") {
    return res.status(400).json({
      message: "Validation failed",
      errors: Object.values(err.errors).map((e) => e.message),
    });
  }

  if (err.code === 11000) {
    return res.status(409).json({ message: "Resource already exists" });
  }

  // Errors thrown on purpose with a 4xx status (e.g. multer fileFilter)
  const status = err.status || err.statusCode;
  if (status >= 400 && status < 500) {
    return res.status(status).json({ message: err.message });
  }

  console.error(
    JSON.stringify({
      level: "error",
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      status: 500,
      message: err?.message,
      stack: process.env.NODE_ENV === "production" ? undefined : err?.stack,
    }),
  );
  return res.status(500).json({ message: "System error" });
};
