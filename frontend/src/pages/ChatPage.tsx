import { AppSidebar } from "@/components/ui/app-sidebar"
import ChatWindowLayout from "@/components/chat/ChatWindowLayout";
import { SidebarProvider } from "@/components/ui/sidebar"

const ChatPage = () => {
  return (
    <SidebarProvider className="h-[calc(100dvh-4rem)] min-h-0 overflow-hidden">
      <AppSidebar />
      <div className="flex flex-1 min-h-0 w-full p-2 overflow-hidden">
        <ChatWindowLayout />
      </div>
    </SidebarProvider>
  );
};

export default ChatPage