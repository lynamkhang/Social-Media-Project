import { useNavigate } from "react-router";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

const NotFoundPage = () => {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[70dvh] w-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <EmptyState
          icon={<Compass className="size-6" />}
          title="404 — Không tìm thấy trang"
          description="Đường dẫn bạn truy cập không tồn tại hoặc đã được di chuyển."
          action={
            <Button type="button" onClick={() => navigate("/")}>
              Quay về bảng tin
            </Button>
          }
        />
      </div>
    </div>
  );
};

export default NotFoundPage;
