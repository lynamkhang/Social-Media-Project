import { useChatStore } from "@/stores/useChatStore";
import MessageItem from "./MessageItem";

const ChatWindowBody = () => {
  const {
    activeConversationId,
    conversations,
    draftConversation,
    messages: allMessages,
  } = useChatStore();

  const messages = activeConversationId
    ? (allMessages[activeConversationId]?.items ?? [])
    : [];
  const selectedConvo =
    conversations.find((c) => c._id === activeConversationId) ??
    (draftConversation?._id === activeConversationId
      ? draftConversation
      : null);

  if (!messages.length) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        Chưa có tin nhắn nào trong cuộc trò chuyện này.
      </div>
    );
  }

  return (
    <div className="p-4 bg-primary-foreground h-full flex flex-col overflow-hidden">
      <div className="flex flex-col gap-1 overflow-y-auto overflow-x-hidden beautiful-scrollbar">
        {messages.map((message, index) => (
          <MessageItem
            key={message._id}
            message={message}
            prevMessage={messages[index - 1]}
            sender={selectedConvo?.participants.find(
              (p) => p._id === message.senderId,
            )}
            isLastMessage={message._id === selectedConvo?.lastMessage?._id}
            lastMessageStatus="delivered"
          />
        ))}
      </div>
    </div>
  );
};

export default ChatWindowBody;
