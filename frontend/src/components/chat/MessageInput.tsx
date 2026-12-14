import { useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
import { Button } from "../ui/button";
import EmojiPicker from "./EmojiPicker";

const MessageInput = ({ selectedConvo }: { selectedConvo: Conversation }) => {
  const user = useAuthStore((s) => s.user);
  const sendDirectMessage = useChatStore((s) => s.sendDirectMessage);
  const sendGroupMessage = useChatStore((s) => s.sendGroupMessage);
  const friends = useFriendStore((s) => s.friends);
  const friendsLoading = useFriendStore((s) => s.loading);
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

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

  const submitMessage = async () => {
    const content = value.trim();
    if (!content) return;

    setValue("");
    resetTextareaHeight();

    try {
      if (selectedConvo.type === "direct") {
        if (!otherUser) return;
        await sendDirectMessage(otherUser._id, content);
      } else {
        await sendGroupMessage(selectedConvo._id, content);
      }
    } catch {
      setValue(content);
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
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex items-end gap-2 border-t border-border bg-card px-3 py-2.5 sm:px-4 sm:py-3"
    >
      <div className="flex flex-1 items-end gap-1 rounded-2xl border border-input bg-muted/50 px-3 py-1.5 transition-smooth focus-within:border-ring focus-within:bg-card focus-within:ring-[3px] focus-within:ring-ring/25">
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          placeholder="Nhập tin nhắn... (Shift+Enter để xuống dòng)"
          aria-label="Nội dung tin nhắn"
          className="max-h-32 min-h-[26px] w-full resize-none bg-transparent py-1 text-[15px] leading-snug text-foreground placeholder:text-muted-foreground outline-none beautiful-scrollbar"
        />
        <div className="shrink-0 pb-0.5">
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
        disabled={!value.trim()}
        aria-label="Gửi tin nhắn"
        className="shrink-0 rounded-full"
      >
        <SendHorizontal className="size-5" aria-hidden="true" />
      </Button>
    </form>
  );
};

export default MessageInput;
