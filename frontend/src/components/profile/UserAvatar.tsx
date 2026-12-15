import { useState } from "react";
import { cn } from "@/lib/utils";

interface IUserAvatarProps {
  type: "topbar" | "sidebar" | "chat" | "profile" | "card";
  name: string;
  avatarUrl?: string;
  className?: string;
}

const SIZE_CLASSES: Record<IUserAvatarProps["type"], string> = {
  topbar: "size-9 text-sm",
  sidebar: "size-11 text-sm",
  chat: "size-8 text-xs",
  card: "size-10 text-sm",
  profile: "size-24 sm:size-28 text-3xl shadow-md",
};

const getInitials = (raw: string) => {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
};

const UserAvatar = ({ type, name, avatarUrl, className }: IUserAvatarProps) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const displayName = name?.trim() || "UITSocial";
  const showImage = Boolean(avatarUrl && failedUrl !== avatarUrl);

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/12 font-semibold text-primary select-none",
        SIZE_CLASSES[type],
        className,
      )}
    >
      {showImage ? (
        <img
          src={avatarUrl}
          alt={displayName}
          onError={() => setFailedUrl(avatarUrl ?? null)}
          className="aspect-square size-full object-cover"
        />
      ) : (
        getInitials(displayName)
      )}
    </span>
  );
};

export default UserAvatar;
