"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { GridlifeLogo } from "@/components/gridlife-logo";
import { HoloCard } from "@/components/holo-card";
import { ThemeSettingsToggle } from "@/components/theme-settings-toggle";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, clearResponseCache } from "@/lib/api";
import { isAuthenticated, setToken } from "@/lib/auth";
import { settingsColorsForMode, useThemeStore } from "@/store/theme";

export default function SetupPage() {
  const router = useRouter();
  const mode = useThemeStore((s) => s.mode);
  const [checking, setChecking] = useState(true);
  const [setupToken, setSetupToken] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getSetupStatus()
      .then((status) => {
        if (!active) return;
        if (!status.needsSetup) {
          router.replace(isAuthenticated() ? "/tasks" : "/login");
        } else {
          setChecking(false);
        }
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const { token } = await api.completeSetup({
        setupToken: setupToken.trim(),
        email: email.trim(),
        password,
        name: name.trim() || undefined,
      });
      clearResponseCache();
      setToken(token);
      await api
        .updateSettings(settingsColorsForMode(mode))
        .catch(() => undefined);
      router.replace("/onboarding");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Setup failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return null;
  }

  return (
    <div
      className="relative flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-6"
      style={{
        background: "var(--color-base)",
        paddingTop: "calc(1.5rem + env(safe-area-inset-top, 0px))",
        paddingBottom: "calc(2rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <GridlifeLogo className="text-3xl sm:text-4xl" />
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl">
            Claim your Gridlife instance
          </h1>
          <p className="text-xs leading-relaxed opacity-60 sm:text-sm">
            Create the single owner account for this deployment using the{" "}
            <code className="rounded bg-[var(--color-surface-subtle)] px-1.5 py-0.5 font-mono text-[11px]">
              SETUP_TOKEN
            </code>{" "}
            configured on your API server.
          </p>
        </div>

        <HoloCard className="p-5 sm:p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="setup-token">Setup token</Label>
              <div className="relative">
                <Input
                  id="setup-token"
                  type={showToken ? "text" : "password"}
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  placeholder="Paste SETUP_TOKEN from API env"
                  required
                  className="min-h-11 pr-10 font-mono text-xs sm:min-h-12 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={
                    showToken ? "Hide setup token" : "Show setup token"
                  }
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 opacity-50 hover:opacity-100"
                >
                  {showToken ? (
                    <EyeOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <KeyRound className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="owner-name">Your name (optional)</Label>
              <Input
                id="owner-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex"
                autoComplete="name"
                className="min-h-11 sm:min-h-12"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="owner-email">Email</Label>
              <Input
                id="owner-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
                className="min-h-11 sm:min-h-12"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="owner-password">Password (8+ characters)</Label>
              <div className="relative">
                <Input
                  id="owner-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  autoComplete="new-password"
                  required
                  className="min-h-11 pr-10 sm:min-h-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 opacity-50 hover:opacity-100"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <p
                className="text-sm"
                style={{ color: "var(--color-expense)" }}
                role="alert"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-accent w-full min-h-11 rounded-lg text-sm font-medium sm:min-h-12"
            >
              {submitting ? "Creating owner…" : "Create owner & continue"}
            </button>
          </form>
        </HoloCard>

        <p className="text-center text-xs opacity-50">
          Prefer CLI setup? Run{" "}
          <code className="font-mono">npm run create-owner</code> in{" "}
          <code className="font-mono">api/</code>.
        </p>
      </div>

      <ThemeSettingsToggle />
    </div>
  );
}
