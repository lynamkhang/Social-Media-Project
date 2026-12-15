import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Eye, EyeOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/useAuthStore";

const SigninPage = () => {
  const signIn = useAuthStore((s) => s.signIn);
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const errorRef = useRef<HTMLDivElement>(null);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const identifier = String(form.get("identifier") ?? "").trim();
    const password = String(form.get("password") ?? "");

    if (!identifier || !password) {
      setErrorMessage("Vui lòng nhập đầy đủ tài khoản và mật khẩu.");
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }

    setErrorMessage("");
    setSubmitting(true);
    try {
      await signIn(identifier, password);
      navigate("/");
    } catch {
      setErrorMessage("Thông tin đăng nhập không chính xác. Vui lòng thử lại.");
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="bg-gradient-auth flex min-h-dvh w-full flex-col items-center justify-center px-4 py-8 sm:px-6 md:p-10">
      <div className="flex w-full max-w-md flex-col gap-5 md:max-w-4xl">
        <Card className="overflow-hidden border-border shadow-[var(--shadow-popover)]">
          <CardContent className="grid p-0 md:grid-cols-2">
            <form className="p-6 sm:p-8 lg:p-10" onSubmit={onSubmit} noValidate>
              <div className="flex flex-col gap-5">
                <div className="flex flex-col items-center text-center">
                  <Link
                    to="/"
                    className="mb-3 flex size-14 items-center justify-center rounded-2xl border border-border bg-card p-2 shadow-2xs"
                  >
                    <img
                      src="/logo.png"
                      alt="UITSocial Logo"
                      className="size-full object-contain"
                    />
                  </Link>
                  <h1 className="text-2xl font-bold tracking-tight text-foreground">
                    Chào mừng trở lại
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground text-balance">
                    Đăng nhập để tiếp tục kết nối trên UITSocial
                  </p>
                </div>

                {errorMessage ? (
                  <div
                    ref={errorRef}
                    role="alert"
                    tabIndex={-1}
                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive outline-none"
                  >
                    {errorMessage}
                  </div>
                ) : null}

                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="identifier"
                    className="text-sm leading-none font-medium select-none"
                  >
                    Email hoặc tên đăng nhập
                  </label>
                  <Input
                    id="identifier"
                    name="identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="vd: nguyenvana hoặc email@uit.edu.vn"
                    required
                    className="h-11"
                    onChange={() => errorMessage && setErrorMessage("")}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="password"
                    className="text-sm leading-none font-medium select-none"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Nhập mật khẩu của bạn"
                      required
                      className="h-11 pr-10"
                      onChange={() => errorMessage && setErrorMessage("")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      aria-pressed={showPassword}
                      className="absolute right-2.5 top-1/2 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-smooth hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  className="mt-1 w-full"
                  loading={submitting}
                >
                  {submitting ? "Đang đăng nhập..." : "Đăng nhập"}
                </Button>

                <p className="text-center text-sm text-muted-foreground">
                  Chưa có tài khoản?{" "}
                  <Link
                    to="/signup"
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    Đăng ký ngay
                  </Link>
                </p>
              </div>
            </form>

            <div className="relative hidden md:flex flex-col justify-end overflow-hidden bg-slate-900 p-8 text-white">
              <img
                src="/uit.jpg"
                alt="Khuôn viên Trường Đại học Công nghệ Thông tin"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
              <div className="relative z-10 space-y-2">
                <span className="inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm">
                  Cộng đồng UITSocial
                </span>
                <h2 className="text-2xl font-bold leading-snug">
                  Kết nối, chia sẻ và trò chuyện theo thời gian thực.
                </h2>
                <p className="text-sm text-slate-200/90">
                  Không gian mạng xã hội hiện đại dành cho kết nối bạn bè, cập nhật
                  khoảnh khắc và nhắn tin nhóm mượt mà.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <p className="px-6 text-center text-xs text-muted-foreground text-balance">
          Bằng việc tiếp tục, bạn đồng ý tuân thủ quy tắc cộng đồng và chính sách
          bảo mật của UITSocial.
        </p>
      </div>
    </main>
  );
};

export default SigninPage;
