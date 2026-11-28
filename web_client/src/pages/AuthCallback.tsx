import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { handleOAuthCallback, takeReturnPath } from "@/auth/AuthProvider";

export function AuthCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = searchParams.get("code");
    if (!code) {
      setError("No authorization code received");
      return;
    }

    void handleOAuthCallback(code, searchParams.get("state"))
      .then(() => {
        // Reload so AuthProvider picks up the new token, on the page the visitor first asked for.
        window.location.href = takeReturnPath();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Authentication failed");
      });
  }, [searchParams, navigate]);

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <p className="text-destructive">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <p className="text-muted-foreground">Completing authentication...</p>
    </div>
  );
}
