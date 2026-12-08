import { useState } from "react";
import { ImagePlus, Send } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useFriendStore } from "@/stores/useFriendStore";
import type { Conversation } from "@/types/chat";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import EmojiPicker from "./EmojiPicker";

const MessageInput = ({ selectedConvo }: { selectedConvo: Conversation }) => {
  const { user } = useAuthStore();
  const { sendDirectMessage, sendGroupMessage } = useChatStore();
  const friends = useFriendStore((s) => s.friends);
  const friendsLoading = useFriendStore((s) => s.loading);
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);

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
      <div className="flex items-center justify-center px-4 py-4 min-h-[68px] border-t bg-background text-sm text-muted-foreground text-center">
        Các bạn không còn là bạn bè - kết bạn lại để tiếp tục trò chuyện
      </div>
    );
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = value.trim();
    if (!content || sending) return;

    setSending(true);
    setValue("");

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
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={handleSend}
      className="flex items-center gap-2.5 px-4 py-3.5 min-h-[68px] bg-background"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-10 rounded-full hover:bg-primary/10 transition-smooth"
      >
        <ImagePlus className="size-5" />
      </Button>

      <div className="flex-1 relative">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Aa"
          className="pl-4 pr-12 h-11 rounded-full text-base md:text-base bg-white border-border/50 focus:border-primary/50 transition-smooth"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          <EmojiPicker onChange={(emoji) => setValue((prev) => prev + emoji)} />
        </div>
      </div>

      <Button
        type="submit"
        className="h-11 px-4 rounded-full bg-gradient-chat hover:shadow-glow transition-smooth hover:scale-105"
        disabled={!value.trim() || sending}
      >
        <Send className="size-5 text-white" />
      </Button>
    </form>
  );
};

export default MessageInput;
