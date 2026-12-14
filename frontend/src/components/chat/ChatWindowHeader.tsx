import { useState } from "react";
import { Link } from "react-router";
import { UserPlus } from "lucide-react";
import { useChatStore } from "@/stores/useChatStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useSocketStore } from "@/stores/useSocketStore";
import type { Conversation } from "@/types/chat";
import { SidebarTrigger } from "../ui/sidebar";
import { Separator } from "../ui/separator";
import { Button } from "../ui/button";
import UserAvatar from "../profile/UserAvatar";
import StatusBadge from "./StatusBadge";
import GroupChatAvatar from "./GroupChatAvatar";
import CreateGroupModal from "./CreateGroupModal";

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
      <header className="md:hidden sticky top-0 z-10 flex h-14 w-full items-center gap-2 border-b border-border bg-card px-3">
        <SidebarTrigger className="text-foreground" />
        <span className="text-sm font-semibold text-foreground">
          Danh sách trò chuyện
        </span>
      </header>
    );
  }

  if (chat.type === "direct" && (!user || !otherUser)) return null;

  const profileHref = otherUser
    ? `/profile/${otherUser.username || otherUser._id}`
    : undefined;

  return (
    <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center border-b border-border bg-card px-3 sm:px-4">
      <div className="flex w-full items-center gap-2.5 min-w-0">
        <SidebarTrigger className="text-foreground shrink-0" />
        <Separator
          orientation="vertical"
          className="hidden sm:block data-[orientation=vertical]:h-5"
        />

        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="relative shrink-0">
            {chat.type === "direct" ? (
              <>
                <UserAvatar
                  type="card"
                  name={otherUser?.fullName || "UITSocial"}
                  avatarUrl={otherUser?.avatarUrl || undefined}
                />
                <StatusBadge status={isOnline ? "online" : "offline"} />
              </>
            ) : (
              <GroupChatAvatar
                participants={chat.participants}
                type="chat"
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            {profileHref ? (
              <Link
                to={profileHref}
                className="block truncate text-sm sm:text-base font-semibold text-foreground hover:text-primary transition-smooth"
              >
                {otherUser?.fullName}
              </Link>
            ) : (
              <h2 className="truncate text-sm sm:text-base font-semibold text-foreground">
                {chat.group?.name}
              </h2>
            )}

            <p className="truncate text-xs text-muted-foreground">
              {chat.type === "direct" ? (
                <span className={isOnline ? "text-success font-medium" : ""}>
                  {isOnline ? "Đang hoạt động" : "Ngoại tuyến"}
                </span>
              ) : (
                `${chat.participants.length} thành viên`
              )}
            </p>
          </div>

          {chat.type === "group" ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setAddMemberOpen(true)}
              title="Quản lý thành viên"
              aria-label="Quản lý thành viên"
              className="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
            >
              <UserPlus className="size-5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>

      {chat.type === "group" ? (
        <CreateGroupModal
          open={addMemberOpen}
          onClose={() => setAddMemberOpen(false)}
          targetGroup={chat}
        />
      ) : null}
    </header>
  );
};

export default ChatWindowHeader;
