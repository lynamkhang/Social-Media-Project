import { memo, useEffect, useRef, useState } from "react";
import {
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Reply,
  SmilePlus,
  Trash2,
  Undo2,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  cn,
  formatMessageTime,
  getEmojiSizeClass,
  REACTION_OPTIONS,
  type ReactionType,
} from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import type { Message, MessageMediaItem, Participant } from "@/types/chat";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import UserAvatar from "../profile/UserAvatar";

interface MessageItemProps {
  message: Message;
  prevMessage?: Message;
  sender?: Participant;
  showSenderName?: boolean;
  isPinned?: boolean;
  isLastMessage: boolean;
  lastMessageStatus: "delivered" | "seen";
}

const MessageItem = ({
  message,
  prevMessage,
  sender,
  showSenderName,
  isPinned = false,
  isLastMessage,
  lastMessageStatus,
}: MessageItemProps) => {
  const currentUserId = useAuthStore((s) => s.user?._id);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(message.content ?? "");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };
  const scheduleOpen = () => {
    clearHoverTimer();
    hoverTimerRef.current = setTimeout(() => setPickerOpen(true), 120);
  };
  const scheduleClose = () => {
    clearHoverTimer();
    hoverTimerRef.current = setTimeout(() => setPickerOpen(false), 180);
  };

  useEffect(() => clearHoverTimer, []);

  if (message.messageType === "system") {
    return (
      <div className="my-2 text-center text-xs text-muted-foreground">
        {message.content}
      </div>
    );
  }

  const isRecalled = Boolean(message.recalledAt);
  const mediaItems: MessageMediaItem[] = isRecalled
    ? []
    : message.media && message.media.length > 0
      ? message.media
      : (message.mediaUrls ?? []).map((url) => ({
          url,
          type: message.messageType === "video" ? "video" : "image",
        }));
  const hasText = Boolean(message.content?.trim());
  const emojiSizeClass =
    !isRecalled && mediaItems.length === 0
      ? getEmojiSizeClass(message.content)
      : null;
  const isSending = message._id.startsWith("temp-");
  const isGroupBreak =
    !prevMessage ||
    prevMessage.messageType === "system" ||
    message.senderId !== prevMessage.senderId ||
    new Date(message.createdAt).getTime() -
      new Date(prevMessage.createdAt).getTime() >
      120000;

  const reactions = isRecalled ? [] : (message.reactions ?? []);
  const myReaction =
    reactions.find((r) => r.userId === currentUserId)?.type ?? null;
  const reactionCounts: Partial<Record<ReactionType, number>> = {};
  for (const r of reactions) {
    reactionCounts[r.type] = (reactionCounts[r.type] ?? 0) + 1;
  }
  const reactionEntries = REACTION_OPTIONS.filter(
    (opt) => (reactionCounts[opt.type] ?? 0) > 0,
  ).sort(
    (a, b) => (reactionCounts[b.type] ?? 0) - (reactionCounts[a.type] ?? 0),
  );
  const totalReactions = reactions.length;

  const handleReact = (reaction: ReactionType | null) => {
    clearHoverTimer();
    setPickerOpen(false);
    void useChatStore
      .getState()
      .reactMessage(message.conversationId, message._id, reaction);
  };

  const handleSaveEdit = () => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    setEditing(false);
    void useChatStore
      .getState()
      .editMessage(message.conversationId, message._id, trimmed);
  };

  const handleRecall = (scope: "me" | "everyone") => {
    setEditing(false);
    void useChatStore
      .getState()
      .recallMessage(message.conversationId, message._id, scope);
  };

  const jumpToReplied = () => {
    const targetId = message.replyTo?.messageId;
    if (!targetId) return;
    document
      .getElementById(`msg-${targetId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div
      id={`msg-${message._id}`}
      className={cn(
        "group flex gap-2",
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

        {!isRecalled && message.replyTo ? (
          <button
            type="button"
            onClick={jumpToReplied}
            className={cn(
              "max-w-full cursor-pointer rounded-xl border-l-2 border-primary/70 bg-muted/70 px-2.5 py-1.5 text-left text-xs transition-smooth hover:bg-muted",
              message.isOwn ? "self-end" : "self-start",
            )}
          >
            <p className="truncate font-semibold text-foreground/85">
              {message.replyTo.senderName || "Thành viên"}
            </p>
            <p className="truncate text-muted-foreground">
              {message.replyTo.content ||
                (message.replyTo.messageType === "image"
                  ? "Hình ảnh"
                  : message.replyTo.messageType === "video"
                    ? "Video"
                    : "Tin nhắn")}
            </p>
          </button>
        ) : null}

        <div
          className={cn(
            "flex items-center gap-1",
            message.isOwn && "flex-row-reverse",
          )}
        >
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveEdit();
              }}
              className="flex flex-col gap-1.5 rounded-2xl border border-ring bg-card p-2.5 shadow-2xs min-w-[220px] max-w-full"
            >
              <textarea
                rows={2}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setEditText(message.content ?? "");
                    setEditing(false);
                  } else if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSaveEdit();
                  }
                }}
                autoFocus
                aria-label="Chỉnh sửa tin nhắn"
                className="w-full resize-none rounded-lg border border-input bg-muted/40 px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:border-ring"
              />
              <div className="flex justify-end gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditText(message.content ?? "");
                    setEditing(false);
                  }}
                >
                  Huỷ
                </Button>
                <Button type="submit" size="xs" disabled={!editText.trim()}>
                  Lưu
                </Button>
              </div>
            </form>
          ) : isRecalled ? (
            <div className="rounded-2xl border border-dashed border-border bg-muted/40 px-3.5 py-2 text-sm italic text-muted-foreground">
              Tin nhắn đã được thu hồi
            </div>
          ) : (
            <div
              className={cn(
                "flex flex-col gap-1.5 transition-opacity duration-150",
                message.isOwn ? "items-end" : "items-start",
                isSending && "opacity-70",
              )}
            >
              {mediaItems.length > 0 ? (
                <div
                  className={cn(
                    "grid gap-1.5 max-w-[260px]",
                    mediaItems.length > 1 ? "grid-cols-2" : "grid-cols-1",
                  )}
                >
                  {mediaItems.map((item, idx) =>
                    item.type === "video" ? (
                      <video
                        key={item.publicId || item.url || idx}
                        src={item.url}
                        controls
                        preload="metadata"
                        className="max-h-56 w-full rounded-xl bg-slate-950 object-contain"
                      />
                    ) : (
                      <button
                        key={item.publicId || item.url || idx}
                        type="button"
                        onClick={() => setLightboxUrl(item.url)}
                        aria-label={`Xem ảnh tin nhắn ${idx + 1}`}
                        className="overflow-hidden rounded-xl border border-border/60 bg-muted/40 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <img
                          src={item.url}
                          alt={`Ảnh tin nhắn ${idx + 1}`}
                          loading="lazy"
                          className={cn(
                            "w-full object-cover",
                            mediaItems.length > 1 ? "aspect-square" : "max-h-60",
                          )}
                        />
                      </button>
                    ),
                  )}
                </div>
              ) : null}

              {hasText ? (
                <div
                  className={cn(
                    "whitespace-pre-wrap break-words",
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
              ) : null}
            </div>
          )}

          {!isSending && !editing ? (
            <div
              className={cn(
                "flex shrink-0 items-center gap-0.5 opacity-60 transition-smooth focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100",
                (pickerOpen || menuOpen) && "sm:opacity-100 opacity-100",
              )}
            >
              {!isRecalled ? (
                <>
                  <PopoverPrimitive.Root
                    open={pickerOpen}
                    onOpenChange={(next) => {
                      clearHoverTimer();
                      setPickerOpen(next);
                    }}
                  >
                    <PopoverPrimitive.Trigger asChild>
                      <button
                        type="button"
                        aria-label="Thả cảm xúc tin nhắn"
                        onMouseEnter={scheduleOpen}
                        onMouseLeave={scheduleClose}
                        className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                      >
                        <SmilePlus className="size-3.5" aria-hidden="true" />
                      </button>
                    </PopoverPrimitive.Trigger>
                    <PopoverPrimitive.Portal>
                      <PopoverPrimitive.Content
                        side="top"
                        align={message.isOwn ? "end" : "start"}
                        sideOffset={6}
                        collisionPadding={8}
                        onOpenAutoFocus={(e) => e.preventDefault()}
                        onMouseEnter={clearHoverTimer}
                        onMouseLeave={scheduleClose}
                        role="group"
                        aria-label="Chọn cảm xúc tin nhắn"
                        className="z-50 flex items-center gap-1 rounded-full border border-border bg-popover px-2 py-1.5 shadow-[var(--shadow-popover)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 duration-150"
                      >
                        {REACTION_OPTIONS.map((opt) => (
                          <button
                            key={opt.type}
                            type="button"
                            title={opt.label}
                            aria-label={opt.label}
                            aria-pressed={myReaction === opt.type}
                            onClick={() => handleReact(opt.type)}
                            className={cn(
                              "flex size-8 cursor-pointer items-center justify-center rounded-full text-lg transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-ring outline-none",
                              myReaction === opt.type && "bg-primary/15",
                            )}
                          >
                            {opt.emoji}
                          </button>
                        ))}
                      </PopoverPrimitive.Content>
                    </PopoverPrimitive.Portal>
                  </PopoverPrimitive.Root>

                  <button
                    type="button"
                    aria-label="Trả lời tin nhắn"
                    onClick={() => useChatStore.getState().setReplyingTo(message)}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                  >
                    <Reply className="size-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : null}

              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Tùy chọn tin nhắn"
                    className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-smooth hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                  >
                    <MoreHorizontal className="size-3.5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align={message.isOwn ? "end" : "start"}
                  className="w-52"
                >
                  {!isRecalled ? (
                    <DropdownMenuItem
                      onSelect={() =>
                        void useChatStore
                          .getState()
                          .togglePinMessage(
                            message.conversationId,
                            message._id,
                            !isPinned,
                          )
                      }
                    >
                      {isPinned ? (
                        <PinOff aria-hidden="true" />
                      ) : (
                        <Pin aria-hidden="true" />
                      )}
                      <span>
                        {isPinned ? "Bỏ ghim tin nhắn" : "Ghim tin nhắn"}
                      </span>
                    </DropdownMenuItem>
                  ) : null}
                  {message.isOwn && !isRecalled && hasText ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        setEditText(message.content ?? "");
                        setEditing(true);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                      <span>Chỉnh sửa tin nhắn</span>
                    </DropdownMenuItem>
                  ) : null}
                  {message.isOwn && !isRecalled ? (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => handleRecall("everyone")}
                    >
                      <Undo2 aria-hidden="true" />
                      <span>Thu hồi với mọi người</span>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onSelect={() => handleRecall("me")}>
                    <Trash2 aria-hidden="true" />
                    <span>Thu hồi ở phía bạn</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : null}
        </div>

        {totalReactions > 0 ? (
          <button
            type="button"
            onClick={() =>
              myReaction ? handleReact(null) : setPickerOpen(true)
            }
            aria-label={
              myReaction ? "Bỏ cảm xúc của bạn" : "Xem và chọn cảm xúc"
            }
            className={cn(
              "-mt-1 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium shadow-2xs transition-smooth hover:scale-105",
              myReaction
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground",
            )}
          >
            <span>
              {reactionEntries
                .slice(0, 3)
                .map((r) => r.emoji)
                .join("")}
            </span>
            <span>{totalReactions}</span>
          </button>
        ) : null}

        <div className="flex items-center gap-1.5 px-1">
          {isGroupBreak ? (
            <span className="text-[11px] text-muted-foreground">
              {formatMessageTime(new Date(message.createdAt))}
            </span>
          ) : null}

          {!isRecalled && isPinned ? (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              <Pin className="size-3" aria-hidden="true" />
              <span>Đã ghim</span>
            </span>
          ) : null}

          {!isRecalled && message.editedAt ? (
            <span
              title={`Chỉnh sửa lúc ${new Date(message.editedAt).toLocaleString("vi-VN")}`}
              className="text-[11px] italic text-muted-foreground/85"
            >
              {isGroupBreak ? "· Đã chỉnh sửa" : "Đã chỉnh sửa"}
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

      {lightboxUrl ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) setLightboxUrl(null);
          }}
        >
          <DialogContent className="max-w-4xl border-border/40 bg-slate-950/95 p-2 sm:p-4 text-white">
            <DialogTitle className="sr-only">Xem ảnh tin nhắn</DialogTitle>
            <img
              src={lightboxUrl}
              alt="Ảnh tin nhắn phóng to"
              className="mx-auto max-h-[80dvh] w-auto rounded-lg object-contain"
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
};

export default memo(MessageItem);
