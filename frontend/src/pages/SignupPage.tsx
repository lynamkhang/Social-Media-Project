import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Eye, EyeOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/useAuthStore";
import type { UserRole } from "@/types/schedule";

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "student", label: "Sinh viên" },
  { value: "lecturer", label: "Giảng viên" },
];

const SignupPage = () => {
  const signUp = useAuthStore((s) => s.signUp);
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<UserRole>("student");
  const [roleOverridden, setRoleOverridden] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [formError, setFormError] = useState("");
  const errorRef = useRef<HTMLDivElement>(null);

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (roleOverridden) return;
    const lower = e.target.value.trim().toLowerCase();
    if (lower.endsWith("@gm.uit.edu.vn")) {
      setRole("student");
    } else if (lower.endsWith("@uit.edu.vn")) {
      setRole("lecturer");
    }
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fullname = String(form.get("fullname") ?? "").trim();
    const username = String(form.get("username") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");

    if (!fullname || username.length < 3 || !email || password.length < 6) {
      setFormError(
        "Vui lòng điền đầy đủ thông tin (tên đăng nhập >= 3 ký tự, mật khẩu >= 6 ký tự).",
      );
      requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }

    if (password !== confirmPassword) {
      setConfirmError("Mật khẩu xác nhận không khớp.");
      return;
    }

    setConfirmError("");
    setFormError("");
    setSubmitting(true);

    try {
      await signUp(username, password, email, fullname, role);
      navigate("/signin");
    } catch {
      setFormError(
        "Đăng ký không thành công. Email hoặc tên đăng nhập có thể đã tồn tại.",
      );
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
              <div className="flex flex-col gap-4">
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
                    Tạo tài khoản mới
                  </h1>
                  <p className="mt-1 text-sm text-muted-foreground text-balance">
                    Tham gia cộng đồng UITSocial chỉ trong vài bước
                  </p>
                </div>

                {formError ? (
                  <div
                    ref={errorRef}
                    role="alert"
                    tabIndex={-1}
                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive outline-none"
                  >
                    {formError}
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="fullname"
                    className="text-sm leading-none font-medium select-none"
                  >
                    Họ và tên
                  </label>
                  <Input
                    type="text"
                    id="fullname"
                    name="fullname"
                    autoComplete="name"
                    placeholder="Nguyễn Văn A"
                    required
                    className="h-10"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="username"
                      className="text-sm leading-none font-medium select-none"
                    >
                      Tên đăng nhập
                    </label>
                    <Input
                      type="text"
                      id="username"
                      name="username"
                      autoComplete="username"
                      placeholder="nguyenvana"
                      minLength={3}
                      required
                      className="h-10"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="email"
                      className="text-sm leading-none font-medium select-none"
                    >
                      Email
                    </label>
                    <Input
                      type="email"
                      id="email"
                      name="email"
                      autoComplete="email"
                      placeholder="ban@uit.edu.vn"
                      required
                      onChange={handleEmailChange}
                      className="h-10"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span
                    id="signup-role-label"
                    className="text-sm leading-none font-medium select-none"
                  >
                    Vai trò
                  </span>
                  <div
                    role="radiogroup"
                    aria-labelledby="signup-role-label"
                    className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted p-1"
                  >
                    {ROLE_OPTIONS.map((opt) => {
                      const active = role === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setRole(opt.value);
                            setRoleOverridden(true);
                          }}
                          className={`h-8 cursor-pointer rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            active
                              ? "bg-card text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="password"
                      className="text-sm leading-none font-medium select-none"
                    >
                      Mật khẩu
                    </label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        id="password"
                        name="password"
                        autoComplete="new-password"
                        placeholder="Tối thiểu 6 ký tự"
                        minLength={6}
                        required
                        className="h-10 pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                        aria-pressed={showPassword}
                        className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
                      >
                        {showPassword ? (
                          <EyeOff className="size-4" aria-hidden="true" />
                        ) : (
                          <Eye className="size-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="confirm-password"
                      className="text-sm leading-none font-medium select-none"
                    >
                      Xác nhận mật khẩu
                    </label>
                    <Input
                      type={showPassword ? "text" : "password"}
                      id="confirm-password"
                      name="confirmPassword"
                      autoComplete="new-password"
                      placeholder="Nhập lại mật khẩu"
                      minLength={6}
                      required
                      aria-invalid={Boolean(confirmError)}
                      aria-describedby={confirmError ? "confirm-error" : undefined}
                      className="h-10"
                      onChange={() => confirmError && setConfirmError("")}
                    />
                    {confirmError ? (
                      <p
                        id="confirm-error"
                        role="alert"
                        className="text-xs font-medium text-destructive"
                      >
                        {confirmError}
                      </p>
                    ) : null}
                  </div>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  className="mt-2 w-full"
                  loading={submitting}
                >
                  {submitting ? "Đang tạo tài khoản..." : "Tạo tài khoản"}
                </Button>

                <p className="text-center text-sm text-muted-foreground">
                  Đã có tài khoản?{" "}
                  <Link
                    to="/signin"
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    Đăng nhập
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
                  Bắt đầu miễn phí
                </span>
                <h2 className="text-2xl font-bold leading-snug">
                  Xây dựng hồ sơ và kết nối cùng bạn bè ngay hôm nay.
                </h2>
                <p className="text-sm text-slate-200/90">
                  Đăng bài viết đa phương tiện, tạo nhóm trò chuyện và giữ liên lạc
                  mọi lúc trên mọi thiết bị.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <p className="px-6 text-center text-xs text-muted-foreground text-balance">
          Bằng việc đăng ký, bạn đồng ý tuân thủ quy tắc cộng đồng và chính sách
          bảo mật của UITSocial.
        </p>
      </div>
    </main>
  );
};

export default SignupPage;
