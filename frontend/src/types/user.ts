import type { ScheduleVisibility, UserRole } from "./schedule";

export interface User {
  _id: string;
  username: string;
  email: string;
  fullName: string;
  avatarUrl?: string;
  avatarId?: string;
  coverPhotoUrl?: string;
  coverPhotoId?: string;
  bio?: string;
  dateOfBirth?: string | null;
  gender?: string;
  interests?: string[];
  location?: {
    city?: string;
    country?: string;
  };
  role?: UserRole;
  scheduleVisibility?: ScheduleVisibility;
  isVerified: boolean;
  isPrivate: boolean;
  followersCount?: number;
  followingCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateProfilePayload {
  fullName?: string;
  bio?: string;
  gender?: string;
  dateOfBirth?: string | null;
  location?: {
    city: string;
    country: string;
  };
  interests?: string[];
  isPrivate?: boolean;
}

export interface BlockedUserItem {
  _id: string;
  username: string;
  fullName: string;
  avatarUrl?: string;
  blockedAt: string;
}
