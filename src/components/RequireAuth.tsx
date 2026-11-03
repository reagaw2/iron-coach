import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export default function RequireAuth() {
  const { session, profile, loading } = useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!session) return <Navigate to="/auth" replace />;
  const onboarded = !!profile?.onboarded;
  if (!onboarded && pathname !== "/onboarding") return <Navigate to="/onboarding" replace />;
  if (onboarded && pathname === "/onboarding") return <Navigate to="/" replace />;
  return <Outlet />;
}
