import { Navigate, Outlet, useLocation } from "react-router-dom";
import LoadError from "@/components/LoadError";
import { PageLoader } from "@/components/LogoLoader";
import { useAuth } from "@/contexts/AuthContext";
import { safeInternalNext } from "@/lib/authNext";

export default function ProtectedRoute() {
  const { user, loading, unreachable, retrySession } = useAuth();
  const location = useLocation();

  if (!user && loading) return <PageLoader />;
  // Signed in on this device, but the server cannot say so right now. Sending them to sign in would be wrong.
  if (!user && unreachable) return <LoadError page onRetry={retrySession} />;

  if (!user) {
    const next = safeInternalNext(`${location.pathname}${location.search}`);
    const target = next ? `/auth?next=${encodeURIComponent(next)}` : "/auth";
    return <Navigate to={target} replace />;
  }
  return <Outlet />;
}
