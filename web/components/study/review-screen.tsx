"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  EyeOff,
  Pencil,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { MarkdownContent } from "@/components/study/markdown-content";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  api,
  type StudyCardItem,
  type StudyProgression,
} from "@/lib/api";

interface ReviewScreenProps {
  title: string;
  deckId?: string;
  planId?: string;
  initialLevel: number;
  onExit: (latestProgression?: StudyProgression) => void;
}

export function ReviewScreen({
  title,
  deckId,
  planId,
  initialLevel,
  onExit,
}: ReviewScreenProps) {
  const [queue, setQueue] = useState<StudyCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [progression, setProgression] = useState<StudyProgression | null>(null);
  const [initialXp, setInitialXp] = useState<number | null>(null);
  const [ankiHabitDone, setAnkiHabitDone] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<StudyCardItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getStudyReviewQueue({ deckId, planId })
      .then((res) => {
        if (cancelled) return;
        setQueue(res.cards);
        setProgression(res.progression);
        setInitialXp(res.progression.totalXp);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deckId, planId]);

  const currentCard = queue[0] ?? null;

  const handleRate = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!currentCard || submitting) return;
      setSubmitting(true);
      try {
        const res = await api.reviewStudyCard(currentCard.id, rating);
        setProgression(res.progression);
        setSessionReviewed((c) => c + 1);
        const completedHabit =
          res.completionHabitCompleted ?? res.ankiHabitCompleted;
        if (completedHabit) {
          setAnkiHabitDone(completedHabit);
        }
        setFlipped(false);
        setQueue((prev) => {
          const rest = prev.slice(1);
          return res.requeueCard ? [...rest, res.requeueCard] : rest;
        });
      } finally {
        setSubmitting(false);
      }
    },
    [currentCard, submitting],
  );

  async function handleSuspendCurrent() {
    if (!currentCard || submitting) return;
    setSubmitting(true);
    try {
      await api.updateStudyCard(currentCard.id, { suspended: true });
      setFlipped(false);
      setQueue((prev) => prev.slice(1));
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (editingCard || loading || !currentCard || submitting) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        if (!flipped) {
          setFlipped(true);
        }
        return;
      }

      if (flipped) {
        if (e.key === "1") {
          e.preventDefault();
          void handleRate(1);
        } else if (e.key === "2") {
          e.preventDefault();
          void handleRate(2);
        } else if (e.key === "3") {
          e.preventDefault();
          void handleRate(3);
        } else if (e.key === "4") {
          e.preventDefault();
          void handleRate(4);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentCard, editingCard, flipped, handleRate, loading, submitting]);

  if (loading) {
    return (
      <div className="space-y-4">
        <ScanlineSkeleton className="h-12 rounded-2xl" />
        <ScanlineSkeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  const remainingReviews = queue.filter((c) => c.state !== 0).length;
  const remainingNew = queue.filter((c) => c.state === 0).length;
  const leveledUp =
    progression !== null && progression.level > initialLevel;
  const xpEarned =
    progression !== null && initialXp !== null
      ? Math.max(0, progression.totalXp - initialXp)
      : 0;

  if (!currentCard) {
    return (
      <div className="mx-auto max-w-lg space-y-5 py-4">
        <HoloCard className="p-6 text-center sm:p-8">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-accent-surface)]">
            <CheckCircle2 className="h-6 w-6" />
          </div>

          <h2 className="text-xl font-bold">Session complete</h2>
          <p className="mt-1 text-sm opacity-60">{title}</p>

          {leveledUp && progression && (
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold"
              style={{
                borderColor: "var(--color-income)",
                color: "var(--color-income)",
              }}
            >
              <Sparkles className="h-4 w-4" />
              Level {progression.level} reached
            </motion.div>
          )}

          <div className="mt-6 grid grid-cols-3 gap-2.5">
            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <p className="font-data text-lg font-bold">{sessionReviewed}</p>
              <p className="text-[11px] opacity-55">Reviewed</p>
            </div>
            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <p className="font-data text-lg font-bold">
                {progression?.todayRetention !== null &&
                progression?.todayRetention !== undefined
                  ? `${progression.todayRetention}%`
                  : "—"}
              </p>
              <p className="text-[11px] opacity-55">Retention today</p>
            </div>
            <div
              className="rounded-xl p-3"
              style={{
                background: "var(--color-surface-subtle)",
                border: "1px solid var(--color-border)",
              }}
            >
              <p className="font-data text-lg font-bold">+{xpEarned}</p>
              <p className="text-[11px] opacity-55">XP earned</p>
            </div>
          </div>

          {ankiHabitDone && (
            <p
              className="mt-4 text-xs font-medium"
              style={{ color: "var(--color-income)" }}
            >
              ✓ &ldquo;{ankiHabitDone}&rdquo; habit marked done for today
            </p>
          )}

          <button
            type="button"
            onClick={() => onExit(progression ?? undefined)}
            className="btn-accent mt-6 min-h-11 w-full rounded-xl px-5 text-sm font-medium"
          >
            Back to Study
          </button>
        </HoloCard>
      </div>
    );
  }

  const intervals = currentCard.intervals ?? {
    again: "<1m",
    hard: "6m",
    good: "10m",
    easy: "4d",
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onExit(progression ?? undefined)}
          className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Exit
        </button>

        <div className="font-data flex items-center gap-2 text-xs">
          <span className="rounded-lg bg-[var(--color-surface-subtle)] px-2.5 py-1">
            {remainingReviews} due
          </span>
          <span className="rounded-lg bg-[var(--color-surface-subtle)] px-2.5 py-1">
            {remainingNew} new
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Edit card"
            onClick={() => setEditingCard(currentCard)}
            className="btn-accent-outline flex h-10 w-10 items-center justify-center rounded-xl"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Suspend card"
            onClick={handleSuspendCurrent}
            className="btn-accent-outline flex h-10 w-10 items-center justify-center rounded-xl"
          >
            <EyeOff className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Flashcard Surface */}
      <HoloCard
        onClick={() => {
          if (!flipped) setFlipped(true);
        }}
        className="flex min-h-[320px] cursor-pointer flex-col justify-between p-5 sm:min-h-[380px] sm:p-7"
      >
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-data text-[11px] uppercase tracking-wider opacity-45">
              {currentCard.deckTitle ?? title} ·{" "}
              {currentCard.state === 0 ? "New" : "Review"}
            </span>
            {currentCard.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {currentCard.tags.map((tag) => (
                  <span
                    key={tag}
                    className="font-data rounded-md bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[11px] opacity-70"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="py-2">
            <MarkdownContent content={currentCard.front} />
          </div>

          {flipped && (
            <div
              className="mt-5 border-t pt-5"
              style={{ borderColor: "var(--color-border)" }}
            >
              <span className="font-data mb-2 block text-[11px] uppercase tracking-wider opacity-45">
                Answer
              </span>
              <MarkdownContent content={currentCard.back} />
            </div>
          )}
        </div>

        {!flipped && (
          <div className="mt-6 flex items-center justify-center gap-2 pt-3 text-xs opacity-50">
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Say answer out loud · Tap card or press Space to flip</span>
          </div>
        )}
      </HoloCard>

      {/* Rating Buttons */}
      {!flipped ? (
        <button
          type="button"
          onClick={() => setFlipped(true)}
          className="btn-accent min-h-12 w-full rounded-2xl text-sm font-semibold"
        >
          Show answer
        </button>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              {
                rating: 1,
                label: "Again",
                ivl: intervals.again,
                color: "var(--color-expense)",
              },
              {
                rating: 2,
                label: "Hard",
                ivl: intervals.hard,
                color: "#f59e0b",
              },
              {
                rating: 3,
                label: "Good",
                ivl: intervals.good,
                color: "var(--color-income)",
              },
              {
                rating: 4,
                label: "Easy",
                ivl: intervals.easy,
                color: "#38bdf8",
              },
            ] as const
          ).map((btn) => (
            <button
              key={btn.rating}
              type="button"
              disabled={submitting}
              onClick={() => void handleRate(btn.rating)}
              className="app-card flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 py-2.5 transition-transform active:scale-95"
              style={{
                borderColor: `color-mix(in srgb, ${btn.color} 42%, var(--color-border))`,
              }}
            >
              <span className="font-data text-[11px] opacity-65">{btn.ivl}</span>
              <span className="text-xs font-semibold sm:text-sm" style={{ color: btn.color }}>
                {btn.label}
              </span>
              <span className="font-data hidden text-[10px] opacity-40 sm:inline">
                [{btn.rating}]
              </span>
            </button>
          ))}
        </div>
      )}

      <QuickEditCardDialog
        card={editingCard}
        onClose={() => setEditingCard(null)}
        onSaved={(updated) => {
          setQueue((prev) =>
            prev.map((c) =>
              c.id === updated.id
                ? { ...c, front: updated.front, back: updated.back, tags: updated.tags }
                : c,
            ),
          );
          setEditingCard(null);
        }}
      />
    </div>
  );
}

function QuickEditCardInner({
  card,
  onSaved,
  onClose,
}: {
  card: StudyCardItem;
  onSaved: (updated: StudyCardItem) => void;
  onClose: () => void;
}) {
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [tags, setTags] = useState(card.tags.join(" "));
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    setSaving(true);
    try {
      const updated = await api.updateStudyCard(card.id, {
        front: front.trim(),
        back: back.trim(),
        tags: tags
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onSaved(updated);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="qe-front">Front (Markdown)</Label>
        <textarea
          id="qe-front"
          rows={3}
          value={front}
          onChange={(e) => setFront(e.target.value)}
          className="font-data w-full rounded-xl border bg-transparent p-3 text-xs sm:text-sm"
          style={{ borderColor: "var(--color-border)" }}
          required
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="qe-back">Back (Markdown)</Label>
        <textarea
          id="qe-back"
          rows={4}
          value={back}
          onChange={(e) => setBack(e.target.value)}
          className="font-data w-full rounded-xl border bg-transparent p-3 text-xs sm:text-sm"
          style={{ borderColor: "var(--color-border)" }}
          required
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="qe-tags">Tags (space-separated)</Label>
        <Input
          id="qe-tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          className="font-data"
        />
      </div>
      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </form>
  );
}

function QuickEditCardDialog({
  card,
  onClose,
  onSaved,
}: {
  card: StudyCardItem | null;
  onClose: () => void;
  onSaved: (updated: StudyCardItem) => void;
}) {
  return (
    <Dialog open={card !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit card</DialogTitle>
        </DialogHeader>
        {card && (
          <QuickEditCardInner
            key={card.id}
            card={card}
            onSaved={onSaved}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
