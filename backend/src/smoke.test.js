import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { isValidObjectIdString, toPair } from "./utils/friendHelper.js";
import { buildCursor, escapeRegex, parseCursorFilter } from "./utils/pagination.js";
import { createRateLimit } from "./middlewares/rateLimit.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import {
  formatComment,
  getComments,
  getPostById,
  getPosts,
  normalizeCommentContent,
  sharePost,
  summarizeCommentReactions,
  toggleLike,
  createComment,
  updateComment,
  toggleHideComment,
  togglePinComment,
  reactComment,
  deleteComment,
} from "./controllers/postController.js";
import {
  editMessage,
  reactMessage,
  recallMessage,
  sendGroupMessage,
  togglePinMessage,
} from "./controllers/messageController.js";
import { formatNotification } from "./utils/notificationHelper.js";
import {
  acceptGroupInvite,
  declineGroupInvite,
  markNotificationsRead,
} from "./controllers/notificationController.js";
import {
  blockUser,
  deleteAccount,
  searchUsers,
  unblockUser,
  updateAvatar,
  updateProfile,
} from "./controllers/userController.js";
import { changePassword } from "./controllers/authController.js";
import { cancelFriendRequest } from "./controllers/friendController.js";
import {
  FEED_RANK_CONFIG,
  buildRankedCursor,
  parseRankedCursor,
  rankFeedPosts,
  scorePost,
} from "./utils/feedRanker.js";
import Post from "./models/Post.js";
import PostLike from "./models/PostLike.js";
import Friend from "./models/Friend.js";
import Block from "./models/Block.js";

test("isValidObjectIdString rejects 12-char strings and non-hex values", () => {
  assert.equal(isValidObjectIdString("507f1f77bcf86cd799439011"), true);
  assert.equal(isValidObjectIdString("nguyenvananh"), false); // 12-char username bug (H2)
  assert.equal(isValidObjectIdString("507f1f77bcf86cd79943901g"), false);
  assert.equal(isValidObjectIdString({ $ne: null }), false);
  assert.equal(isValidObjectIdString(null), false);
});

test("toPair returns canonical sorted string pair", () => {
  assert.deepEqual(toPair("bbb", "aaa"), ["aaa", "bbb"]);
  assert.deepEqual(toPair("aaa", "bbb"), ["aaa", "bbb"]);
});

test("cursor pagination builds and parses composite and legacy cursors", () => {
  const doc = {
    _id: "507f1f77bcf86cd799439011",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const cursor = buildCursor(doc);
  assert.equal(cursor, "2026-01-01T00:00:00.000Z|507f1f77bcf86cd799439011");

  const composite = parseCursorFilter(cursor);
  assert.equal(Array.isArray(composite.$or), true);
  assert.equal(composite.$or.length, 2);

  const legacy = parseCursorFilter("2026-01-01T00:00:00.000Z");
  assert.ok(legacy.createdAt.$lt instanceof Date);

  assert.equal(parseCursorFilter("not-a-date"), null);
  assert.equal(parseCursorFilter("2026-01-01T00:00:00.000Z|bad-id"), null);
});

test("createRateLimit enforces limit, sets Retry-After, and stays bounded under IP flood", () => {
  const limiter = createRateLimit(2, 60_000);
  const makeRes = () => {
    const headers = {};
    return {
      statusCode: 200,
      headers,
      body: null,
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
  };

  let nextCalls = 0;
  const req = { ip: "1.2.3.4", baseUrl: "/api/auth", path: "/signin" };
  limiter(req, makeRes(), () => nextCalls++);
  limiter(req, makeRes(), () => nextCalls++);
  assert.equal(nextCalls, 2);

  const blockedRes = makeRes();
  limiter(req, blockedRes, () => nextCalls++);
  assert.equal(nextCalls, 2);
  assert.equal(blockedRes.statusCode, 429);
  assert.ok(Number(blockedRes.headers["retry-after"]) >= 1);

  // Flood 10,500 distinct IPs — must finish quickly without OOM
  const start = Date.now();
  for (let i = 0; i < 10_500; i++) {
    limiter(
      { ip: `10.0.${(i >> 8) & 255}.${i & 255}`, baseUrl: "/api", path: "/x" },
      makeRes(),
      () => {},
    );
  }
  assert.ok(Date.now() - start < 2000);
});

test("errorHandler maps duplicate key 11000 to 409 and CastError to 400", () => {
  const makeRes = () => ({
    headersSent: false,
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });

  const req = { method: "POST", originalUrl: "/api/test" };

  const res11000 = makeRes();
  errorHandler({ code: 11000 }, req, res11000, () => {});
  assert.equal(res11000.statusCode, 409);

  const resCast = makeRes();
  errorHandler({ name: "CastError", path: "_id" }, req, resCast, () => {});
  assert.equal(resCast.statusCode, 400);

  const resLarge = makeRes();
  errorHandler({ type: "entity.too.large" }, req, resLarge, () => {});
  assert.equal(resLarge.statusCode, 413);
});

test("normalizeCommentContent trims valid text and rejects empty, non-string, or oversized input", () => {
  assert.deepEqual(normalizeCommentContent("  hello  "), { value: "hello" });
  assert.deepEqual(normalizeCommentContent("", true), { value: "" });
  assert.deepEqual(normalizeCommentContent(undefined, true), { value: "" });
  assert.ok(normalizeCommentContent("   ").error);
  assert.ok(normalizeCommentContent(null).error);
  assert.ok(normalizeCommentContent(123, true).error);
  assert.ok(normalizeCommentContent("a".repeat(2001)).error);
});

test("like and comment controllers reject invalid ObjectIds and bad payloads before DB access", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };

  const r1 = makeRes();
  await toggleLike({ params: { postId: "bad-id" }, body: {}, user }, r1);
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await toggleLike(
    { params: { postId: "507f1f77bcf86cd799439011" }, body: { liked: "yes" }, user },
    r2,
  );
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await createComment(
    { params: { postId: "507f1f77bcf86cd799439011" }, body: { content: "   " }, user },
    r3,
  );
  assert.equal(r3.statusCode, 400);

  const r4 = makeRes();
  await deleteComment(
    { params: { postId: "507f1f77bcf86cd799439011", commentId: "not-hex" }, user },
    r4,
  );
  assert.equal(r4.statusCode, 400);
});

test("formatComment falls back to author when userId is an unpopulated ObjectId", () => {
  const uid = new mongoose.Types.ObjectId();
  const fallback = {
    _id: uid,
    username: "khang",
    fullName: "Ly Nam Khang",
    avatarUrl: "https://res.cloudinary.com/demo/avatar.jpg",
  };
  const unpopulated = formatComment(
    { _id: "c1", userId: uid, content: "check", createdAt: "2026-12-14T00:00:00Z" },
    fallback,
  );
  assert.deepEqual(unpopulated.author, fallback);

  const populated = formatComment({
    _id: "c2",
    userId: { _id: uid, username: "khang", fullName: "Ly Nam Khang", avatarUrl: null },
    content: "ok",
    isHidden: true,
    createdAt: "2026-12-14T00:00:00Z",
  });
  assert.equal(populated.author.fullName, "Ly Nam Khang");
  assert.equal(populated.author.username, "khang");
  assert.equal(populated.isHidden, false);

  const ownerView = formatComment(
    {
      _id: "c2",
      userId: { _id: uid, username: "khang", fullName: "Ly Nam Khang", avatarUrl: null },
      content: "ok",
      isHidden: true,
      createdAt: "2026-12-14T00:00:00Z",
    },
    undefined,
    uid,
    null,
    true,
  );
  assert.equal(ownerView.isHidden, true);
});

test("formatNotification falls back safely for unpopulated ObjectId actorId and validates bad ids", async () => {
  const actorId = new mongoose.Types.ObjectId();
  const fallback = { _id: actorId, username: "alice", fullName: "Alice", avatarUrl: null };
  const formatted = formatNotification(
    {
      _id: "n1",
      type: "group_invite",
      actorId,
      conversationId: "507f1f77bcf86cd799439011",
      preview: "UIT Dev",
      status: "pending",
      read: false,
      createdAt: "2026-12-14T00:00:00Z",
    },
    fallback,
  );
  assert.deepEqual(formatted.actor, fallback);
  assert.equal(formatted.status, "pending");

  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };

  const r1 = makeRes();
  await acceptGroupInvite({ params: { notificationId: "bad-id" }, user }, r1);
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await declineGroupInvite({ params: { notificationId: "not-hex-12ch" }, user }, r2);
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await markNotificationsRead({ body: { notificationId: "bad" }, user }, r3);
  assert.equal(r3.statusCode, 400);
});

test("summarizeCommentReactions aggregates counts and tracks viewer reaction", () => {
  const uid1 = new mongoose.Types.ObjectId();
  const uid2 = new mongoose.Types.ObjectId();
  const summary = summarizeCommentReactions(
    [
      { userId: uid1, type: "love" },
      { userId: uid2, type: "love" },
      { userId: new mongoose.Types.ObjectId(), type: "haha" },
    ],
    uid1,
  );
  assert.deepEqual(summary, {
    reactions: { love: 2, haha: 1 },
    myReaction: "love",
  });
  assert.deepEqual(summarizeCommentReactions([], uid1), {
    reactions: {},
    myReaction: null,
  });
});

test("comment reply, reaction, and message reply reject invalid ids/types before DB", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };
  const validId = "507f1f77bcf86cd799439012";

  const r1 = makeRes();
  await createComment(
    { params: { postId: validId }, body: { content: "hi", parentId: "bad" }, user },
    r1,
  );
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await reactComment(
    { params: { postId: validId, commentId: validId }, body: { reaction: "invalid" }, user },
    r2,
  );
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await reactComment(
    { params: { postId: validId, commentId: "bad" }, body: { reaction: "like" }, user },
    r3,
  );
  assert.equal(r3.statusCode, 400);

  const r4 = makeRes();
  await sendGroupMessage(
    {
      body: { content: "hi", replyToId: "not-a-valid-id" },
      user,
      conversation: { _id: validId, participants: [] },
    },
    r4,
  );
  assert.equal(r4.statusCode, 400);

  const r5 = makeRes();
  await getPostById({ params: { postId: "not-hex" }, user }, r5);
  assert.equal(r5.statusCode, 400);

  const r6 = makeRes();
  await reactMessage({ params: { messageId: "bad" }, body: { reaction: "like" }, user }, r6);
  assert.equal(r6.statusCode, 400);

  const r7 = makeRes();
  await reactMessage({ params: { messageId: validId }, body: { reaction: "fire" }, user }, r7);
  assert.equal(r7.statusCode, 400);

  const r8 = makeRes();
  await updateComment({ params: { postId: validId, commentId: "bad" }, body: { content: "x" }, user }, r8);
  assert.equal(r8.statusCode, 400);

  const r9 = makeRes();
  await editMessage({ params: { messageId: validId }, body: { content: "   " }, user }, r9);
  assert.equal(r9.statusCode, 400);

  const r10 = makeRes();
  await recallMessage({ params: { messageId: validId }, body: { scope: "all" }, user }, r10);
  assert.equal(r10.statusCode, 400);

  const r11 = makeRes();
  await toggleHideComment({ params: { postId: validId, commentId: "bad" }, body: {}, user }, r11);
  assert.equal(r11.statusCode, 400);

  const r12 = makeRes();
  await toggleHideComment({ params: { postId: validId, commentId: validId }, body: { hidden: "yes" }, user }, r12);
  assert.equal(r12.statusCode, 400);

  const r13 = makeRes();
  await togglePinComment({ params: { postId: validId, commentId: "bad" }, body: {}, user }, r13);
  assert.equal(r13.statusCode, 400);

  const r14 = makeRes();
  await togglePinComment({ params: { postId: validId, commentId: validId }, body: { pinned: "yes" }, user }, r14);
  assert.equal(r14.statusCode, 400);

  const r15 = makeRes();
  await togglePinMessage({ params: { messageId: "bad" }, body: {}, user }, r15);
  assert.equal(r15.statusCode, 400);

  const r16 = makeRes();
  await togglePinMessage({ params: { messageId: validId }, body: { pinned: 1 }, user }, r16);
  assert.equal(r16.statusCode, 400);
});

test("createRateLimit preserves active lockouts under key flood and getComments rejects bad cursor", async () => {
  const makeRes = () => {
    const headers = {};
    return {
      statusCode: 200,
      headers,
      body: null,
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      status(c) {
        this.statusCode = c;
        return this;
      },
      json(b) {
        this.body = b;
        return this;
      },
    };
  };

  // Lock out attacker IP first
  const limiter = createRateLimit(1, 60_000);
  const attackerReq = { ip: "9.9.9.9", baseUrl: "/api/auth", path: "/signin" };
  limiter(attackerReq, makeRes(), () => {});
  const lockedBefore = makeRes();
  limiter(attackerReq, lockedBefore, () => {});
  assert.equal(lockedBefore.statusCode, 429);

  // Flood > MAX_BUCKETS unique keys
  for (let i = 0; i < 10_050; i++) {
    limiter({ ip: `10.0.${Math.floor(i / 256)}.${i % 256}`, baseUrl: "/api/auth", path: "/signin" }, makeRes(), () => {});
  }

  // Attacker must STILL be rate-limited (lockout bucket not evicted by fresh 1-hit keys)
  const lockedAfter = makeRes();
  limiter(attackerReq, lockedAfter, () => {});
  assert.equal(lockedAfter.statusCode, 429);

  // getComments must reject invalid cursor before DB access
  const badCursorRes = makeRes();
  await getComments(
    {
      params: { postId: "507f1f77bcf86cd799439012" },
      query: { cursor: "not-a-valid-cursor" },
      user: { _id: "507f1f77bcf86cd799439011" },
    },
    badCursorRes,
  );
  assert.equal(badCursorRes.statusCode, 400);
});

test("profile update, avatar, block, cancel request, and profile posts validate inputs before DB", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const uid = "507f1f77bcf86cd799439011";
  const user = { _id: uid };

  const rEmpty = makeRes();
  await updateProfile({ body: {}, user }, rEmpty);
  assert.equal(rEmpty.statusCode, 400);

  const rBadGender = makeRes();
  await updateProfile({ body: { gender: "robot" }, user }, rBadGender);
  assert.equal(rBadGender.statusCode, 400);

  const rBadPrivate = makeRes();
  await updateProfile({ body: { isPrivate: "yes" }, user }, rBadPrivate);
  assert.equal(rBadPrivate.statusCode, 400);

  const rFutureDob = makeRes();
  await updateProfile({ body: { dateOfBirth: "2999-01-01" }, user }, rFutureDob);
  assert.equal(rFutureDob.statusCode, 400);

  const rNoFile = makeRes();
  await updateAvatar({ file: null, user }, rNoFile);
  assert.equal(rNoFile.statusCode, 400);

  const rSelfBlock = makeRes();
  await blockUser({ params: { targetUserId: uid }, user }, rSelfBlock);
  assert.equal(rSelfBlock.statusCode, 400);

  const rBadBlock = makeRes();
  await blockUser({ params: { targetUserId: "bad" }, user }, rBadBlock);
  assert.equal(rBadBlock.statusCode, 400);

  const rBadUnblock = makeRes();
  await unblockUser({ params: { targetUserId: "bad" }, user }, rBadUnblock);
  assert.equal(rBadUnblock.statusCode, 400);

  const rBadCancel = makeRes();
  await cancelFriendRequest({ params: { requestId: "bad" }, user }, rBadCancel);
  assert.equal(rBadCancel.statusCode, 400);

  const rBadProfilePosts = makeRes();
  await getPosts({ query: { userId: "not-hex" }, user }, rBadProfilePosts);
  assert.equal(rBadProfilePosts.statusCode, 400);
});

test("escapeRegex, searchUsers, post search filters, and sharePost validate inputs before DB", async () => {
  assert.equal(escapeRegex("a+b*(c)?[d]"), "a\\+b\\*\\(c\\)\\?\\[d\\]");

  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };

  const rEmptySearch = makeRes();
  await searchUsers({ query: { q: "   " }, user }, rEmptySearch);
  assert.equal(rEmptySearch.statusCode, 200);
  assert.deepEqual(rEmptySearch.body, { users: [], nextCursor: null });

  const rLongSearch = makeRes();
  await searchUsers({ query: { q: "x".repeat(81) }, user }, rLongSearch);
  assert.equal(rLongSearch.statusCode, 400);

  const rBadSearchCursor = makeRes();
  await searchUsers({ query: { q: "an", cursor: "bad-cursor" }, user }, rBadSearchCursor);
  assert.equal(rBadSearchCursor.statusCode, 400);

  const rLongPostQ = makeRes();
  await getPosts({ query: { q: "x".repeat(101) }, user }, rLongPostQ);
  assert.equal(rLongPostQ.statusCode, 400);

  const rLongTag = makeRes();
  await getPosts({ query: { tag: "t".repeat(51) }, user }, rLongTag);
  assert.equal(rLongTag.statusCode, 400);

  const rBadShare = makeRes();
  await sharePost({ params: { postId: "not-hex" }, user }, rBadShare);
  assert.equal(rBadShare.statusCode, 400);
});

test("changePassword and deleteAccount reject invalid payloads before DB access", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };

  const r1 = makeRes();
  await changePassword({ body: { currentPassword: "", newPassword: "newpassword" }, user }, r1);
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await changePassword({ body: { currentPassword: "oldpassword", newPassword: "123" }, user }, r2);
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await changePassword({ body: { currentPassword: "oldpassword", newPassword: "a".repeat(73) }, user }, r3);
  assert.equal(r3.statusCode, 400);

  const r4 = makeRes();
  await changePassword({ body: { currentPassword: "samepass", newPassword: "samepass" }, user }, r4);
  assert.equal(r4.statusCode, 400);

  const r5 = makeRes();
  await deleteAccount({ body: {}, user }, r5);
  assert.equal(r5.statusCode, 400);

  const r6 = makeRes();
  await deleteAccount({ body: { password: 123456 }, user }, r6);
  assert.equal(r6.statusCode, 400);
});

test("feedRanker cursor roundtrip, validation, scoring, time decay, boosts, and lossless author diversity", () => {
  const nowMs = 1_765_771_200_000;

  // 1. Cursor roundtrip & invalid rejection
  const cursor = buildRankedCursor(nowMs, 15);
  assert.equal(cursor, `r:${nowMs}:15`);
  assert.deepEqual(parseRankedCursor(cursor), { asOfMs: nowMs, offset: 15 });

  assert.equal(parseRankedCursor("r:notanumber:0"), null);
  assert.equal(parseRankedCursor(`r:${nowMs}:-1`), null);
  assert.equal(parseRankedCursor(`r:${nowMs}:200`), null);
  assert.equal(parseRankedCursor(`r:${nowMs}:201`), null);
  assert.equal(parseRankedCursor(`r:${nowMs}:200+`), null);
  assert.equal(parseRankedCursor("r:0:0"), null);
  assert.equal(parseRankedCursor("2026-01-01T00:00:00.000Z|507f1f77bcf86cd799439011"), null);
  assert.equal(parseRankedCursor(null), null);
  assert.equal(parseRankedCursor(""), null);

  const baseCtx = {
    nowMs,
    viewerId: "viewer1",
    friendIdSet: new Set(["friend1"]),
    interestSet: new Set(["react", "nodejs"]),
  };

  // 2. Clock skew (createdAt 1h in the future) clamps ageHours to 0 -> finite positive score
  const futurePost = {
    _id: "p_future",
    userId: "stranger1",
    createdAt: new Date(nowMs + 3_600_000),
    likesCount: 2,
    commentsCount: 1,
    sharesCount: 0,
    tags: [],
  };
  const nowPost = {
    ...futurePost,
    _id: "p_now",
    createdAt: new Date(nowMs),
  };
  const futureScore = scorePost(futurePost, baseCtx);
  assert.equal(Number.isFinite(futureScore), true);
  assert.ok(futureScore > 0);
  assert.equal(futureScore, scorePost(nowPost, baseCtx));

  // 3. Friend (1.8x) + case-insensitive/whitespace-padded interest boost (1.25x) vs stranger
  const strangerPost = {
    _id: "p_stranger",
    userId: "stranger1",
    createdAt: new Date(nowMs - 3_600_000),
    likesCount: 5,
    commentsCount: 2,
    sharesCount: 1,
    tags: ["cooking"],
  };
  const friendInterestPost = {
    ...strangerPost,
    _id: "p_friend",
    userId: { _id: "friend1" },
    tags: ["  ReAcT  ", null, 123],
  };
  const strangerScore = scorePost(strangerPost, baseCtx);
  const friendInterestScore = scorePost(friendInterestPost, baseCtx);
  assert.ok(friendInterestScore > strangerScore * 2);

  // 4. Fresh post (1h old) beats stale post (72h old) with identical engagement
  const freshPost = {
    _id: "p_fresh",
    userId: "stranger1",
    createdAt: new Date(nowMs - 1 * 3_600_000),
    likesCount: 10,
    commentsCount: 3,
    sharesCount: 1,
    tags: [],
  };
  const stalePost = {
    ...freshPost,
    _id: "p_stale",
    createdAt: new Date(nowMs - 72 * 3_600_000),
  };
  assert.ok(scorePost(freshPost, baseCtx) > scorePost(stalePost, baseCtx));

  // 5. Own post (1.2x) beats identical stranger post & missing counts/tags default cleanly
  const minimalStranger = {
    _id: "p_min_stranger",
    userId: "stranger2",
    createdAt: new Date(nowMs - 2 * 3_600_000),
  };
  const minimalOwn = {
    _id: "p_min_own",
    userId: "viewer1",
    createdAt: new Date(nowMs - 2 * 3_600_000),
  };
  const minStrangerScore = scorePost(minimalStranger, baseCtx);
  const minOwnScore = scorePost(minimalOwn, baseCtx);
  assert.equal(Number.isFinite(minStrangerScore), true);
  assert.ok(Math.abs(minOwnScore / minStrangerScore - 1.2) < 1e-9);

  // 6. Author diversity spreads consecutive posts without losing any item
  const diversityInput = [
    { _id: "a1", userId: "authorA", createdAt: new Date(nowMs - 3_600_000), likesCount: 50 },
    { _id: "a2", userId: "authorA", createdAt: new Date(nowMs - 3_600_000), likesCount: 40 },
    { _id: "a3", userId: "authorA", createdAt: new Date(nowMs - 3_600_000), likesCount: 30 },
    { _id: "b1", userId: "authorB", createdAt: new Date(nowMs - 3_600_000), likesCount: 5 },
  ];
  const ranked = rankFeedPosts(diversityInput, baseCtx);
  assert.equal(ranked.length, 4);
  assert.deepEqual(
    ranked.map((p) => p._id),
    ["a1", "b1", "a2", "a3"],
  );
});

test("getPosts validates sort param and ranked cursor before DB access", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });
  const user = { _id: "507f1f77bcf86cd799439011" };

  const r1 = makeRes();
  await getPosts({ query: { sort: "popular" }, user }, r1);
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await getPosts({ query: { sort: { $ne: "latest" } }, user }, r2);
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await getPosts({ query: { sort: "ranked", cursor: "r:bad:0" }, user }, r3);
  assert.equal(r3.statusCode, 400);

  const r4 = makeRes();
  await getPosts(
    { query: { sort: "latest", cursor: "r:1700000000000:15" }, user },
    r4,
  );
  assert.equal(r4.statusCode, 400);

  const r5 = makeRes();
  await getPosts(
    {
      query: {
        sort: "ranked",
        userId: "507f1f77bcf86cd799439012",
        cursor: "r:1700000000000:15",
      },
      user,
    },
    r5,
  );
  assert.equal(r5.statusCode, 400);

  const r6 = makeRes();
  await getPosts(
    { query: { sort: "ranked", cursor: { $ne: null } }, user },
    r6,
  );
  assert.equal(r6.statusCode, 400);

  const r7 = makeRes();
  await getPosts({ query: { cursor: "r:1700000000000:15" }, user }, r7);
  assert.equal(r7.statusCode, 400);

  const r8 = makeRes();
  await getPosts(
    {
      query: {
        sort: "ranked",
        cursor: `r:1700000000000:${FEED_RANK_CONFIG.candidatePoolSize}`,
      },
      user,
    },
    r8,
  );
  assert.equal(r8.statusCode, 400);

  const r9 = makeRes();
  await getPosts(
    { query: { sort: "ranked", cursor: "r:8640000000000001:0" }, user },
    r9,
  );
  assert.equal(r9.statusCode, 400);
});

test("getPosts ranks candidate pool, paginates with r: cursor, hands off to chronological tail, and defaults to latest", async () => {
  const makeRes = () => ({
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  });

  const viewerId = "507f1f77bcf86cd799439011";
  const friendId = "507f1f77bcf86cd799439012";
  const strangerId = "507f1f77bcf86cd799439013";
  const nowMs = 1_765_771_200_000;

  const origFriendFind = Friend.find;
  const origBlockFind = Block.find;
  const origPostFind = Post.find;
  const origPostLikeFind = PostLike.find;

  let capturedPostQuery = null;
  let capturedPostLimit = null;
  let mockPosts = [];
  let mockLikedPostIds = [];

  try {
    Friend.find = () => ({
      select: () => ({
        lean: async () => [{ userA: viewerId, userB: friendId }],
      }),
    });
    Block.find = () => ({
      select: () => ({
        lean: async () => [],
      }),
    });
    Post.find = (query) => {
      capturedPostQuery = query;
      return {
        sort: () => ({
          limit: (n) => {
            capturedPostLimit = n;
            return {
              populate: () => ({
                lean: async () => mockPosts.slice(0, n),
              }),
            };
          },
        }),
      };
    };
    PostLike.find = () => ({
      select: () => ({
        lean: async () => mockLikedPostIds.map((id) => ({ postId: id })),
      }),
    });

    // 1. Ranked first page: boosts friend + matching interest, sets r: cursor, attaches isLiked
    const strangerPost = {
      _id: "507f1f77bcf86cd799439101",
      userId: { _id: strangerId, username: "stranger" },
      createdAt: new Date(nowMs - 1 * 3_600_000),
      likesCount: 1,
      commentsCount: 0,
      sharesCount: 0,
      tags: ["news"],
    };
    const friendInterestPost = {
      _id: "507f1f77bcf86cd799439102",
      userId: { _id: friendId, username: "friend" },
      createdAt: new Date(nowMs - 2 * 3_600_000),
      likesCount: 10,
      commentsCount: 3,
      sharesCount: 1,
      tags: ["React"],
    };
    const ownPost = {
      _id: "507f1f77bcf86cd799439103",
      userId: { _id: viewerId, username: "me" },
      createdAt: new Date(nowMs - 3 * 3_600_000),
      likesCount: 2,
      commentsCount: 0,
      sharesCount: 0,
      tags: [],
    };
    mockPosts = [strangerPost, friendInterestPost, ownPost];
    mockLikedPostIds = [friendInterestPost._id];

    const res1 = makeRes();
    await getPosts(
      {
        query: { sort: "ranked", limit: "2" },
        user: { _id: viewerId, interests: ["  react ", "", 42] },
      },
      res1,
    );
    assert.equal(res1.statusCode, 200);
    assert.equal(capturedPostLimit, FEED_RANK_CONFIG.candidatePoolSize);
    assert.equal(res1.body.posts.length, 2);
    assert.equal(res1.body.posts[0]._id, friendInterestPost._id);
    assert.equal(res1.body.posts[0].isLiked, true);
    assert.equal(res1.body.posts[1].isLiked, false);
    const parsedNext = parseRankedCursor(res1.body.nextCursor);
    assert.ok(parsedNext);
    assert.equal(parsedNext.offset, 2);

    // 2. Ranked second page using r: cursor (and missing user.interests): ends cleanly with null nextCursor
    const res2 = makeRes();
    await getPosts(
      {
        query: { sort: "ranked", limit: "2", cursor: res1.body.nextCursor },
        user: { _id: viewerId },
      },
      res2,
    );
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.posts.length, 1);
    assert.equal(res2.body.nextCursor, null);
    const snapshotClause = capturedPostQuery.$and.find((c) => c.createdAt?.$lte);
    assert.ok(snapshotClause);
    assert.equal(snapshotClause.createdAt.$lte.getTime(), parsedNext.asOfMs);

    // 3. Full pool tail hand-off: emits composite cursor of OLDEST candidate (candidates[poolSize - 1])
    const poolSize = FEED_RANK_CONFIG.candidatePoolSize;
    mockPosts = Array.from({ length: poolSize }, (_, i) => ({
      _id: `507f1f77bcf86cd79943${String(1000 + i).padStart(4, "0")}`,
      userId: { _id: i === poolSize - 1 ? friendId : strangerId },
      createdAt: new Date(nowMs - i * 60_000),
      // Give the oldest candidate huge engagement so it ranks #1, proving hand-off uses candidates[last] not ranked[last]
      likesCount: i === poolSize - 1 ? 10_000 : 0,
      commentsCount: 0,
      sharesCount: 0,
      tags: [],
    }));
    const oldestCandidate = mockPosts[poolSize - 1];
    mockLikedPostIds = [];

    const resTail = makeRes();
    await getPosts(
      {
        query: {
          sort: "ranked",
          limit: "20",
          cursor: buildRankedCursor(nowMs, poolSize - 20),
        },
        user: { _id: viewerId },
      },
      resTail,
    );
    assert.equal(resTail.statusCode, 200);
    assert.equal(resTail.body.posts.length, 20);
    assert.equal(resTail.body.nextCursor, buildCursor(oldestCandidate));

    // 4. Passing composite cursor back with sort=ranked enters chronological tail path
    mockPosts = [
      {
        _id: "507f1f77bcf86cd799439901",
        userId: { _id: strangerId },
        createdAt: new Date(nowMs - (poolSize + 1) * 60_000),
      },
    ];
    const resTailFollow = makeRes();
    await getPosts(
      {
        query: {
          sort: "ranked",
          limit: "10",
          cursor: resTail.body.nextCursor,
        },
        user: { _id: viewerId },
      },
      resTailFollow,
    );
    assert.equal(resTailFollow.statusCode, 200);
    assert.equal(capturedPostLimit, 11);
    assert.equal(resTailFollow.body.posts.length, 1);
    assert.equal(resTailFollow.body.nextCursor, null);

    // 5. Omitting sort defaults to chronological path (backward compatible)
    mockPosts = [strangerPost, friendInterestPost, ownPost];
    const resLatest = makeRes();
    await getPosts(
      { query: { limit: "2" }, user: { _id: viewerId } },
      resLatest,
    );
    assert.equal(resLatest.statusCode, 200);
    assert.equal(capturedPostLimit, 3);
    assert.deepEqual(
      resLatest.body.posts.map((p) => p._id),
      [strangerPost._id, friendInterestPost._id],
    );
    assert.equal(resLatest.body.nextCursor, buildCursor(friendInterestPost));
  } finally {
    Friend.find = origFriendFind;
    Block.find = origBlockFind;
    Post.find = origPostFind;
    PostLike.find = origPostLikeFind;
  }
});
