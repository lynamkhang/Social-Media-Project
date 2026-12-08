import * as React from "react";
import { Plus, Search, X } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import AllChatList from "../chat/AllChatList";
import CreateGroupModal from "../chat/CreateGroupModal";

type ChatFilter = "all" | "unread" | "group";

const CHAT_FILTERS: { key: ChatFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "unread", label: "Chưa đọc" },
  { key: "group", label: "Nhóm" },
];

export function AppSidebar({
  className,
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeFilter, setActiveFilter] = React.useState<ChatFilter>("all");
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false);

  return (
    <>
    <Sidebar
      variant="inset"
      className={`md:top-16 md:h-[calc(100svh-4rem)] ${className ?? ""}`}
      {...props}
    >
      {/* Header */}
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex h-12 w-full items-center justify-between rounded-md bg-blue-600 px-4">
              <a href="#" className="text-xl font-bold text-white">
                UITChat
              </a>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateGroupOpen(true)}
                  title="Tạo cuộc trò chuyện mới"
                  aria-label="Tạo cuộc trò chuyện mới"
                  className="flex size-8 items-center justify-center rounded-full text-white transition-colors hover:bg-blue-500 cursor-pointer"
                >
                  <Plus className="size-5" />
                </button>
              </div>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>

        {/* Thanh tìm kiếm */}
        <div className="relative mt-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <SidebarInput
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm cuộc trò chuyện..."
            className="pl-8 pr-8 rounded-full bg-slate-100 border-transparent focus-visible:bg-white focus-visible:border-blue-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Xóa tìm kiếm"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        {/* Filter chat */}
        <div className="flex items-center gap-1.5 pt-1">
          {CHAT_FILTERS.map((filter) => {
            const isActive = activeFilter === filter.key;
            return (
              <button
                key={filter.key}
                type="button"
                onClick={() => setActiveFilter(filter.key)}
                className={`flex-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </SidebarHeader>

      {/* Content */}
      <SidebarContent className="beautiful-scrollbar">
        <AllChatList search={searchQuery} filter={activeFilter} />
      </SidebarContent>

      {/* Footer */}
      <SidebarFooter>{/* <NavUser user={data.user} /> */}</SidebarFooter>
    </Sidebar>
    <CreateGroupModal
      open={createGroupOpen}
      onClose={() => setCreateGroupOpen(false)}
    />
    </>
  );
}
