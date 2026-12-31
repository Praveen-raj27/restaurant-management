import { useEffect, useState } from "react";
import subscriptionService from "./subscriptionService";

const ALLOWED_STATUSES = new Set(["LEGACY", "TRIALING", "ACTIVE"]);

export default function useManagementSubscription() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    subscriptionService.getMine()
      .then((response) => {
        if (!cancelled) setStatus(response.data?.status || null);
      })
      .catch(() => {
        if (!cancelled) setStatus("UNAVAILABLE");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const canManage = ALLOWED_STATUSES.has(status);

  return {
    canManage,
    isLoading: status === null,
    isBlocked: status !== null && !canManage,
    message: status === "UNAVAILABLE"
      ? "Subscription status could not be checked. Refresh this page to try again."
      : "Start your free trial or contact Restora to activate your subscription before making changes.",
  };
}
