import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  ChevronLeft,
  Maximize2,
  MessageCircle,
  Minus,
  X,
} from "lucide-react";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useSocketStore } from "@/stores/useSocketStore";
import { cn, formatOnlineTime } from "@/lib/utils";
import { Skeleton } from "../ui/skeleton";
import UserAvatar from "../profile/UserAvatar";
import StatusBadge from "./StatusBadge";
import GroupChatAvatar from "./GroupChatAvatar";
import ChatWindowBody from "./ChatWindowBody";
import MessageInput from "./MessageInput";

// ponytail: single-window desktop dock reusing ChatWindowBody + MessageInput; multi-window tabs only if needed
const FloatingChatDock = () => {
  const navigate = useNavigate();
  const userId = useAuthStore((s) => s.user?._id ?? "");
  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const selectedConvo = useChatStore(
    (s) =>
      s.conversations.find((c) => c._id === s.activeConversationId) ??
      (s.draftConversation?._id === s.activeConversationId
        ? s.draftConversation
        : null),
  );
  const hasLoadedMessages = useChatStore((s) =>
    Boolean(s.activeConversationId && s.messages[s.activeConversationId]),
  );
  const messageLoading = useChatStore((s) => s.messageLoading);
  const dockOpen = useChatStore((s) => s.dockOpen);
  const dockMinimized = useChatStore((s) => s.dockMinimized);
  const openChatDock = useChatStore((s) => s.openChatDock);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const closeChatDock = useChatStore((s) => s.closeChatDock);
  const setDockMinimized = useChatStore((s) => s.setDockMinimized);
  const onlineUsers = useSocketStore((s) => s.onlineUsers);

  const [pickingList, setPickingList] = useState(false);

  // Switch back to chat view whenever a conversation gets selected from outside
  useEffect(() => {
    if (dockOpen && selectedConvo) setPickingList(false);
  }, [dockOpen, activeConversationId, selectedConvo]);

  const totalUnread = conversations.reduce(
    (sum, c) => sum + ((c.unreadCounts?.[userId] ?? 0) > 0 ? 1 : 0),
    0,
  );

  // Floating launcher pill when dock is closed
  if (!dockOpen) {
    return (
      <button
        type="button"
        onClick={() => openChatDock()}
        aria-label={
          totalUnread > 0
            ? `Mở hộp tin nhắn, ${totalUnread} cuộc trò chuyện chưa đọc`
            : "Mở hộp tin nhắn"
        }
        className="fixed right-5 bottom-5 z-40 hidden md:inline-flex h-12 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-lg transition-smooth hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none"
      >
        <span className="relative flex items-center justify-center">
          <MessageCircle className="size-5 text-primary" aria-hidden="true" />
          {totalUnread > 0 ? (
            <span className="absolute -top-2 -right-2 flex min-w-4 h-4 items-center justify-center rounded-full bg-engagement px-1 text-[10px] font-semibold text-white">
              {totalUnread > 9 ? "9+" : totalUnread}
            </span>
          ) : null}
        </span>
        <span>Tin nhắn</span>
      </button>
    );
  }

  const otherUser =
    selectedConvo?.type === "direct"
      ? selectedConvo.participants.find((p) => p._id !== userId)
      : undefined;
  const isOnline = otherUser ? onlineUsers.includes(otherUser._id) : false;
  const chatTitle =
    selectedConvo?.type === "group"
      ? selectedConvo.group?.name || "Nhóm trò chuyện"
      : otherUser?.fullName || "Tin nhắn";
  const activeUnread = selectedConvo?.unreadCounts?.[userId] ?? 0;

  // Minimized bottom bar
  if (dockMinimized) {
    return (
      <div className="fixed right-5 bottom-0 z-40 hidden md:flex w-68 items-center justify-between gap-2 rounded-t-2xl border border-b-0 border-border bg-card px-3 py-2.5 shadow-xl">
        <button
          type="button"
          onClick={() => setDockMinimized(false)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none"
        >
          {selectedConvo ? (
            <div className="relative shrink-0">
              {selectedConvo.type === "direct" ? (
                <>
                  <UserAvatar
                    type="chat"
                    name={chatTitle}
                    avatarUrl={otherUser?.avatarUrl ?? undefined}
                  />
                  <StatusBadge status={isOnline ? "online" : "offline"} />
                </>
              ) : (
                <GroupChatAvatar
                  participants={selectedConvo.participants}
                  type="chat"
                />
              )}
            </div>
          ) : (
            <MessageCircle
              className="size-5 shrink-0 text-primary"
              aria-hidden="true"
            />
          )}
          <span className="truncate text-sm font-semibold text-foreground">
            {chatTitle}
          </span>
          {(selectedConvo ? activeUnread : totalUnread) > 0 ? (
            <span className="flex min-w-5 h-5 shrink-0 items-center justify-center rounded-full bg-engagement px-1.5 text-[10px] font-semibold text-white">
              {selectedConvo ? activeUnread : totalUnread}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={closeChatDock}
          aria-label="Đóng hộp chat"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const showConversationList = pickingList || !selectedConvo;

  return (
    <aside
      aria-label="Hộp trò chuyện nhanh"
      className="fixed right-5 bottom-0 z-40 hidden md:flex h-[500px] w-[360px] flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border bg-card shadow-2xl"
    >
      {/* Dock Header */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!showConversationList ? (
            <button
              type="button"
              onClick={() => setPickingList(true)}
              aria-label="Danh sách cuộc trò chuyện"
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
          ) : null}

          {showConversationList ? (
            <div className="flex items-center gap-2 pl-1">
              <MessageCircle
                className="size-4 text-primary"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-foreground">
                Tin nhắn
              </h2>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="relative shrink-0">
                {selectedConvo.type === "direct" ? (
                  <>
                    <UserAvatar
                      type="chat"
                      name={chatTitle}
                      avatarUrl={otherUser?.avatarUrl ?? undefined}
                    />
                    <StatusBadge status={isOnline ? "online" : "offline"} />
                  </>
                ) : (
                  <GroupChatAvatar
                    participants={selectedConvo.participants}
                    type="chat"
                  />
                )}
              </div>
              <div className="min-w-0">
                {otherUser ? (
                  <Link
                    to={`/profile/${otherUser.username || otherUser._id}`}
                    className="block truncate text-sm font-semibold text-foreground hover:text-primary transition-smooth"
                  >
                    {chatTitle}
                  </Link>
                ) : (
                  <p className="truncate text-sm font-semibold text-foreground">
                    {chatTitle}
                  </p>
                )}
                <p className="truncate text-[11px] text-muted-foreground">
                  {selectedConvo.type === "direct"
                    ? isOnline
                      ? "Đang hoạt động"
                      : "Ngoại tuyến"
                    : `${selectedConvo.participants.length} thành viên`}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              closeChatDock();
              navigate("/chat");
            }}
            title="Mở toàn màn hình"
            aria-label="Mở trang tin nhắn toàn màn hình"
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setDockMinimized(true)}
            title="Thu gọn"
            aria-label="Thu gọn hộp chat"
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={closeChatDock}
            title="Đóng"
            aria-label="Đóng hộp chat"
            className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Dock Body */}
      {showConversationList ? (
        <div className="flex-1 overflow-y-auto p-2 beautiful-scrollbar">
          {conversations.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-sm text-muted-foreground">
              Chưa có cuộc trò chuyện nào.
            </div>
          ) : (
            <div className="space-y-1">
              {conversations.map((convo) => {
                const peer =
                  convo.type === "direct"
                    ? convo.participants.find((p) => p._id !== userId)
                    : undefined;
                const peerOnline = peer ? onlineUsers.includes(peer._id) : false;
                const title =
                  convo.type === "group"
                    ? convo.group?.name || "Nhóm trò chuyện"
                    : peer?.fullName || "Cuộc trò chuyện";
                const unread = convo.unreadCounts?.[userId] ?? 0;

                return (
                  <button
                    key={convo._id}
                    type="button"
                    onClick={() => {
                      void selectConversation(convo);
                      setPickingList(false);
                    }}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-smooth hover:bg-muted",
                      convo._id === activeConversationId && "bg-secondary/60",
                    )}
                  >
                    <div className="relative shrink-0">
                      {convo.type === "direct" ? (
                        <>
                          <UserAvatar
                            type="chat"
                            name={title}
                            avatarUrl={peer?.avatarUrl ?? undefined}
                          />
                          <StatusBadge
                            status={peerOnline ? "online" : "offline"}
                          />
                        </>
                      ) : (
                        <GroupChatAvatar
                          participants={convo.participants}
                          type="chat"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium text-foreground">
                          {title}
                        </p>
                        {convo.lastMessage?.createdAt ? (
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {formatOnlineTime(
                              new Date(convo.lastMessage.createdAt),
                            )}
                          </span>
                        ) : null}
                      </div>
                      <p
                        className={cn(
                          "truncate text-xs",
                          unread > 0
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        {convo.lastMessage?.content || "Bắt đầu cuộc trò chuyện"}
                      </p>
                    </div>
                    {unread > 0 ? (
                      <span className="flex min-w-5 h-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 overflow-hidden bg-chat-canvas">
            {messageLoading && !hasLoadedMessages ? (
              <div className="flex h-full flex-col justify-end gap-3 p-4">
                <Skeleton className="h-9 w-44 rounded-2xl" />
                <Skeleton className="ml-auto h-9 w-36 rounded-2xl" />
                <Skeleton className="h-10 w-52 rounded-2xl" />
              </div>
            ) : (
              <ChatWindowBody />
            )}
          </div>
          <div className="shrink-0">
            <MessageInput selectedConvo={selectedConvo} />
          </div>
        </>
      )}
    </aside>
  );
};

export default FloatingChatDock;
