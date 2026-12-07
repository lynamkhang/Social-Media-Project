// in-memory fixed-window rate limiter; swap to Redis store when scaling horizontally
const MAX_BUCKETS = 1000;

export const createRateLimit = (maxAttempts, windowMs = 15 * 60 * 1000) => {
  const buckets = new Map();

  return (req, res, next) => {
    const now = Date.now();
    if (buckets.size > MAX_BUCKETS) {
      for (const [k, v] of buckets) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }

    const key = `${req.user?._id ?? req.ip}:${req.baseUrl}${req.path}`;
    const entry = buckets.get(key);

    if (!entry || now > entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxAttempts) {
      return res
        .status(429)
        .json({ message: "Too many attempts, please try again later" });
    }

    entry.count += 1;
    return next();
  };
};
