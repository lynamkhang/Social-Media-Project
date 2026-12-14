import * as React from "react";
import { SquarePen, Search, X } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInput,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
        className={cn(
          "border-r border-border md:top-[var(--topbar-height)] md:h-[calc(100dvh-var(--topbar-height))]",
          className,
        )}
        {...props}
      >
        <SidebarHeader className="gap-3 border-b border-border/70 px-3 py-3">
          <div className="flex items-center justify-between px-1">
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              Tin nhắn
            </h1>
            <Button
              type="button"
              variant="secondary"
              size="icon-sm"
              onClick={() => setCreateGroupOpen(true)}
              title="Tạo nhóm trò chuyện"
              aria-label="Tạo nhóm trò chuyện"
              className="rounded-full"
            >
              <SquarePen className="size-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <SidebarInput
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm cuộc trò chuyện..."
              aria-label="Tìm kiếm cuộc trò chuyện"
              className="h-9 rounded-full border-border/60 bg-muted/60 pl-9 pr-8 text-sm focus-visible:bg-card"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div
            role="tablist"
            aria-label="Lọc cuộc trò chuyện"
            className="grid grid-cols-3 gap-1 rounded-xl bg-muted/70 p-1"
          >
            {CHAT_FILTERS.map((filter) => {
              const isActive = activeFilter === filter.key;
              return (
                <button
                  key={filter.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveFilter(filter.key)}
                  className={cn(
                    "cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium transition-smooth",
                    isActive
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </SidebarHeader>

        <SidebarContent className="beautiful-scrollbar">
          <AllChatList search={searchQuery} filter={activeFilter} />
        </SidebarContent>

        <SidebarFooter className="p-0" />
      </Sidebar>

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
      />
    </>
  );
}
