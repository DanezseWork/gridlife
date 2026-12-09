"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { LogOut } from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { PageContainer } from "@/components/page-container";
import { ThemePicker } from "@/components/theme-picker";
import { Button } from "@/components/ui/button";
import { api, clearResponseCache } from "@/lib/api";
import { clearToken } from "@/lib/auth";
import {
  settingsColorsForMode,
  useThemeStore,
  type ThemeMode,
} from "@/store/theme";

export default function SettingsPage() {
  const router = useRouter();
  const applyFromBaseColor = useThemeStore((state) => state.applyFromBaseColor);
  const [saving, setSaving] = useState(false);

  async function handleThemeChange(mode: ThemeMode) {
    setSaving(true);
    try {
      await api.updateSettings(settingsColorsForMode(mode));
    } finally {
      setSaving(false);
    }
  }

  function handleLogout() {
    clearToken();
    clearResponseCache();
    router.replace("/login");
  }

  useEffect(() => {
    api
      .getMe()
      .then((me) => {
        if (me.settings) {
          applyFromBaseColor(me.settings.baseColor);
        }
      })
      .catch(() => undefined);
  }, [applyFromBaseColor]);

  return (
    <PageContainer>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <header className="mb-6 flex items-center justify-center sm:mb-8">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Settings
          </h1>
        </header>

        <div className="space-y-4 lg:max-w-2xl">
          <ThemePicker onChange={handleThemeChange} />

          <HoloCard>
            <Button
              type="button"
              onClick={handleLogout}
              variant="outline"
              className="w-full min-h-11 gap-2 sm:min-h-12"
            >
              <LogOut className="h-4 w-4" />
              Log out
            </Button>
          </HoloCard>

          {saving && (
            <p className="text-center text-xs opacity-50 sm:text-sm">Saving…</p>
          )}
        </div>
      </motion.div>
    </PageContainer>
  );
}
