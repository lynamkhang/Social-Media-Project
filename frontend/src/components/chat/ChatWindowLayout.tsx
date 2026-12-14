import { useChatStore } from "@/stores/useChatStore";
import { Skeleton } from "../ui/skeleton";
import { SidebarInset } from "../ui/sidebar";
import ChatWelcomeScreen from "./ChatWelcomeScreen";
import ChatWindowHeader from "./ChatWindowHeader";
import ChatWindowBody from "./ChatWindowBody";
import MessageInput from "./MessageInput";

const MessageListSkeleton = () => (
  <div
    aria-busy="true"
    className="flex h-full flex-col justify-end gap-4 p-4 sm:p-5 bg-chat-canvas"
  >
    <div className="flex items-end gap-2">
      <Skeleton className="size-8 rounded-full shrink-0" />
      <Skeleton className="h-11 w-52 rounded-2xl" />
    </div>
    <div className="flex justify-end">
      <Skeleton className="h-10 w-44 rounded-2xl" />
    </div>
    <div className="flex items-end gap-2">
      <Skeleton className="size-8 rounded-full shrink-0" />
      <Skeleton className="h-14 w-64 rounded-2xl" />
    </div>
    <div className="flex justify-end">
      <Skeleton className="h-11 w-56 rounded-2xl" />
    </div>
  </div>
);

const ChatWindowLayout = () => {
  const selectedConvo = useChatStore(
    (s) =>
      s.conversations.find((c) => c._id === s.activeConversationId) ??
      (s.draftConversation?._id === s.activeConversationId
        ? s.draftConversation
        : null),
  );
  const hasLoadedInitial = useChatStore((s) =>
    Boolean(s.activeConversationId && s.messages[s.activeConversationId]),
  );
  const loading = useChatStore((s) => s.messageLoading);

  if (!selectedConvo) {
    return <ChatWelcomeScreen />;
  }

  return (
    <SidebarInset className="flex flex-1 flex-col min-h-0 overflow-hidden rounded-none md:rounded-2xl border-0 md:border border-border bg-card shadow-2xs">
      <ChatWindowHeader />

      <div className="flex-1 min-h-0 overflow-hidden bg-chat-canvas">
        {loading && !hasLoadedInitial ? (
          <MessageListSkeleton />
        ) : (
          <ChatWindowBody />
        )}
      </div>

      <div className="shrink-0">
        <MessageInput selectedConvo={selectedConvo} />
      </div>
    </SidebarInset>
  );
};

export default ChatWindowLayout;
