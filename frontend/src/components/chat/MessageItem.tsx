import { memo } from "react";
import { cn, formatMessageTime } from "@/lib/utils";
import type { Message, Participant } from "@/types/chat";
import UserAvatar from "../profile/UserAvatar";

interface MessageItemProps {
  message: Message;
  prevMessage?: Message;
  sender?: Participant;
  showSenderName?: boolean;
  isLastMessage: boolean;
  lastMessageStatus: "delivered" | "seen";
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const EMOJI_GRAPHEME_RE = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u;

const getEmojiSizeClass = (content: string | null): string | null => {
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

const MessageItem = ({
  message,
  prevMessage,
  sender,
  showSenderName,
  isLastMessage,
  lastMessageStatus,
}: MessageItemProps) => {
  if (message.messageType === "system") {
    return (
      <div className="my-2 text-center text-xs text-muted-foreground">
        {message.content}
      </div>
    );
  }

  const emojiSizeClass = getEmojiSizeClass(message.content);
  const isSending = message._id.startsWith("temp-");
  const isGroupBreak =
    !prevMessage ||
    prevMessage.messageType === "system" ||
    message.senderId !== prevMessage.senderId ||
    new Date(message.createdAt).getTime() -
      new Date(prevMessage.createdAt).getTime() >
      120000;

  return (
    <div
      className={cn(
        "flex gap-2",
        isGroupBreak && "mt-2",
        isSending && "message-enter",
        message.isOwn ? "justify-end" : "justify-start",
      )}
    >
      {!message.isOwn ? (
        <div className="w-8 shrink-0 self-end">
          {isGroupBreak ? (
            <UserAvatar
              type="chat"
              name={sender?.fullName ?? "UITSocial"}
              avatarUrl={sender?.avatarUrl ?? undefined}
            />
          ) : null}
        </div>
      ) : null}

      <div
        className={cn(
          "flex max-w-[78%] sm:max-w-md lg:max-w-xl flex-col space-y-1",
          message.isOwn ? "items-end" : "items-start",
        )}
      >
        {showSenderName && !message.isOwn && isGroupBreak ? (
          <span className="px-1 text-xs font-medium text-muted-foreground">
            {sender?.fullName ?? "Thành viên"}
          </span>
        ) : null}

        <div
          className={cn(
            "whitespace-pre-wrap break-words transition-opacity duration-150",
            isSending && "opacity-70",
            emojiSizeClass
              ? `${emojiSizeClass} px-1 py-0.5`
              : cn(
                  "rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed",
                  message.isOwn
                    ? "chat-bubble-sent rounded-br-md"
                    : "chat-bubble-received rounded-bl-md",
                ),
          )}
        >
          {message.content}
        </div>

        <div className="flex items-center gap-1.5 px-1">
          {isGroupBreak ? (
            <span className="text-[11px] text-muted-foreground">
              {formatMessageTime(new Date(message.createdAt))}
            </span>
          ) : null}

          {message.isOwn && isLastMessage ? (
            <span
              className={cn(
                "text-[11px] font-medium",
                lastMessageStatus === "seen"
                  ? "text-primary"
                  : "text-muted-foreground",
              )}
            >
              {isSending
                ? "Đang gửi..."
                : lastMessageStatus === "seen"
                  ? "Đã xem"
                  : "Đã gửi"}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default memo(MessageItem);
