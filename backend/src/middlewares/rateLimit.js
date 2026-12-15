// ponytail: in-memory Maps per process; switch to Redis store if running multiple backend instances
const MAX_BUCKETS = 10_000;

export const createRateLimit = (
  maxAttempts,
  windowMs = 15 * 60 * 1000,
  { perRoute = true } = {},
) => {
  const buckets = new Map();
  // Separate map keeps active 429 lockouts immune to FIFO eviction under single-hit IP floods
  const lockedBuckets = new Map();

  const evictIfNeeded = (map, now) => {
    const oldest = map.entries().next().value;
    if (oldest && now > oldest[1].resetAt) {
      map.delete(oldest[0]);
    }
    while (map.size >= MAX_BUCKETS) {
      map.delete(map.keys().next().value);
    }
  };

  return (req, res, next) => {
    const now = Date.now();
    const identity = req.user?._id?.toString() ?? req.ip;
    const key = perRoute ? `${identity}:${req.baseUrl}${req.path}` : identity;

    const locked = lockedBuckets.get(key);
    if (locked) {
      if (now <= locked.resetAt) {
        const retryAfterSec = Math.max(1, Math.ceil((locked.resetAt - now) / 1000));
        res.setHeader("Retry-After", String(retryAfterSec));
        return res
          .status(429)
          .json({ message: "Too many attempts, please try again later" });
      }
      lockedBuckets.delete(key);
    }

    const entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      if (entry) buckets.delete(key);
      evictIfNeeded(buckets, now);
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxAttempts) {
      buckets.delete(key);
      evictIfNeeded(lockedBuckets, now);
      lockedBuckets.set(key, entry);
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res
        .status(429)
        .json({ message: "Too many attempts, please try again later" });
    }

    entry.count += 1;
    return next();
  };
};
