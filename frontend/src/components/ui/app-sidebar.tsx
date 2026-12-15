import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { SquarePen, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import AllChatList from "../chat/AllChatList";
import CreateGroupModal from "../chat/CreateGroupModal";

type ChatFilter = "all" | "unread" | "group";

const CHAT_FILTERS: { key: ChatFilter; label: string }[] = [
  { key: "all", label: "Tất cả" },
  { key: "unread", label: "Chưa đọc" },
  { key: "group", label: "Nhóm" },
];

interface ChatSidebarCtx {
  desktopOpen: boolean;
  mobileOpen: boolean;
  closeMobile: () => void;
  toggleSidebar: () => void;
}

const ChatSidebarContext = createContext<ChatSidebarCtx | null>(null);

export function ChatSidebarProvider({ children }: { children: ReactNode }) {
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  const toggleSidebar = useCallback(() => {
    if (window.matchMedia("(max-width: 767px)").matches) {
      setMobileOpen((v) => !v);
    } else {
      setDesktopOpen((v) => !v);
    }
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const value = useMemo(
    () => ({ desktopOpen, mobileOpen, closeMobile, toggleSidebar }),
    [desktopOpen, mobileOpen, closeMobile, toggleSidebar],
  );

  return (
    <ChatSidebarContext.Provider value={value}>
      {children}
    </ChatSidebarContext.Provider>
  );
}

export function useChatSidebar() {
  const ctx = useContext(ChatSidebarContext);
  if (!ctx) {
    throw new Error("useChatSidebar must be used within ChatSidebarProvider");
  }
  return ctx;
}

export function AppSidebar() {
  const { desktopOpen, mobileOpen, closeMobile } = useChatSidebar();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<ChatFilter>("all");
  const [createGroupOpen, setCreateGroupOpen] = useState(false);

  const panelBody = (
    <>
      <div className="flex flex-col gap-3 border-b border-border/70 px-3 py-3">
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
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm cuộc trò chuyện..."
            aria-label="Tìm kiếm cuộc trò chuyện"
            className="h-9 rounded-full border-border/60 bg-muted/60 pl-9 pr-8 text-sm shadow-none focus-visible:bg-card"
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
      </div>

      <div className="beautiful-scrollbar flex min-h-0 flex-1 flex-col overflow-auto">
        <AllChatList
          search={searchQuery}
          filter={activeFilter}
          onSelectConversation={closeMobile}
        />
      </div>
    </>
  );

  return (
    <>
      {desktopOpen ? (
        <aside className="hidden md:flex h-full w-96 shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground">
          {panelBody}
        </aside>
      ) : null}

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            aria-hidden="true"
            onClick={closeMobile}
            className="fixed inset-0 bg-black/50"
          />
          <aside
            aria-label="Danh sách trò chuyện"
            className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border bg-sidebar text-sidebar-foreground shadow-lg"
          >
            {panelBody}
          </aside>
        </div>
      ) : null}

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
      />
    </>
  );
}
