import { formatOnlineTime, cn } from "@/lib/utils";

interface ChatCardProps {
  convoId: string;
  name: string;
  timestamp?: Date;
  isActive: boolean;
  onSelect: (id: string) => void;
  unreadCount?: number;
  leftSection: React.ReactNode;
  subtitle: React.ReactNode;
}

const ChatCard = ({
  convoId,
  name,
  timestamp,
  isActive,
  onSelect,
  unreadCount = 0,
  leftSection,
  subtitle,
}: ChatCardProps) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(convoId)}
      aria-current={isActive ? "true" : undefined}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-smooth outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isActive
          ? "bg-secondary text-foreground ring-1 ring-primary/20"
          : "hover:bg-muted/70",
      )}
    >
      <div className="relative shrink-0">{leftSection}</div>

      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex items-center justify-between gap-2">
          <h3
            className={cn(
              "truncate text-sm",
              unreadCount > 0 || isActive
                ? "font-semibold text-foreground"
                : "font-medium text-foreground",
            )}
          >
            {name}
          </h3>

          {timestamp ? (
            <span
              className={cn(
                "shrink-0 text-[11px]",
                unreadCount > 0
                  ? "font-semibold text-primary"
                  : "text-muted-foreground",
              )}
            >
              {formatOnlineTime(timestamp)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">{subtitle}</div>
        </div>
      </div>
    </button>
  );
};

export default ChatCard;
