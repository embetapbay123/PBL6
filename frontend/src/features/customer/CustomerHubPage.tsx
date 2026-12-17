import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ConsentSettings } from "./ConsentSettings";
import { CustomerSubNav } from "./CustomerSubNav";

export const CustomerHubPage = () => {
  const [params] = useSearchParams();
  const requested = params.get("section");
  if (requested === "notifications") return <Navigate to="/customer/notifications" replace />;
  if (requested === "security") return <Navigate to="/change-password" replace />;
  if (requested === "store") return <Navigate to="/customer/store-applications" replace />;
  return (
    <div className="container mx-auto px-4 py-6 space-y-4 min-w-0">
      <CustomerSubNav />
      <h1 className="text-2xl font-bold">Cài đặt quyền riêng tư</h1>
      <nav className="flex flex-wrap gap-3 md:hidden" aria-label="Lối tắt tài khoản">
        <Link to="/change-password">Đổi mật khẩu</Link>
        <Link to="/customer/store-applications">Mở gian hàng</Link>
        <Link to="/customer/invitations">Lời mời Shop</Link>
      </nav>
      <ConsentSettings />
    </div>
  );
};
