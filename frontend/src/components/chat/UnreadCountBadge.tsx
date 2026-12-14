const UnreadCountBadge = ({ unreadCount }: { unreadCount: number }) => {
  return (
    <span
      aria-label={`${unreadCount} tin nhắn chưa đọc`}
      className="absolute -top-1 -right-1 z-20 flex min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground ring-2 ring-card"
    >
      {unreadCount > 9 ? "9+" : unreadCount}
    </span>
  );
};

export default UnreadCountBadge;
