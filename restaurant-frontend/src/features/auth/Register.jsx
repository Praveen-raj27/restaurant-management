
import { useState } from "react";
import RestoraBrandIcon from "../../components/common/RestoraBrandIcon";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  Eye,
  EyeOff,
} from "lucide-react";

import authService from "./authService";

import "./Login.css";
import "./Register.css";

function Register() {
  const [formData, setFormData] = useState({
    name: "",
    restaurantName: "",
    email: "",
    password: "",
    confirmPassword: "",
    upiId: "",
    upiPayeeName: "",
    upiEnabled: false,
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [registrationSuccess, setRegistrationSuccess] = useState(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");

  const handleChange = (event) => {
    const { name, value, type, checked } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleRegister = async (event) => {
    event.preventDefault();

    setError("");

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (formData.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    setLoading(true);

    try {
      const response = await authService.register({
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        restaurantName: formData.restaurantName.trim(),
        upiId: formData.upiId.trim(),
        upiPayeeName: formData.upiPayeeName.trim(),
        upiEnabled: formData.upiEnabled,
      });

      setRegistrationSuccess({
        email: response.data?.user?.email || formData.email.trim(),
        restaurantName:
          response.data?.restaurant?.name || formData.restaurantName.trim(),
        verificationEmailSent: response.data?.verificationEmailSent === true,
      });
    } catch (error) {
      const validationErrors = error.response?.data?.errors;

      setError(
        validationErrors?.[0]?.message ||
        error.response?.data?.message ||
        "Unable to create your account. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!registrationSuccess?.email) return;
    setResendingVerification(true);
    setVerificationMessage("");
    try {
      const response = await authService.resendVerification(registrationSuccess.email);
      setVerificationMessage(response.message || "If this email needs verification, a new link will be sent shortly.");
    } catch (requestError) {
      setVerificationMessage(requestError.response?.data?.message || "Unable to request a new verification email.");
    } finally {
      setResendingVerification(false);
    }
  };

  return (
    <div className="login-page register-page">
      {/* Brand Panel */}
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
            Build your restaurant.
            <br />
            Simplify your operations.
            <br />
            <span>Grow with Restora.</span>
          </h1>

          <p>
            Bring your restaurant operations,
            employees, tables and menu together
            in one powerful platform.
          </p>
        </div>

        <div className="login-brand-footer">
          © 2026 Restora. All rights reserved.
        </div>
      </div>

      {/* Registration Form */}
      <div className="login-form-panel">
        <div
          className={`login-form-container register-form-container${
            registrationSuccess ? " registration-success-container" : ""
          }`}
        >
          <div className="login-mobile-brand">
            <RestoraBrandIcon className="login-mobile-brand-icon" />
            <span>Restora</span>
          </div>

          {registrationSuccess ? (
            <section className="registration-success" role="status">
              <div className="registration-success-icon" aria-hidden="true">
                <CheckCircle2 size={30} />
              </div>

              <span className="login-welcome">REGISTRATION COMPLETE</span>

              <h2>Restaurant registered successfully</h2>

              <p className="login-subtitle">
                {registrationSuccess?.verificationEmailSent
                  ? `We sent a verification link to ${registrationSuccess.email}. Confirm your email before signing in.`
                  : `Your restaurant, ${registrationSuccess?.restaurantName}, is registered. We could not send the verification email yet.`}
              </p>

              <div className="registration-success-account">
                <span>Sign in email</span>
                <strong>{registrationSuccess?.email}</strong>
              </div>

              <button
                type="button"
                className="registration-resend-button"
                onClick={handleResendVerification}
                disabled={resendingVerification}
              >
                {resendingVerification ? "Sending..." : "Resend verification email"}
              </button>
              {verificationMessage && <p className="registration-verification-message" role="status">{verificationMessage}</p>}

              <Link
                to="/login"
                state={{ email: registrationSuccess?.email }}
                className="login-button registration-success-button"
              >
                Go to sign in
              </Link>
            </section>
          ) : (
            <>
          <span className="login-welcome">
            GET STARTED
          </span>

          <h2>Create your account</h2>

          <p className="login-subtitle">
            Register your restaurant and start managing
            your operations with Restora.
          </p>

          <form
            className="login-form register-form"
            onSubmit={handleRegister}
          >
            <div className="form-group">
              <label htmlFor="name">
                Owner name
              </label>

              <input
                id="name"
                name="name"
                type="text"
                placeholder="Enter your full name"
                value={formData.name}
                onChange={handleChange}
                autoComplete="name"
                minLength={2}
                maxLength={100}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="restaurantName">
                Restaurant name
              </label>

              <input
                id="restaurantName"
                name="restaurantName"
                type="text"
                placeholder="Enter your restaurant name"
                value={formData.restaurantName}
                onChange={handleChange}
                minLength={2}
                maxLength={150}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="email">
                Email address
              </label>

              <input
                id="email"
                name="email"
                type="email"
                placeholder="you@restaurant.com"
                value={formData.email}
                onChange={handleChange}
                autoComplete="email"
                maxLength={255}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password">
                Password
              </label>

              <div className="password-input-wrapper">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Create a password"
                  value={formData.password}
                  onChange={handleChange}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={72}
                  required
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() =>
                    setShowPassword((previous) => !previous)
                  }
                  aria-label={
                    showPassword ? "Hide password" : "Show password"
                  }
                >
                  {showPassword ? (
                    <EyeOff size={18} />
                  ) : (
                    <Eye size={18} />
                  )}
                </button>
              </div>

              <span className="register-field-hint">
                Minimum 8 characters.
              </span>
            </div>

            <div className="form-group">
              <label htmlFor="confirmPassword">
                Confirm password
              </label>

              <div className="password-input-wrapper">
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={
                    showConfirmPassword ? "text" : "password"
                  }
                  placeholder="Re-enter your password"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  autoComplete="new-password"
                  required
                />

                <button
                  type="button"
                  className="password-toggle"
                  onClick={() =>
                    setShowConfirmPassword((previous) => !previous)
                  }
                  aria-label={
                    showConfirmPassword
                      ? "Hide password"
                      : "Show password"
                  }
                >
                  {showConfirmPassword ? (
                    <EyeOff size={18} />
                  ) : (
                    <Eye size={18} />
                  )}
                </button>
              </div>
            </div>

            {/* UPI Configuration */}
            <div className="form-group">
              <label htmlFor="upiId">
                Restaurant UPI ID
                <span> (Optional)</span>
              </label>

              <input
                id="upiId"
                name="upiId"
                type="text"
                placeholder="restaurant@upi"
                value={formData.upiId}
                onChange={handleChange}
                maxLength={100}
                autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label htmlFor="upiPayeeName">
                UPI Payee Name
                <span> (Optional)</span>
              </label>

              <input
                id="upiPayeeName"
                name="upiPayeeName"
                type="text"
                placeholder="Enter registered payee name"
                value={formData.upiPayeeName}
                onChange={handleChange}
                maxLength={150}
                autoComplete="off"
              />
            </div>
            <div className="form-group">
            <label
              htmlFor="upiEnabled"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                cursor: "pointer",
                marginBottom: "16px",
              }}
            >
              <input
                id="upiEnabled"
                name="upiEnabled"
                type="checkbox"
                checked={formData.upiEnabled}
                onChange={handleChange}
                style={{
                  width: "16px",
                  height: "16px",
                  margin: 0,
                }}
              />

              <span>Enable UPI payments for my restaurant</span>
            </label>
            </div>

            <p className="register-field-hint">
              You can configure UPI now or enable it later.
              Both UPI ID and payee name are required to enable payments.
            </p>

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
              {loading
                ? "Creating account..."
                : "Create restaurant account"}
            </button>
          </form>

          <p className="login-register">
            Already have an account?
            <Link to="/login"> Sign in</Link>
          </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default Register;
