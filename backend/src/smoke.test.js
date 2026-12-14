import test from "node:test";
import assert from "node:assert/strict";
import { isValidObjectIdString, toPair } from "./utils/friendHelper.js";
import { buildCursor, parseCursorFilter } from "./utils/pagination.js";
import { createRateLimit } from "./middlewares/rateLimit.js";
import { errorHandler } from "./middlewares/errorHandler.js";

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
