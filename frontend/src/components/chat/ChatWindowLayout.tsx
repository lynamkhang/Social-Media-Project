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

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Đang tải tin nhắn...
      </div>
    );
  }


  return (
    <SidebarInset className="flex flex-col h-full flex-1 overflow-hidden rounded-sm shadow-md">
      {/* Header */}
      <ChatWindowHeader/>

      {/* Body */}
      <div className="flex-1 overflow-y-auto bg-primary-foreground">
        <ChatWindowBody/>
      </div>

      {/* Footer */}
      <MessageInput selectedConvo={selectedConvo} />

    </SidebarInset>
  )
};

export default ChatWindowLayout;
