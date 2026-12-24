import { useEffect, useState } from "react";
import {
  disablePushNotifications, enablePushNotifications, supportsPush, syncPushSubscription,
} from "../../services/pushNotifications";

function PushNotificationSettings({ membershipId }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    if (!membershipId) return undefined;
    syncPushSubscription()
      .then((subscribed) => { if (active) setEnabled(subscribed); })
      .catch(() => { if (active) setMessage("Could not sync notifications. Try enabling them again."); });
    return () => { active = false; };
  }, [membershipId]);

  const toggle = async () => {
    setBusy(true);
    setMessage("");
    try {
      if (enabled) {
        await disablePushNotifications();
        setEnabled(false);
      } else {
        await enablePushNotifications();
        setEnabled(true);
      }
    } catch (error) {
      setMessage(error.response?.data?.message || error.message || "Unable to update notifications.");
      if (enabled) setEnabled(false);
    } finally {
      setBusy(false);
    }
  };

  const supported = supportsPush();
  return (
    <div className="push-settings">
      <div>
        <strong>Device notifications</strong>
        <span>{supported ? "Receive staff alerts when Restora is in the background." :
          "Push requires a supported browser and a secure connection. On iPhone, install Restora first."}</span>
      </div>
      {supported && (
        <button type="button" onClick={toggle} disabled={busy} className="push-settings-button">
          {busy ? "Updating..." : enabled ? "Disable notifications" : "Enable notifications"}
        </button>
      )}
      {message && <span role="status" className="push-settings-message">{message}</span>}
    </div>
  );
}

export default PushNotificationSettings;
