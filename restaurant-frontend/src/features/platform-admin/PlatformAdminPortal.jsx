import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, LogOut, RefreshCw, ShieldCheck, X } from "lucide-react";
import platformAdminService from "./platformAdminService";
import "./PlatformAdminPortal.css";

const TOKEN_KEY = "restora-platform-admin-token";

const dateLabel = (value) => value
  ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value))
  : "—";

const planLabel = (interval) => interval === "YEARLY" ? "₹9,999 / year" : "₹899 / month";

function AdminLogin({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await platformAdminService.login({ email, password });
      onLogin(result);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to sign in to admin.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="platform-admin-login-page">
      <form className="platform-admin-login-card" onSubmit={submit}>
        <div className="platform-admin-mark"><ShieldCheck size={23} /></div>
        <span className="platform-admin-eyebrow">RESTORA PLATFORM</span>
        <h1>Admin sign in</h1>
        <p>Manage restaurant subscriptions and manual activations.</p>
        <label htmlFor="platform-admin-email">Admin email</label>
        <input id="platform-admin-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label htmlFor="platform-admin-password">Password</label>
        <input id="platform-admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        {error && <p className="platform-admin-error" role="alert">{error}</p>}
        <button type="submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}

export default function PlatformAdminPortal() {
  const [admin, setAdmin] = useState(() => {
    const accessToken = sessionStorage.getItem(TOKEN_KEY);
    const email = sessionStorage.getItem("restora-platform-admin-email");
    return accessToken ? { accessToken, email } : null;
  });
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(Boolean(admin));
  const [pageError, setPageError] = useState("");
  const [activatingId, setActivatingId] = useState("");
  const [paymentReferences, setPaymentReferences] = useState({});
  const [pendingActivationId, setPendingActivationId] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const loadRestaurants = useCallback(async (accessToken) => {
    setLoading(true);
    setPageError("");
    try {
      const data = await platformAdminService.listRestaurants(accessToken);
      setRestaurants(data);
    } catch (requestError) {
      if (requestError.response?.status === 401 || requestError.response?.status === 403) {
        sessionStorage.removeItem(TOKEN_KEY);
        setAdmin(null);
      } else {
        setPageError(requestError.response?.data?.message || "Unable to load restaurants.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (admin?.accessToken) loadRestaurants(admin.accessToken);
  }, [admin, loadRestaurants]);

  useEffect(() => {
    if (!successMessage) return undefined;
    const timeoutId = window.setTimeout(() => setSuccessMessage(""), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [successMessage]);

  const handleLogin = (result) => {
    sessionStorage.setItem(TOKEN_KEY, result.accessToken);
    sessionStorage.setItem("restora-platform-admin-email", result.email);
    setAdmin(result);
  };

  const handleLogout = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem("restora-platform-admin-email");
    setAdmin(null);
    setRestaurants([]);
  };

  const handleActivation = async (restaurant) => {
    const reference = paymentReferences[restaurant.id]?.trim();
    if (!reference) return;
    setActivatingId(restaurant.id);
    setPageError("");
    setSuccessMessage("");
    try {
      await platformAdminService.activateSubscription(admin.accessToken, restaurant.id, reference);
      setPendingActivationId("");
      setPaymentReferences((current) => ({ ...current, [restaurant.id]: "" }));
      setSuccessMessage(`${restaurant.name} subscription activated through ${planLabel(restaurant.subscription.billingInterval)}.`);
      await loadRestaurants(admin.accessToken);
    } catch (requestError) {
      setPageError(requestError.response?.data?.message || "Unable to activate this subscription.");
    } finally {
      setActivatingId("");
    }
  };

  if (!admin) return <AdminLogin onLogin={handleLogin} />;

  return (
    <main className="platform-admin-page">
      <header className="platform-admin-header">
        <div className="platform-admin-heading">
          <div className="platform-admin-mark"><ShieldCheck size={22} /></div>
          <div>
            <span className="platform-admin-eyebrow">RESTORA PLATFORM</span>
            <h1>Restaurant subscriptions</h1>
            <p>Review payment details, then activate the subscription period.</p>
          </div>
        </div>
        <div className="platform-admin-actions">
          <button type="button" className="platform-admin-secondary" onClick={() => loadRestaurants(admin.accessToken)} disabled={loading}><RefreshCw size={16} /> Refresh</button>
          <button type="button" className="platform-admin-secondary" onClick={handleLogout}><LogOut size={16} /> Sign out</button>
        </div>
      </header>

      <section className="platform-admin-summary">
        <strong>{restaurants.length}</strong>
        <span>{restaurants.length === 1 ? "restaurant" : "restaurants"}</span>
        <span className="platform-admin-signed-in">Signed in as {admin.email}</span>
      </section>

      {pageError && <p className="platform-admin-error platform-admin-notice" role="alert">{pageError}</p>}
      {successMessage && (
        <div className="platform-admin-success" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{successMessage}</span>
          <button type="button" className="platform-admin-success-dismiss" onClick={() => setSuccessMessage("")} aria-label="Dismiss success message">
            <X size={17} />
          </button>
        </div>
      )}

      {loading ? <div className="platform-admin-empty">Loading restaurants…</div> : restaurants.length === 0 ? <div className="platform-admin-empty">No restaurant accounts yet.</div> : (
        <section className="platform-admin-list" aria-label="Restaurant subscription list">
          {restaurants.map((restaurant) => {
            const subscription = restaurant.subscription;
            const active = subscription.status === "ACTIVE";
            const legacy = subscription.status === "LEGACY";
            return (
              <article className="platform-admin-restaurant" key={restaurant.id}>
                <div className="platform-admin-restaurant-top">
                  <div>
                    <h2>{restaurant.name}</h2>
                    <p>{restaurant.owner?.name || "Owner not found"} · {restaurant.owner?.email || "No owner email"}</p>
                  </div>
                  <span className={`platform-admin-status ${subscription.status.toLowerCase()}`}>{subscription.status.replaceAll("_", " ")}</span>
                </div>
                <div className="platform-admin-details">
                  <div><span>Restaurant created</span><strong>{dateLabel(restaurant.createdAt)}</strong></div>
                  <div><span>Billing</span><strong>{planLabel(subscription.billingInterval)}</strong></div>
                  <div><span>Trial</span><strong>{subscription.trialStartedAt ? `${dateLabel(subscription.trialStartedAt)} – ${dateLabel(subscription.trialEndsAt)}` : "Not started"}</strong></div>
                  <div><span>Paid period</span><strong>{subscription.currentPeriodStartedAt ? `${dateLabel(subscription.currentPeriodStartedAt)} – ${dateLabel(subscription.currentPeriodEndsAt)}` : "Not active"}</strong></div>
                  {subscription.manualPaymentReference && <div><span>Last payment reference</span><strong>{subscription.manualPaymentReference}</strong></div>}
                </div>
                {active ? (
                  <p className="platform-admin-active-note">Active until {dateLabel(subscription.currentPeriodEndsAt)} · Activated by {subscription.activatedByEmail || "admin"}</p>
                ) : legacy ? (
                  <div className="platform-admin-activate">
                    <button type="button" className="platform-admin-legacy-disabled" disabled aria-describedby={`legacy-subscription-note-${restaurant.id}`}>Legacy account</button>
                    <p id={`legacy-subscription-note-${restaurant.id}`} className="platform-admin-legacy-note">Subscription activation is unavailable for legacy accounts.</p>
                  </div>
                ) : (
                  <div className="platform-admin-activate">
                    {pendingActivationId === restaurant.id ? (
                      <>
                        <label htmlFor={`payment-reference-${restaurant.id}`}>Payment reference or internal note</label>
                        <input id={`payment-reference-${restaurant.id}`} value={paymentReferences[restaurant.id] || ""} onChange={(event) => setPaymentReferences((current) => ({ ...current, [restaurant.id]: event.target.value }))} placeholder="e.g. UPI txn reference" maxLength={160} />
                        <div className="platform-admin-activate-actions">
                          <button type="button" className="platform-admin-secondary" onClick={() => setPendingActivationId("")}>Cancel</button>
                          <button type="button" onClick={() => handleActivation(restaurant)} disabled={activatingId === restaurant.id || !(paymentReferences[restaurant.id] || "").trim()}>{activatingId === restaurant.id ? "Activating…" : `Confirm payment & activate ${planLabel(subscription.billingInterval)}`}</button>
                        </div>
                      </>
                    ) : (
                      <button type="button" onClick={() => setPendingActivationId(restaurant.id)}>Activate subscription</button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
