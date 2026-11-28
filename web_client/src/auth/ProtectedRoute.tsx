import { Navigate, useLocation } from "react-router";
import type { ReactNode } from "react";
import { rememberReturnPath, useAuth } from "./AuthProvider";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { token, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!token) {
    // Come back here after signing in, so a link from /web_editor opens the bank it named.
    rememberReturnPath(`${location.pathname}${location.search}`);
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
