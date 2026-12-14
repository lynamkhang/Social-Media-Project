import { MessageSquareText } from "lucide-react";
import { SidebarInset } from "../ui/sidebar";
import ChatWindowHeader from "./ChatWindowHeader";

const ChatWelcomeScreen = () => {
  return (
    <SidebarInset className="flex h-full w-full flex-col overflow-hidden rounded-none md:rounded-2xl border-0 md:border border-border bg-card">
      <ChatWindowHeader />
      <div className="flex flex-1 items-center justify-center bg-chat-canvas p-6">
        <div className="flex max-w-sm flex-col items-center text-center">
          <div className="mb-5 flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-primary shadow-xs">
            <MessageSquareText className="size-8" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            Tin nhắn UITSocial
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Chọn một cuộc trò chuyện từ danh sách bên trái hoặc tạo nhóm mới để
            bắt đầu nhắn tin theo thời gian thực.
          </p>
        </div>
      </div>
    </SidebarInset>
  );
};

export default ChatWelcomeScreen;
