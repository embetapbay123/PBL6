import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { takeAuthReturn, peekAuthReturn, clearAuthReturn } from "./auth-return";
import { isBuyNow, saveBuyNow } from "../checkout-intent";
import { useAuth } from "../../../api/auth-context";
import { ProtectedRoute } from "../../../bootstrap/components";
import { useFavorites } from "../favorite-state";
import { useToast } from "../../../components/ToastProvider";
import { LoginForm } from "./LoginForm";
import { DemoLogin } from "./DemoLogin";
import { RegisterForm } from "./RegisterForm";
import { VerifyForm } from "./VerifyForm";
import { ForgotPasswordForm } from "./ForgotPasswordForm";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { ChangePasswordForm } from "./ChangePasswordForm";
export function AuthPage() {
  const { pathname, state } = useLocation(),
    auth = useAuth();
  const favorites = useFavorites();
  const notify = useToast();
  const forms: Record<string, React.ReactNode> = {
    "/register": <RegisterForm />,
    "/verify-email": <VerifyForm />,
    "/forgot-password": <ForgotPasswordForm />,
    "/reset-password": <ResetPasswordForm />,
    "/change-password": (
      <>
        {!auth.session && state?.passwordChanged && (
          <p role="status">Đã đổi mật khẩu. Hãy đăng nhập lại.</p>
        )}
        <ProtectedRoute>
          <ChangePasswordForm />
        </ProtectedRoute>
      </>
    ),
  };
  const navigate = useNavigate(),
    [pending, setPending] = useState(() => peekAuthReturn());
  useEffect(() => {
    const current = peekAuthReturn();
    setPending(current);
    if (pathname === "/login" && auth.session && current && !current.expired) {
      const target = takeAuthReturn();
      const line = current.state?.buyNow;
      if (target && current.state?.saveFavorite && auth.session.context?.roles.includes("CUSTOMER")) {
        const id = target.path.split("?")[0].split("/")[2];
        const search = current.state.catalogSearch;
        navigate(search === undefined ? target.path : { pathname: "/", search }, { replace: true });
        void favorites.update(id, true).then(
          () => notify("Đã lưu sản phẩm yêu thích."),
          () => notify("Chưa lưu được sản phẩm. Bấm lại nút yêu thích để thử lại."),
        );
      } else if (target && isBuyNow(line) && !current.state?.addToCart &&
          target.path.split("?")[0] === "/products/" + line.product_id && auth.session.context?.roles.includes("CUSTOMER")) {
        navigate("/checkout", { state: saveBuyNow(auth.session.context.user_id, line), replace: true });
      } else if (target) navigate(target.path, { state: target.state, replace: true });
    }
  }, [pathname, auth.session, navigate]);
  const resume = () => {
    const current = peekAuthReturn();
    if (!current || current.expired) {
      setPending(current);
      return;
    }
    const target = takeAuthReturn();
    if (target) navigate(target.path, { state: target.state, replace: true });
  };
  const login = auth.session ? (
    <section className="boot-card">
      <h2>Đã đăng nhập</h2>
      <Link className="ui-button ui-button-secondary" to="/">Về trang chủ</Link>
    </section>
  ) : (
    <>
      <DemoLogin />
      <LoginForm />
    </>
  );
  return (
    <section key={pathname} className="auth-page">
      {!auth.session && state?.verified && (
        <p role="status">Email đã được xác thực. Bạn có thể đăng nhập.</p>
      )}
      {auth.session && pending && (
        <section className="boot-card" aria-label="Tiếp tục hành trình mua">
          <h2>Tiếp tục mua sắm</h2>
          {pending.expired ? (
            <>
              <p role="status">
                Lựa chọn mua trước đó đã hết hạn. Mở lại trang mua sắm để chọn
                và kiểm tra thông tin hiện tại.
              </p>
              <Link
                to={pending.path}
                onClick={() => {
                  clearAuthReturn();
                  setPending(undefined);
                }}
              >
                Mở lại trang mua sắm
              </Link>
            </>
          ) : (
            <>
              <p>
                Đã đăng nhập. Kiểm tra lại lựa chọn trước khi mua.
              </p>
              <button type="button" onClick={resume}>
                Mua tiếp
              </button>
            </>
          )}
        </section>
      )}
      {auth.session && pathname === "/register" ? (
        <p>
          Đăng xuất trước khi tạo tài khoản khác.
        </p>
      ) : (
        (forms[pathname] ?? login)
      )}
      {!auth.session && pathname !== "/login" && pathname !== "/register" && (
        <nav className="auth-page-links" aria-label="Tài khoản">
          <Link to="/login">Đăng nhập</Link>
          <Link to="/register">Đăng ký tài khoản</Link>
          <Link to="/forgot-password">Quên mật khẩu</Link>
        </nav>
      )}
    </section>
  );
}
