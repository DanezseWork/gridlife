"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CheckSquare,
  GraduationCap,
  ListChecks,
  Settings,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/tasks", label: "Today", icon: CheckSquare },
  { href: "/habits", label: "Habits", icon: ListChecks },
  { href: "/study", label: "Study", icon: GraduationCap },
  { href: "/finance", label: "Finance", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t backdrop-blur-md md:hidden"
      style={{
        borderColor: "var(--color-border)",
        background: "color-mix(in srgb, var(--color-surface) 88%, transparent)",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <div className="mx-auto flex max-w-lg items-center justify-around gap-1 px-1.5 py-2 sm:max-w-2xl sm:px-2">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1 text-[11px] transition-colors sm:px-3 sm:text-sm",
                active
                  ? "bg-[var(--color-accent-surface)] font-medium opacity-100"
                  : "opacity-55 hover:opacity-100",
              )}
              style={{ color: "var(--color-inverse)" }}
            >
              <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
              <span className="truncate">{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
