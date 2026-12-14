"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { useToastStore } from "@/store/toast";

/**
 * Global toast viewport rendered above mobile bottom nav and at bottom-right
 * on desktop. Supports optional Undo action for reversible mutations.
 */
export function ToastViewport() {
  const active = useToastStore((s) => s.active);
  const undo = useToastStore((s) => s.undo);
  const dismiss = useToastStore((s) => s.dismiss);
  const flushPending = useToastStore((s) => s.flushPending);

  useEffect(() => {
    const handlePageHide = () => flushPending();
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [flushPending]);

  if (!active) return null;

  const accentColor =
    active.tone === "error"
      ? "var(--color-expense)"
      : active.tone === "success"
        ? "var(--color-income)"
        : "var(--color-border)";

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-50 mx-auto max-w-md md:right-6 md:bottom-6 md:left-auto md:w-96"
    >
      <div
        className="pointer-events-auto flex min-h-12 items-center gap-2 rounded-2xl border px-3.5 py-2 shadow-xl"
        style={{
          background: "var(--color-popover)",
          borderColor: accentColor,
          color: "var(--color-inverse)",
        }}
      >
        <p className="min-w-0 flex-1 text-xs font-medium leading-snug sm:text-sm">
          {active.message}
        </p>

        {active.hasUndo && (
          <button
            type="button"
            onClick={undo}
            className="btn-accent min-h-11 shrink-0 rounded-xl px-3.5 text-xs font-semibold transition-transform active:scale-95"
          >
            {active.undoLabel}
          </button>
        )}

        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss notification"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl opacity-65 transition-opacity hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
