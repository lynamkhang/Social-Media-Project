import zlib from "node:zlib";

export const UIT_PERIODS = Object.freeze([
  Object.freeze({ period: 1, start: "07:30", end: "08:15" }),
  Object.freeze({ period: 2, start: "08:15", end: "09:00" }),
  Object.freeze({ period: 3, start: "09:00", end: "09:45" }),
  Object.freeze({ period: 4, start: "10:00", end: "10:45" }),
  Object.freeze({ period: 5, start: "10:45", end: "11:30" }),
  Object.freeze({ period: 6, start: "13:00", end: "13:45" }),
  Object.freeze({ period: 7, start: "13:45", end: "14:30" }),
  Object.freeze({ period: 8, start: "14:30", end: "15:15" }),
  Object.freeze({ period: 9, start: "15:30", end: "16:15" }),
  Object.freeze({ period: 10, start: "16:15", end: "17:00" }),
  Object.freeze({ period: 11, start: "17:00", end: "17:45" }),
]);

export const CANONICAL_SEMESTER_RE = /^HK[123] (\d{4})-(\d{4})$/;
export const MAX_PARSED_ROWS = 200;
export const MAX_XLSX_XML_BYTES = 10 * 1024 * 1024;

const DATE_STR_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30);
const MAX_PARSE_MESSAGES = 50;
const MAX_RAW_TABULAR_ROWS = MAX_PARSED_ROWS + 2; // header + MAX_PARSED_ROWS + 1 overflow sentinel
const LEGACY_XLS_MESSAGE =
  "File .xls cũ chưa được hỗ trợ. Vui lòng lưu lại thành .xlsx/.csv hoặc xuất .ics từ UIT Portal.";

const pushBounded = (list, message, label) => {
  if (list.length < MAX_PARSE_MESSAGES) {
    list.push(message);
  } else if (list.length === MAX_PARSE_MESSAGES) {
    list.push(`Và còn thêm ${label} khác (đã rút gọn tối đa ${MAX_PARSE_MESSAGES}).`);
  }
};

const PERIOD_MINUTES = UIT_PERIODS.map((p) => {
  const [sh, sm] = p.start.split(":").map(Number);
  const [eh, em] = p.end.split(":").map(Number);
  return { period: p.period, startMin: sh * 60 + sm, endMin: eh * 60 + em };
});

// Exact collision-free lookup for all 66 concatenated UIT period strings ("1", "11", "123", "6789", "91011")
const CONCAT_PERIOD_MAP = new Map();
for (let s = 1; s <= 11; s++) {
  let acc = "";
  for (let e = s; e <= 11; e++) {
    acc += String(e);
    CONCAT_PERIOD_MAP.set(acc, { startPeriod: s, endPeriod: e });
  }
}

const badRequest = (message) => {
  const err = new Error(message);
  err.status = 400;
  return err;
};

const pad2 = (n) => String(n).padStart(2, "0");

const parseUtcDate = (value) => {
  if (typeof value !== "string") return null;
  const m = DATE_STR_RE.exec(value);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
};

const formatUtcDate = (dt) =>
  `${String(dt.getUTCFullYear()).padStart(4, "0")}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;

export const isValidSemester = (value) => {
  if (typeof value !== "string") return false;
  const m = CANONICAL_SEMESTER_RE.exec(value);
  return Boolean(m && Number(m[2]) === Number(m[1]) + 1);
};

export const isValidDateStr = (value) => parseUtcDate(value) !== null;

export const getDayOfWeekFromDate = (dateStr) => {
  const dt = parseUtcDate(dateStr);
  if (!dt) return null;
  const dow = dt.getUTCDay();
  return dow === 0 ? 8 : dow + 1;
};

export const addDaysToDateStr = (dateStr, days) => {
  const dt = parseUtcDate(dateStr);
  if (!dt || !Number.isFinite(days)) return null;
  const next = new Date(
    Date.UTC(
      dt.getUTCFullYear(),
      dt.getUTCMonth(),
      dt.getUTCDate() + Math.trunc(days),
    ),
  );
  return formatUtcDate(next);
};

export const daysBetween = (startDateStr, endDateStr) => {
  const start = parseUtcDate(startDateStr);
  const end = parseUtcDate(endDateStr);
  if (!start || !end) return NaN;
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
};

export const isEntryActiveOnDate = (entry, colDateStr) => {
  if (!entry || !isValidDateStr(colDateStr)) return false;
  if (entry.dayOfWeek !== getDayOfWeekFromDate(colDateStr)) return false;
  if (entry.startDate) {
    if (!isValidDateStr(entry.startDate) || colDateStr < entry.startDate) {
      return false;
    }
  }
  if (entry.endDate) {
    if (!isValidDateStr(entry.endDate) || colDateStr > entry.endDate) {
      return false;
    }
  }
  if (entry.intervalWeeks === 2 && entry.startDate) {
    return Math.floor(daysBetween(entry.startDate, colDateStr) / 7) % 2 === 0;
  }
  return true;
};

const semesterFromYearMonth = (year, month) => {
  if (month >= 9) return `HK1 ${year}-${year + 1}`;
  if (month === 1) return `HK1 ${year - 1}-${year}`;
  if (month >= 2 && month <= 6) return `HK2 ${year - 1}-${year}`;
  return `HK3 ${year - 1}-${year}`;
};

export const detectSemesterFromInput = (filename, earliestDateStr) => {
  if (typeof filename === "string") {
    const m = /HK([123])[\s_-]*(\d{4})[-_](\d{4})/i.exec(filename);
    if (m && Number(m[3]) === Number(m[2]) + 1) {
      return `HK${m[1]} ${m[2]}-${m[3]}`;
    }
  }
  const dt = parseUtcDate(earliestDateStr);
  if (dt) {
    return semesterFromYearMonth(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
  }
  const now = new Date();
  return semesterFromYearMonth(now.getFullYear(), now.getMonth() + 1);
};

// --- Shared normalization & field parsers ---

const stripAccentsLower = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d");

const normalizeHeaderKey = (value) =>
  stripAccentsLower(value).replace(/[^a-z0-9]/g, "");

const clip = (value, maxLen) => String(value ?? "").trim().slice(0, maxLen);

const findNearestPeriod = (minutes, edge) => {
  let best = PERIOD_MINUTES[0].period;
  let bestDiff = Infinity;
  for (const p of PERIOD_MINUTES) {
    const diff = Math.abs(p[edge] - minutes);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = p.period;
    }
  }
  return best;
};

const DAY_NAME_MAP = {
  cn: 8,
  "chu nhat": 8,
  chunhat: 8,
  mon: 2,
  monday: 2,
  tue: 3,
  tues: 3,
  tuesday: 3,
  wed: 4,
  wednesday: 4,
  thu: 5,
  thur: 5,
  thurs: 5,
  thursday: 5,
  fri: 6,
  friday: 6,
  sat: 7,
  saturday: 7,
  sun: 8,
  sunday: 8,
};

const parseDayOfWeek = (raw) => {
  const norm = stripAccentsLower(raw).replace(/\s+/g, " ").trim();
  if (!norm) return null;
  if (/^[2-8]$/.test(norm)) return Number(norm);
  const thuMatch = /^(?:thu|t)\s*([2-8])$/.exec(norm);
  if (thuMatch) return Number(thuMatch[1]);
  return DAY_NAME_MAP[norm] ?? null;
};

const parsePeriodInt = (raw) => {
  const s = String(raw ?? "").trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 11 ? n : null;
};

const parsePeriods = (startRaw, endRaw, combinedRaw) => {
  const sStr = String(startRaw ?? "").trim();
  const eStr = String(endRaw ?? "").trim();
  if (sStr) {
    const startPeriod = parsePeriodInt(sStr);
    const endPeriod = eStr ? parsePeriodInt(eStr) : startPeriod;
    if (startPeriod && endPeriod && endPeriod >= startPeriod) {
      return { startPeriod, endPeriod };
    }
    return null;
  }

  let comb = stripAccentsLower(combinedRaw)
    .replace(/^tiet\s*:?\s*/, "")
    .trim();
  if (!comb) return null;

  const rangeMatch = /^(\d{1,2})\s*(?:-|–|—|~|\.\.|to)\s*(\d{1,2})$/.exec(comb);
  if (rangeMatch) {
    const startPeriod = parsePeriodInt(rangeMatch[1]);
    const endPeriod = parsePeriodInt(rangeMatch[2]);
    if (startPeriod && endPeriod && endPeriod >= startPeriod) {
      return { startPeriod, endPeriod };
    }
    return null;
  }

  if (/^\d{1,2}(?:\s*[,;/\s]\s*\d{1,2})+$/.test(comb)) {
    const nums = comb.split(/[\s,;/]+/).map(parsePeriodInt);
    if (nums.every(Boolean)) {
      return { startPeriod: Math.min(...nums), endPeriod: Math.max(...nums) };
    }
    return null;
  }

  return CONCAT_PERIOD_MAP.get(comb) ?? null;
};

const parseFlexibleDate = (raw) => {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: null };

  // ISO YYYY-MM-DD (or YYYY-M-D)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    const candidate = `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
    return isValidDateStr(candidate)
      ? { ok: true, value: candidate }
      : { ok: false, value: null };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const candidate = `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
    return isValidDateStr(candidate)
      ? { ok: true, value: candidate }
      : { ok: false, value: null };
  }

  // Excel serial date (40000..60000)
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial >= 40000 && serial <= 60000) {
      const dt = new Date(EXCEL_EPOCH_UTC_MS + Math.floor(serial) * MS_PER_DAY);
      return { ok: true, value: formatUtcDate(dt) };
    }
  }

  return { ok: false, value: null };
};

const parseIntervalWeeks = (raw) => {
  const s = stripAccentsLower(raw).trim();
  if (!s || s === "1") return { ok: true, value: 1 };
  if (s === "2" || s === "cach tuan" || s === "biweekly") {
    return { ok: true, value: 2 };
  }
  return { ok: false, value: 1 };
};

const HEADER_ALIASES = {
  classCode: ["classcode", "malop", "lop"],
  courseCode: ["coursecode", "mamon", "mamh", "mamonhoc"],
  courseName: ["coursename", "tenmon", "tenmonhoc", "monhoc", "mon"],
  dayOfWeek: ["dayofweek", "thu", "ngaytrongtuan"],
  startPeriod: ["startperiod", "tietbd", "tietbatdau", "tutiet"],
  endPeriod: ["endperiod", "tietkt", "tietketthuc", "dentiet"],
  periods: ["periods", "period", "tiet", "tiethoc"],
  room: ["room", "phong", "phonghoc", "location"],
  lecturer: ["lecturer", "giangvien", "gv"],
  startDate: ["startdate", "ngaybd", "ngaybatdau", "tungay"],
  endDate: ["enddate", "ngaykt", "ngayketthuc", "denngay"],
  intervalWeeks: ["intervalweeks", "cachtuan"],
};

const mapTabularRows = (rows) => {
  const nonEmpty = rows.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? "").trim() !== ""),
  );
  const entries = [];
  const warnings = [];
  const errors = [];

  if (nonEmpty.length < 2) {
    errors.push("File không có đủ dòng tiêu đề và dữ liệu lịch học.");
    return { entries, warnings, errors };
  }

  const headerRow = nonEmpty[0];
  const colMap = {};
  for (let i = 0; i < headerRow.length; i++) {
    const key = normalizeHeaderKey(headerRow[i]);
    if (!key) continue;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (colMap[field] === undefined && aliases.includes(key)) {
        colMap[field] = i;
        break;
      }
    }
  }

  const missingCols = [];
  if (colMap.classCode === undefined && colMap.courseCode === undefined) {
    missingCols.push("Mã lớp/Mã môn");
  }
  if (colMap.dayOfWeek === undefined) {
    missingCols.push("Thứ");
  }
  if (colMap.periods === undefined && colMap.startPeriod === undefined) {
    missingCols.push("Tiết học");
  }
  if (missingCols.length > 0) {
    errors.push(`Thiếu cột bắt buộc: ${missingCols.join(", ")}.`);
    return { entries, warnings, errors };
  }

  if (nonEmpty.length - 1 > MAX_PARSED_ROWS) {
    throw badRequest(`File vượt quá giới hạn tối đa ${MAX_PARSED_ROWS} lớp học.`);
  }

  const cell = (row, field) => {
    const idx = colMap[field];
    return idx === undefined ? "" : String(row[idx] ?? "").trim();
  };

  for (let i = 1; i < nonEmpty.length; i++) {
    const row = nonEmpty[i];
    const rowNum = i + 1;

    let classCode = clip(cell(row, "classCode"), 40).toUpperCase();
    let courseCode = clip(cell(row, "courseCode"), 20).toUpperCase();
    if (!courseCode && classCode) {
      courseCode = clip(classCode.split(".")[0], 20).toUpperCase();
    }
    if (!classCode && courseCode) {
      classCode = courseCode;
    }
    if (!classCode || !courseCode) {
      pushBounded(errors, `Dòng ${rowNum}: thiếu mã lớp hoặc mã môn.`, "lỗi");
      continue;
    }

    const dayOfWeek = parseDayOfWeek(cell(row, "dayOfWeek"));
    if (!dayOfWeek) {
      pushBounded(errors, `Dòng ${rowNum} (${classCode}): thứ không hợp lệ.`, "lỗi");
      continue;
    }

    const periods = parsePeriods(
      cell(row, "startPeriod"),
      cell(row, "endPeriod"),
      cell(row, "periods"),
    );
    if (!periods) {
      pushBounded(errors, `Dòng ${rowNum} (${classCode}): tiết học không hợp lệ.`, "lỗi");
      continue;
    }

    const startParsed = parseFlexibleDate(cell(row, "startDate"));
    if (!startParsed.ok) {
      pushBounded(warnings, `Dòng ${rowNum} (${classCode}): ngày bắt đầu không hợp lệ, đã bỏ qua.`, "cảnh báo");
    }
    const endParsed = parseFlexibleDate(cell(row, "endDate"));
    if (!endParsed.ok) {
      pushBounded(warnings, `Dòng ${rowNum} (${classCode}): ngày kết thúc không hợp lệ, đã bỏ qua.`, "cảnh báo");
    }

    let startDate = startParsed.value;
    let endDate = endParsed.value;
    if (startDate && endDate && endDate < startDate) {
      pushBounded(
        warnings,
        `Dòng ${rowNum} (${classCode}): ngày kết thúc sớm hơn ngày bắt đầu, đã bỏ qua ngày kết thúc.`,
        "cảnh báo",
      );
      endDate = null;
    }

    const intervalParsed = parseIntervalWeeks(cell(row, "intervalWeeks"));
    if (!intervalParsed.ok) {
      pushBounded(
        warnings,
        `Dòng ${rowNum} (${classCode}): giá trị cách tuần không hợp lệ, mặc định 1.`,
        "cảnh báo",
      );
    }

    entries.push({
      courseCode,
      classCode,
      courseName: clip(cell(row, "courseName"), 160) || courseCode,
      dayOfWeek,
      startPeriod: periods.startPeriod,
      endPeriod: periods.endPeriod,
      room: clip(cell(row, "room"), 60),
      lecturer: clip(cell(row, "lecturer"), 120),
      startDate,
      endDate,
      intervalWeeks: intervalParsed.value,
      externalUid: null,
    });
  }

  return { entries, warnings, errors };
};

// --- 1. ICS Parser (RFC 5545 + UIT Portal) ---

const unescapeIcsText = (str) =>
  str.replace(/\\([nN,;\\])/g, (_, ch) => (ch === "n" || ch === "N" ? "\n" : ch));

const parseIcsDateTime = (raw) => {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(
    String(raw ?? "").trim(),
  );
  if (!m) return null;
  const dateStr = `${m[1]}-${m[2]}-${m[3]}`;
  if (!isValidDateStr(dateStr)) return null;
  const minutes =
    m[4] !== undefined && m[5] !== undefined
      ? Number(m[4]) * 60 + Number(m[5])
      : null;
  return { dateStr, minutes };
};

const parseIcs = (buffer) => {
  const text = buffer
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r?\n[ \t]/g, "");
  const lines = text.split(/\r?\n/);

  const events = [];
  let current = null;
  let inAlarm = false;
  let veventCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const upper = trimmed.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      if (++veventCount > MAX_PARSED_ROWS) {
        throw badRequest(`File vượt quá giới hạn tối đa ${MAX_PARSED_ROWS} lớp học.`);
      }
      current = {};
      inAlarm = false;
      continue;
    }
    if (upper === "END:VEVENT") {
      if (current) events.push(current);
      current = null;
      inAlarm = false;
      continue;
    }
    if (!current) continue;
    if (upper === "BEGIN:VALARM") {
      inAlarm = true;
      continue;
    }
    if (upper === "END:VALARM") {
      inAlarm = false;
      continue;
    }
    if (inAlarm) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).split(";")[0].trim().toUpperCase();
    current[key] = line.slice(colonIdx + 1);
  }

  const entries = [];
  const warnings = [];
  const errors = [];

  if (events.length === 0) {
    errors.push("Không tìm thấy sự kiện lịch học (VEVENT) nào trong file .ics.");
    return { entries, warnings, errors };
  }

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const dtStart = parseIcsDateTime(ev.DTSTART);
    if (!dtStart) {
      pushBounded(errors, `Sự kiện #${i + 1}: thiếu hoặc sai định dạng DTSTART.`, "lỗi");
      continue;
    }
    const dtEnd = parseIcsDateTime(ev.DTEND);
    const summary = unescapeIcsText(ev.SUMMARY ?? "").trim();
    const description = unescapeIcsText(ev.DESCRIPTION ?? "");
    const room = clip(unescapeIcsText(ev.LOCATION ?? ""), 60);
    const externalUid = clip(ev.UID ?? "", 160) || null;

    // Extract classCode, courseCode, courseName, periods, lecturer from UIT DESCRIPTION
    const descClass = /Mã lớp:\s*(.+)/i.exec(description)?.[1]?.trim() ?? "";
    const descCourse = /Môn:\s*([A-Za-z0-9]+)\s*-\s*(.+)/i.exec(description);
    const descPeriod = /Tiết:?\s*(\d{1,2})\s*(?:-\s*(\d{1,2}))?/i.exec(description);
    const descLecturer = /GV:\s*(.+)/i.exec(description)?.[1]?.trim() ?? "";

    // Last (...) group in SUMMARY as fallback
    const parenMatches = [...summary.matchAll(/\(([^()]+)\)/g)];
    const lastParen = parenMatches.length > 0 ? parenMatches[parenMatches.length - 1] : null;
    const summaryClass = lastParen ? lastParen[1].trim() : "";
    const summaryWithoutParen = lastParen
      ? (summary.slice(0, lastParen.index) + summary.slice(lastParen.index + lastParen[0].length))
          .replace(/\s+/g, " ")
          .trim()
      : summary;

    let classCode = clip(descClass || summaryClass, 40).toUpperCase();
    let courseCode = clip(descCourse?.[1] ?? "", 20).toUpperCase();
    if (!courseCode && classCode) {
      courseCode = clip(classCode.split(".")[0], 20).toUpperCase();
    }
    if (!classCode && courseCode) {
      classCode = courseCode;
    }
    if (!classCode || !courseCode) {
      pushBounded(errors, `Sự kiện #${i + 1}: không xác định được mã lớp/mã môn.`, "lỗi");
      continue;
    }

    const courseName =
      clip(descCourse?.[2] ?? summaryWithoutParen, 160) || courseCode;

    let startPeriod = null;
    let endPeriod = null;
    if (descPeriod) {
      startPeriod = parsePeriodInt(descPeriod[1]);
      endPeriod = descPeriod[2] ? parsePeriodInt(descPeriod[2]) : startPeriod;
    }
    if (!startPeriod || !endPeriod || endPeriod < startPeriod) {
      if (dtStart.minutes !== null) {
        startPeriod = findNearestPeriod(dtStart.minutes, "startMin");
        endPeriod =
          dtEnd?.minutes !== null && dtEnd?.minutes !== undefined
            ? Math.max(startPeriod, findNearestPeriod(dtEnd.minutes, "endMin"))
            : startPeriod;
      } else {
        pushBounded(errors, `Sự kiện #${i + 1} (${classCode}): không xác định được tiết học.`, "lỗi");
        continue;
      }
    }

    // RRULE: UNTIL -> endDate (default startDate), INTERVAL -> 1 or 2
    let endDate = dtStart.dateStr;
    let intervalWeeks = 1;
    if (ev.RRULE) {
      const parts = Object.fromEntries(
        ev.RRULE.split(";")
          .map((p) => p.split("="))
          .filter((kv) => kv.length === 2)
          .map(([k, v]) => [k.trim().toUpperCase(), v.trim()]),
      );
      if (parts.UNTIL) {
        const until = parseIcsDateTime(parts.UNTIL);
        if (until && until.dateStr >= dtStart.dateStr) {
          endDate = until.dateStr;
        }
      }
      if (parts.INTERVAL) {
        const n = Number(parts.INTERVAL);
        if (Number.isFinite(n) && n >= 2) {
          intervalWeeks = 2;
          if (n > 2) {
            pushBounded(
              warnings,
              `Sự kiện ${classCode}: INTERVAL=${n} đã được chuẩn hóa về cách 2 tuần.`,
              "cảnh báo",
            );
          }
        }
      }
    }

    entries.push({
      courseCode,
      classCode,
      courseName,
      dayOfWeek: getDayOfWeekFromDate(dtStart.dateStr),
      startPeriod,
      endPeriod,
      room,
      lecturer: clip(descLecturer, 120),
      startDate: dtStart.dateStr,
      endDate,
      intervalWeeks,
      externalUid,
    });
  }

  return { entries, warnings, errors };
};

// --- 2. CSV Parser (RFC 4180) ---

const detectCsvDelimiter = (text) => {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== "") ?? "";
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ",") commas++;
    else if (!inQuotes && ch === ";") semis++;
  }
  return semis > commas ? ";" : ",";
};

const parseCsvGrid = (text) => {
  const clean = text.replace(/^\uFEFF/, "");
  const delimiter = detectCsvDelimiter(clean);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((c) => c.trim() !== "")) {
        rows.push(row);
        if (rows.length >= MAX_RAW_TABULAR_ROWS) return rows;
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== "")) {
      rows.push(row);
    }
  }
  return rows;
};

// --- 3. XLSX Parser (Pure node:zlib Bounded OOXML) ---

const decodeXmlEntities = (str) =>
  str.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    const code =
      entity[1] === "x" || entity[1] === "X"
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : m;
  });

const normalizeZipPath = (p) =>
  p.replace(/\\/g, "/").replace(/^\/+/, "");

const resolveXlTarget = (target) => {
  const clean = target.replace(/\\/g, "/").trim();
  const raw = clean.startsWith("/") ? clean.slice(1) : `xl/${clean}`;
  const out = [];
  for (const seg of raw.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out.join("/");
};

const openBoundedZip = (buffer) => {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw badRequest("File .xlsx không hợp lệ hoặc bị hỏng.");
  }

  // Locate EOCD scanning backward up to 65557 bytes
  const minPos = Math.max(0, buffer.length - 65557);
  let eocdPos = -1;
  for (let pos = buffer.length - 22; pos >= minPos; pos--) {
    if (
      buffer.readUInt32LE(pos) === 0x06054b50 &&
      pos + 22 + buffer.readUInt16LE(pos + 20) === buffer.length
    ) {
      eocdPos = pos;
      break;
    }
  }
  if (eocdPos === -1) {
    throw badRequest("File .xlsx bị hỏng (không tìm thấy cấu trúc ZIP).");
  }

  const totalEntries = buffer.readUInt16LE(eocdPos + 10);
  const cdSize = buffer.readUInt32LE(eocdPos + 12);
  const cdOffset = buffer.readUInt32LE(eocdPos + 16);
  if (
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize > eocdPos
  ) {
    throw badRequest("File .xlsx bị hỏng (Central Directory không hợp lệ).");
  }

  const entries = new Map();
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > cdEnd || buffer.readUInt32LE(pos) !== 0x02014b50) {
      throw badRequest("File .xlsx bị hỏng (Central Directory không hợp lệ).");
    }
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const uncompressedSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const nextPos = pos + 46 + nameLen + extraLen + commentLen;
    if (nextPos > cdEnd) {
      throw badRequest("File .xlsx bị hỏng (Central Directory vượt biên).");
    }
    const name = normalizeZipPath(buffer.toString("utf8", pos + 46, pos + 46 + nameLen));
    entries.set(name.toLowerCase(), { method, compressedSize, uncompressedSize, localOffset });
    pos = nextPos;
  }

  let totalDecompressed = 0;

  const readTextEntry = (path) => {
    const meta = entries.get(normalizeZipPath(path).toLowerCase());
    if (!meta) return null;

    const { method, compressedSize, uncompressedSize, localOffset } = meta;
    if (
      localOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localOffset) !== 0x04034b50
    ) {
      throw badRequest("File .xlsx bị hỏng (Local Header không hợp lệ).");
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length || dataEnd < dataStart) {
      throw badRequest("File .xlsx bị hỏng (dữ liệu nén vượt biên).");
    }

    const remaining = MAX_XLSX_XML_BYTES - totalDecompressed;
    const chunk = buffer.subarray(dataStart, dataEnd);

    if (method === 0) {
      if (chunk.length > remaining || uncompressedSize > remaining) {
        throw badRequest("File .xlsx vượt quá giới hạn dung lượng giải nén (10 MB).");
      }
      totalDecompressed += chunk.length;
      return chunk.toString("utf8");
    }

    if (method === 8) {
      if (remaining <= 0) {
        throw badRequest("File .xlsx vượt quá giới hạn dung lượng giải nén (10 MB).");
      }
      let inflated;
      try {
        inflated = zlib.inflateRawSync(chunk, { maxOutputLength: remaining });
      } catch (err) {
        if (err?.code === "ERR_BUFFER_TOO_LARGE") {
          throw badRequest("File .xlsx vượt quá giới hạn dung lượng giải nén (10 MB).");
        }
        throw badRequest("File .xlsx bị hỏng hoặc không thể giải nén.");
      }
      totalDecompressed += inflated.length;
      if (totalDecompressed > MAX_XLSX_XML_BYTES) {
        throw badRequest("File .xlsx vượt quá giới hạn dung lượng giải nén (10 MB).");
      }
      return inflated.toString("utf8");
    }

    throw badRequest("Phương thức nén trong file .xlsx không được hỗ trợ.");
  };

  return { readTextEntry };
};

const getXmlAttr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? decodeXmlEntities(m[1] ?? m[2] ?? "") : "";
};

const colLettersToIndex = (letters) => {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
};

const extractTextTags = (xml) => {
  let out = "";
  const re = /<(?:[\w]+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?t>)/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    if (m[1] !== undefined) out += decodeXmlEntities(m[1]);
  }
  return out;
};

const parseSharedStrings = (xml) => {
  if (!xml) return [];
  const strings = [];
  const re = /<(?:[\w]+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?si>)/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    strings.push(m[1] ? extractTextTags(m[1]) : "");
  }
  return strings;
};

const resolveFirstSheetPath = (workbookXml, relsXml) => {
  if (workbookXml && relsXml) {
    const sheetMatch = /<(?:[\w]+:)?sheet\b([^>]*?)\/?>/.exec(workbookXml);
    if (sheetMatch) {
      const rId =
        getXmlAttr(sheetMatch[1], "r:id") || getXmlAttr(sheetMatch[1], "id");
      if (rId) {
        const relRe = /<(?:[\w]+:)?Relationship\b([^>]*?)\/?>/g;
        let m;
        while ((m = relRe.exec(relsXml)) !== null) {
          if (getXmlAttr(m[1], "Id") === rId) {
            const target = getXmlAttr(m[1], "Target");
            if (target) return resolveXlTarget(target);
          }
        }
      }
    }
  }
  return "xl/worksheets/sheet1.xml";
};

const parseSheetGrid = (sheetXml, sharedStrings) => {
  const rows = [];
  const rowRe = /<(?:[\w]+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?row>)/g;
  const cellRe = /<(?:[\w]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w]+:)?c>)/g;
  const valRe = /<(?:[\w]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[\w]+:)?v>/;

  let rowMatch;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const rowInner = rowMatch[1];
    if (!rowInner) continue;

    const cells = [];
    let nextCol = 0;
    let cellMatch;
    cellRe.lastIndex = 0;

    while ((cellMatch = cellRe.exec(rowInner)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2];
      const ref = getXmlAttr(attrs, "r");
      const refMatch = /^([A-Z]+)\d+$/i.exec(ref);
      const colIdx = refMatch
        ? colLettersToIndex(refMatch[1].toUpperCase())
        : nextCol;
      nextCol = colIdx + 1;
      if (colIdx < 0 || colIdx >= 1024 || inner === undefined) continue;

      const type = getXmlAttr(attrs, "t");
      let value = "";
      if (type === "s") {
        const v = valRe.exec(inner);
        const idx = v ? Number(v[1].trim()) : -1;
        value = sharedStrings[idx] ?? "";
      } else if (type === "inlineStr") {
        value = extractTextTags(inner);
      } else {
        const v = valRe.exec(inner);
        value = v ? decodeXmlEntities(v[1].trim()) : "";
      }

      while (cells.length < colIdx) cells.push("");
      cells[colIdx] = value;
    }

    if (cells.some((c) => c.trim() !== "")) {
      rows.push(cells);
      if (rows.length >= MAX_RAW_TABULAR_ROWS) break;
    }
  }

  return rows;
};

const parseXlsx = (buffer) => {
  const zip = openBoundedZip(buffer);
  const workbookXml = zip.readTextEntry("xl/workbook.xml");
  const relsXml = zip.readTextEntry("xl/_rels/workbook.xml.rels");
  const sharedStringsXml = zip.readTextEntry("xl/sharedStrings.xml");
  const sheetPath = resolveFirstSheetPath(workbookXml, relsXml);
  const sheetXml = zip.readTextEntry(sheetPath);

  if (!sheetXml) {
    throw badRequest("File .xlsx không có trang tính hợp lệ.");
  }

  const sharedStrings = parseSharedStrings(sharedStringsXml);
  const grid = parseSheetGrid(sheetXml, sharedStrings);
  return mapTabularRows(grid);
};

// --- Main Entry Point ---

export const parseScheduleFile = (buffer, originalName = "") => {
  if (!(buffer instanceof Uint8Array) || buffer.length === 0) {
    throw badRequest("File lịch học trống hoặc không hợp lệ.");
  }
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  const ext =
    typeof originalName === "string"
      ? (originalName.trim().toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "")
      : "";

  const isOle2 =
    buf.length >= 4 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0;

  if (isOle2 || ext === "xls") {
    throw badRequest(LEGACY_XLS_MESSAGE);
  }

  let source;
  let parsed;
  if (ext === "ics") {
    source = "ics";
    parsed = parseIcs(buf);
  } else if (ext === "csv") {
    source = "csv";
    parsed = mapTabularRows(parseCsvGrid(buf.toString("utf8")));
  } else if (ext === "xlsx") {
    source = "xlsx";
    parsed = parseXlsx(buf);
  } else {
    throw badRequest(
      "Định dạng file không được hỗ trợ. Vui lòng chọn file .ics, .csv hoặc .xlsx.",
    );
  }

  let earliestDate = null;
  for (const entry of parsed.entries) {
    if (entry.startDate && (!earliestDate || entry.startDate < earliestDate)) {
      earliestDate = entry.startDate;
    }
  }

  return {
    source,
    detectedSemester: detectSemesterFromInput(originalName, earliestDate),
    entries: parsed.entries,
    warnings: parsed.warnings,
    errors: parsed.errors,
  };
};
