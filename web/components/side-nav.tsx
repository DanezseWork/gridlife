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
import { GridlifeLogo } from "@/components/gridlife-logo";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/tasks", label: "Today", icon: CheckSquare },
  { href: "/habits", label: "Habits", icon: ListChecks },
  { href: "/study", label: "Study", icon: GraduationCap },
  { href: "/finance", label: "Finance", icon: Wallet },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export function SideNav() {
  const pathname = usePathname();

  return (
    <aside
      className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r px-4 py-6 md:flex lg:w-64"
      style={{
        borderColor: "var(--color-border)",
        background: "var(--color-surface)",
      }}
    >
      <div className="mb-8 px-2">
        <GridlifeLogo className="text-xl lg:text-2xl" />
      </div>

      <nav className="flex flex-1 flex-col gap-1">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-[var(--color-accent-surface)] font-medium opacity-100"
                  : "opacity-60 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
              )}
              style={{ color: "var(--color-inverse)" }}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
