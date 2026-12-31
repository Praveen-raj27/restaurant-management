import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Clock3 } from "lucide-react";
import subscriptionService from "./subscriptionService";
import "./SubscriptionTrialCard.css";

const INCLUDED = [
  "Unlimited staff logins, menu items, categories and orders",
  "Menu import for one year and analytics dashboard",
  "Kitchen POS tablet for digital KOT",
  "Email support",
];

const formatDate = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
};

export default function SubscriptionTrialCard() {
  const [subscription, setSubscription] = useState(null);
  const [billingInterval, setBillingInterval] = useState("MONTHLY");
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    subscriptionService.getMine()
      .then((response) => {
        if (!active) return;
        setSubscription(response.data);
        setBillingInterval(response.data.billingInterval || "MONTHLY");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Subscription details are unavailable right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleStartTrial = async () => {
    setStarting(true);
    setError("");
    try {
      const response = await subscriptionService.startTrial(billingInterval);
      setSubscription(response.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to start your trial. Please try again.");
    } finally {
      setStarting(false);
    }
  };

  if (loading) return null;

  if (!subscription) {
    return <section className="subscription-card"><h2>Subscription details unavailable</h2><p className="subscription-card-error" role="alert">{error || "Reload the page to try again."}</p></section>;
  }

  if (subscription.status === "LEGACY") return null;

  const price = billingInterval === "YEARLY" ? "₹9,999 / year" : "₹899 / month";
  const status = subscription?.status;
  const trialEndsAt = subscription?.trialEndsAt;
  const expiredAt = subscription?.currentPeriodEndsAt || trialEndsAt;
  const remainingDays = trialEndsAt
    ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
    : 0;

  return (
    <section className="subscription-card" aria-labelledby="subscription-card-title">
      <div className="subscription-card-heading">
        <div>
          <span className="subscription-eyebrow">RESTORA COMPLETE PLAN</span>
          <h2 id="subscription-card-title">
            {status === "TRIALING" ? "Your free trial is active" : status === "ACTIVE" ? "Your RESTORA subscription is active" : status === "EXPIRED" ? "Your trial or subscription has ended" : status === "LEGACY" ? "Review your RESTORA plan" : "Set up your 30-day free trial"}
          </h2>
          <p>
            {status === "TRIALING"
              ? `${remainingDays} ${remainingDays === 1 ? "day" : "days"} remaining · Trial ends ${formatDate(trialEndsAt)}`
              : status === "EXPIRED"
                ? `${subscription.currentPeriodEndsAt ? "Subscription" : "Trial"} ended${expiredAt ? ` on ${formatDate(expiredAt)}` : ""}. Contact Restora to activate or renew.`
                : status === "ACTIVE"
                  ? `Paid plan active until ${formatDate(subscription.currentPeriodEndsAt)}.`
                : status === "LEGACY"
                  ? "This workspace existed before the trial program. Contact Restora to confirm its subscription status."
                : "Finish adding your menu, tables and staff, then start the trial when you’re ready."}
          </p>
        </div>
        {status === "TRIALING" && <span className="subscription-status-pill"><Clock3 size={15} /> Trial active</span>}
      </div>

      <div className="subscription-card-body">
        <div className="subscription-plan-panel">
          {status === "NOT_STARTED" && (
            <>
              <fieldset className="subscription-period-choice">
                <legend>Choose billing after the trial</legend>
                <label className={billingInterval === "MONTHLY" ? "selected" : ""}>
                  <input type="radio" name="trialBillingInterval" value="MONTHLY" checked={billingInterval === "MONTHLY"} onChange={() => setBillingInterval("MONTHLY")} />
                  <span><strong>Monthly</strong><small>₹899 / month</small></span>
                </label>
                <label className={billingInterval === "YEARLY" ? "selected" : ""}>
                  <input type="radio" name="trialBillingInterval" value="YEARLY" checked={billingInterval === "YEARLY"} onChange={() => setBillingInterval("YEARLY")} />
                  <span><strong>Yearly</strong><small>₹9,999 / year · Save ₹789</small></span>
                </label>
              </fieldset>
              <div className="subscription-setup-links">
                <span>Before starting, you can set up:</span>
                <Link to="/menu/items">Menu</Link>
                <Link to="/tables">Tables</Link>
                <Link to="/employees">Staff</Link>
              </div>
            </>
          )}
          <div className="subscription-price-line">
            <strong>{price}</strong>
            <span>{status === "TRIALING" ? "Selected after trial" : status === "ACTIVE" ? "Current paid plan" : "No subscription charge during the 30-day trial"}</span>
          </div>
          <p className="subscription-setup-fee">One-time setup: <strong>₹9,999</strong> · arranged separately</p>
          {status === "NOT_STARTED" && <button className="subscription-start-button" type="button" onClick={handleStartTrial} disabled={starting}>{starting ? "Starting trial…" : "Start 30-day free trial"}</button>}
          {status === "TRIALING" && <a className="subscription-contact-button" href={`mailto:restora2027@gmail.com?subject=${encodeURIComponent("RESTORA subscription activation")}`}>Contact Restora before the trial ends</a>}
          {status === "EXPIRED" && <a className="subscription-contact-button" href={`mailto:restora2027@gmail.com?subject=${encodeURIComponent("Activate my RESTORA subscription")}`}>Contact Restora to activate</a>}
          {status === "LEGACY" && <a className="subscription-contact-button" href={`mailto:restora2027@gmail.com?subject=${encodeURIComponent("Review my RESTORA subscription")}`}>Contact Restora to review</a>}
          {status === "ACTIVE" && <span className="subscription-status-pill"><Check size={15} /> Subscription active</span>}
        </div>

        <div className="subscription-included">
          <h3>Included with RESTORA</h3>
          <ul>{INCLUDED.map((item) => <li key={item}><Check size={16} aria-hidden="true" />{item}</li>)}</ul>
        </div>
      </div>

      {error && <p className="subscription-card-error" role="alert">{error}</p>}
      <p className="subscription-card-footnote">
        {status === "ACTIVE"
          ? "For renewals, contact Restora before the paid period ends."
          : status === "EXPIRED"
            ? "Your restaurant setup is read-only until Restora activates your subscription."
            : status === "TRIALING"
              ? `Your trial ends ${formatDate(trialEndsAt)}. Paid billing is arranged with Restora before the trial ends.`
              : "The trial begins only when you press the button. Paid billing is arranged with Restora before the trial ends."}
      </p>
    </section>
  );
}
