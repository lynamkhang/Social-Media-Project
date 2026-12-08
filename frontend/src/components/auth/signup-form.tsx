import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "../ui/label";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { useAuthStore } from "@/stores/useAuthStore";

export function SignupForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const signUp = useAuthStore((s) => s.signUp);
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fullname = String(form.get("fullname") ?? "").trim();
    const username = String(form.get("username") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");

    if (password !== confirmPassword) {
      setConfirmError("Mật khẩu không khớp");
      return;
    }
    setConfirmError("");
    setSubmitting(true);

    try {
      await signUp(username, password, email, fullname);
      navigate("/signin");
    } catch {
      // Error toast is already handled in useAuthStore.signUp
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={cn("flex flex-col gap-6", className)} {...props}>
      <Card className="overflow-hidden p-0 border-border">
        <CardContent className="grid p-0 md:grid-cols-2">
          <form className="p-6 md:p-8" onSubmit={onSubmit}>
            <div className="flex flex-col gap-6">
              <Link to="/" className="mx-auto block w-20 h-19 text-center">
                <img src="logo.png" alt="Logo" />
              </Link>
              <h1 className="text-2xl font-bold text-center">
                Tạo tài khoản UITSocial
              </h1>
              <p className="text-muted-foreground text-balance text-center">
                Chào mừng bạn đến với UITSocial!
              </p>

              <div className="flex flex-col gap-2">
                <Label htmlFor="fullname" className="text-sm block">
                  Họ và tên
                </Label>
                <Input type="text" id="fullname" name="fullname" required />
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="username" className="text-sm block">
                  Tên đăng nhập
                </Label>
                <Input
                  type="text"
                  id="username"
                  name="username"
                  minLength={3}
                  required
                />
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="email" className="text-sm block">
                  Email
                </Label>
                <Input type="email" id="email" name="email" required />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-sm block">
                    Mật khẩu
                  </Label>
                  <Input
                    type="password"
                    id="password"
                    name="password"
                    minLength={6}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password" className="text-sm block">
                    Xác nhận mật khẩu
                  </Label>
                  <Input
                    type="password"
                    id="confirm-password"
                    name="confirmPassword"
                    minLength={6}
                    required
                    onChange={() => confirmError && setConfirmError("")}
                  />
                  {confirmError && (
                    <p className="text-sm text-destructive">{confirmError}</p>
                  )}
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                Tạo tài khoản
              </Button>
            </div>
            <div className="text-sm text-center mt-4">
              Đã có tài khoản?{" "}
              <Link to="/signin" className="underline underline-offset-4">
                Đăng nhập
              </Link>
            </div>
          </form>
          <div className="bg-muted relative hidden md:block">
            <img
              src="uit.jpg"
              alt="Image"
              className="absolute inset-0 h-full w-full object-cover dark:brightness-[0.2] dark:grayscale"
            />
          </div>
        </CardContent>
      </Card>
      <div className="text-xs text-balance px-6 text-center *:[a]:hover:text-primary text-muted-foreground *:[a]:underline *:[a]:underline-offset-4">
        By clicking continue, you agree to our <a href="#">Terms of Service</a>{" "}
        and <a href="#">Privacy Policy</a>.
      </div>
    </div>
  );
}
