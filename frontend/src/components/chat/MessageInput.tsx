import { useEffect, useRef, useState } from "react";
import { ImagePlus, Reply, SendHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { cn, isOversizedMediaFile, normalizeMediaFile } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation, MessageReply } from "@/types/chat";
import { Button } from "../ui/button";
import EmojiPicker from "./EmojiPicker";

const MAX_CHAT_MEDIA = 4;

interface PreviewFile {
  file: File;
  url: string;
  isVideo: boolean;
}

const MessageInput = ({ selectedConvo }: { selectedConvo: Conversation }) => {
  const user = useAuthStore((s) => s.user);
  const sendDirectMessage = useChatStore((s) => s.sendDirectMessage);
  const sendGroupMessage = useChatStore((s) => s.sendGroupMessage);
  const replyingTo = useChatStore((s) => s.replyingTo);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const friends = useFriendStore((s) => s.friends);
  const friendsLoading = useFriendStore((s) => s.loading);
  const [value, setValue] = useState("");
  const [previews, setPreviews] = useState<PreviewFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewsRef = useRef<PreviewFile[]>([]);
  previewsRef.current = previews;

  useEffect(() => {
    if (replyingTo) textareaRef.current?.focus();
  }, [replyingTo]);

  useEffect(() => {
    return () => {
      previewsRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  if (!user) return null;

  const otherUser =
    selectedConvo.type === "direct"
      ? selectedConvo.participants.find((p) => p._id !== user._id)
      : null;

  const isNotFriend =
    selectedConvo.type === "direct" &&
    !friendsLoading &&
    !!otherUser &&
    !friends.some((f) => f._id === otherUser._id);

  if (isNotFriend) {
    return (
      <div className="flex min-h-16 items-center justify-center border-t border-border bg-card px-4 py-3 text-center text-sm text-muted-foreground">
        Các bạn không còn là bạn bè — hãy kết bạn lại để tiếp tục trò chuyện.
      </div>
    );
  }

  const resetTextareaHeight = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const clearPreviews = () => {
    setPreviews((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.url));
      return [];
    });
  };

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;

    const validType = incoming.filter(
      (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
    );
    if (validType.length < incoming.length) {
      toast.warning("Chỉ hỗ trợ tệp hình ảnh hoặc video.");
    }
    const media = validType
      .filter((f) => !isOversizedMediaFile(f))
      .map(normalizeMediaFile);
    if (media.length < validType.length) {
      toast.warning("Mỗi tệp hình ảnh hoặc video tối đa 20MB.");
    }
    if (media.length === 0) return;

    const available = MAX_CHAT_MEDIA - previewsRef.current.length;
    if (available <= 0) {
      toast.warning(`Mỗi tin nhắn tối đa ${MAX_CHAT_MEDIA} ảnh hoặc video.`);
      return;
    }

    const accepted = media.slice(0, available);
    if (media.length > available) {
      toast.warning(`Chỉ thêm tối đa ${MAX_CHAT_MEDIA} tệp media.`);
    }

    const mapped: PreviewFile[] = accepted.map((file) => ({
      file,
      url: URL.createObjectURL(file),
      isVideo: file.type.startsWith("video/"),
    }));
    setPreviews((prev) => [...prev, ...mapped]);
  };

  const removePreview = (index: number) => {
    setPreviews((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    addFiles(selected);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const fromItems = Array.from(e.clipboardData.items)
      .filter(
        (item) =>
          item.kind === "file" &&
          (item.type.startsWith("image/") || item.type.startsWith("video/")),
      )
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    const pasted =
      fromItems.length > 0
        ? fromItems
        : Array.from(e.clipboardData.files).filter(
            (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
          );
    if (pasted.length === 0) return;
    e.preventDefault();
    addFiles(pasted);
  };

  const activeReply =
    replyingTo && replyingTo.conversationId === selectedConvo._id
      ? replyingTo
      : null;

  const replySenderName = activeReply
    ? activeReply.isOwn
      ? user.fullName
      : (selectedConvo.participants.find((p) => p._id === activeReply.senderId)
          ?.fullName ?? "Thành viên")
    : "";

  const submitMessage = async () => {
    const content = value.trim();
    const files = previews.map((p) => p.file);
    if (!content && files.length === 0) return;

    const currentReply = activeReply;
    const optimisticReply: MessageReply | null = currentReply
      ? {
          messageId: currentReply._id,
          senderId: currentReply.senderId,
          senderName: replySenderName,
          content: (currentReply.content ?? "").slice(0, 200),
          messageType: currentReply.messageType ?? "text",
        }
      : null;

    setValue("");
    setReplyingTo(null);
    clearPreviews();
    resetTextareaHeight();

    try {
      if (selectedConvo.type === "direct") {
        if (!otherUser) return;
        await sendDirectMessage(otherUser._id, content, files, optimisticReply);
      } else {
        await sendGroupMessage(
          selectedConvo._id,
          content,
          files,
          optimisticReply,
        );
      }
    } catch {
      setValue(content);
      if (currentReply) setReplyingTo(currentReply);
      if (files.length > 0) addFiles(files);
      toast.error("Lỗi xảy ra khi gửi tin nhắn. Bạn hãy thử lại!");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitMessage();
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && activeReply) {
      setReplyingTo(null);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={cn(
        "border-t border-border bg-card transition-smooth",
        isDragging && "bg-primary/5 ring-2 ring-inset ring-primary",
      )}
    >
      {activeReply ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-4 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Reply className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate font-semibold text-foreground">
                Đang trả lời {activeReply.isOwn ? "chính bạn" : replySenderName}
              </p>
              <p className="truncate text-muted-foreground">
                {activeReply.content ||
                  (activeReply.messageType === "video"
                    ? "[Video]"
                    : activeReply.messageType === "image"
                      ? "[Hình ảnh]"
                      : "Tin nhắn")}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Hủy trả lời"
            onClick={() => setReplyingTo(null)}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {previews.length > 0 ? (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-border/70 bg-muted/30 px-4 py-2">
          {previews.map((item, idx) => (
            <div
              key={item.url}
              className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-border bg-muted"
            >
              {item.isVideo ? (
                <video src={item.url} className="h-full w-full object-cover" />
              ) : (
                <img
                  src={item.url}
                  alt={`Xem trước ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
              )}
              <button
                type="button"
                onClick={() => removePreview(idx)}
                aria-label={`Xóa tệp ${idx + 1}`}
                className="absolute top-0.5 right-0.5 flex size-5 cursor-pointer items-center justify-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 px-3 py-2.5 sm:px-4 sm:py-3"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleSelectFiles}
          className="hidden"
        />
        <div className="flex flex-1 items-end gap-0.5 rounded-2xl border border-input bg-muted/50 px-3 py-1.5 transition-smooth focus-within:border-ring focus-within:bg-card focus-within:ring-[3px] focus-within:ring-ring/25">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder={
              isDragging
                ? "Thả ảnh / video vào đây..."
                : "Nhập tin nhắn... (dán hoặc kéo thả ảnh/video)"
            }
            aria-label="Nội dung tin nhắn"
            className="max-h-32 min-h-[26px] w-full resize-none bg-transparent py-1 text-[15px] leading-snug text-foreground placeholder:text-muted-foreground outline-none beautiful-scrollbar"
          />
          <div className="flex shrink-0 items-center gap-0.5 pb-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={previews.length >= MAX_CHAT_MEDIA}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Đính kèm ảnh hoặc video"
              className="rounded-full text-muted-foreground hover:text-foreground"
            >
              <ImagePlus className="size-4" aria-hidden="true" />
            </Button>
            <EmojiPicker
              onChange={(emoji) => {
                setValue((prev) => prev + emoji);
                textareaRef.current?.focus();
              }}
            />
          </div>
        </div>

        <Button
          type="submit"
          size="icon-lg"
          disabled={!value.trim() && previews.length === 0}
          aria-label="Gửi tin nhắn"
          className="shrink-0 rounded-full"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
        </Button>
      </form>
    </div>
  );
};

export default MessageInput;
