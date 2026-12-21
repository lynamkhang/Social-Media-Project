export interface FriendUser {
  _id: string;
  username?: string;
  fullName: string;
  avatarUrl?: string;
}

export interface FriendSuggestion extends FriendUser {
  mutualFriendsCount: number;
  sharedClasses?: string[];
}

export interface FriendRequestItem {
  _id: string;
  from: FriendUser;
  to: FriendUser;
  message?: string;
  createdAt: string;
}

export interface FriendState {
  friends: FriendUser[];
  receivedRequests: FriendRequestItem[];
  sentRequests: FriendRequestItem[];
  suggestions: FriendSuggestion[];
  loading: boolean;
  friendsLoading: boolean;
  requestsLoading: boolean;
  suggestionsLoading: boolean;

  fetchFriends: () => Promise<void>;
  fetchRequests: () => Promise<void>;
  fetchSuggestions: () => Promise<void>;
  sendRequest: (toUserId: string, message?: string) => Promise<void>;
  acceptRequest: (requestId: string) => Promise<void>;
  declineRequest: (requestId: string) => Promise<void>;
  cancelRequest: (requestId: string) => Promise<void>;
  unfriend: (friendId: string) => Promise<void>;
  receiveRequest: (request: FriendRequestItem) => void;
  removeRequest: (requestId: string) => void;
  reset: () => void;
}
