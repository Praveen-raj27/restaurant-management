import { useEffect, useState } from "react";
import {
  ChefHat,
  QrCode,
  Receipt,
  ShoppingBag,
  Smartphone,
  Utensils,
} from "lucide-react";

import "./AuthIntroScene.css";

const introIcons = [
  { Icon: QrCode, label: "QR ordering" },
  { Icon: Smartphone, label: "Mobile ordering" },
  { Icon: ShoppingBag, label: "Order management" },
  { Icon: ChefHat, label: "Kitchen workflow" },
  { Icon: Utensils, label: "Restaurant operations" },
  { Icon: Receipt, label: "Billing" },
];

const INTRO_STORAGE_KEY = "restora-login-intro-last-shown";
const INTRO_INTERVAL_MS = 60 * 60 * 1000;

function shouldPlayIntro() {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return false;
    }

    const lastShown = Number(window.localStorage.getItem(INTRO_STORAGE_KEY));
    return !lastShown || Date.now() - lastShown >= INTRO_INTERVAL_MS;
  } catch {
    return true;
  }
}

function AuthIntroScene() {
  const [shouldShow] = useState(shouldPlayIntro);
  const [closing, setClosing] = useState(false);
  const [visible, setVisible] = useState(shouldShow);

  useEffect(() => {
    if (!shouldShow) return undefined;

    try {
      window.localStorage.setItem(INTRO_STORAGE_KEY, String(Date.now()));
    } catch {
      // Keep the intro available if browser storage is unavailable.
    }

    const timer = window.setTimeout(() => setClosing(true), 3050);
    return () => window.clearTimeout(timer);
  }, [shouldShow]);

  const finishIntro = (event) => {
    if (
      event.target === event.currentTarget &&
      event.animationName === "auth-intro-close"
    ) {
      setVisible(false);
    }
  };

  if (!visible) return null;

  return (
    <div
      className={`auth-liquid-scene${closing ? " is-closing" : ""}`}
      onAnimationEnd={finishIntro}
    >
      <div className="auth-intro-content" aria-label="Restora restaurant management">
        <div className="auth-intro-bell" aria-hidden="true">
          <svg className="auth-intro-bell-icon" viewBox="0 0 96 96" fill="none">
            <g className="auth-bell-chime" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
              <path d="m18 34-6-5M15 47H8M78 34l6-5M81 47h7" />
            </g>
            <g stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M27 65c3.8-5.1 5.5-11.3 5.5-22V38a15.5 15.5 0 0 1 31 0v5c0 10.7 1.7 16.9 5.5 22l3.5 4H23.5l3.5-4Z" />
              <path d="M42 22.5v-2a4 4 0 0 1 8 0v2M42.5 74a5.5 5.5 0 0 0 11 0" />
            </g>
          </svg>
        </div>

        <div className="auth-intro-icon-row" aria-hidden="true">
          {introIcons.map(({ Icon, label }, index) => (
            <span
              className="auth-intro-icon"
              key={label}
              style={{ "--intro-delay": `${0.95 + index * 0.16}s` }}
            >
              <Icon size={24} strokeWidth={1.6} />
            </span>
          ))}
        </div>

        <div className="auth-intro-wordmark">Restora</div>
        <div className="auth-intro-caption">A calmer way to run your restaurant</div>
      </div>

      
    </div>
  );
}

export default AuthIntroScene;
