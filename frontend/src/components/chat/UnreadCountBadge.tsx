const UnreadCountBadge = ({ unreadCount }: { unreadCount: number }) => {
  return (
    <div className="pulse-ring absolute z-20 -top-1 -right-1">
      <span className="flex size-5 items-center justify-center rounded-full bg-gradient-chat text-[10px] font-semibold text-white border border-background">
        {unreadCount > 9 ? "9+" : unreadCount}
      </span>
    </div>
  );
};

export default UnreadCountBadge;
