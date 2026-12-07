import { useEffect, useMemo, useState } from "react";
import {
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Clock,
} from "lucide-react";
import { useFriendStore } from "@/stores/useFriendStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type FriendTab = "suggestions" | "requests" | "friends";

const FriendPage = () => {
  const [activeTab, setActiveTab] = useState<FriendTab>("suggestions");
  const [keyword, setKeyword] = useState("");

  const {
    friends,
    receivedRequests,
    sentRequests,
    suggestions,
    loading,
    fetchFriends,
    fetchRequests,
    fetchSuggestions,
    sendRequest,
    acceptRequest,
    declineRequest,
    unfriend,
  } = useFriendStore();

  useEffect(() => {
    fetchSuggestions();
    fetchRequests();
    fetchFriends();
  }, [fetchSuggestions, fetchRequests, fetchFriends]);

  const normalizedKeyword = keyword.trim().toLowerCase();

  const filteredSuggestions = useMemo(
    () =>
      suggestions.filter(
        (u) =>
          u.fullName.toLowerCase().includes(normalizedKeyword) ||
          u.username?.toLowerCase().includes(normalizedKeyword)
      ),
    [suggestions, normalizedKeyword]
  );

  const filteredFriends = useMemo(
    () =>
      friends.filter(
        (f) =>
          f.fullName.toLowerCase().includes(normalizedKeyword) ||
          f.username?.toLowerCase().includes(normalizedKeyword)
      ),
    [friends, normalizedKeyword]
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      {/* Header + Search */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Bạn bè</h1>
          <p className="text-sm text-slate-500">
            Quản lý danh sách bạn bè, lời mời và khám phá kết nối mới
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên..."
            className="pl-9 rounded-full bg-white"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("suggestions")}
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "suggestions"
              ? "bg-blue-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <UserPlus className="size-4" />
          Gợi ý ({suggestions.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "requests"
              ? "bg-blue-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <Clock className="size-4" />
          Lời mời kết bạn
          {receivedRequests.length > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                activeTab === "requests"
                  ? "bg-white text-blue-600"
                  : "bg-blue-600 text-white"
              }`}
            >
              {receivedRequests.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("friends")}
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === "friends"
              ? "bg-blue-600 text-white"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          <Users className="size-4" />
          Tất cả bạn bè ({friends.length})
        </button>
      </div>

      {loading && (
        <p className="py-10 text-center text-sm text-slate-500">
          Đang tải dữ liệu...
        </p>
      )}

      {/* TAB 1: Gợi ý kết bạn */}
      {!loading && activeTab === "suggestions" && (
        <>
          {filteredSuggestions.length === 0 ? (
            <div className="rounded-xl border bg-white py-12 text-center text-slate-500">
              Không có gợi ý kết bạn phù hợp
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSuggestions.map((u) => (
                <div
                  key={u._id}
                  className="flex flex-col justify-between rounded-xl border bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={u.avatarUrl || "/user.png"}
                      alt={u.fullName}
                      className="size-14 rounded-full object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">
                        {u.fullName}
                      </p>
                      {u.username && (
                        <p className="truncate text-xs text-slate-400">
                          @{u.username}
                        </p>
                      )}
                      {u.mutualFriendsCount > 0 && (
                        <p className="mt-0.5 text-xs text-blue-600">
                          {u.mutualFriendsCount} bạn chung
                        </p>
                      )}
                    </div>
                  </div>

                  <Button
                    onClick={() => sendRequest(u._id)}
                    className="mt-4 w-full bg-blue-600 text-white hover:bg-blue-700"
                  >
                    <UserPlus className="mr-1.5 size-4" />
                    Thêm bạn bè
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* TAB 2: Lời mời kết bạn (Đã nhận + Đã gửi) */}
      {!loading && activeTab === "requests" && (
        <div className="space-y-8">
          {/* Lời mời đã nhận */}
          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-700">
              Lời mời đã nhận ({receivedRequests.length})
            </h2>
            {receivedRequests.length === 0 ? (
              <div className="rounded-xl border bg-white py-8 text-center text-sm text-slate-500">
                Chưa có lời mời kết bạn nào
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {receivedRequests.map((req) => (
                  <div
                    key={req._id}
                    className="flex flex-col justify-between rounded-xl border bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={req.from?.avatarUrl || "/user.png"}
                        alt={req.from?.fullName}
                        className="size-14 rounded-full object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800">
                          {req.from?.fullName}
                        </p>
                        {req.message && (
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                            "{req.message}"
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex gap-2">
                      <Button
                        onClick={() => acceptRequest(req._id)}
                        className="flex-1 bg-blue-600 text-white hover:bg-blue-700"
                      >
                        <UserCheck className="mr-1 size-4" />
                        Chấp nhận
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => declineRequest(req._id)}
                        className="flex-1 text-red-600 hover:bg-red-50 hover:text-red-700"
                      >
                        <UserX className="mr-1 size-4" />
                        Từ chối
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Lời mời đã gửi */}
          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-700">
              Lời mời đã gửi ({sentRequests.length})
            </h2>
            {sentRequests.length === 0 ? (
              <div className="rounded-xl border bg-white py-8 text-center text-sm text-slate-500">
                Bạn chưa gửi lời mời kết bạn nào
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sentRequests.map((req) => (
                  <div
                    key={req._id}
                    className="flex items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={req.to?.avatarUrl || "/user.png"}
                        alt={req.to?.fullName}
                        className="size-12 rounded-full object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800">
                          {req.to?.fullName}
                        </p>
                        <p className="text-xs text-slate-400">Đang chờ phản hồi</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: Danh sách bạn bè */}
      {!loading && activeTab === "friends" && (
        <>
          {filteredFriends.length === 0 ? (
            <div className="rounded-xl border bg-white py-12 text-center text-slate-500">
              <Users className="mx-auto mb-2 size-10 text-slate-300" />
              Không tìm thấy bạn bè nào
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredFriends.map((f) => (
                <div
                  key={f._id}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={f.avatarUrl || "/user.png"}
                      alt={f.fullName}
                      className="size-12 rounded-full object-cover shrink-0"
                    />
                    <p className="truncate font-semibold text-slate-800">
                      {f.fullName}
                    </p>
                  </div>

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => unfriend(f._id)}
                    className="text-red-600 hover:bg-red-50 hover:text-red-700 shrink-0"
                  >
                    Hủy kết bạn
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default FriendPage;