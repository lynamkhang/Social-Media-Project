import { cn, formatMessageTime } from "@/lib/utils";
import type { Message, Participant } from "@/types/chat";
import UserAvatar from "../profile/UserAvatar";

interface MessageItemProps {
  message: Message;
  prevMessage?: Message;
  sender?: Participant;
  isLastMessage: boolean;
  lastMessageStatus: "delivered" | "seen";
}

const MessageItem = ({
  message,
  prevMessage,
  sender,
  isLastMessage,
  lastMessageStatus,
}: MessageItemProps) => {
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
          "max-w-xs lg:max-w-md space-y-1 flex flex-col",
          message.isOwn ? "items-end" : "items-start",
        )}
      >
        <div
          className={cn(
            "rounded-xl p-3 text-sm leading-relaxed break-words",
            message.isOwn ? "chat-bubble-sent" : "chat-bubble-received",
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
            {lastMessageStatus === "seen" ? "Đã xem" : "Đã gửi"}
          </span>
        )}
      </div>
    </div>
  );
};

export default MessageItem;
