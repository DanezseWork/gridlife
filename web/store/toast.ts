"use client";

import { create } from "zustand";

export type ToastTone = "default" | "success" | "error";

export interface ToastInput {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  undoLabel?: string;
  onUndo?: () => void | Promise<void>;
  onCommit?: () => void | Promise<void>;
}

export interface ActiveToast {
  id: number;
  message: string;
  tone: ToastTone;
  hasUndo: boolean;
  undoLabel: string;
}

interface ToastInternal {
  id: number;
  timerId: number | null;
  settled: boolean;
  onUndo?: () => void | Promise<void>;
  onCommit?: () => void | Promise<void>;
}

interface ToastState {
  active: ActiveToast | null;
  show: (input: ToastInput) => void;
  undo: () => void;
  dismiss: () => void;
  flushPending: () => void;
}

let nextId = 1;
let currentInternal: ToastInternal | null = null;

function clearCurrentTimer() {
  if (currentInternal?.timerId != null) {
    window.clearTimeout(currentInternal.timerId);
    currentInternal.timerId = null;
  }
}

function runCommitOnce(entry: ToastInternal | null) {
  if (!entry || entry.settled) return;
  entry.settled = true;
  clearCurrentTimer();
  if (entry.onCommit) {
    void Promise.resolve(entry.onCommit()).catch(() => undefined);
  }
}

export const useToastStore = create<ToastState>((set) => ({
  active: null,

  show: (input) => {
    const previous = currentInternal;
    currentInternal = null;
    if (previous) {
      runCommitOnce(previous);
    }

    const id = nextId++;
    const hasUndo = Boolean(input.onUndo);
    const durationMs = input.durationMs ?? (hasUndo ? 5000 : 2800);

    const entry: ToastInternal = {
      id,
      timerId: null,
      settled: false,
      onUndo: input.onUndo,
      onCommit: input.onCommit,
    };

    if (typeof window !== "undefined") {
      entry.timerId = window.setTimeout(() => {
        if (currentInternal?.id !== id) return;
        const target = currentInternal;
        currentInternal = null;
        set({ active: null });
        runCommitOnce(target);
      }, durationMs);
    }

    currentInternal = entry;
    set({
      active: {
        id,
        message: input.message,
        tone: input.tone ?? "default",
        hasUndo,
        undoLabel: input.undoLabel ?? "Undo",
      },
    });
  },

  undo: () => {
    const target = currentInternal;
    if (!target || target.settled) {
      set({ active: null });
      return;
    }
    target.settled = true;
    clearCurrentTimer();
    currentInternal = null;
    set({ active: null });
    if (target.onUndo) {
      void Promise.resolve(target.onUndo()).catch(() => undefined);
    }
  },

  dismiss: () => {
    const target = currentInternal;
    currentInternal = null;
    set({ active: null });
    if (target) {
      runCommitOnce(target);
    }
  },

  flushPending: () => {
    const target = currentInternal;
    currentInternal = null;
    set({ active: null });
    if (target) {
      runCommitOnce(target);
    }
  },
}));

export function showToast(input: ToastInput): void {
  useToastStore.getState().show(input);
}
