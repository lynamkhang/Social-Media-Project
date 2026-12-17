import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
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
import { changePassword, signUp } from "./controllers/authController.js";
import { cancelFriendRequest } from "./controllers/friendController.js";
import {
  FEED_RANK_CONFIG,
  buildRankedCursor,
  parseRankedCursor,
  rankFeedPosts,
  scorePost,
} from "./utils/feedRanker.js";
import {
  UIT_PERIODS,
  CANONICAL_SEMESTER_RE,
  MAX_PARSED_ROWS,
  MAX_XLSX_XML_BYTES,
  isValidSemester,
  isValidDateStr,
  getDayOfWeekFromDate,
  addDaysToDateStr,
  daysBetween,
  isEntryActiveOnDate,
  detectSemesterFromInput,
  parseScheduleFile,
} from "./utils/scheduleParser.js";
import Post from "./models/Post.js";
import PostLike from "./models/PostLike.js";
import Friend from "./models/Friend.js";
import Block from "./models/Block.js";
import User from "./models/User.js";
import Notification, { NOTIFICATION_TYPES } from "./models/Notification.js";
import ScheduleEntry from "./models/ScheduleEntry.js";
import ScheduleNotice from "./models/ScheduleNotice.js";
import ScheduleOverride from "./models/ScheduleOverride.js";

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

test("scheduleParser validates UIT utilities and parses .ics, .csv, .xlsx with security guards", () => {
  // 1. Constants & period schedule
  assert.equal(UIT_PERIODS.length, 11);
  assert.equal(Object.isFrozen(UIT_PERIODS), true);
  assert.deepEqual(UIT_PERIODS[0], { period: 1, start: "07:30", end: "08:15" });
  assert.deepEqual(UIT_PERIODS[3], { period: 4, start: "10:00", end: "10:45" });
  assert.deepEqual(UIT_PERIODS[5], { period: 6, start: "13:00", end: "13:45" });
  assert.deepEqual(UIT_PERIODS[8], { period: 9, start: "15:30", end: "16:15" });
  assert.deepEqual(UIT_PERIODS[10], { period: 11, start: "17:00", end: "17:45" });
  assert.equal(CANONICAL_SEMESTER_RE.test("HK1 2024-2025"), true);
  assert.equal(MAX_PARSED_ROWS, 200);
  assert.equal(MAX_XLSX_XML_BYTES, 10 * 1024 * 1024);

  // 2. Semester & strict calendar date helpers
  assert.equal(isValidSemester("HK1 2024-2025"), true);
  assert.equal(isValidSemester("HK2 2025-2026"), true);
  assert.equal(isValidSemester("HK3 2024-2025"), true);
  assert.equal(isValidSemester("HK1 2024-2026"), false);
  assert.equal(isValidSemester("HK4 2024-2025"), false);
  assert.equal(isValidSemester("Học kỳ 1"), false);
  assert.equal(isValidSemester(null), false);

  assert.equal(isValidDateStr("2024-02-29"), true);
  assert.equal(isValidDateStr("2025-02-29"), false);
  assert.equal(isValidDateStr("2024-02-31"), false);
  assert.equal(isValidDateStr("2024-04-31"), false);
  assert.equal(isValidDateStr("2024-09-03"), true);
  assert.equal(isValidDateStr("2024-9-3"), false);
  assert.equal(isValidDateStr(null), false);

  assert.equal(getDayOfWeekFromDate("2024-09-02"), 2); // Monday = Thứ 2
  assert.equal(getDayOfWeekFromDate("2024-09-03"), 3); // Tuesday = Thứ 3
  assert.equal(getDayOfWeekFromDate("2024-09-07"), 7); // Saturday = Thứ 7
  assert.equal(getDayOfWeekFromDate("2024-09-08"), 8); // Sunday = Chủ nhật

  assert.equal(addDaysToDateStr("2024-02-28", 1), "2024-02-29");
  assert.equal(addDaysToDateStr("2024-12-31", 1), "2025-01-01");
  assert.equal(addDaysToDateStr("2024-09-08", -6), "2024-09-02");
  assert.equal(daysBetween("2024-09-02", "2024-09-16"), 14);
  assert.equal(daysBetween("2024-09-02", "2024-09-09"), 7);
  assert.equal(daysBetween("2024-09-16", "2024-09-02"), -14);

  // 3. detectSemesterFromInput
  assert.equal(detectSemesterFromInput("TKB_HK1_2024-2025.ics", null), "HK1 2024-2025");
  assert.equal(detectSemesterFromInput("HK2 2025-2026.csv", "2024-09-03"), "HK2 2025-2026");
  assert.equal(detectSemesterFromInput("schedule.csv", "2024-09-03"), "HK1 2024-2025");
  assert.equal(detectSemesterFromInput("schedule.csv", "2025-01-10"), "HK1 2024-2025");
  assert.equal(detectSemesterFromInput("schedule.csv", "2025-02-17"), "HK2 2024-2025");
  assert.equal(detectSemesterFromInput("schedule.csv", "2025-07-05"), "HK3 2024-2025");
  assert.equal(isValidSemester(detectSemesterFromInput("unknown.csv", null)), true);

  // 4. isEntryActiveOnDate (weekly, date bounds, biweekly INTERVAL=2)
  const biweeklyEntry = {
    dayOfWeek: 3,
    startDate: "2024-09-03",
    endDate: "2024-10-01",
    intervalWeeks: 2,
  };
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-09-03"), true);  // week 0
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-09-10"), false); // week 1 (off)
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-09-17"), true);  // week 2 (on)
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-09-18"), false); // wrong day
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-08-20"), false); // before startDate
  assert.equal(isEntryActiveOnDate(biweeklyEntry, "2024-10-15"), false); // after endDate

  const undatedWeekly = { dayOfWeek: 2, startDate: null, endDate: null, intervalWeeks: 1 };
  assert.equal(isEntryActiveOnDate(undatedWeekly, "2024-09-02"), true);
  assert.equal(isEntryActiveOnDate(undatedWeekly, "2024-09-03"), false);

  // 5. Real UIT Portal .ics (BOM, folded line, empty LOCATION, missing GV, Sunday Tiết 11-11, INTERVAL=2, SUMMARY/DTSTART fallback)
  const icsText =
    "\uFEFFBEGIN:VCALENDAR\r\n" +
    "VERSION:2.0\r\n" +
    "PRODID:-//UIT Portal//Lich giang day//VI\r\n" +
    "BEGIN:VEVENT\r\n" +
    "UID:uit-ie224-p11@uit.edu.vn\r\n" +
    "DTSTART:20240903T130000\r\n" +
    "DTEND:20240903T161500\r\n" +
    "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20241207T235959\r\n" +
    "SUMMARY:Phân tích thiết kế hướng đối tượng (IE224.P11.CNCL)\r\n" +
    "LOCATION:B3.12\\, Khu A\r\n" +
    "DESCRIPTION:Mã lớp: IE224.P11.CNCL\\nMôn: IE224 - Phân tích thiết kế\r\n" +
    "  hướng đối tượng\\nTiết 6-9\\nGV: Nguyễn Văn A\\; ThS\r\n" +
    "BEGIN:VALARM\r\n" +
    "ACTION:DISPLAY\r\n" +
    "DESCRIPTION:Nhắc lịch học\r\n" +
    "END:VALARM\r\n" +
    "END:VEVENT\r\n" +
    "BEGIN:VEVENT\r\n" +
    "UID:uit-ie309-p11@uit.edu.vn\r\n" +
    "DTSTART:20240908T170000\r\n" +
    "DTEND:20240908T174500\r\n" +
    "RRULE:FREQ=WEEKLY;UNTIL=20241208T235959\r\n" +
    "SUMMARY:Thực tập doanh nghiệp (IE309.P11.CNCL)\r\n" +
    "LOCATION:\r\n" +
    "DESCRIPTION:Mã lớp: IE309.P11.CNCL\\nMôn: IE309 - Thực tập doanh nghiệp\\nTiết 11-11\r\n" +
    "END:VEVENT\r\n" +
    "BEGIN:VEVENT\r\n" +
    "UID:uit-it001-fallback@uit.edu.vn\r\n" +
    "DTSTART:20240904T073000\r\n" +
    "DTEND:20240904T094500\r\n" +
    "SUMMARY:Nhập môn lập trình (IT001.P12)\r\n" +
    "LOCATION:C101\r\n" +
    "DESCRIPTION:Lịch học bổ sung\r\n" +
    "END:VEVENT\r\n" +
    "END:VCALENDAR\r\n";

  const icsParsed = parseScheduleFile(Buffer.from(icsText, "utf8"), "TKB_HK1_2024-2025.ics");
  assert.equal(icsParsed.source, "ics");
  assert.equal(icsParsed.detectedSemester, "HK1 2024-2025");
  assert.deepEqual(icsParsed.errors, []);
  assert.equal(icsParsed.entries.length, 3);
  assert.deepEqual(icsParsed.entries[0], {
    courseCode: "IE224",
    classCode: "IE224.P11.CNCL",
    courseName: "Phân tích thiết kế hướng đối tượng",
    dayOfWeek: 3,
    startPeriod: 6,
    endPeriod: 9,
    room: "B3.12, Khu A",
    lecturer: "Nguyễn Văn A; ThS",
    startDate: "2024-09-03",
    endDate: "2024-12-07",
    intervalWeeks: 2,
    externalUid: "uit-ie224-p11@uit.edu.vn",
  });
  assert.deepEqual(icsParsed.entries[1], {
    courseCode: "IE309",
    classCode: "IE309.P11.CNCL",
    courseName: "Thực tập doanh nghiệp",
    dayOfWeek: 8,
    startPeriod: 11,
    endPeriod: 11,
    room: "",
    lecturer: "",
    startDate: "2024-09-08",
    endDate: "2024-12-08",
    intervalWeeks: 1,
    externalUid: "uit-ie309-p11@uit.edu.vn",
  });
  assert.deepEqual(icsParsed.entries[2], {
    courseCode: "IT001",
    classCode: "IT001.P12",
    courseName: "Nhập môn lập trình",
    dayOfWeek: 4,
    startPeriod: 1,
    endPeriod: 3,
    room: "C101",
    lecturer: "",
    startDate: "2024-09-04",
    endDate: "2024-09-04",
    intervalWeeks: 1,
    externalUid: "uit-it001-fallback@uit.edu.vn",
  });

  // 6. Semicolon UTF-8 BOM Vietnamese .csv (concatenated 123 / 6789 periods, DD/MM/YYYY, quoted fields)
  const csvText =
    "\uFEFFMã lớp;Tên môn học;Thứ;Tiết;Phòng;Giảng viên;Ngày BĐ;Ngày KT;Cách tuần\r\n" +
    'IT002.P11.CNCL;"Lập trình; ""OOP""";Thứ 2;123;B4.02;Trần Thị B;02/09/2024;02/12/2024;1\r\n' +
    "NT106.P12;Lập trình mạng;CN;6789;E5.1;;08-09-2024;08-12-2024;2\r\n" +
    "SS004.P11;Kỹ năng nghề nghiệp;Thu;1,2,3;A101;;;;\r\n";

  const csvParsed = parseScheduleFile(Buffer.from(csvText, "utf8"), "lich_hoc.csv");
  assert.equal(csvParsed.source, "csv");
  assert.equal(csvParsed.detectedSemester, "HK1 2024-2025");
  assert.deepEqual(csvParsed.errors, []);
  assert.equal(csvParsed.entries.length, 3);
  assert.deepEqual(csvParsed.entries[0], {
    courseCode: "IT002",
    classCode: "IT002.P11.CNCL",
    courseName: 'Lập trình; "OOP"',
    dayOfWeek: 2,
    startPeriod: 1,
    endPeriod: 3,
    room: "B4.02",
    lecturer: "Trần Thị B",
    startDate: "2024-09-02",
    endDate: "2024-12-02",
    intervalWeeks: 1,
    externalUid: null,
  });
  assert.equal(csvParsed.entries[1].dayOfWeek, 8);
  assert.equal(csvParsed.entries[1].startPeriod, 6);
  assert.equal(csvParsed.entries[1].endPeriod, 9);
  assert.equal(csvParsed.entries[1].startDate, "2024-09-08");
  assert.equal(csvParsed.entries[1].endDate, "2024-12-08");
  assert.equal(csvParsed.entries[1].intervalWeeks, 2);
  assert.equal(csvParsed.entries[2].dayOfWeek, 5);
  assert.equal(csvParsed.entries[2].startPeriod, 1);
  assert.equal(csvParsed.entries[2].endPeriod, 3);
  assert.equal(csvParsed.entries[2].startDate, null);

  // 7. Minimal real .xlsx built with zlib.deflateRawSync (workbook + rels + sharedStrings + inlineStr + sparse cells + Excel serial dates)
  const buildZip = (files) => {
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (const { name, content, method = 8 } of files) {
      const nameBuf = Buffer.from(name, "utf8");
      const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
      const compBuf = method === 8 ? zlib.deflateRawSync(rawBuf) : rawBuf;
      const crc = zlib.crc32(rawBuf);

      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(method, 8);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(compBuf.length, 18);
      local.writeUInt32LE(rawBuf.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(method, 10);
      cd.writeUInt32LE(crc, 16);
      cd.writeUInt32LE(compBuf.length, 20);
      cd.writeUInt32LE(rawBuf.length, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);

      localParts.push(local, nameBuf, compBuf);
      cdParts.push(cd, nameBuf);
      offset += local.length + nameBuf.length + compBuf.length;
    }

    const cdBuf = Buffer.concat(cdParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);

    return Buffer.concat([...localParts, cdBuf, eocd]);
  };

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="TKB" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const relsXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
  const sharedStringsXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    "<si><t>Mã lớp</t></si>" +
    "<si><t>Tên môn</t></si>" +
    "<si><t>Thứ</t></si>" +
    "<si><t>Tiết</t></si>" +
    "<si><t>Phòng</t></si>" +
    "<si><t>Ngày BĐ</t></si>" +
    "<si><t>Ngày KT</t></si>" +
    "<si><t>SE104.P11</t></si>" +
    "<si><r><t>Nhập môn </t></r><r><t>CNPM &amp; Agile</t></r></si>" +
    "</sst>";
  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    '<row r="1">' +
    '<c r="A1" t="s"><v>0</v></c>' +
    '<c r="B1" t="s"><v>1</v></c>' +
    '<c r="C1" t="s"><v>2</v></c>' +
    '<c r="D1" t="s"><v>3</v></c>' +
    '<c r="E1" t="s"><v>4</v></c>' +
    '<c r="F1" t="s"><v>5</v></c>' +
    '<c r="G1" t="s"><v>6</v></c>' +
    "</row>" +
    '<row r="2"/>' +
    '<row r="3">' +
    '<c r="A3" t="s"><v>7</v></c>' +
    '<c r="B3" t="s"><v>8</v></c>' +
    '<c r="C3"><v>3</v></c>' +
    '<c r="D3" t="inlineStr"><is><t>6-9</t></is></c>' +
    '<c r="E3"/>' +
    '<c r="F3"><v>45538</v></c>' +
    '<c r="G3"><v>45633</v></c>' +
    "</row>" +
    "</sheetData></worksheet>";

  const xlsxBuf = buildZip([
    { name: "xl/workbook.xml", content: workbookXml, method: 0 },
    { name: "xl/_rels/workbook.xml.rels", content: relsXml },
    { name: "xl/sharedStrings.xml", content: sharedStringsXml },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);

  const xlsxParsed = parseScheduleFile(xlsxBuf, "tkb.xlsx");
  assert.equal(xlsxParsed.source, "xlsx");
  assert.equal(xlsxParsed.detectedSemester, "HK1 2024-2025");
  assert.deepEqual(xlsxParsed.errors, []);
  assert.equal(xlsxParsed.entries.length, 1);
  assert.deepEqual(xlsxParsed.entries[0], {
    courseCode: "SE104",
    classCode: "SE104.P11",
    courseName: "Nhập môn CNPM & Agile",
    dayOfWeek: 3,
    startPeriod: 6,
    endPeriod: 9,
    room: "",
    lecturer: "",
    startDate: "2024-09-03",
    endDate: "2024-12-07",
    intervalWeeks: 1,
    externalUid: null,
  });

  // 8. Security & limit rejections (all status === 400)
  const ole2Buf = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const expectedXlsMsg =
    "File .xls cũ chưa được hỗ trợ. Vui lòng lưu lại thành .xlsx/.csv hoặc xuất .ics từ UIT Portal.";
  assert.throws(
    () => parseScheduleFile(ole2Buf, "TKB.xls"),
    (err) => err.status === 400 && err.message === expectedXlsMsg,
  );
  assert.throws(
    () => parseScheduleFile(ole2Buf, "renamed_legacy.xlsx"),
    (err) => err.status === 400 && err.message === expectedXlsMsg,
  );

  assert.throws(
    () => parseScheduleFile(Buffer.from("hello"), "tkb.pdf"),
    (err) => err.status === 400,
  );

  assert.throws(
    () => parseScheduleFile(Buffer.from("not-a-zip"), "corrupt.xlsx"),
    (err) => err.status === 400,
  );

  // Zip-bomb: single entry > MAX_XLSX_XML_BYTES and cumulative multi-entry > MAX_XLSX_XML_BYTES
  const bombSheet = Buffer.alloc(MAX_XLSX_XML_BYTES + 4096, 0x20);
  const bombXlsx = buildZip([
    { name: "xl/worksheets/sheet1.xml", content: bombSheet, method: 8 },
  ]);
  assert.throws(
    () => parseScheduleFile(bombXlsx, "bomb.xlsx"),
    (err) => err.status === 400,
  );
  const halfPlusBuf = Buffer.alloc(Math.floor(MAX_XLSX_XML_BYTES / 2) + 4096, 0x20);
  const cumulativeBombXlsx = buildZip([
    { name: "xl/sharedStrings.xml", content: halfPlusBuf, method: 8 },
    { name: "xl/worksheets/sheet1.xml", content: halfPlusBuf, method: 8 },
  ]);
  assert.throws(
    () => parseScheduleFile(cumulativeBombXlsx, "cumulative_bomb.xlsx"),
    (err) => err.status === 400,
  );

  // > 200 parsed entries rejection
  const manyRowsCsv = [
    "classCode,courseName,dayOfWeek,periods",
    ...Array.from(
      { length: MAX_PARSED_ROWS + 1 },
      (_, i) => `CS${i}.P11,Mon ${i},2,1-3`,
    ),
  ].join("\n");
  assert.throws(
    () => parseScheduleFile(Buffer.from(manyRowsCsv, "utf8"), "too_many.csv"),
    (err) => err.status === 400,
  );

  // 9. Missing required CSV headers fail fast & malformed multi-row / multi-VEVENT inputs stay bounded
  const unrelatedCsv =
    "foo,bar,baz\n" + "1,2,3\n".repeat(100);
  const unrelatedParsed = parseScheduleFile(
    Buffer.from(unrelatedCsv, "utf8"),
    "unrelated.csv",
  );
  assert.deepEqual(unrelatedParsed.entries, []);
  assert.equal(unrelatedParsed.errors.length, 1);
  assert.match(unrelatedParsed.errors[0], /Thiếu cột bắt buộc/);

  const hugeInvalidCsv =
    "classCode,courseName,dayOfWeek,periods\n" +
    "BAD,Test,invalid,invalid\n".repeat(MAX_PARSED_ROWS + 300);
  assert.throws(
    () => parseScheduleFile(Buffer.from(hugeInvalidCsv, "utf8"), "bad_many.csv"),
    (err) => err.status === 400,
  );

  const boundedInvalidCsv =
    "classCode,courseName,dayOfWeek,periods\n" +
    "BAD,Test,invalid,invalid\n".repeat(80);
  const boundedCsvParsed = parseScheduleFile(
    Buffer.from(boundedInvalidCsv, "utf8"),
    "bad_80.csv",
  );
  assert.deepEqual(boundedCsvParsed.entries, []);
  assert.equal(boundedCsvParsed.errors.length, 51);

  const hugeEmptyVeventsIcs =
    "BEGIN:VCALENDAR\r\n" +
    "BEGIN:VEVENT\r\nEND:VEVENT\r\n".repeat(MAX_PARSED_ROWS + 300) +
    "END:VCALENDAR\r\n";
  assert.throws(
    () => parseScheduleFile(Buffer.from(hugeEmptyVeventsIcs, "utf8"), "bad_many.ics"),
    (err) => err.status === 400,
  );

  const boundedEmptyVeventsIcs =
    "BEGIN:VCALENDAR\r\n" +
    "BEGIN:VEVENT\r\nEND:VEVENT\r\n".repeat(80) +
    "END:VCALENDAR\r\n";
  const boundedIcsParsed = parseScheduleFile(
    Buffer.from(boundedEmptyVeventsIcs, "utf8"),
    "bad_80.ics",
  );
  assert.deepEqual(boundedIcsParsed.entries, []);
  assert.equal(boundedIcsParsed.errors.length, 51);
});

test("signUp rejects invalid role payloads with 400 before DB access", async () => {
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

  const origUserExists = User.exists;
  let dbCalled = false;
  User.exists = async () => {
    dbCalled = true;
    return null;
  };

  try {
    const baseBody = {
      username: "uit_student",
      email: "student@gm.uit.edu.vn",
      password: "password123",
      fullName: "UIT Student",
    };

    const rAdmin = makeRes();
    await signUp({ body: { ...baseBody, role: "admin" } }, rAdmin);
    assert.equal(rAdmin.statusCode, 400);
    assert.equal(rAdmin.body?.message, "Vai trò tài khoản không hợp lệ");

    const rNoSql = makeRes();
    await signUp({ body: { ...baseBody, role: { $ne: "student" } } }, rNoSql);
    assert.equal(rNoSql.statusCode, 400);
    assert.equal(rNoSql.body?.message, "Vai trò tài khoản không hợp lệ");

    const rNull = makeRes();
    await signUp({ body: { ...baseBody, role: null } }, rNull);
    assert.equal(rNull.statusCode, 400);

    assert.equal(dbCalled, false);
  } finally {
    User.exists = origUserExists;
  }
});

test("formatNotification includes scheduleNoticeId when present and null when absent", () => {
  const actorId = new mongoose.Types.ObjectId();
  const noticeId = new mongoose.Types.ObjectId();
  const baseDoc = {
    _id: "n2",
    type: "schedule_change",
    actorId,
    preview: "IE224.P11.CNCL nghỉ học",
    status: "pending",
    read: false,
    createdAt: "2026-12-15T00:00:00Z",
  };

  const withNotice = formatNotification({ ...baseDoc, scheduleNoticeId: noticeId });
  assert.equal(withNotice.scheduleNoticeId, noticeId);

  const withoutNotice = formatNotification(baseDoc);
  assert.equal(withoutNotice.scheduleNoticeId, null);
});

test("Schedule models and User/Notification/Post updates validate valid docs and reject invalid fields", () => {
  const uid = new mongoose.Types.ObjectId();
  const lid = new mongoose.Types.ObjectId();
  const nid = new mongoose.Types.ObjectId();

  // User defaults
  const userDoc = new User({
    username: "student1",
    email: "student1@gm.uit.edu.vn",
    passwordHash: "hash",
    fullName: "Student One",
  });
  assert.equal(userDoc.validateSync(), undefined);
  assert.equal(userDoc.role, "student");
  assert.equal(userDoc.scheduleVisibility, "friends_summary");

  // Notification types & scheduleNoticeId
  assert.equal(NOTIFICATION_TYPES.includes("schedule_approval_request"), true);
  assert.equal(NOTIFICATION_TYPES.includes("schedule_change"), true);
  assert.equal(NOTIFICATION_TYPES.includes("schedule_notice_reviewed"), true);
  const notifDoc = new Notification({
    recipientId: uid,
    actorId: lid,
    type: "schedule_change",
    scheduleNoticeId: nid,
    status: "pending",
  });
  assert.equal(notifDoc.validateSync(), undefined);
  assert.equal(notifDoc.scheduleNoticeId.equals(nid), true);

  // Post scheduleNoticeId
  const postDoc = new Post({ userId: uid, caption: "Nghỉ học", scheduleNoticeId: nid });
  assert.equal(postDoc.validateSync(), undefined);
  assert.equal(postDoc.scheduleNoticeId.equals(nid), true);

  // ScheduleEntry valid + invalid
  const validEntry = new ScheduleEntry({
    userId: uid,
    semester: "HK1 2024-2025",
    courseCode: "ie224",
    classCode: "ie224.p11.cncl",
    courseName: "Phân tích thiết kế hướng đối tượng",
    dayOfWeek: 3,
    startPeriod: 6,
    endPeriod: 9,
    intervalWeeks: 2,
    source: "ics",
  });
  assert.equal(validEntry.validateSync(), undefined);
  assert.equal(validEntry.courseCode, "IE224");
  assert.equal(validEntry.classCode, "IE224.P11.CNCL");

  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), semester: "Học kỳ 1" }).validateSync()?.errors?.semester);
  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), dayOfWeek: 1 }).validateSync()?.errors?.dayOfWeek);
  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), dayOfWeek: 9 }).validateSync()?.errors?.dayOfWeek);
  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), startPeriod: 0 }).validateSync()?.errors?.startPeriod);
  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), endPeriod: 12 }).validateSync()?.errors?.endPeriod);
  assert.ok(new ScheduleEntry({ ...validEntry.toObject(), intervalWeeks: 3 }).validateSync()?.errors?.intervalWeeks);

  // ScheduleNotice valid + invalid
  const validNotice = new ScheduleNotice({
    authorId: uid,
    lecturerId: lid,
    status: "pending_approval",
    semester: "HK1 2024-2025",
    classCode: "IE224.P11.CNCL",
    courseCode: "IE224",
    courseName: "Phân tích thiết kế hướng đối tượng",
    cancelDate: "2024-10-15",
    cancelStartPeriod: 6,
    cancelEndPeriod: 9,
    makeup: {
      date: "2024-10-19",
      dayOfWeek: 7,
      startPeriod: 1,
      endPeriod: 4,
      room: "B3.12",
    },
    wantPost: true,
  });
  assert.equal(validNotice.validateSync(), undefined);

  assert.ok(new ScheduleNotice({ ...validNotice.toObject(), status: "published" }).validateSync()?.errors?.status);
  assert.ok(new ScheduleNotice({ ...validNotice.toObject(), semester: "HK4 2024-2025" }).validateSync()?.errors?.semester);

  // ScheduleOverride valid + invalid
  const validOverride = new ScheduleOverride({
    userId: uid,
    semester: "HK1 2024-2025",
    classCode: "IE224.P11.CNCL",
    courseCode: "IE224",
    courseName: "Phân tích thiết kế hướng đối tượng",
    noticeId: nid,
    type: "cancel",
    date: "2024-10-15",
    dayOfWeek: 3,
    startPeriod: 6,
    endPeriod: 9,
  });
  assert.equal(validOverride.validateSync(), undefined);

  assert.ok(new ScheduleOverride({ ...validOverride.toObject(), type: "reschedule" }).validateSync()?.errors?.type);
  assert.ok(new ScheduleOverride({ ...validOverride.toObject(), semester: "2024" }).validateSync()?.errors?.semester);
  assert.ok(new ScheduleOverride({ ...validOverride.toObject(), dayOfWeek: 1 }).validateSync()?.errors?.dayOfWeek);
});
