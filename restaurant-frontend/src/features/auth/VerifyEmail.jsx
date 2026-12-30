import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, MailCheck } from "lucide-react";
import RestoraBrandIcon from "../../components/common/RestoraBrandIcon";
import authService from "./authService";
import "./VerifyEmail.css";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState(token ? "verifying" : "invalid");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const verificationRequest = useRef(null);

  useEffect(() => {
    let active = true;
    if (!token) return undefined;

    if (verificationRequest.current?.token !== token) {
      verificationRequest.current = {
        token,
        promise: authService.verifyEmail(token),
      };
    }
    verificationRequest.current.promise
      .then((response) => {
        if (active) {
          setStatus("verified");
          setMessage(response.message || "Your email is verified. You can sign in now.");
        }
      })
      .catch((error) => {
        if (active) {
          setStatus("invalid");
          setMessage(error.response?.data?.message || "This verification link is invalid or expired.");
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleResend = async (event) => {
    event.preventDefault();
    setResending(true);
    setMessage("");
    try {
      const response = await authService.resendVerification(email.trim());
      setMessage(response.message || "If this email needs verification, a new link will be sent shortly.");
    } catch (error) {
      setMessage(error.response?.data?.message || "Unable to request a new verification email.");
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="verify-email-page">
      <section className="verify-email-card">
        <div className="verify-email-brand">
          <RestoraBrandIcon />
          <span>Restora</span>
        </div>
        <div className={"verify-email-icon" + (status === "verified" ? " is-verified" : "")}>
          {status === "verified" ? <CheckCircle2 size={28} /> : <MailCheck size={28} />}
        </div>
        <span className="login-welcome">EMAIL VERIFICATION</span>
        <h1>
          {status === "verifying" ? "Verifying your email" : status === "verified" ? "Email verified" : "Verify your email"}
        </h1>
        <p className="verify-email-message">
          {status === "verifying" ? "Please wait while we confirm your email address." : message}
        </p>

        {status === "verified" ? (
          <Link className="login-button verify-email-primary" to="/login">Continue to sign in</Link>
        ) : (
          <>
            <form className="verify-email-resend-form" onSubmit={handleResend}>
              <label htmlFor="verify-email-address">Email address</label>
              <input
                id="verify-email-address"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
              <button className="login-button" type="submit" disabled={resending}>
                {resending ? "Sending..." : "Send a new verification link"}
              </button>
            </form>
            <Link className="verify-email-back-link" to="/login">Back to sign in</Link>
          </>
        )}
      </section>
    </main>
  );
}
