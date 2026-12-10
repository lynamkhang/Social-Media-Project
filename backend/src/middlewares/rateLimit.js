const MAX_BUCKETS = 10_000;

export const createRateLimit = (
  maxAttempts,
  windowMs = 15 * 60 * 1000,
  { perRoute = true } = {},
) => {
  const buckets = new Map();

  return (req, res, next) => {
    const now = Date.now();

    // Opportunistically evict the oldest entry if expired (Map preserves insertion order)
    const oldest = buckets.entries().next().value;
    if (oldest && now > oldest[1].resetAt) {
      buckets.delete(oldest[0]);
    }

    const identity = req.user?._id?.toString() ?? req.ip;
    const key = perRoute ? `${identity}:${req.baseUrl}${req.path}` : identity;
    const entry = buckets.get(key);

    if (!entry || now > entry.resetAt) {
      if (entry) buckets.delete(key);
      // Hard cap prevents unbounded memory growth and O(N) sweeps under IP spoofing
      while (buckets.size >= MAX_BUCKETS) {
        buckets.delete(buckets.keys().next().value);
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxAttempts) {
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
