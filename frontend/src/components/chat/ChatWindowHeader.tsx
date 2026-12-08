import { useState } from "react";
import { UserPlus } from "lucide-react";
import { useChatStore } from "@/stores/useChatStore";
import type { Conversation } from "@/types/chat";
import { SidebarTrigger } from "../ui/sidebar";
import { useAuthStore } from "@/stores/useAuthStore";
import { Separator } from "../ui/separator";
import UserAvatar from "../profile/UserAvatar";
import StatusBadge from "./StatusBadge";
import GroupChatAvatar from "./GroupChatAvatar";
import CreateGroupModal from "./CreateGroupModal";
import { useSocketStore } from "@/stores/useSocketStore";
import { Button } from "../ui/button";

const ChatWindowHeader = ({ chat: chatProp }: { chat?: Conversation }) => {
  const activeChat = useChatStore(
    (s) =>
      s.conversations.find((c) => c._id === s.activeConversationId) ??
      (s.draftConversation?._id === s.activeConversationId
        ? s.draftConversation
        : undefined),
  );
  const user = useAuthStore((s) => s.user);
  const [addMemberOpen, setAddMemberOpen] = useState(false);

  const chat = chatProp ?? activeChat;
  const otherUser =
    chat?.type === "direct"
      ? chat.participants.find((p) => p._id !== user?._id)
      : undefined;
  const isOnline = useSocketStore((s) =>
    otherUser ? s.onlineUsers.includes(otherUser._id) : false,
  );

  if (!chat) {
    return (
      <header className="md:hidden sticky top-0 z-10 flex items-center gap-2 px-4 py-2 w-full">
        <SidebarTrigger className="-ml-1 text-foreground" />
      </header>
    );
  }

  if (chat.type === "direct" && (!user || !otherUser)) return null;

  return (
    <header className="sticky top-0 z-10 px-4 py-2 flex items-center bg-background">
      <div className="flex items-center gap-2 w-full">
        <SidebarTrigger className="-ml-1 text-foreground" />
        <Separator
          orientation="vertical"
          className="mr-2 data-[orientation=vertical]:h-4"
        />

        <div className="p-2 w-full flex items-center gap-3">
          {/* avatar */}
          <div className="relative">
            {chat.type === "direct" ? (
              <>
                <UserAvatar
                  type={"sidebar"}
                  name={otherUser?.fullName || "SVUIT"}
                  avatarUrl={otherUser?.avatarUrl || undefined}
                />
                <StatusBadge status={isOnline ? "online" : "offline"} />
              </>
            ) : (
              <GroupChatAvatar
                participants={chat.participants}
                type="sidebar"
              />
            )}
          </div>

          {/* name */}
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-foreground">
              {chat.type === "direct" ? otherUser?.fullName : chat.group?.name}
            </h2>
            {chat.type === "group" && (
              <p className="text-xs text-muted-foreground">
                {chat.participants.length} thành viên
              </p>
            )}
          </div>

          {chat.type === "group" && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setAddMemberOpen(true)}
              title="Quản lý thành viên"
              aria-label="Quản lý thành viên"
              className="shrink-0 rounded-full hover:bg-primary/10"
            >
              <UserPlus className="size-5" />
            </Button>
          )}
        </div>
      </div>

      {chat.type === "group" && (
        <CreateGroupModal
          open={addMemberOpen}
          onClose={() => setAddMemberOpen(false)}
          targetGroup={chat}
        />
      )}
    </header>
  );
};

export default ChatWindowHeader;
