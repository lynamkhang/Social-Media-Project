import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const rtf = new Intl.RelativeTimeFormat("vi", { style: "narrow" });
const timeFmt = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dayFmt = new Intl.DateTimeFormat("vi-VN", {
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const fullFmt = new Intl.DateTimeFormat("vi-VN", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const formatOnlineTime = (date: Date) => {
  const mins = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (mins < 60) return rtf.format(-mins, "minute");
  const hours = Math.floor(mins / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return rtf.format(-days, "day");
  const months = Math.floor(days / 30);
  if (months < 12) return rtf.format(-months, "month");
  return rtf.format(-Math.floor(days / 365), "year");
};

export const formatMessageTime = (date: Date) => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - date.getTime()) / 86400000);

  if (date.getTime() >= startOfToday) return timeFmt.format(date);
  if (diffDays === 0) return `Hôm qua ${timeFmt.format(date)}`;
  if (date.getFullYear() === now.getFullYear()) return dayFmt.format(date);
  return fullFmt.format(date);
};

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMOJI_GRAPHEME_RE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u;

export const getEmojiSizeClass = (content?: string | null): string | null => {
  const trimmed = content?.trim();
  if (!trimmed) return null;

  const graphemes = Array.from(segmenter.segment(trimmed), (s) => s.segment).filter(
    (g) => g.trim() !== "",
  );
  if (
    graphemes.length === 0 ||
    graphemes.length > 6 ||
    !graphemes.every((g) => EMOJI_GRAPHEME_RE.test(g))
  ) {
    return null;
  }

  if (graphemes.length === 1) return "text-5xl leading-none";
  if (graphemes.length <= 3) return "text-3xl leading-tight";
  return "text-2xl leading-snug";
};

// ponytail: mime/ext check mirrors multer.js; server remains source of truth
export const MAX_MEDIA_FILE_SIZE = 20 * 1024 * 1024; // 20MB, matches backend multer.js

export const isOversizedMediaFile = (file: File) =>
  file.size > MAX_MEDIA_FILE_SIZE;

export const extractApiErrorMessage = (error: unknown, fallback: string): string => {
  if (error && typeof error === "object" && "response" in error) {
    const msg = (error as { response?: { data?: { message?: unknown } } }).response
      ?.data?.message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
};

export const normalizeMediaFile = (file: File) => {
  if (file.name && /\.[a-z0-9]+$/i.test(file.name)) return file;
  const ext =
    file.type.split("/")[1]?.split(";")[0]?.replace("jpeg", "jpg") || "png";
  return new File([file], `pasted-${Date.now()}.${ext}`, {
    type: file.type || "image/png",
  });
};

export type ReactionType = "like" | "love" | "haha" | "wow" | "sad" | "angry";

export const REACTION_OPTIONS: {
  type: ReactionType;
  emoji: string;
  label: string;
  colorClass: string;
}[] = [
  { type: "like", emoji: "👍", label: "Thích", colorClass: "text-primary" },
  { type: "love", emoji: "❤️", label: "Yêu thích", colorClass: "text-engagement" },
  { type: "haha", emoji: "😂", label: "Haha", colorClass: "text-warning" },
  { type: "wow", emoji: "😮", label: "Wow", colorClass: "text-warning" },
  { type: "sad", emoji: "😢", label: "Buồn", colorClass: "text-warning" },
  { type: "angry", emoji: "😡", label: "Phẫn nộ", colorClass: "text-destructive" },
];
