import { useChatStore } from "@/stores/useChatStore";
import ChatWelcomeScreen from "./ChatWelcomeScreen";
import ChatWindowHeader from "./ChatWindowHeader";
import ChatWindowBody from "./ChatWindowBody";
import MessageInput from "./MessageInput";
import { SidebarInset } from "../ui/sidebar";

const ChatWindowLayout = () => {
  const {
    activeConversationId,
    conversations,
    draftConversation,
    messages,
    messageLoading: loading,
  } = useChatStore();

  const selectedConvo =
    conversations.find((c) => c._id === activeConversationId) ??
    (draftConversation?._id === activeConversationId
      ? draftConversation
      : null);

  if (!selectedConvo) {
    return <ChatWelcomeScreen />;
  }

  const hasLoadedInitial =
    !!activeConversationId && !!messages[activeConversationId];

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
