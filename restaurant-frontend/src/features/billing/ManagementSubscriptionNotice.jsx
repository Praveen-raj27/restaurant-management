import { LockKeyhole } from "lucide-react";
import "./ManagementSubscriptionNotice.css";

export default function ManagementSubscriptionNotice({ blocked, message }) {
  if (!blocked) return null;

  return (
    <p className="management-subscription-notice" role="status">
      <LockKeyhole size={16} aria-hidden="true" />
      {message}
    </p>
  );
}
