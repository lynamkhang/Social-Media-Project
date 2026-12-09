import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";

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
  const displayName = name?.trim() || "UITSocial";

  return (
    <Avatar className={cn(SIZE_CLASSES[type], className)}>
      <AvatarImage
        src={avatarUrl}
        alt={displayName}
        className="object-cover"
      />
      <AvatarFallback className="bg-primary/12 font-semibold text-primary">
        {getInitials(displayName)}
      </AvatarFallback>
    </Avatar>
  );
};

export default UserAvatar;
