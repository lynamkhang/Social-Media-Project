import { useChatStore } from "@/stores/useChatStore";
import ChatWelcomeScreen from "./ChatWelcomeScreen";
import ChatWindowHeader from "./ChatWindowHeader";
import ChatWindowBody from "./ChatWindowBody";
import MessageInput from "./MessageInput";
import { SidebarInset } from "../ui/sidebar";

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

  if (loading && !hasLoadedInitial) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Đang tải tin nhắn...
      </div>
    );
  }


  return (
    <SidebarInset className="flex flex-col flex-1 min-h-0 overflow-hidden rounded-sm shadow-md">
      {/* Header */}
      <ChatWindowHeader/>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-hidden bg-primary-foreground">
        <ChatWindowBody/>
      </div>

      {/* Footer */}
      <div className="shrink-0">
        <MessageInput selectedConvo={selectedConvo} />
      </div>

    </SidebarInset>
  )
};

export default ChatWindowLayout;
