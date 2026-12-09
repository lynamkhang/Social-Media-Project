import { LogOut } from "lucide-react";
import { useNavigate } from "react-router";
import { useAuthStore } from "@/stores/useAuthStore";
import { DropdownMenuItem } from "../ui/dropdown-menu";

const Signout = () => {
  const signOut = useAuthStore((s) => s.signOut);
  const navigate = useNavigate();

  const handleSignout = async () => {
    try {
      await signOut();
      navigate("/signin");
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <DropdownMenuItem variant="destructive" onSelect={handleSignout}>
      <LogOut aria-hidden="true" />
      <span>Đăng xuất</span>
    </DropdownMenuItem>
  );
};

export default Signout;
