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
    message.senderId !== prevMessage.senderId ||
    new Date(message.createdAt).getTime() -
      new Date(prevMessage.createdAt).getTime() >
      30000;

  return (
    <div
      className={cn(
        "flex gap-2 message-bounce",
        message.isOwn ? "justify-end" : "justify-start",
      )}
    >
      {/* avatar */}
      {!message.isOwn && (
        <div className="w-8 shrink-0">
          {isGroupBreak && (
            <UserAvatar
              type="chat"
              name={sender?.fullName ?? "SVUIT"}
              avatarUrl={sender?.avatarUrl ?? undefined}
            />
          )}
        </div>
      )}

      {/* Tin nhắn */}
      <div
        className={cn(
          "max-w-sm lg:max-w-xl space-y-1 flex flex-col",
          message.isOwn ? "items-end" : "items-start",
        )}
      >
        {showSenderName && !message.isOwn && isGroupBreak && (
          <span className="text-xs font-medium text-muted-foreground px-1">
            {sender?.fullName ?? "Thành viên"}
          </span>
        )}
        <div
          className={cn(
            "break-words transition-opacity duration-150",
            isSending && "opacity-70",
            emojiSizeClass
              ? `${emojiSizeClass} px-1 py-0.5`
              : cn(
                  "rounded-2xl px-4 py-3 text-base leading-relaxed",
                  message.isOwn ? "chat-bubble-sent" : "chat-bubble-received",
                ),
          )}
        >
          {message.content}
        </div>

        {/* Time */}
        {isGroupBreak && (
          <span className="text-xs text-muted-foreground px-1">
            {formatMessageTime(new Date(message.createdAt))}
          </span>
        )}

        {/* Seen / Delivered */}
        {message.isOwn && isLastMessage && (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-1.5 py-0.5 text-xs font-medium",
              lastMessageStatus === "seen"
                ? "bg-primary/20 text-primary"
                : "bg-muted text-muted-foreground",
            )}
          >
            {isSending
              ? "Đang gửi..."
              : lastMessageStatus === "seen"
                ? "Đã xem"
                : "Đã gửi"}
          </span>
        )}
      </div>
    </div>
  );
};

export default MessageItem;
