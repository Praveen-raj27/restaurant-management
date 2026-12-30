
import { useState } from "react";
import { useDispatch } from "react-redux";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";

import authService from "./authService";
import { setCredentials } from "./authSlice";
import AuthIntroScene from "./AuthIntroScene";
import RestoraBrandIcon from "../../components/common/RestoraBrandIcon";
import "./Login.css";

function Login() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState(location.state?.email || "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");

  const handleLogin = async (event) => {
    event.preventDefault();

    setError("");
    setNeedsVerification(false);
    setVerificationMessage("");
    setLoading(true);

    try {
      const response = await authService.login({
        email,
        password,
      });

      const loginData = response.data;

      dispatch(setCredentials(loginData));

      const role = loginData.membership?.role?.name;

      const landingPages = {
        OWNER: "/dashboard",
        MANAGER: "/dashboard",
        WAITER: "/waiter/orders",
        KITCHEN_STAFF: "/kitchen",
        CASHIER: "/cashier",
      };

      navigate(landingPages[role] || "/login", {
        replace: true,
      });
    } catch (error) {
      if (error.response?.data?.code === "EMAIL_NOT_VERIFIED") {
        setNeedsVerification(true);
      }
      setError(
        error.response?.data?.message ||
          "Unable to sign in. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingVerification(true);
    setVerificationMessage("");
    try {
      const response = await authService.resendVerification(email.trim());
      setVerificationMessage(response.message || "If this email needs verification, a new link will be sent shortly.");
    } catch (requestError) {
      setVerificationMessage(requestError.response?.data?.message || "Unable to request a new verification email.");
    } finally {
      setResendingVerification(false);
    }
  };

  return (
    <div className="login-page">
      <AuthIntroScene />
      <div className="login-brand-panel">
        <div className="login-brand">
          <RestoraBrandIcon className="login-brand-icon" />
          <span>Restora</span>
        </div>

        <div className="login-brand-content">
          <span className="login-eyebrow">
            RESTAURANT MANAGEMENT SUITE
          </span>

          <h1>
            Your restaurant.
            <br />
            Your operations.
            <br />
            <span>One platform.</span>
          </h1>

          <p>
            Manage your restaurant operations, employees, tables and menu from
            one powerful platform.
          </p>
        </div>

        <div className="login-brand-footer">
          © 2026 Restora. All rights reserved.
        </div>
      </div>

      <div className="login-form-panel">
        <div className="login-form-container">
          <div className="login-mobile-brand">
            <RestoraBrandIcon className="login-mobile-brand-icon" />
            <span>Restora</span>
          </div>

          <span className="login-welcome">WELCOME BACK</span>

          <h2>Sign in to your account</h2>

          <p className="login-subtitle">
            Enter your credentials to access your workspace.
          </p>

          <form className="login-form" onSubmit={handleLogin}>
            <div className="form-group">
              <label htmlFor="email">Email address</label>

              <input
                id="email"
                type="email"
                placeholder="you@restaurant.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">Password</label>

              <div className="password-input-wrapper">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={
                    showPassword ? "Hide password" : "Show password"
                  }
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="login-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="login-button"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          {needsVerification && (
            <div className="login-verification-resend">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resendingVerification || !email.trim()}
              >
                {resendingVerification ? "Sending..." : "Resend verification email"}
              </button>
              {verificationMessage && <p role="status">{verificationMessage}</p>}
            </div>
          )}

          <p className="login-register">
            Don't have an account?
            <Link to="/register"> Create restaurant</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default Login;
