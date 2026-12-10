"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, apiPaths, peekCached, type User } from "@/lib/api";
import { isAuthenticated } from "@/lib/auth";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(() => {
    const cachedMe = peekCached<User>(apiPaths.me);
    if (cachedMe && cachedMe.settings && cachedMe.settings.onboardedAt === null) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    let active = true;

    if (!isAuthenticated()) {
      api
        .getSetupStatus()
        .then((status) => {
          if (!active) return;
          setAllowed(false);
          router.replace(status.needsSetup ? "/setup" : "/login");
        })
        .catch(() => {
          if (!active) return;
          setAllowed(false);
          router.replace("/login");
        });
      return () => {
        active = false;
      };
    }

    const cachedMe = peekCached<User>(apiPaths.me);
    if (cachedMe?.settings && cachedMe.settings.onboardedAt === null) {
      router.replace("/onboarding");
      return () => {
        active = false;
      };
    }

    api
      .getMe()
      .then((me) => {
        if (!active) return;
        if (me.settings && me.settings.onboardedAt === null) {
          setAllowed(false);
          router.replace("/onboarding");
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [router]);

  if (!allowed) {
    return null;
  }

  return <>{children}</>;
}
