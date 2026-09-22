import React, { useState, useEffect } from "react";
import { Fingerprint, UserPlus, AlertCircle, Loader2 } from "lucide-react";
import { authClient } from "../../lib/auth-client";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export function AuthView(): React.ReactElement {
  const [loading, setLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [hasUsers, setHasUsers] = useState<boolean>(true);
  const [allowRegistration, setAllowRegistration] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [inviteToken, setInviteToken] = useState("");

  // Check URL params for invite token
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlInvite = params.get("invite");
      if (urlInvite) {
        setInviteToken(urlInvite);
        setMode("register");
      }
    }
  }, []);

  // Fetch system registration status
  useEffect(() => {
    let mounted = true;
    async function checkStatus() {
      try {
        const res = await fetch("/api/auth/registration-status");
        if (res.ok) {
          const data = (await res.json()) as { hasUsers: boolean; allowRegistration: boolean };
          if (mounted) {
            setHasUsers(data.hasUsers);
            setAllowRegistration(data.allowRegistration);
            if (!data.hasUsers) {
              setMode("register");
            }
          }
        }
      } catch (err) {
        console.warn("[auth-view] status check error:", err);
      } finally {
        if (mounted) setStatusLoading(false);
      }
    }
    void checkStatus();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await authClient.signIn.passkey({
        autoFill: false,
      });

      if (res.error) {
        setError(res.error.message || "Passkey authentication was cancelled or failed");
      } else {
        // Success: refresh or reload session
        window.location.reload();
      }
    } catch (err: any) {
      setError(err?.message || "Failed to initiate passkey sign-in");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError("Email address is required");
      return;
    }

    if (hasUsers && !allowRegistration && !inviteToken.trim()) {
      setError("An invitation token is required to register");
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const contextData = JSON.stringify({
        email: email.trim().toLowerCase(),
        name: name.trim() || email.split("@")[0],
        inviteToken: inviteToken.trim() || undefined,
        isBootstrap: !hasUsers,
      });

      const res = await authClient.passkey.addPasskey({
        name: `${name.trim() || "Device"} Passkey`,
        context: contextData,
        createSession: true,
        fetchOptions: {
          query: {
            email: email.trim().toLowerCase(),
            name: name.trim() || email.split("@")[0],
          },
        },
      });

      if (res.error) {
        setError(res.error.message || "Passkey registration was cancelled or failed");
      } else {
        // Session created successfully
        window.location.reload();
      }
    } catch (err: any) {
      setError(err?.message || "Failed to register passkey");
    } finally {
      setLoading(false);
    }
  };

  if (statusLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-foreground select-none">
        <div className="flex flex-col items-center gap-2.5">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <span className="text-xs text-muted-foreground font-mono">Initializing Terminal Auth...</span>
        </div>
      </div>
    );
  }

  const isBootstrap = !hasUsers;

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-background p-4 text-foreground select-none">
      <div className="w-full max-w-sm rounded-none border border-border bg-card shadow-2xl overflow-hidden flex flex-col">
        {/* Card Header Bar */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5 bg-muted/20 shrink-0">
          <div className="flex items-center gap-2">
            {mode === "signin" ? (
              <Fingerprint className="h-3.5 w-3.5 text-primary" />
            ) : (
              <UserPlus className="h-3.5 w-3.5 text-primary" />
            )}
            <h2 className="text-xs font-semibold text-foreground tracking-tight">
              {mode === "signin" ? "Terminal Authentication" : "Register"}
            </h2>
          </div>
          <span
            className="px-1.5 py-0.5 text-[9px] font-mono rounded-none uppercase tracking-wider font-semibold bg-primary/10 text-primary border border-primary/20"
          >
            {mode === "signin" ? "Passkey" : "Register"}
          </span>
        </div>

        {/* Card Body */}
        <div className="p-5 flex flex-col gap-4 bg-card/40">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {mode === "signin"
              ? "Use your passkey to sign in to the terminal."
              : "Register a passkey to access the terminal."}
          </p>

          {/* Error Alert */}
          {error && (
            <div className="flex items-start gap-2 rounded-none border border-rose-500/30 bg-rose-500/10 p-2 text-xs text-rose-400 leading-snug">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {/* Sign In Mode */}
          {mode === "signin" && !isBootstrap && (
            <div className="flex flex-col gap-3">
              <Button
                variant="primary"
                size="md"
                className="w-full h-8 gap-2 text-xs font-medium rounded-none cursor-pointer"
                onClick={handleSignIn}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying Passkey...</span>
                  </>
                ) : (
                  <>
                    <Fingerprint className="h-3.5 w-3.5" />
                    <span>Sign In with Passkey</span>
                  </>
                )}
              </Button>

              {(allowRegistration || inviteToken) && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode("register");
                    }}
                    className="text-[11px] text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer"
                  >
                    Register new account with invitation →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Register / Bootstrap Mode */}
          {(mode === "register" || isBootstrap) && (
            <form onSubmit={handleRegister} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono uppercase text-muted-foreground tracking-wider font-medium">
                  Name
                </label>
                <Input
                  type="text"
                  placeholder="Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={loading}
                  className="rounded-none text-xs"
                  required
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-mono uppercase text-muted-foreground tracking-wider font-medium">
                  Email Address
                </label>
                <Input
                  type="email"
                  placeholder="name@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  className="rounded-none text-xs"
                  required
                />
              </div>

              {!isBootstrap && !allowRegistration && (
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground tracking-wider font-medium">
                    Invitation Token
                  </label>
                  <Input
                    type="text"
                    placeholder="Paste 32-character invite token"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    disabled={loading}
                    className="font-mono text-xs rounded-none"
                    required
                  />
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="mt-1 w-full h-8 gap-2 text-xs font-medium rounded-none cursor-pointer"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Registering Passkey...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Register Passkey</span>
                  </>
                )}
              </Button>

              {!isBootstrap && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode("signin");
                    }}
                    className="text-[11px] text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer"
                  >
                    ← Already registered? Sign in
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
