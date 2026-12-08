import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "../ui/label";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { useAuthStore } from "@/stores/useAuthStore";

export function SigninForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const signIn = useAuthStore((s) => s.signIn);
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const identifier = String(form.get("identifier") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!identifier || !password) return;

    setSubmitting(true);
    try {
      await signIn(identifier, password);
      navigate("/");
    } catch {
      // Error toast is already handled in useAuthStore.signIn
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
              <h1 className="text-2xl font-bold text-center">Đăng nhập</h1>
              <p className="text-muted-foreground text-balance text-center">
                Đăng nhập để tiếp tục vào UITSocial
              </p>

              <div className="flex flex-col gap-2">
                <Label htmlFor="identifier" className="text-sm block">
                  Email hoặc tên đăng nhập
                </Label>
                <Input id="identifier" name="identifier" type="text" required />
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="password" className="text-sm block">
                  Mật khẩu
                </Label>
                <Input id="password" name="password" type="password" required />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                Đăng nhập
              </Button>

              <div className="text-sm text-center mt-4">
                Chưa có tài khoản?{" "}
                <Link to="/signup" className="underline underline-offset-4">
                  Đăng ký
                </Link>
              </div>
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
