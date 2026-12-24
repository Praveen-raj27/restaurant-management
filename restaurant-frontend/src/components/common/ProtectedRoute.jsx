
import { Navigate, Outlet, Link, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { ShieldAlert } from "lucide-react";

import "./AccessDenied.css";

function AccessDenied() {
  const membership = useSelector(
    (state) => state.auth.membership
  );

  const role = membership?.role?.name;

  const landingPages = {
    OWNER: "/dashboard",
    MANAGER: "/dashboard",
    WAITER: "/tables",
    KITCHEN_STAFF: "/kitchen",
    CASHIER: "/cashier",
  };

  const homePath = landingPages[role] || "/login";

  return (
    <div className="access-denied-page">
      <div className="access-denied-card">
        <div className="access-denied-icon">
          <ShieldAlert />
        </div>

        <h1>Access Denied</h1>

        <p>
          You don't have permission to access this page.
          Please contact your restaurant administrator if
          you believe this is a mistake.
        </p>

        <div className="access-denied-actions">
          <Link
            to={homePath}
            className="access-denied-button"
          >
            Back to Workspace
          </Link>
        </div>
      </div>
    </div>
  );
}

function ProtectedRoute({ allowedRoles }) {
  const location = useLocation();
  const {
    isAuthenticated,
    isInitializing,
    membership,
  } = useSelector((state) => state.auth);

  if (isInitializing) {
   return (
     <div className="session-loader app-loading app-loading--page">
       <span className="app-spinner app-spinner-lg" />
       <span>Checking your session...</span>
     </div>
   );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (allowedRoles) {
    const userRole = membership?.role?.name;

    if (!allowedRoles.includes(userRole)) {
      return <AccessDenied />;
    }
  }

  return <Outlet />;
}

export default ProtectedRoute;
