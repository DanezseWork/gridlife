"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { GridlifeLogo } from "@/components/gridlife-logo";
import { HoloCard } from "@/components/holo-card";
import { ThemeSettingsToggle } from "@/components/theme-settings-toggle";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { setToken } from "@/lib/auth";
import { settingsColorsForMode, useThemeStore } from "@/store/theme";

export default function LoginPage() {
  const router = useRouter();
  const { mode, applyFromBaseColor } = useThemeStore();
  const [previewChanged, setPreviewChanged] = useState(false);
  const [email, setEmail] = useState("demo@gridlife.app");
  const [password, setPassword] = useState("password123");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { token } = await api.login(email, password);
      setToken(token);

      if (previewChanged) {
        await api.updateSettings(settingsColorsForMode(mode));
      } else {
        const me = await api.getMe().catch(() => null);
        if (me?.settings) {
          applyFromBaseColor(me.settings.baseColor);
        }
      }

      router.replace("/tasks");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="relative flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-8"
      style={{
        background: "var(--color-base)",
        paddingBottom: "calc(2rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="relative z-10 grid w-full max-w-sm gap-6 sm:max-w-md lg:max-w-4xl lg:grid-cols-2 lg:items-center lg:gap-12 xl:max-w-5xl">
        <div className="space-y-4 text-center lg:text-left">
          <GridlifeLogo className="text-3xl sm:text-4xl lg:text-5xl" />
          <p className="text-sm opacity-60 sm:text-base">
            Habits, tasks, and personal finance — one dashboard.
          </p>
          <p className="hidden text-sm leading-relaxed opacity-50 lg:block">
            Build streaks, plan your day with tasks and subtasks, and track
            wallets, transactions, and upcoming bills — all in one clean,
            minimal dashboard.
          </p>
        </div>

        <div className="space-y-6">
          <HoloCard className="p-5 sm:p-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="min-h-11 sm:min-h-12"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="min-h-11 pr-10 sm:min-h-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 opacity-50 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]/40"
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
                disabled={loading}
                className="btn-accent w-full min-h-11 rounded-lg text-sm font-medium transition-opacity sm:min-h-12"
              >
                {loading ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </HoloCard>

          <p className="text-center text-xs opacity-50 sm:text-sm">
            Demo: demo@gridlife.app / password123
          </p>
        </div>
      </div>

      <ThemeSettingsToggle onChange={() => setPreviewChanged(true)} />
    </div>
  );
}
