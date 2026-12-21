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
import {
  cancelFriendRequest,
  getFriendSuggestion,
} from "./controllers/friendController.js";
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
import FriendRequest from "./models/FriendRequest.js";
import Block from "./models/Block.js";
import User from "./models/User.js";
import Notification, { NOTIFICATION_TYPES } from "./models/Notification.js";
import ScheduleEntry from "./models/ScheduleEntry.js";
import ScheduleNotice from "./models/ScheduleNotice.js";
import ScheduleOverride from "./models/ScheduleOverride.js";
import Conversation from "./models/Conversation.js";
import {
  getSchedule,
  parseScheduleUpload,
  importSchedule,
  createScheduleEntry,
  updateScheduleEntry,
  deleteScheduleEntry,
  updateScheduleVisibility,
  getClassmates,
  getFreeSlots,
  searchLecturers,
  createScheduleNotice,
  approveScheduleNotice,
  rejectScheduleNotice,
  applyScheduleNotice,
  dismissScheduleNotice,
  createPersonalOverride,
  deleteScheduleOverride,
} from "./controllers/scheduleController.js";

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

  const semesterStartBiweekly = {
    dayOfWeek: 4,
    startDate: "2024-09-02",
    endDate: "2024-10-01",
    intervalWeeks: 2,
  };
  assert.equal(isEntryActiveOnDate(semesterStartBiweekly, "2024-09-04"), true);  // week 0 Wed
  assert.equal(isEntryActiveOnDate(semesterStartBiweekly, "2024-09-11"), false); // week 1 Wed (off)
  assert.equal(isEntryActiveOnDate(semesterStartBiweekly, "2024-09-18"), true);  // week 2 Wed (on)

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

test("scheduleController rejects invalid inputs with 400 before DB access", async () => {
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
  const user = { _id: uid, fullName: "Sinh viên A", scheduleVisibility: "friends_summary" };

  const origDistinct = ScheduleEntry.distinct;
  const origFind = ScheduleEntry.find;
  const origCreate = ScheduleEntry.create;
  const origUpdate = ScheduleEntry.findOneAndUpdate;
  const origDelete = ScheduleEntry.findOneAndDelete;
  const origUserUpdate = User.findByIdAndUpdate;
  const origFriendFind = Friend.find;
  const origConvFind = Conversation.findById;

  let dbCalled = false;
  const tripDb = () => {
    dbCalled = true;
    throw new Error("DB should not be called on invalid input");
  };

  ScheduleEntry.distinct = tripDb;
  ScheduleEntry.find = tripDb;
  ScheduleEntry.create = tripDb;
  ScheduleEntry.findOneAndUpdate = tripDb;
  ScheduleEntry.findOneAndDelete = tripDb;
  User.findByIdAndUpdate = tripDb;
  Friend.find = tripDb;
  Conversation.findById = tripDb;

  try {
    // getSchedule: invalid semester
    const rBadSem = makeRes();
    await getSchedule({ query: { semester: "Học kỳ 1" }, user }, rBadSem);
    assert.equal(rBadSem.statusCode, 400);

    const rNoSqlSem = makeRes();
    await getSchedule({ query: { semester: { $ne: "" } }, user }, rNoSqlSem);
    assert.equal(rNoSqlSem.statusCode, 400);

    // parseScheduleUpload: missing file
    const rNoFile = makeRes();
    await parseScheduleUpload({ file: null, user }, rNoFile);
    assert.equal(rNoFile.statusCode, 400);

    // createScheduleEntry: invalid semester, startPeriod > endPeriod, invalid dayOfWeek, endDate < startDate
    const validEntryBody = {
      semester: "HK1 2024-2025",
      courseCode: "IE224",
      classCode: "IE224.P11.CNCL",
      courseName: "PTTK hướng đối tượng",
      dayOfWeek: 3,
      startPeriod: 6,
      endPeriod: 9,
    };

    const rEntryBadSem = makeRes();
    await createScheduleEntry({ body: { ...validEntryBody, semester: "HK1 2024-2026" }, user }, rEntryBadSem);
    assert.equal(rEntryBadSem.statusCode, 400);

    const rEntryBadPeriods = makeRes();
    await createScheduleEntry({ body: { ...validEntryBody, startPeriod: 9, endPeriod: 6 }, user }, rEntryBadPeriods);
    assert.equal(rEntryBadPeriods.statusCode, 400);

    const rEntryBadDay = makeRes();
    await createScheduleEntry({ body: { ...validEntryBody, dayOfWeek: 1 }, user }, rEntryBadDay);
    assert.equal(rEntryBadDay.statusCode, 400);

    const rEntryBadDates = makeRes();
    await createScheduleEntry(
      { body: { ...validEntryBody, startDate: "2024-10-10", endDate: "2024-09-01" }, user },
      rEntryBadDates,
    );
    assert.equal(rEntryBadDates.statusCode, 400);

    // updateScheduleEntry & deleteScheduleEntry: invalid entryId
    const rUpdateBadId = makeRes();
    await updateScheduleEntry({ params: { entryId: "not-a-valid-id" }, body: validEntryBody, user }, rUpdateBadId);
    assert.equal(rUpdateBadId.statusCode, 400);

    const rDeleteBadId = makeRes();
    await deleteScheduleEntry({ params: { entryId: "123456789012" }, user }, rDeleteBadId);
    assert.equal(rDeleteBadId.statusCode, 400);

    // updateScheduleVisibility: invalid enum & NoSQL object
    const rBadVis = makeRes();
    await updateScheduleVisibility({ body: { scheduleVisibility: "public" }, user }, rBadVis);
    assert.equal(rBadVis.statusCode, 400);

    const rNoSqlVis = makeRes();
    await updateScheduleVisibility({ body: { scheduleVisibility: { $ne: "private" } }, user }, rNoSqlVis);
    assert.equal(rNoSqlVis.statusCode, 400);

    // getClassmates: invalid semester & missing classCode
    const rCmBadSem = makeRes();
    await getClassmates({ query: { semester: "bad", classCode: "IE224.P11" }, user }, rCmBadSem);
    assert.equal(rCmBadSem.statusCode, 400);

    const rCmNoClass = makeRes();
    await getClassmates({ query: { semester: "HK1 2024-2025", classCode: "   " }, user }, rCmNoClass);
    assert.equal(rCmNoClass.statusCode, 400);

    // getFreeSlots: > 15 friendIds, non-Monday weekStart, missing targets, invalid conversationId
    const sixteenFriends = Array.from(
      { length: 16 },
      (_, i) => `507f1f77bcf86cd79943${String(2000 + i).padStart(4, "0")}`,
    ).join(",");
    const rFsTooMany = makeRes();
    await getFreeSlots(
      { query: { semester: "HK1 2024-2025", friendIds: sixteenFriends }, user },
      rFsTooMany,
    );
    assert.equal(rFsTooMany.statusCode, 400);

    const rFsNonMonday = makeRes();
    await getFreeSlots(
      {
        query: {
          semester: "HK1 2024-2025",
          weekStart: "2024-09-03", // Tuesday
          friendIds: "507f1f77bcf86cd799439012",
        },
        user,
      },
      rFsNonMonday,
    );
    assert.equal(rFsNonMonday.statusCode, 400);

    const rFsNoTarget = makeRes();
    await getFreeSlots({ query: { semester: "HK1 2024-2025" }, user }, rFsNoTarget);
    assert.equal(rFsNoTarget.statusCode, 400);

    const rFsBadConv = makeRes();
    await getFreeSlots(
      { query: { semester: "HK1 2024-2025", conversationId: "bad-id" }, user },
      rFsBadConv,
    );
    assert.equal(rFsBadConv.statusCode, 400);

    assert.equal(dbCalled, false);
  } finally {
    ScheduleEntry.distinct = origDistinct;
    ScheduleEntry.find = origFind;
    ScheduleEntry.create = origCreate;
    ScheduleEntry.findOneAndUpdate = origUpdate;
    ScheduleEntry.findOneAndDelete = origDelete;
    User.findByIdAndUpdate = origUserUpdate;
    Friend.find = origFriendFind;
    Conversation.findById = origConvFind;
  }
});

test("getClassmates excludes private/blocked friends, deduplicates, and enforces room/lecturer privacy", async () => {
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
  const summaryFriendId = "507f1f77bcf86cd799439012";
  const fullFriendId = "507f1f77bcf86cd799439013";
  const privateFriendId = "507f1f77bcf86cd799439014";
  const blockedFriendId = "507f1f77bcf86cd799439015";
  const sameCourseFriendId = "507f1f77bcf86cd799439016";

  const origFriendFind = Friend.find;
  const origBlockFind = Block.find;
  const origUserFind = User.find;
  const origEntryFind = ScheduleEntry.find;

  let capturedUserQuery = null;

  try {
    Friend.find = () => ({
      select: () => ({
        lean: async () => [
          { userA: viewerId, userB: summaryFriendId },
          { userA: viewerId, userB: fullFriendId },
          { userA: viewerId, userB: privateFriendId },
          { userA: viewerId, userB: blockedFriendId },
          { userA: viewerId, userB: sameCourseFriendId },
        ],
      }),
    });
    Block.find = () => ({
      select: () => ({
        lean: async () => [{ blockerId: blockedFriendId, blockedId: viewerId }],
      }),
    });
    User.find = (query) => {
      capturedUserQuery = query;
      const requested = new Set((query._id?.$in || []).map(String));
      const allUsers = [
        {
          _id: summaryFriendId,
          username: "an_summary",
          fullName: "Nguyễn Văn An",
          avatarUrl: "a.png",
          scheduleVisibility: "friends_summary",
        },
        {
          _id: fullFriendId,
          username: "binh_full",
          fullName: "Trần Thị Bình",
          avatarUrl: "b.png",
          scheduleVisibility: "friends_full",
        },
        {
          _id: privateFriendId,
          username: "chi_private",
          fullName: "Lê Văn Chi",
          avatarUrl: null,
          scheduleVisibility: "private",
        },
        {
          _id: sameCourseFriendId,
          username: "dung_course",
          fullName: "Phạm Thị Dung",
          avatarUrl: null,
          scheduleVisibility: "friends_summary",
        },
      ].filter(
        (u) =>
          requested.has(u._id) &&
          (query.scheduleVisibility?.$ne ? u.scheduleVisibility !== query.scheduleVisibility.$ne : true),
      );
      return {
        select: () => ({
          lean: async () => allUsers,
        }),
      };
    };
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => [
          // Place same-course row BEFORE exact-class row for summaryFriendId to verify exactClass priority & dedup
          {
            userId: summaryFriendId,
            classCode: "IE224.P12",
            courseCode: "IE224",
            dayOfWeek: 2,
            startPeriod: 1,
            endPeriod: 3,
            room: "B1.01",
            lecturer: "GV X",
          },
          {
            userId: summaryFriendId,
            classCode: "IE224.P11.CNCL",
            courseCode: "IE224",
            dayOfWeek: 3,
            startPeriod: 6,
            endPeriod: 9,
            room: "B3.12",
            lecturer: "Nguyễn Văn A",
          },
          {
            userId: fullFriendId,
            classCode: "IE224.P11.CNCL",
            courseCode: "IE224",
            dayOfWeek: 3,
            startPeriod: 6,
            endPeriod: 9,
            room: "B3.12",
            lecturer: "Nguyễn Văn A",
          },
          {
            userId: sameCourseFriendId,
            classCode: "IE224.P21",
            courseCode: "IE224",
            dayOfWeek: 5,
            startPeriod: 1,
            endPeriod: 4,
            room: "C202",
            lecturer: "GV Y",
          },
        ],
      }),
    });

    const res = makeRes();
    await getClassmates(
      {
        query: { semester: "HK1 2024-2025", classCode: "ie224.p11.cncl" },
        user: { _id: viewerId },
      },
      res,
    );

    assert.equal(res.statusCode, 200);
    // Blocked friend must never even be queried
    assert.equal(capturedUserQuery._id.$in.includes(blockedFriendId), false);
    assert.equal(res.body.exactClassFriends.length, 2);
    assert.equal(res.body.sameCourseFriends.length, 1);

    const summaryMatch = res.body.exactClassFriends.find((f) => f._id === summaryFriendId);
    const fullMatch = res.body.exactClassFriends.find((f) => f._id === fullFriendId);
    assert.ok(summaryMatch);
    assert.equal(summaryMatch.room, "");
    assert.equal(summaryMatch.lecturer, "");

    assert.ok(fullMatch);
    assert.equal(fullMatch.room, "B3.12");
    assert.equal(fullMatch.lecturer, "Nguyễn Văn A");

    assert.equal(res.body.sameCourseFriends[0]._id, sameCourseFriendId);
    assert.equal(res.body.sameCourseFriends[0].room, "");
    assert.equal(res.body.sameCourseFriends[0].lecturer, "");
  } finally {
    Friend.find = origFriendFind;
    Block.find = origBlockFind;
    User.find = origUserFind;
    ScheduleEntry.find = origEntryFind;
  }
});

test("getFreeSlots handles unscheduled/private exclusions, week cancel/makeup overrides, and group membership", async () => {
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
  const scheduledFriendId = "507f1f77bcf86cd799439012";
  const unscheduledFriendId = "507f1f77bcf86cd799439013";
  const privateFriendId = "507f1f77bcf86cd799439014";
  const strangerId = "507f1f77bcf86cd799439015";
  const groupConvId = "507f1f77bcf86cd799439099";

  const origFriendFind = Friend.find;
  const origBlockFind = Block.find;
  const origUserFind = User.find;
  const origEntryFind = ScheduleEntry.find;
  const origOverrideFind = ScheduleOverride.find;
  const origConvFindById = Conversation.findById;

  let mockEntries = [];
  let mockOverrides = [];
  let mockConv = null;

  try {
    Friend.find = () => ({
      select: () => ({
        lean: async () => [
          { userA: viewerId, userB: scheduledFriendId },
          { userA: viewerId, userB: unscheduledFriendId },
          { userA: viewerId, userB: privateFriendId },
        ],
      }),
    });
    Block.find = () => ({
      select: () => ({
        lean: async () => [],
      }),
    });
    User.find = (query) => {
      const requested = new Set((query._id?.$in || []).map(String));
      const users = [
        { _id: scheduledFriendId, fullName: "Bạn Đã Nhập", avatarUrl: "s.png", scheduleVisibility: "friends_summary" },
        { _id: unscheduledFriendId, fullName: "Bạn Chưa Nhập", avatarUrl: "u.png", scheduleVisibility: "friends_summary" },
        { _id: privateFriendId, fullName: "Bạn Riêng Tư", avatarUrl: null, scheduleVisibility: "private" },
      ].filter((u) => requested.has(u._id) && u.scheduleVisibility !== "private");
      return {
        select: () => ({
          lean: async () => users,
        }),
      };
    };
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => mockEntries,
      }),
    });
    ScheduleOverride.find = () => ({
      select: () => ({
        lean: async () => mockOverrides,
      }),
    });
    Conversation.findById = () => ({
      select: () => ({
        lean: async () => mockConv,
      }),
    });

    // 1. Semester mode: unscheduledFriend goes to skippedNoScheduleUsers, private + stranger counted in skippedPrivateOrNonFriendCount
    mockEntries = [
      {
        userId: viewerId,
        semester: "HK1 2024-2025",
        classCode: "IE224.P11",
        dayOfWeek: 2,
        startPeriod: 1,
        endPeriod: 3,
        startDate: "2024-09-02",
        endDate: "2024-12-02",
        intervalWeeks: 1,
      },
      {
        userId: scheduledFriendId,
        semester: "HK1 2024-2025",
        classCode: "SE104.P11",
        dayOfWeek: 2,
        startPeriod: 3,
        endPeriod: 4,
        startDate: "2024-09-02",
        endDate: "2024-12-02",
        intervalWeeks: 1,
      },
    ];
    mockOverrides = [];

    const resSem = makeRes();
    await getFreeSlots(
      {
        query: {
          semester: "HK1 2024-2025",
          friendIds: `${scheduledFriendId},${unscheduledFriendId},${privateFriendId},${strangerId}`,
        },
        user: { _id: viewerId, fullName: "Viewer", avatarUrl: "v.png" },
      },
      resSem,
    );

    assert.equal(resSem.statusCode, 200);
    assert.equal(resSem.body.weekStart, null);
    assert.equal(resSem.body.skippedPrivateOrNonFriendCount, 2); // privateFriend + stranger
    assert.deepEqual(
      resSem.body.skippedNoScheduleUsers.map((u) => u._id),
      [unscheduledFriendId],
    );
    assert.deepEqual(
      resSem.body.participants.map((p) => p._id),
      [viewerId, scheduledFriendId],
    );
    // Monday P1: viewer busy -> freeCount 1/2; Monday P3: both busy -> freeCount 0/2; Monday P5: allFree
    assert.deepEqual(resSem.body.grid[2][1], {
      freeCount: 1,
      totalCount: 2,
      allFree: false,
      busyUserIds: [viewerId],
    });
    assert.deepEqual(resSem.body.grid[2][3], {
      freeCount: 0,
      totalCount: 2,
      allFree: false,
      busyUserIds: [viewerId, scheduledFriendId],
    });
    assert.deepEqual(resSem.body.grid[2][5], {
      freeCount: 2,
      totalCount: 2,
      allFree: true,
      busyUserIds: [],
    });

    // 2. Week mode: biweekly off-week is free, cancel frees slot (except overlapping non-cancelled class), makeup marks busy
    mockEntries = [
      {
        userId: viewerId,
        semester: "HK1 2024-2025",
        classCode: "IE224.P11",
        dayOfWeek: 3, // Tuesday 2024-09-10
        startPeriod: 6,
        endPeriod: 8,
        startDate: "2024-09-03",
        endDate: "2024-12-03",
        intervalWeeks: 1,
      },
      {
        userId: viewerId,
        semester: "HK1 2024-2025",
        classCode: "OVERLAP.P11",
        dayOfWeek: 3, // Overlaps period 8 on same Tuesday
        startPeriod: 8,
        endPeriod: 8,
        startDate: "2024-09-03",
        endDate: "2024-12-03",
        intervalWeeks: 1,
      },
      {
        userId: scheduledFriendId,
        semester: "HK1 2024-2025",
        classCode: "LAB.P11",
        dayOfWeek: 3, // Biweekly starting 2024-09-03 -> OFF on 2024-09-10
        startPeriod: 1,
        endPeriod: 3,
        startDate: "2024-09-03",
        endDate: "2024-12-03",
        intervalWeeks: 2,
      },
    ];
    mockOverrides = [
      {
        userId: viewerId,
        semester: "HK1 2024-2025",
        classCode: "IE224.P11",
        type: "cancel",
        date: "2024-09-10",
        dayOfWeek: 3,
        startPeriod: 6,
        endPeriod: 8,
      },
      {
        userId: scheduledFriendId,
        semester: "HK1 2024-2025",
        classCode: "LAB.P11",
        type: "makeup",
        date: "2024-09-12", // Thursday (dayOfWeek 5)
        dayOfWeek: 5,
        startPeriod: 9,
        endPeriod: 10,
      },
    ];

    const resWeek = makeRes();
    await getFreeSlots(
      {
        query: {
          semester: "HK1 2024-2025",
          weekStart: "2024-09-09", // Monday
          friendIds: scheduledFriendId,
        },
        user: { _id: viewerId, fullName: "Viewer", avatarUrl: null },
      },
      resWeek,
    );

    assert.equal(resWeek.statusCode, 200);
    assert.equal(resWeek.body.weekStart, "2024-09-09");
    // Biweekly LAB.P11 is OFF on Tuesday 2024-09-10 -> period 1 allFree
    assert.equal(resWeek.body.grid[3][1].allFree, true);
    // IE224.P11 cancelled on Tuesday -> period 6 & 7 freed!
    assert.equal(resWeek.body.grid[3][6].allFree, true);
    assert.equal(resWeek.body.grid[3][7].allFree, true);
    // Period 8 STILL busy for viewer because OVERLAP.P11 was not cancelled!
    assert.equal(resWeek.body.grid[3][8].allFree, false);
    assert.deepEqual(resWeek.body.grid[3][8].busyUserIds, [viewerId]);
    // Makeup on Thursday 2024-09-12 periods 9-10 marks scheduledFriendId busy
    assert.equal(resWeek.body.grid[5][9].allFree, false);
    assert.deepEqual(resWeek.body.grid[5][9].busyUserIds, [scheduledFriendId]);
    assert.deepEqual(resWeek.body.grid[5][10].busyUserIds, [scheduledFriendId]);
    assert.equal(resWeek.body.grid[5][11].allFree, true);

    // 3. Group conversation authorization: 404 when missing, 403 when non-member
    mockConv = null;
    const resNotFound = makeRes();
    await getFreeSlots(
      {
        query: { semester: "HK1 2024-2025", conversationId: groupConvId },
        user: { _id: viewerId },
      },
      resNotFound,
    );
    assert.equal(resNotFound.statusCode, 404);

    mockConv = {
      _id: groupConvId,
      type: "group",
      participants: [{ userId: scheduledFriendId }],
    };
    const resForbidden = makeRes();
    await getFreeSlots(
      {
        query: { semester: "HK1 2024-2025", conversationId: groupConvId },
        user: { _id: viewerId },
      },
      resForbidden,
    );
    assert.equal(resForbidden.statusCode, 403);

    // Valid group conversation filters to verified non-blocked non-private scheduled friends
    mockConv = {
      _id: groupConvId,
      type: "group",
      participants: [
        { userId: viewerId },
        { userId: scheduledFriendId },
        { userId: unscheduledFriendId },
        { userId: privateFriendId },
        { userId: strangerId },
      ],
    };
    const resGroupOk = makeRes();
    await getFreeSlots(
      {
        query: { semester: "HK1 2024-2025", conversationId: groupConvId },
        user: { _id: viewerId, fullName: "Viewer", avatarUrl: null },
      },
      resGroupOk,
    );
    assert.equal(resGroupOk.statusCode, 200);
    assert.equal(resGroupOk.body.skippedPrivateOrNonFriendCount, 2);
    assert.deepEqual(
      resGroupOk.body.skippedNoScheduleUsers.map((u) => u._id),
      [unscheduledFriendId],
    );
    assert.deepEqual(
      resGroupOk.body.participants.map((p) => p._id),
      [viewerId, scheduledFriendId],
    );
  } finally {
    Friend.find = origFriendFind;
    Block.find = origBlockFind;
    User.find = origUserFind;
    ScheduleEntry.find = origEntryFind;
    ScheduleOverride.find = origOverrideFind;
    Conversation.findById = origConvFindById;
  }
});

test("importSchedule validates caps before write and executes merge bulkWrite / replace cleanly", async () => {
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
  const user = { _id: viewerId };

  const origDistinct = ScheduleEntry.distinct;
  const origFind = ScheduleEntry.find;
  const origBulkWrite = ScheduleEntry.bulkWrite;
  const origDeleteMany = ScheduleEntry.deleteMany;
  const origInsertMany = ScheduleEntry.insertMany;

  let capturedBulkOps = null;
  let bulkCalled = false;
  let deletedFilter = null;
  let insertedDocs = null;
  let mockSemesters = [];
  let mockExistingEntries = [];

  try {
    ScheduleEntry.distinct = async () => mockSemesters;
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => mockExistingEntries,
      }),
      sort: () => ({
        lean: async () => mockExistingEntries,
      }),
    });
    ScheduleEntry.bulkWrite = async (ops) => {
      bulkCalled = true;
      capturedBulkOps = ops;
      return { ok: 1 };
    };
    ScheduleEntry.deleteMany = async (filter) => {
      deletedFilter = filter;
      return { deletedCount: 1 };
    };
    ScheduleEntry.insertMany = async (docs) => {
      insertedDocs = docs;
      return docs;
    };

    const sampleEntry = (i, extra = {}) => ({
      courseCode: `IT${String(i).padStart(3, "0")}`,
      classCode: `IT${String(i).padStart(3, "0")}.P11`,
      courseName: `Môn ${i}`,
      dayOfWeek: 2,
      startPeriod: 1,
      endPeriod: 3,
      ...extra,
    });

    // 1. Rejects > 100 entries with 400 before any DB write
    const tooMany = Array.from({ length: 101 }, (_, i) => sampleEntry(i));
    const resTooMany = makeRes();
    await importSchedule(
      { body: { semester: "HK1 2024-2025", mode: "merge", entries: tooMany }, user },
      resTooMany,
    );
    assert.equal(resTooMany.statusCode, 400);
    assert.equal(bulkCalled, false);

    // 2. Rejects > 20 distinct semesters before DB write
    mockSemesters = Array.from({ length: 20 }, (_, i) => `HK1 ${2000 + i}-${2001 + i}`);
    const resTooManySems = makeRes();
    await importSchedule(
      { body: { semester: "HK1 2024-2025", mode: "merge", entries: [sampleEntry(1)] }, user },
      resTooManySems,
    );
    assert.equal(resTooManySems.statusCode, 400);
    assert.equal(bulkCalled, false);

    // 3. Rejects merge when post-merge total exceeds 100 entries in semester
    mockSemesters = ["HK1 2024-2025"];
    mockExistingEntries = Array.from({ length: 99 }, (_, i) => ({
      externalUid: `uid-${i}`,
      classCode: `CS${i}.P11`,
      dayOfWeek: 2,
      startPeriod: 1,
      endPeriod: 2,
    }));
    const resMergeOverflow = makeRes();
    await importSchedule(
      {
        body: {
          semester: "HK1 2024-2025",
          mode: "merge",
          entries: [sampleEntry(1, { externalUid: "new-1" }), sampleEntry(2, { externalUid: "new-2" })],
        },
        user,
      },
      resMergeOverflow,
    );
    assert.equal(resMergeOverflow.statusCode, 400);
    assert.equal(bulkCalled, false);

    // 4. Merge mode builds idempotent upsert ops by externalUid (when present) and composite key (when absent)
    mockSemesters = [];
    mockExistingEntries = [];
    const resMerge = makeRes();
    await importSchedule(
      {
        body: {
          semester: "HK1 2024-2025",
          mode: "merge",
          source: "ics",
          entries: [
            sampleEntry(1, { externalUid: "uit-ie224@uit.edu.vn" }),
            sampleEntry(2, { externalUid: null }),
          ],
        },
        user,
      },
      resMerge,
    );
    assert.equal(resMerge.statusCode, 200);
    assert.equal(resMerge.body.importedCount, 2);
    assert.deepEqual(resMerge.body.semesters, ["HK1 2024-2025"]);
    assert.equal(capturedBulkOps.length, 2);
    assert.deepEqual(capturedBulkOps[0].updateOne.filter, {
      userId: viewerId,
      semester: "HK1 2024-2025",
      externalUid: "uit-ie224@uit.edu.vn",
    });
    assert.equal(capturedBulkOps[0].updateOne.update.$set.externalUid, "uit-ie224@uit.edu.vn");
    assert.equal(capturedBulkOps[0].updateOne.update.$setOnInsert, undefined);
    assert.equal(capturedBulkOps[0].updateOne.upsert, true);
    assert.deepEqual(capturedBulkOps[1].updateOne.filter, {
      userId: viewerId,
      semester: "HK1 2024-2025",
      classCode: "IT002.P11",
      dayOfWeek: 2,
      startPeriod: 1,
      endPeriod: 3,
    });
    assert.equal("externalUid" in capturedBulkOps[1].updateOne.update.$set, false);
    assert.deepEqual(capturedBulkOps[1].updateOne.update.$setOnInsert, { externalUid: null });
    assert.equal(capturedBulkOps[1].updateOne.upsert, true);

    // 5. Replace mode deletes existing entries in (userId, semester) and inserts new ones
    const resReplace = makeRes();
    await importSchedule(
      {
        body: {
          semester: "HK1 2024-2025",
          mode: "replace",
          source: "csv",
          entries: [sampleEntry(3)],
        },
        user,
      },
      resReplace,
    );
    assert.equal(resReplace.statusCode, 200);
    assert.deepEqual(deletedFilter, { userId: viewerId, semester: "HK1 2024-2025" });
    assert.equal(insertedDocs.length, 1);
    assert.equal(insertedDocs[0].source, "csv");
  } finally {
    ScheduleEntry.distinct = origDistinct;
    ScheduleEntry.find = origFind;
    ScheduleEntry.bulkWrite = origBulkWrite;
    ScheduleEntry.deleteMany = origDeleteMany;
    ScheduleEntry.insertMany = origInsertMany;
  }
});

test("getSchedule, entry CRUD, visibility update, and parseScheduleUpload work and enforce ownership", async () => {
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
  const entryId = "507f1f77bcf86cd799439055";
  const user = { _id: viewerId, scheduleVisibility: "friends_full" };

  const origDistinct = ScheduleEntry.distinct;
  const origCount = ScheduleEntry.countDocuments;
  const origCreate = ScheduleEntry.create;
  const origEntryFind = ScheduleEntry.find;
  const origOverrideFind = ScheduleOverride.find;
  const origNoticeFind = ScheduleNotice.find;
  const origNotifFind = Notification.find;
  const origUpdate = ScheduleEntry.findOneAndUpdate;
  const origDelete = ScheduleEntry.findOneAndDelete;
  const origUserUpdate = User.findByIdAndUpdate;

  let mockCount = 0;
  let mockUpdatedEntry = null;
  let mockDeletedEntry = null;

  try {
    ScheduleEntry.distinct = async () => ["HK1 2024-2025", "HK3 2024-2025", "HK1 2025-2026", "HK2 2024-2025"];
    ScheduleEntry.countDocuments = async () => mockCount;
    ScheduleEntry.create = async (doc) => ({ _id: entryId, ...doc });
    ScheduleEntry.find = () => ({
      sort: () => ({
        lean: async () => [{ _id: entryId, classCode: "IE224.P11" }],
      }),
    });
    ScheduleOverride.find = () => ({
      sort: () => ({
        lean: async () => [],
      }),
    });
    ScheduleNotice.find = () => ({
      sort: () => ({
        populate: () => ({
          populate: () => ({
            lean: async () => [],
          }),
          lean: async () => [],
        }),
      }),
    });
    Notification.find = () => ({
      select: () => ({
        lean: async () => [],
      }),
    });
    ScheduleEntry.findOneAndUpdate = () => ({
      lean: async () => mockUpdatedEntry,
    });
    ScheduleEntry.findOneAndDelete = async () => mockDeletedEntry;
    User.findByIdAndUpdate = async () => ({ _id: viewerId });

    // getSchedule sorts semesters descending (academic year desc, HK3 > HK2 > HK1)
    const rGet = makeRes();
    await getSchedule({ query: {}, user }, rGet);
    assert.equal(rGet.statusCode, 200);
    assert.deepEqual(rGet.body.semesters, [
      "HK1 2025-2026",
      "HK3 2024-2025",
      "HK2 2024-2025",
      "HK1 2024-2025",
    ]);
    assert.equal(rGet.body.activeSemester, "HK1 2025-2026");
    assert.deepEqual(rGet.body.pendingNotices, []);
    assert.deepEqual(rGet.body.myPendingProposals, []);
    assert.deepEqual(rGet.body.pendingApprovals, []);
    assert.equal(rGet.body.scheduleVisibility, "friends_full");

    // createScheduleEntry creates manual entry (201) and enforces 100-entry semester cap (400)
    const rCreate = makeRes();
    await createScheduleEntry(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "ie224.p11",
          courseName: "PTTK",
          dayOfWeek: 3,
          startPeriod: 6,
          endPeriod: 9,
        },
        user,
      },
      rCreate,
    );
    assert.equal(rCreate.statusCode, 201);
    assert.equal(rCreate.body.entry.source, "manual");
    assert.equal(rCreate.body.entry.courseCode, "IE224");
    assert.equal(rCreate.body.entry.classCode, "IE224.P11");

    mockCount = 100;
    const rCreateCap = makeRes();
    await createScheduleEntry(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "IE224.P12",
          courseName: "PTTK",
          dayOfWeek: 4,
          startPeriod: 1,
          endPeriod: 3,
        },
        user,
      },
      rCreateCap,
    );
    assert.equal(rCreateCap.statusCode, 400);

    // updateScheduleEntry & deleteScheduleEntry return 404 when missing/not owned, 200 when owned
    const rUpd404 = makeRes();
    await updateScheduleEntry(
      {
        params: { entryId },
        body: {
          classCode: "IE224.P11",
          courseName: "PTTK",
          dayOfWeek: 3,
          startPeriod: 6,
          endPeriod: 9,
        },
        user,
      },
      rUpd404,
    );
    assert.equal(rUpd404.statusCode, 404);

    mockUpdatedEntry = { _id: entryId, classCode: "IE224.P11", room: "B3.12" };
    const rUpd200 = makeRes();
    await updateScheduleEntry(
      {
        params: { entryId },
        body: {
          classCode: "IE224.P11",
          courseName: "PTTK",
          dayOfWeek: 3,
          startPeriod: 6,
          endPeriod: 9,
          room: "B3.12",
        },
        user,
      },
      rUpd200,
    );
    assert.equal(rUpd200.statusCode, 200);
    assert.equal(rUpd200.body.entry.room, "B3.12");

    const rDel404 = makeRes();
    await deleteScheduleEntry({ params: { entryId }, user }, rDel404);
    assert.equal(rDel404.statusCode, 404);

    mockDeletedEntry = { _id: entryId };
    const rDel200 = makeRes();
    await deleteScheduleEntry({ params: { entryId }, user }, rDel200);
    assert.equal(rDel200.statusCode, 200);
    assert.deepEqual(rDel200.body, { deletedId: entryId });

    // updateScheduleVisibility returns 200
    const rVis = makeRes();
    await updateScheduleVisibility({ body: { scheduleVisibility: "private" }, user }, rVis);
    assert.equal(rVis.statusCode, 200);
    assert.deepEqual(rVis.body, { scheduleVisibility: "private" });

    // parseScheduleUpload parses valid csv and returns 400 on legacy .xls
    const csvBuf = Buffer.from("classCode,courseName,dayOfWeek,periods\nIE224.P11,PTTK,3,6-9\n", "utf8");
    const rParse = makeRes();
    await parseScheduleUpload(
      { file: { buffer: csvBuf, originalname: "TKB_HK1_2024-2025.csv" }, user },
      rParse,
    );
    assert.equal(rParse.statusCode, 200);
    assert.equal(rParse.body.source, "csv");
    assert.equal(rParse.body.detectedSemester, "HK1 2024-2025");
    assert.equal(rParse.body.entries.length, 1);

    const ole2Buf = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const rParseXls = makeRes();
    await parseScheduleUpload(
      { file: { buffer: ole2Buf, originalname: "TKB.xls" }, user },
      rParseXls,
    );
    assert.equal(rParseXls.statusCode, 400);
  } finally {
    ScheduleEntry.distinct = origDistinct;
    ScheduleEntry.countDocuments = origCount;
    ScheduleEntry.create = origCreate;
    ScheduleEntry.find = origEntryFind;
    ScheduleOverride.find = origOverrideFind;
    ScheduleNotice.find = origNoticeFind;
    Notification.find = origNotifFind;
    ScheduleEntry.findOneAndUpdate = origUpdate;
    ScheduleEntry.findOneAndDelete = origDelete;
    User.findByIdAndUpdate = origUserUpdate;
  }
});

test("student createScheduleNotice enforces approval gate, pre-DB validation, and blocks apply with 403", async () => {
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

  const studentId = "507f1f77bcf86cd799439101";
  const lecturerId = "507f1f77bcf86cd799439102";
  const noticeId = "507f1f77bcf86cd799439199";
  const studentUser = {
    _id: studentId,
    username: "sv_a",
    fullName: "Nguyễn Văn A",
    avatarUrl: null,
    role: "student",
  };

  const origEntryFind = ScheduleEntry.find;
  const origUserFindById = User.findById;
  const origBlockExists = Block.exists;
  const origNoticeCreate = ScheduleNotice.create;
  const origNoticeFindById = ScheduleNotice.findById;
  const origNotifCreate = Notification.create;
  const origPostCreate = Post.create;
  const origOverrideUpsert = ScheduleOverride.findOneAndUpdate;

  let dbCalled = false;
  const tripDb = () => {
    dbCalled = true;
    throw new Error("DB should not be called on pre-DB validation failure");
  };

  try {
    // 1. Pre-DB validation checks (400/403 before DB access)
    ScheduleEntry.find = tripDb;
    User.findById = tripDb;
    ScheduleNotice.create = tripDb;
    ScheduleNotice.findById = tripDb;
    ScheduleOverride.findOneAndUpdate = tripDb;

    const rBadSem = makeRes();
    await createScheduleNotice(
      { body: { semester: "HK1", classCode: "IE224.P11", cancelDate: "2024-10-15", lecturerId }, user: studentUser },
      rBadSem,
    );
    assert.equal(rBadSem.statusCode, 400);

    const rNoChange = makeRes();
    await createScheduleNotice(
      { body: { semester: "HK1 2024-2025", classCode: "IE224.P11", lecturerId }, user: studentUser },
      rNoChange,
    );
    assert.equal(rNoChange.statusCode, 400);

    const rBadPeriods = makeRes();
    await createScheduleNotice(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "IE224.P11",
          lecturerId,
          cancelDate: "2024-10-15",
          cancelStartPeriod: 9,
          cancelEndPeriod: 6,
        },
        user: studentUser,
      },
      rBadPeriods,
    );
    assert.equal(rBadPeriods.statusCode, 400);

    const rMissingLecturer = makeRes();
    await createScheduleNotice(
      { body: { semester: "HK1 2024-2025", classCode: "IE224.P11", cancelDate: "2024-10-15" }, user: studentUser },
      rMissingLecturer,
    );
    assert.equal(rMissingLecturer.statusCode, 400);

    const rStudentApprove = makeRes();
    await approveScheduleNotice({ params: { noticeId }, user: studentUser }, rStudentApprove);
    assert.equal(rStudentApprove.statusCode, 403);

    const rBadOverride = makeRes();
    await createPersonalOverride(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "IE224.P11",
          type: "invalid",
          date: "2024-10-15",
          startPeriod: 6,
          endPeriod: 9,
        },
        user: studentUser,
      },
      rBadOverride,
    );
    assert.equal(rBadOverride.statusCode, 400);
    assert.equal(dbCalled, false);

    // 2. Non-enrolled student -> 403
    ScheduleEntry.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    User.findById = () => ({
      select: () => ({ lean: async () => ({ _id: lecturerId, role: "lecturer" }) }),
    });
    Block.exists = async () => null;

    const rNotEnrolled = makeRes();
    await createScheduleNotice(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "IE224.P11.CNCL",
          lecturerId,
          cancelDate: "2024-10-15",
        },
        user: studentUser,
      },
      rNotEnrolled,
    );
    assert.equal(rNotEnrolled.statusCode, 403);

    // 3. Enrolled student proposes notice with wantPost: true -> pending_approval, 1 notif to lecturer ONLY, 0 posts
    const createdNotifications = [];
    let postCreateCalls = 0;
    let savedNotice = null;
    let overrideUpsertCalls = 0;

    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => [
          {
            classCode: "IE224.P11.CNCL",
            courseCode: "IE224",
            courseName: "PTTK hướng đối tượng",
            dayOfWeek: 3, // 2024-10-15 is Tuesday (dayOfWeek 3)
            startPeriod: 6,
            endPeriod: 9,
          },
        ],
      }),
    });
    ScheduleNotice.create = async (doc) => {
      savedNotice = { _id: noticeId, ...doc };
      return savedNotice;
    };
    Notification.create = async (doc) => {
      createdNotifications.push(doc);
      return { _id: `notif-${createdNotifications.length}`, ...doc, createdAt: new Date() };
    };
    Post.create = async (doc) => {
      postCreateCalls++;
      return { _id: "post-1", ...doc };
    };
    ScheduleOverride.findOneAndUpdate = () => {
      overrideUpsertCalls++;
      return { lean: async () => ({}) };
    };

    const rPropose = makeRes();
    await createScheduleNotice(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "ie224.p11.cncl",
          lecturerId,
          cancelDate: "2024-10-15",
          reason: "Giảng viên đi công tác",
          wantPost: true,
        },
        user: studentUser,
      },
      rPropose,
    );

    assert.equal(rPropose.statusCode, 201);
    assert.equal(rPropose.body.post, null);
    assert.equal(rPropose.body.notice.status, "pending_approval");
    assert.equal(rPropose.body.notice.courseCode, "IE224");
    assert.equal(rPropose.body.notice.courseName, "PTTK hướng đối tượng");
    assert.equal(rPropose.body.notice.cancelStartPeriod, 6);
    assert.equal(rPropose.body.notice.cancelEndPeriod, 9);
    assert.equal(rPropose.body.notice.wantPost, true);
    assert.equal(postCreateCalls, 0);
    assert.equal(createdNotifications.length, 1);
    assert.equal(createdNotifications[0].recipientId.toString(), lecturerId);
    assert.equal(createdNotifications[0].type, "schedule_approval_request");
    assert.equal(createdNotifications[0].status, "pending");
    assert.equal(createdNotifications[0].scheduleNoticeId.toString(), noticeId);

    // 3b. Student createScheduleNotice with cancelDate on a DIFFERENT weekday leaves cancelStartPeriod/cancelEndPeriod null
    const rDiffWeekday = makeRes();
    await createScheduleNotice(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "ie224.p11.cncl",
          lecturerId,
          cancelDate: "2024-10-17", // Thursday (dayOfWeek 5) != Tuesday (dayOfWeek 3)
          reason: "Nghỉ đột xuất",
        },
        user: studentUser,
      },
      rDiffWeekday,
    );
    assert.equal(rDiffWeekday.statusCode, 201);
    assert.equal(rDiffWeekday.body.notice.courseCode, "IE224");
    assert.equal(rDiffWeekday.body.notice.courseName, "PTTK hướng đối tượng");
    assert.equal(rDiffWeekday.body.notice.cancelStartPeriod, null);
    assert.equal(rDiffWeekday.body.notice.cancelEndPeriod, null);

    // 4. applyScheduleNotice MUST reject pending_approval notice with 403
    ScheduleNotice.findById = () => ({
      lean: async () => savedNotice,
    });
    const rApplyPending = makeRes();
    await applyScheduleNotice({ params: { noticeId }, user: studentUser }, rApplyPending);
    assert.equal(rApplyPending.statusCode, 403);
    assert.equal(overrideUpsertCalls, 0);
  } finally {
    ScheduleEntry.find = origEntryFind;
    User.findById = origUserFindById;
    Block.exists = origBlockExists;
    ScheduleNotice.create = origNoticeCreate;
    ScheduleNotice.findById = origNoticeFindById;
    Notification.create = origNotifCreate;
    Post.create = origPostCreate;
    ScheduleOverride.findOneAndUpdate = origOverrideUpsert;
  }
});

test("lecturer approve/reject notices enforce atomic 409, privacy-preserving fan-out (including private classmates), and direct publish", async () => {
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

  const lecturerId = "507f1f77bcf86cd799439201";
  const otherLecturerId = "507f1f77bcf86cd799439202";
  const authorStudentId = "507f1f77bcf86cd799439203";
  const privateClassmateId = "507f1f77bcf86cd799439204";
  const blockedClassmateId = "507f1f77bcf86cd799439205";
  const noticeId = "507f1f77bcf86cd799439210";
  const rejectNoticeId = "507f1f77bcf86cd799439211";
  const directNoticeId = "507f1f77bcf86cd799439212";
  const postId = "507f1f77bcf86cd799439220";

  const lecturerUser = {
    _id: lecturerId,
    username: "gv_uit",
    fullName: "TS. Trần Văn B",
    avatarUrl: null,
    role: "lecturer",
  };

  const origNoticeFindOneAndUpdate = ScheduleNotice.findOneAndUpdate;
  const origNoticeFindById = ScheduleNotice.findById;
  const origNoticeUpdateOne = ScheduleNotice.updateOne;
  const origNoticeCreate = ScheduleNotice.create;
  const origEntryDistinct = ScheduleEntry.distinct;
  const origEntryFindOne = ScheduleEntry.findOne;
  const origBlockFind = Block.find;
  const origPostCreate = Post.create;
  const origNotifCreate = Notification.create;
  const origNotifUpdateMany = Notification.updateMany;

  let noticeState = {
    _id: noticeId,
    authorId: authorStudentId,
    lecturerId,
    status: "pending_approval",
    semester: "HK1 2024-2025",
    classCode: "IE224.P11.CNCL",
    courseCode: "IE224",
    courseName: "PTTK hướng đối tượng",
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
    reason: "Hội nghị khoa học",
    wantPost: true,
    postId: null,
  };

  let rejectState = {
    ...noticeState,
    _id: rejectNoticeId,
    wantPost: true,
  };

  const createdNotifications = [];
  const notifUpdates = [];
  const createdPosts = [];

  try {
    ScheduleNotice.findOneAndUpdate = async (filter, update) => {
      const target =
        filter._id === noticeId
          ? noticeState
          : filter._id === rejectNoticeId
            ? rejectState
            : null;
      if (!target) return null;
      if (
        target.lecturerId.toString() === filter.lecturerId.toString() &&
        target.status === filter.status
      ) {
        Object.assign(target, update.$set);
        return { ...target };
      }
      return null;
    };
    ScheduleNotice.findById = (id) => ({
      select: () => ({
        lean: async () => {
          if (id === noticeId) return { ...noticeState };
          if (id === rejectNoticeId) return { ...rejectState };
          return null;
        },
      }),
    });
    ScheduleNotice.updateOne = async () => ({ modifiedCount: 1 });
    ScheduleNotice.create = async (doc) => ({ _id: directNoticeId, ...doc });
    ScheduleEntry.findOne = () => ({
      select: () => ({ lean: async () => null }),
    });
    // Enrolled students include author, private classmate (no visibility filter!), and blocked classmate
    ScheduleEntry.distinct = async () => [
      authorStudentId,
      privateClassmateId,
      blockedClassmateId,
      lecturerId,
    ];
    Block.find = () => ({
      select: () => ({
        lean: async () => [{ blockerId: blockedClassmateId, blockedId: lecturerId }],
      }),
    });
    Post.create = async (doc) => {
      const p = { _id: postId, ...doc };
      createdPosts.push(p);
      return p;
    };
    Notification.create = async (doc) => {
      createdNotifications.push(doc);
      return { _id: `n-${createdNotifications.length}`, ...doc, createdAt: new Date() };
    };
    Notification.updateMany = async (filter, update) => {
      notifUpdates.push({ filter, update });
      return { modifiedCount: 1 };
    };

    // 1. Wrong lecturer gets 403
    const rWrongLect = makeRes();
    await approveScheduleNotice(
      { params: { noticeId }, user: { ...lecturerUser, _id: otherLecturerId } },
      rWrongLect,
    );
    assert.equal(rWrongLect.statusCode, 403);
    assert.equal(createdNotifications.length, 0);

    // 2. Concurrent double-approve: first wins (200), second gets 409 with zero extra notifications/posts
    const [rApp1, rApp2] = [makeRes(), makeRes()];
    await Promise.all([
      approveScheduleNotice({ params: { noticeId }, user: lecturerUser }, rApp1),
      approveScheduleNotice({ params: { noticeId }, user: lecturerUser }, rApp2),
    ]);

    const statuses = [rApp1.statusCode, rApp2.statusCode].sort();
    assert.deepEqual(statuses, [200, 409]);

    const okRes = rApp1.statusCode === 200 ? rApp1 : rApp2;
    assert.equal(okRes.body.notice.status, "approved");
    assert.equal(okRes.body.post._id, postId);
    assert.deepEqual(okRes.body.post.tags, ["IE224", "IE224.P11.CNCL"]);
    assert.equal(okRes.body.post.scheduleNoticeId, noticeId);
    // Privacy: never expose recipient identities or counts in response
    assert.equal("recipients" in okRes.body, false);
    assert.equal("recipientCount" in okRes.body, false);
    assert.equal("notifiedCount" in okRes.body, false);

    // Exactly 1 post created across both concurrent calls
    assert.equal(createdPosts.length, 1);
    // Lecturer approval request notification marked accepted + read
    assert.equal(notifUpdates.length, 1);
    assert.equal(notifUpdates[0].update.$set.status, "accepted");
    assert.equal(notifUpdates[0].update.$set.read, true);
    // Exactly 2 classmates notified: authorStudentId + privateClassmateId (NOT blockedClassmateId, NOT lecturerId)
    assert.equal(createdNotifications.length, 2);
    assert.deepEqual(
      createdNotifications.map((n) => n.recipientId.toString()).sort(),
      [authorStudentId, privateClassmateId].sort(),
    );
    assert.ok(
      createdNotifications.every(
        (n) =>
          n.type === "schedule_change" &&
          n.status === "pending" &&
          n.scheduleNoticeId === noticeId,
      ),
    );

    // 3. Lecturer reject transitions pending_approval -> rejected, notifies ONLY authorId, 0 posts, 0 classmates
    createdNotifications.length = 0;
    createdPosts.length = 0;
    notifUpdates.length = 0;

    const longReviewNote = "Lớp vẫn học bình thường theo lịch chính thức. " + "A".repeat(140);
    const rReject = makeRes();
    await rejectScheduleNotice(
      {
        params: { noticeId: rejectNoticeId },
        body: { reviewNote: longReviewNote },
        user: lecturerUser,
      },
      rReject,
    );
    assert.equal(rReject.statusCode, 200);
    assert.equal(rReject.body.notice.status, "rejected");
    assert.equal(rReject.body.notice.reviewNote, longReviewNote);
    assert.equal(createdPosts.length, 0);
    assert.equal(notifUpdates[0].update.$set.status, "declined");
    assert.equal(createdNotifications.length, 1);
    assert.equal(createdNotifications[0].recipientId.toString(), authorStudentId);
    assert.equal(createdNotifications[0].type, "schedule_notice_reviewed");
    assert.equal(createdNotifications[0].preview.length, 140);

    // Second reject returns 409
    const rRejectAgain = makeRes();
    await rejectScheduleNotice(
      { params: { noticeId: rejectNoticeId }, body: {}, user: lecturerUser },
      rRejectAgain,
    );
    assert.equal(rRejectAgain.statusCode, 409);

    // 4. Lecturer direct createScheduleNotice (no .ics required, wantPost: false) publishes immediately
    createdNotifications.length = 0;
    createdPosts.length = 0;
    const rDirect = makeRes();
    await createScheduleNotice(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "IE224.P11.CNCL",
          cancelDate: "2024-10-22",
          cancelStartPeriod: 6,
          cancelEndPeriod: 9,
          wantPost: false,
        },
        user: lecturerUser,
      },
      rDirect,
    );
    assert.equal(rDirect.statusCode, 201);
    assert.equal(rDirect.body.notice.status, "approved");
    assert.equal(rDirect.body.post, null);
    assert.equal(createdPosts.length, 0);
    assert.equal(createdNotifications.length, 2);
  } finally {
    ScheduleNotice.findOneAndUpdate = origNoticeFindOneAndUpdate;
    ScheduleNotice.findById = origNoticeFindById;
    ScheduleNotice.updateOne = origNoticeUpdateOne;
    ScheduleNotice.create = origNoticeCreate;
    ScheduleEntry.distinct = origEntryDistinct;
    ScheduleEntry.findOne = origEntryFindOne;
    Block.find = origBlockFind;
    Post.create = origPostCreate;
    Notification.create = origNotifCreate;
    Notification.updateMany = origNotifUpdateMany;
  }
});

test("applyScheduleNotice, dismiss, personal overrides, searchLecturers, and getSchedule notice queues work end-to-end", async () => {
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

  const studentId = "507f1f77bcf86cd799439301";
  const lecturerAId = "507f1f77bcf86cd799439302";
  const lecturerBId = "507f1f77bcf86cd799439303";
  const blockedLecturerId = "507f1f77bcf86cd799439304";
  const noticeId = "507f1f77bcf86cd799439310";
  const declinedNoticeId = "507f1f77bcf86cd799439311";
  const appliedNoticeId = "507f1f77bcf86cd799439312";
  const overrideId = "507f1f77bcf86cd799439320";

  const studentUser = { _id: studentId, role: "student", scheduleVisibility: "friends_summary" };
  const lecturerUser = { _id: lecturerAId, role: "lecturer", scheduleVisibility: "friends_summary" };

  const origNoticeFindById = ScheduleNotice.findById;
  const origNoticeFind = ScheduleNotice.find;
  const origEntryFind = ScheduleEntry.find;
  const origEntryDistinct = ScheduleEntry.distinct;
  const origOverrideUpsert = ScheduleOverride.findOneAndUpdate;
  const origOverrideCreate = ScheduleOverride.create;
  const origOverrideDelete = ScheduleOverride.findOneAndDelete;
  const origOverrideFind = ScheduleOverride.find;
  const origNotifUpdateMany = Notification.updateMany;
  const origNotifFind = Notification.find;
  const origBlockFind = Block.find;
  const origUserFind = User.find;

  try {
    // 1. applyScheduleNotice idempotently upserts cancel + makeup and accepts pending notification
    const approvedNotice = {
      _id: noticeId,
      status: "approved",
      semester: "HK1 2024-2025",
      classCode: "IE224.P11.CNCL",
      courseCode: "IE224",
      courseName: "PTTK",
      cancelDate: "2024-10-15", // Tuesday (dayOfWeek 3)
      cancelStartPeriod: null,
      cancelEndPeriod: null,
      makeup: {
        date: "2024-10-19",
        dayOfWeek: 7,
        startPeriod: 1,
        endPeriod: 4,
        room: "B3.12",
      },
      reason: "Nghỉ lễ",
    };

    const upsertCalls = [];
    const notifUpdateCalls = [];

    ScheduleNotice.findById = () => ({ lean: async () => approvedNotice });
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => [{ dayOfWeek: 3, startPeriod: 6, endPeriod: 9 }],
      }),
    });
    ScheduleOverride.findOneAndUpdate = (filter, update) => {
      upsertCalls.push({ filter, update });
      return {
        lean: async () => ({ _id: `ov-${upsertCalls.length}`, ...update.$setOnInsert }),
      };
    };
    Notification.updateMany = async (filter, update) => {
      notifUpdateCalls.push({ filter, update });
      return { modifiedCount: 1 };
    };

    const rApply = makeRes();
    await applyScheduleNotice({ params: { noticeId }, user: studentUser }, rApply);
    assert.equal(rApply.statusCode, 200);
    assert.equal(rApply.body.overrides.length, 2);
    // Cancel period resolved from viewer's Tuesday ScheduleEntry (6..9)
    assert.equal(rApply.body.overrides[0].type, "cancel");
    assert.equal(rApply.body.overrides[0].startPeriod, 6);
    assert.equal(rApply.body.overrides[0].endPeriod, 9);
    assert.equal(rApply.body.overrides[1].type, "makeup");
    assert.equal(rApply.body.overrides[1].room, "B3.12");
    assert.equal(notifUpdateCalls[0].update.$set.status, "accepted");

    // 2. dismissScheduleNotice marks pending schedule_change notification declined
    notifUpdateCalls.length = 0;
    const rDismiss = makeRes();
    await dismissScheduleNotice({ params: { noticeId }, user: studentUser }, rDismiss);
    assert.equal(rDismiss.statusCode, 200);
    assert.deepEqual(rDismiss.body, { dismissed: true });
    assert.equal(notifUpdateCalls[0].update.$set.status, "declined");
    assert.equal(notifUpdateCalls[0].update.$set.read, true);

    // 3. createPersonalOverride & deleteScheduleOverride
    ScheduleOverride.create = async (doc) => ({ _id: overrideId, ...doc });
    const rPersonal = makeRes();
    await createPersonalOverride(
      {
        body: {
          semester: "HK1 2024-2025",
          classCode: "ie224.p11",
          type: "cancel",
          date: "2024-10-15",
          startPeriod: 6,
          endPeriod: 9,
          reason: "Nghỉ cá nhân",
        },
        user: studentUser,
      },
      rPersonal,
    );
    assert.equal(rPersonal.statusCode, 201);
    assert.equal(rPersonal.body.override.noticeId, null);
    assert.equal(rPersonal.body.override.dayOfWeek, 3);

    ScheduleOverride.findOneAndDelete = async () => null;
    const rDel404 = makeRes();
    await deleteScheduleOverride({ params: { overrideId }, user: studentUser }, rDel404);
    assert.equal(rDel404.statusCode, 404);

    ScheduleOverride.findOneAndDelete = async () => ({ _id: overrideId });
    const rDel200 = makeRes();
    await deleteScheduleOverride({ params: { overrideId }, user: studentUser }, rDel200);
    assert.equal(rDel200.statusCode, 200);
    assert.deepEqual(rDel200.body, { deletedId: overrideId });

    // 4. searchLecturers excludes blocked and prioritizes class-matched lecturers BEFORE filling up to 20
    const teachingLecturerId = "507f1f77bcf86cd799439399";
    const fillerLecturers = Array.from({ length: 22 }, (_, i) => ({
      _id: `507f1f77bcf86cd799438${String(i).padStart(3, "0")}`,
      username: `gv_filler_${i}`,
      fullName: `Giảng Viên Filler ${i}`,
      avatarUrl: null,
      role: "lecturer",
    }));
    const lecturerPool = [
      ...fillerLecturers, // 22 non-matching lecturers placed BEFORE the matching ones
      { _id: lecturerAId, username: "gv_a", fullName: "Lê Văn Khác", avatarUrl: null, role: "lecturer" },
      { _id: lecturerBId, username: "gv_b", fullName: "Nguyễn Văn Trùng", avatarUrl: "b.png", role: "lecturer" },
      { _id: teachingLecturerId, username: "gv_teach", fullName: "Phạm Thị Dạy", avatarUrl: null, role: "lecturer" },
      { _id: blockedLecturerId, username: "gv_block", fullName: "Nguyễn Văn Bị Chặn", avatarUrl: null, role: "lecturer" },
    ];

    const matchesQuery = (doc, q) => {
      if (!q) return true;
      if (q.$and && !q.$and.every((sub) => matchesQuery(doc, sub))) return false;
      if (q.$or && !q.$or.some((sub) => matchesQuery(doc, sub))) return false;
      for (const [key, cond] of Object.entries(q)) {
        if (key === "$and" || key === "$or") continue;
        const val = doc[key];
        if (cond instanceof RegExp) {
          if (typeof val !== "string" || !cond.test(val)) return false;
        } else if (cond && typeof cond === "object") {
          if (cond.$in && !cond.$in.map(String).includes(String(val))) return false;
          if (cond.$nin && cond.$nin.map(String).includes(String(val))) return false;
        } else if (val !== cond) {
          return false;
        }
      }
      return true;
    };

    Block.find = () => ({
      select: () => ({
        lean: async () => [{ blockerId: studentId, blockedId: blockedLecturerId }],
      }),
    });
    User.find = (query) => {
      const filtered = lecturerPool.filter((u) => matchesQuery(u, query));
      return {
        select: () => ({
          limit: (n) => ({
            lean: async () => filtered.slice(0, n),
          }),
        }),
      };
    };
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => [{ lecturer: "TS. Nguyễn Văn Trùng" }],
      }),
    });
    ScheduleEntry.distinct = async () => [teachingLecturerId, blockedLecturerId];

    // 4a. With empty q and 22 filler lecturers ahead of the class's lecturers, matched lecturers still come first (capped at 20)
    const rSearchAll = makeRes();
    await searchLecturers(
      { query: { classCode: "IE224.P11.CNCL" }, user: studentUser },
      rSearchAll,
    );
    assert.equal(rSearchAll.statusCode, 200);
    assert.equal(rSearchAll.body.lecturers.length, 20);
    assert.deepEqual(
      rSearchAll.body.lecturers.slice(0, 2).map((l) => l._id).sort(),
      [lecturerBId, teachingLecturerId].sort(),
    );
    assert.equal(rSearchAll.body.lecturers[0].matchesClass, true);
    assert.equal(rSearchAll.body.lecturers[1].matchesClass, true);
    assert.equal(rSearchAll.body.lecturers[2].matchesClass, false);
    assert.equal(
      rSearchAll.body.lecturers.some((l) => l._id === blockedLecturerId),
      false,
    );

    // 4b. With q filter + classCode, blocked lecturer excluded and matched lecturer sorted first
    const rSearch = makeRes();
    await searchLecturers(
      { query: { q: "Văn", classCode: "IE224.P11.CNCL" }, user: studentUser },
      rSearch,
    );
    assert.equal(rSearch.statusCode, 200);
    assert.equal(rSearch.body.lecturers.length, 2);
    assert.equal(rSearch.body.lecturers[0]._id, lecturerBId);
    assert.equal(rSearch.body.lecturers[0].matchesClass, true);
    assert.equal(rSearch.body.lecturers[1]._id, lecturerAId);
    assert.equal(rSearch.body.lecturers[1].matchesClass, false);

    // 5. getSchedule populates pendingNotices (filtering applied & declined), myPendingProposals, and lecturer pendingApprovals
    ScheduleEntry.distinct = async () => ["HK1 2024-2025"];
    ScheduleEntry.find = () => ({
      sort: () => ({
        lean: async () => [{ _id: "e1", classCode: "IE224.P11.CNCL" }],
      }),
    });
    ScheduleOverride.find = () => ({
      sort: () => ({
        lean: async () => [{ _id: "ov1", noticeId: appliedNoticeId }],
      }),
    });
    ScheduleNotice.find = (query) => {
      if (query.status === "approved") {
        return {
          sort: () => ({
            populate: () => ({
              populate: () => ({
                lean: async () => [
                  { _id: noticeId, classCode: "IE224.P11.CNCL", status: "approved" },
                  { _id: declinedNoticeId, classCode: "IE224.P11.CNCL", status: "approved" },
                  { _id: appliedNoticeId, classCode: "IE224.P11.CNCL", status: "approved" },
                ],
              }),
            }),
          }),
        };
      }
      if (query.authorId) {
        return {
          sort: () => ({
            populate: () => ({
              lean: async () => [{ _id: "prop-1", status: "pending_approval" }],
            }),
          }),
        };
      }
      if (query.lecturerId) {
        return {
          sort: () => ({
            populate: () => ({
              lean: async () => [{ _id: "appr-1", status: "pending_approval" }],
            }),
          }),
        };
      }
      return { sort: () => ({ populate: () => ({ lean: async () => [] }) }) };
    };
    Notification.find = () => ({
      select: () => ({
        lean: async () => [{ scheduleNoticeId: declinedNoticeId }],
      }),
    });

    const rGetStudent = makeRes();
    await getSchedule({ query: {}, user: studentUser }, rGetStudent);
    assert.equal(rGetStudent.statusCode, 200);
    assert.deepEqual(
      rGetStudent.body.pendingNotices.map((n) => n._id),
      [noticeId],
    );
    assert.deepEqual(
      rGetStudent.body.myPendingProposals.map((n) => n._id),
      ["prop-1"],
    );
    assert.deepEqual(rGetStudent.body.pendingApprovals, []);

    // Lecturer with NO imported semesters still gets pendingApprovals
    ScheduleEntry.distinct = async () => [];
    const rGetLecturer = makeRes();
    await getSchedule({ query: {}, user: lecturerUser }, rGetLecturer);
    assert.equal(rGetLecturer.statusCode, 200);
    assert.equal(rGetLecturer.body.activeSemester, null);
    assert.deepEqual(
      rGetLecturer.body.pendingApprovals.map((n) => n._id),
      ["appr-1"],
    );
  } finally {
    ScheduleNotice.findById = origNoticeFindById;
    ScheduleNotice.find = origNoticeFind;
    ScheduleEntry.find = origEntryFind;
    ScheduleEntry.distinct = origEntryDistinct;
    ScheduleOverride.findOneAndUpdate = origOverrideUpsert;
    ScheduleOverride.create = origOverrideCreate;
    ScheduleOverride.findOneAndDelete = origOverrideDelete;
    ScheduleOverride.find = origOverrideFind;
    Notification.updateMany = origNotifUpdateMany;
    Notification.find = origNotifFind;
    Block.find = origBlockFind;
    User.find = origUserFind;
  }
});

test("getFriendSuggestion boosts same-class strangers and enforces scheduleVisibility reciprocity", async () => {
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

  const viewerId = "507f1f77bcf86cd799439401";
  const sameClassStrangerId = "507f1f77bcf86cd799439402";
  const privateClassmateId = "507f1f77bcf86cd799439403";
  const randomUserId = "507f1f77bcf86cd799439404";
  const myFriendId = "507f1f77bcf86cd799439405";
  const privateMutualClassmateId = "507f1f77bcf86cd799439406";

  const origFriendFind = Friend.find;
  const origFriendAggregate = Friend.aggregate;
  const origFriendReqFind = FriendRequest.find;
  const origUserFindById = User.findById;
  const origUserFind = User.find;
  const origBlockFind = Block.find;
  const origEntryDistinct = ScheduleEntry.distinct;
  const origEntryAggregate = ScheduleEntry.aggregate;

  let viewerScheduleVisibility = "friends_summary";
  let scheduleLookupCalls = 0;

  try {
    Friend.find = () => ({
      select: () => ({
        lean: async () => [{ userA: viewerId, userB: myFriendId }],
      }),
    });
    Friend.aggregate = async () => [
      { _id: new mongoose.Types.ObjectId(privateMutualClassmateId), mutualFriendsCount: 1 },
    ];
    FriendRequest.find = () => ({ select: () => ({ lean: async () => [] }) });
    Block.find = () => ({ select: () => ({ lean: async () => [] }) });
    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: viewerId,
          interests: ["AI"],
          location: { city: "HCM" },
          scheduleVisibility: viewerScheduleVisibility,
        }),
      }),
    });
    ScheduleEntry.distinct = async (field) => {
      scheduleLookupCalls++;
      if (field === "semester") return ["HK1 2024-2025"];
      if (field === "classCode") return ["IE224.P11.CNCL"];
      return [];
    };
    ScheduleEntry.aggregate = async () => {
      scheduleLookupCalls++;
      return [
        { _id: new mongoose.Types.ObjectId(sameClassStrangerId), sharedClasses: ["IE224.P11.CNCL"] },
        { _id: new mongoose.Types.ObjectId(privateClassmateId), sharedClasses: ["IE224.P11.CNCL"] },
        { _id: new mongoose.Types.ObjectId(privateMutualClassmateId), sharedClasses: ["IE224.P11.CNCL"] },
      ];
    };

    const allUsers = [
      {
        _id: sameClassStrangerId,
        username: "classmate_open",
        fullName: "Bạn Cùng Lớp",
        avatarUrl: null,
        interests: [],
        location: {},
        scheduleVisibility: "friends_summary",
      },
      {
        _id: privateClassmateId,
        username: "classmate_priv",
        fullName: "Bạn Riêng Tư",
        avatarUrl: null,
        interests: [],
        location: {},
        scheduleVisibility: "private",
      },
      {
        _id: privateMutualClassmateId,
        username: "mutual_priv",
        fullName: "Bạn Chung Riêng Tư",
        avatarUrl: null,
        interests: [],
        location: {},
        scheduleVisibility: "private",
      },
      {
        _id: randomUserId,
        username: "random_user",
        fullName: "Người Khác",
        avatarUrl: null,
        interests: ["AI"],
        location: { city: "HCM" },
        scheduleVisibility: "friends_summary",
      },
    ];

    User.find = (query) => {
      const inSet = query._id?.$in ? new Set(query._id.$in.map(String)) : null;
      const ninSet = query._id?.$nin ? new Set(query._id.$nin.map(String)) : null;
      const neVis = query.scheduleVisibility?.$ne;
      const matched = allUsers.filter((u) => {
        if (inSet && !inSet.has(u._id)) return false;
        if (ninSet && ninSet.has(u._id)) return false;
        if (neVis && u.scheduleVisibility === neVis) return false;
        return true;
      });
      return {
        select: () => ({
          lean: async () => matched,
          limit: () => ({
            lean: async () => matched,
          }),
        }),
      };
    };

    // 1. Non-private viewer sees sameClassStranger boosted first (score 15 > mutual 10 > random 5),
    //    private stranger excluded, and private mutual friend gets sharedClasses: [] (no schedule leak!)
    const resOpen = makeRes();
    await getFriendSuggestion(
      { query: { limit: "10" }, user: { _id: viewerId } },
      resOpen,
    );
    assert.equal(resOpen.statusCode, 200);
    assert.equal(resOpen.body.suggestions[0]._id, sameClassStrangerId);
    assert.deepEqual(resOpen.body.suggestions[0].sharedClasses, ["IE224.P11.CNCL"]);
    assert.equal(resOpen.body.suggestions[0].score, 15);
    assert.equal(
      resOpen.body.suggestions.some((s) => s._id === privateClassmateId),
      false,
    );
    const privMutualRow = resOpen.body.suggestions.find(
      (s) => s._id === privateMutualClassmateId,
    );
    assert.ok(privMutualRow);
    assert.deepEqual(privMutualRow.sharedClasses, []);
    assert.equal(privMutualRow.score, 10);
    const randomRow = resOpen.body.suggestions.find((s) => s._id === randomUserId);
    assert.ok(randomRow);
    assert.deepEqual(randomRow.sharedClasses, []);

    // 2. Private viewer skips same-class lookup completely (reciprocity)
    viewerScheduleVisibility = "private";
    scheduleLookupCalls = 0;
    const resPriv = makeRes();
    await getFriendSuggestion(
      { query: { limit: "10" }, user: { _id: viewerId } },
      resPriv,
    );
    assert.equal(resPriv.statusCode, 200);
    assert.equal(scheduleLookupCalls, 0);
    assert.ok(resPriv.body.suggestions.every((s) => Array.isArray(s.sharedClasses) && s.sharedClasses.length === 0));
  } finally {
    Friend.find = origFriendFind;
    Friend.aggregate = origFriendAggregate;
    FriendRequest.find = origFriendReqFind;
    User.findById = origUserFindById;
    User.find = origUserFind;
    Block.find = origBlockFind;
    ScheduleEntry.distinct = origEntryDistinct;
    ScheduleEntry.aggregate = origEntryAggregate;
  }
});

test("getPosts and getPostById enrich posts with approved scheduleNotice & meta and skip DB queries for normal posts", async () => {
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

  const viewerId = "507f1f77bcf86cd799439501";
  const postWithNoticeId = "507f1f77bcf86cd799439510";
  const normalPostId = "507f1f77bcf86cd799439511";
  const noticeId = "507f1f77bcf86cd799439520";

  const origFriendFind = Friend.find;
  const origBlockFind = Block.find;
  const origPostFind = Post.find;
  const origPostFindOne = Post.findOne;
  const origLikeFind = PostLike.find;
  const origLikeExists = PostLike.exists;
  const origNoticeFind = ScheduleNotice.find;
  const origEntryFind = ScheduleEntry.find;
  const origOverrideFind = ScheduleOverride.find;

  let noticeQueries = 0;
  let mockPosts = [];

  try {
    Friend.find = () => ({ select: () => ({ lean: async () => [] }) });
    Block.find = () => ({ select: () => ({ lean: async () => [] }) });
    Post.find = () => ({
      sort: () => ({
        limit: () => ({
          populate: () => ({
            lean: async () => mockPosts,
          }),
        }),
      }),
    });
    PostLike.find = () => ({ select: () => ({ lean: async () => [] }) });
    PostLike.exists = async () => null;
    ScheduleNotice.find = () => {
      noticeQueries++;
      return {
        populate: () => ({
          populate: () => ({
            lean: async () => [
              {
                _id: noticeId,
                status: "approved",
                semester: "HK1 2024-2025",
                classCode: "IE224.P11.CNCL",
                courseCode: "IE224",
                courseName: "PTTK",
              },
            ],
          }),
        }),
      };
    };
    ScheduleEntry.find = () => ({
      select: () => ({
        lean: async () => [{ classCode: "IE224.P11.CNCL", semester: "HK1 2024-2025" }],
      }),
    });
    ScheduleOverride.find = () => ({
      select: () => ({
        lean: async () => [{ noticeId }],
      }),
    });

    // 1. Normal posts -> zero ScheduleNotice queries
    mockPosts = [
      { _id: normalPostId, userId: viewerId, caption: "Normal", visibility: "public", createdAt: new Date() },
    ];
    const rNormal = makeRes();
    await getPosts({ query: {}, user: { _id: viewerId } }, rNormal);
    assert.equal(rNormal.statusCode, 200);
    assert.equal(noticeQueries, 0);

    // 2. Mixed feed with scheduleNoticeId -> attaches scheduleNotice & scheduleNoticeMeta
    mockPosts = [
      {
        _id: postWithNoticeId,
        userId: viewerId,
        caption: "Nghỉ học",
        visibility: "public",
        scheduleNoticeId: noticeId,
        createdAt: new Date(),
      },
      {
        _id: normalPostId,
        userId: viewerId,
        caption: "Normal",
        visibility: "public",
        createdAt: new Date(),
      },
    ];
    const rMixed = makeRes();
    await getPosts({ query: {}, user: { _id: viewerId } }, rMixed);
    assert.equal(rMixed.statusCode, 200);
    assert.equal(noticeQueries, 1);
    assert.equal(rMixed.body.posts[0].scheduleNotice._id, noticeId);
    assert.deepEqual(rMixed.body.posts[0].scheduleNoticeMeta, {
      isEnrolled: true,
      isApplied: true,
    });
    assert.equal(rMixed.body.posts[1].scheduleNotice, null);
    assert.equal(rMixed.body.posts[1].scheduleNoticeMeta, undefined);

    // 3. getPostById attaches scheduleNotice & scheduleNoticeMeta
    Post.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: postWithNoticeId, userId: viewerId, visibility: "public" }),
      }),
      populate: () => ({
        lean: async () => ({
          _id: postWithNoticeId,
          userId: viewerId,
          caption: "Nghỉ học",
          visibility: "public",
          scheduleNoticeId: noticeId,
        }),
      }),
    });
    const rById = makeRes();
    await getPostById({ params: { postId: postWithNoticeId }, user: { _id: viewerId } }, rById);
    assert.equal(rById.statusCode, 200);
    assert.equal(rById.body.post.scheduleNotice._id, noticeId);
    assert.deepEqual(rById.body.post.scheduleNoticeMeta, {
      isEnrolled: true,
      isApplied: true,
    });
  } finally {
    Friend.find = origFriendFind;
    Block.find = origBlockFind;
    Post.find = origPostFind;
    Post.findOne = origPostFindOne;
    PostLike.find = origLikeFind;
    PostLike.exists = origLikeExists;
    ScheduleNotice.find = origNoticeFind;
    ScheduleEntry.find = origEntryFind;
    ScheduleOverride.find = origOverrideFind;
  }
});
