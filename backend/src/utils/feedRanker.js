export const FEED_RANK_CONFIG = {
  candidatePoolSize: 200,
  gravity: 1.5,
  ageOffsetHours: 2,
  weights: { base: 1, like: 2, comment: 4, share: 5 },
  boosts: { friend: 1.8, own: 1.2, stranger: 1.0, interest: 1.25 },
  maxConsecutiveByAuthor: 1,
};

const MS_PER_HOUR = 3_600_000;
const CURSOR_PATTERN = /^r:(\d+):(\d+)$/;

const extractAuthorId = (post) => {
  const raw = post?.userId?._id ?? post?.userId;
  return raw !== undefined && raw !== null ? String(raw) : "";
};

const toNonNegativeCount = (value) => {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const toCreatedMs = (createdAt) => {
  const ms = new Date(createdAt).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};

const normalizeContext = (ctx = {}) => ({
  nowMs: Number.isFinite(ctx.nowMs) ? ctx.nowMs : Date.now(),
  viewerId: ctx.viewerId !== undefined && ctx.viewerId !== null ? String(ctx.viewerId) : "",
  friendIdSet: ctx.friendIdSet instanceof Set ? ctx.friendIdSet : new Set(),
  interestSet: ctx.interestSet instanceof Set ? ctx.interestSet : new Set(),
});

const hasMatchingInterest = (tags, interestSet) => {
  if (interestSet.size === 0 || !Array.isArray(tags)) return false;
  return tags.some(
    (tag) => typeof tag === "string" && interestSet.has(tag.trim().toLowerCase()),
  );
};

/**
 * Build a snapshot offset cursor for ranked feeds ("r:<asOfMs>:<offset>").
 */
export const buildRankedCursor = (asOfMs, offset) =>
  `r:${Math.trunc(asOfMs)}:${Math.trunc(offset)}`;

/**
 * Parse and strictly validate a ranked feed cursor ("r:<asOfMs>:<offset>").
 * Returns { asOfMs, offset } or null when malformed or out of bounds.
 */
export const parseRankedCursor = (
  cursor,
  maxOffset = FEED_RANK_CONFIG.candidatePoolSize,
) => {
  if (typeof cursor !== "string") return null;
  const match = CURSOR_PATTERN.exec(cursor);
  if (!match) return null;

  const asOfMs = Number(match[1]);
  const offset = Number(match[2]);

  if (!Number.isSafeInteger(asOfMs) || asOfMs <= 0) return null;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= maxOffset) {
    return null;
  }

  return { asOfMs, offset };
};

const scorePostNormalized = (post, authorId, createdMs, ctx) => {
  const { weights, boosts, ageOffsetHours, gravity } = FEED_RANK_CONFIG;
  const engagement =
    weights.base +
    weights.like * toNonNegativeCount(post?.likesCount) +
    weights.comment * toNonNegativeCount(post?.commentsCount) +
    weights.share * toNonNegativeCount(post?.sharesCount);

  const ageHours = Number.isFinite(createdMs)
    ? Math.max(0, (ctx.nowMs - createdMs) / MS_PER_HOUR)
    : 0;

  const relationshipBoost =
    authorId && authorId === ctx.viewerId
      ? boosts.own
      : ctx.friendIdSet.has(authorId)
        ? boosts.friend
        : boosts.stranger;

  const interestBoost = hasMatchingInterest(post?.tags, ctx.interestSet)
    ? boosts.interest
    : 1.0;

  return (
    (engagement / Math.pow(ageHours + ageOffsetHours, gravity)) *
    relationshipBoost *
    interestBoost
  );
};

/**
 * Compute time-decay heuristic score for a single post in the viewer's context.
 */
export const scorePost = (post, ctx) => {
  const normalizedCtx = normalizeContext(ctx);
  return scorePostNormalized(
    post,
    extractAuthorId(post),
    toCreatedMs(post?.createdAt),
    normalizedCtx,
  );
};

/**
 * Rank candidate posts by score DESC (tie-broken by createdAt DESC, _id DESC)
 * and apply a lossless greedy author-diversity spacing pass.
 */
export const rankFeedPosts = (posts, ctx) => {
  if (!Array.isArray(posts) || posts.length === 0) return [];

  const normalizedCtx = normalizeContext(ctx);
  const remaining = posts.map((post) => {
    const authorId = extractAuthorId(post);
    const createdMs = toCreatedMs(post?.createdAt);
    const score = scorePostNormalized(post, authorId, createdMs, normalizedCtx);
    return {
      post,
      score,
      authorId,
      createdMs: Number.isFinite(createdMs) ? createdMs : 0,
      idStr: post?._id !== undefined && post?._id !== null ? String(post._id) : "",
    };
  });

  remaining.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs;
    if (b.idStr > a.idStr) return 1;
    if (b.idStr < a.idStr) return -1;
    return 0;
  });

  const ranked = [];
  let lastAuthorId = null;
  let consecutiveCount = 0;

  while (remaining.length > 0) {
    let pickIdx = remaining.findIndex(
      (item) =>
        item.authorId !== lastAuthorId ||
        consecutiveCount < FEED_RANK_CONFIG.maxConsecutiveByAuthor,
    );
    if (pickIdx === -1) pickIdx = 0;

    const [picked] = remaining.splice(pickIdx, 1);
    ranked.push(picked.post);

    if (picked.authorId === lastAuthorId) {
      consecutiveCount += 1;
    } else {
      lastAuthorId = picked.authorId;
      consecutiveCount = 1;
    }
  }

  return ranked;
};
