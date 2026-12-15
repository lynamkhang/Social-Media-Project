import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, FileWarning } from "lucide-react";
import { usePostStore } from "@/stores/usePostStore";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { PostCard } from "@/components/post/PostCard";

const PostDetailPage = () => {
  const { postId } = useParams<{ postId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const loadStandalonePost = usePostStore((s) => s.loadStandalonePost);
  const setFocusTarget = usePostStore((s) => s.setFocusTarget);
  const post = usePostStore((s) =>
    postId
      ? (s.standalonePosts[postId] ?? s.posts.find((p) => p._id === postId))
      : undefined,
  );

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const commentId = searchParams.get("commentId");
  const openCommentsParam =
    Boolean(commentId) || searchParams.get("comments") === "1";

  useEffect(() => {
    if (!postId) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setNotFound(false);

    void (async () => {
      const loaded = await loadStandalonePost(postId);
      if (cancelled) return;
      if (!loaded) {
        setNotFound(true);
      } else if (openCommentsParam) {
        setFocusTarget({
          postId,
          commentId: commentId ?? null,
          openComments: true,
        });
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [postId, commentId, openCommentsParam, loadStandalonePost, setFocusTarget]);

  return (
    <div className="mx-auto w-full max-w-[740px] space-y-5 px-4 py-6 sm:px-6">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate("/")}
          className="-ml-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Quay lại bảng tin</span>
        </Button>
      </div>

      {loading ? (
        <Card className="p-5 sm:p-6" aria-busy="true">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10 rounded-full shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
          <Skeleton className="mt-4 aspect-[16/9] w-full rounded-xl" />
        </Card>
      ) : notFound || !post ? (
        <EmptyState
          icon={<FileWarning className="size-6" />}
          title="Không tìm thấy bài viết"
          description="Bài viết này có thể đã bị xóa hoặc bạn không có quyền xem nội dung này."
          action={
            <Button type="button" onClick={() => navigate("/")}>
              Quay về trang chủ
            </Button>
          }
        />
      ) : (
        <PostCard post={post} />
      )}
    </div>
  );
};

export default PostDetailPage;
