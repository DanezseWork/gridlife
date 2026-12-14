"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Download,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  Upload,
} from "lucide-react";
import { HoloCard } from "@/components/holo-card";
import { ScanlineSkeleton } from "@/components/scanline-skeleton";
import { EmptyState } from "@/components/ui/empty-state";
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
  type StudyDeckSummary,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface CardManagerViewProps {
  deck: StudyDeckSummary;
  onBack: () => void;
  onEditDeck: () => void;
  onStartReview: () => void;
  onCardsChanged: () => Promise<void>;
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "due", label: "Due" },
  { id: "new", label: "New" },
  { id: "suspended", label: "Suspended" },
] as const;

const STATE_LABELS: Record<number, string> = {
  0: "New",
  1: "Learning",
  2: "Review",
  3: "Relearning",
};

export function CardManagerView({
  deck,
  onBack,
  onEditDeck,
  onStartReview,
  onCardsChanged,
}: CardManagerViewProps) {
  const [cards, setCards] = useState<StudyCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");

  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<StudyCardItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadCards = useCallback(async () => {
    const list = await api.getStudyDeckCards(deck.id, { q: query, filter });
    setCards(list);
    setLoading(false);
  }, [deck.id, filter, query]);

  useEffect(() => {
    let active = true;
    api
      .getStudyDeckCards(deck.id, { q: query, filter })
      .then((list) => {
        if (active) setCards(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [deck.id, filter, query]);

  async function handleToggleSuspend(card: StudyCardItem) {
    await api.updateStudyCard(card.id, { suspended: !card.suspended });
    await Promise.all([loadCards(), onCardsChanged()]);
  }

  async function handleDeleteCard(cardId: string) {
    await api.deleteStudyCard(cardId);
    await Promise.all([loadCards(), onCardsChanged()]);
  }

  async function handleExport(format: "txt" | "csv") {
    const exported = await api.exportStudyCards(deck.id, format);
    const blob = new Blob([exported.content], {
      type: format === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exported.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Study
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onEditDeck}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Settings
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm"
          >
            <Upload className="h-3.5 w-3.5" />
            Import
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingCard(null);
              setCardModalOpen(true);
            }}
            className="btn-accent inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            Add card
          </button>
        </div>
      </div>

      <HoloCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-bold sm:text-xl">{deck.title}</h1>
            <p className="font-data mt-1 text-xs opacity-65">
              {deck.totalCards} cards · {deck.reviewsDue} due · {deck.newLeft} new
              left today (limit {deck.newPerDay}/day)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={deck.cardsToReview === 0}
              onClick={onStartReview}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium sm:text-sm",
                deck.cardsToReview > 0
                  ? "btn-accent"
                  : "btn-accent-outline opacity-55",
              )}
            >
              <Layers className="h-4 w-4" />
              {deck.cardsToReview > 0
                ? `Review ${deck.cardsToReview}`
                : "Caught up"}
            </button>

            <button
              type="button"
              onClick={() => void handleExport("txt")}
              className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Anki .txt
            </button>
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              className="btn-accent-outline inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              .csv
            </button>
          </div>
        </div>

        {banner && (
          <p
            className="mt-3 rounded-xl px-3 py-2 text-xs font-medium"
            style={{
              background: "var(--color-surface-subtle)",
              color: "var(--color-income)",
            }}
          >
            {banner}
          </p>
        )}
      </HoloCard>

      {/* Search and filter bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-45" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search front, back, or #tag..."
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "min-h-9 shrink-0 rounded-xl px-3 text-xs transition-colors",
                filter === f.id ? "chip-active" : "btn-accent-outline opacity-70",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          <ScanlineSkeleton className="h-28 rounded-2xl" />
          <ScanlineSkeleton className="h-28 rounded-2xl" />
        </div>
      ) : cards.length === 0 ? (
        <EmptyState
          title={
            query || filter !== "all"
              ? "No cards match this filter"
              : "No cards in this deck yet"
          }
          description={
            query || filter !== "all"
              ? "Try clearing your search or changing the status filter."
              : "Add a card or import an Anki .txt / CSV file."
          }
          actionLabel={!query && filter === "all" ? "Add card" : undefined}
          onAction={
            !query && filter === "all"
              ? () => {
                  setEditingCard(null);
                  setCardModalOpen(true);
                }
              : undefined
          }
        />
      ) : (
        <div className="space-y-2.5">
          {cards.map((card) => (
            <HoloCard
              key={card.id}
              className={cn("p-4", card.suspended && "opacity-60")}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="font-data flex flex-wrap items-center gap-2 text-[11px] opacity-60">
                    <span>{STATE_LABELS[card.state] ?? "Card"}</span>
                    <span>·</span>
                    <span>Due {card.due.slice(0, 10)}</span>
                    {card.reps > 0 && (
                      <>
                        <span>·</span>
                        <span>{card.reps} reps</span>
                      </>
                    )}
                    {card.suspended && (
                      <span
                        className="rounded px-1.5 py-0.5 font-semibold"
                        style={{ color: "var(--color-expense)" }}
                      >
                        Suspended
                      </span>
                    )}
                  </div>

                  <div>
                    <MarkdownContent content={card.front} />
                  </div>

                  <div
                    className="border-t pt-2 opacity-80"
                    style={{ borderColor: "var(--color-border)" }}
                  >
                    <MarkdownContent content={card.back} />
                  </div>

                  {card.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {card.tags.map((tag) => (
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

                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    type="button"
                    aria-label="Edit card"
                    onClick={() => {
                      setEditingCard(card);
                      setCardModalOpen(true);
                    }}
                    className="btn-accent-outline flex h-9 w-9 items-center justify-center rounded-xl"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={card.suspended ? "Unsuspend card" : "Suspend card"}
                    onClick={() => void handleToggleSuspend(card)}
                    className="btn-accent-outline flex h-9 w-9 items-center justify-center rounded-xl"
                  >
                    {card.suspended ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete card"
                    onClick={() => void handleDeleteCard(card.id)}
                    className="btn-accent-outline flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ color: "var(--color-expense)" }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </HoloCard>
          ))}
        </div>
      )}

      <CardEditorDialog
        open={cardModalOpen}
        onOpenChange={(o) => {
          setCardModalOpen(o);
          if (!o) setEditingCard(null);
        }}
        deckId={deck.id}
        card={editingCard}
        onSaved={async () => {
          await Promise.all([loadCards(), onCardsChanged()]);
        }}
      />

      <ImportCardsDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        deckId={deck.id}
        onImported={async (res) => {
          setBanner(
            `Imported ${res.added} card${res.added === 1 ? "" : "s"}${
              res.duplicatesSkipped > 0
                ? ` (${res.duplicatesSkipped} duplicate${
                    res.duplicatesSkipped === 1 ? "" : "s"
                  } skipped)`
                : ""
            }.`,
          );
          await Promise.all([loadCards(), onCardsChanged()]);
        }}
      />
    </div>
  );
}

function CardEditorInner({
  deckId,
  card,
  onSaved,
  onClose,
}: {
  deckId: string;
  card: StudyCardItem | null;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const [tags, setTags] = useState(card?.tags.join(" ") ?? "");
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!front.trim() || !back.trim()) {
      setError("Front and back are required");
      return;
    }
    setSaving(true);
    setError(null);
    const parsedTags = tags
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      if (card) {
        await api.updateStudyCard(card.id, {
          front: front.trim(),
          back: back.trim(),
          tags: parsedTags,
        });
      } else {
        await api.createStudyCard(deckId, {
          front: front.trim(),
          back: back.trim(),
          tags: parsedTags,
        });
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save card");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          className="btn-accent-outline rounded-lg px-2.5 py-1 text-xs"
        >
          {preview ? "Edit Markdown" : "Preview"}
        </button>
      </div>

      {preview ? (
        <div className="space-y-3">
          <div
            className="rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <p className="font-data mb-1 text-[11px] uppercase opacity-50">
              Front
            </p>
            <MarkdownContent content={front || "_Empty_"} />
          </div>
          <div
            className="rounded-xl p-3"
            style={{
              background: "var(--color-surface-subtle)",
              border: "1px solid var(--color-border)",
            }}
          >
            <p className="font-data mb-1 text-[11px] uppercase opacity-50">
              Back
            </p>
            <MarkdownContent content={back || "_Empty_"} />
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="card-front">Front (Markdown & ```code``` allowed)</Label>
            <textarea
              id="card-front"
              rows={3}
              value={front}
              onChange={(e) => setFront(e.target.value)}
              placeholder="Question or prompt..."
              className="font-data w-full rounded-xl border bg-transparent p-3 text-xs sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="card-back">Back (Markdown & ```code``` allowed)</Label>
            <textarea
              id="card-back"
              rows={5}
              value={back}
              onChange={(e) => setBack(e.target.value)}
              placeholder="Answer..."
              className="font-data w-full rounded-xl border bg-transparent p-3 text-xs sm:text-sm"
              style={{ borderColor: "var(--color-border)" }}
              required
            />
          </div>
        </>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="card-tags">Tags (space-separated)</Label>
        <Input
          id="card-tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="e.g. sql joins indexing"
          className="font-data"
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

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
          {saving ? "Saving..." : card ? "Save card" : "Add card"}
        </button>
      </div>
    </form>
  );
}

function CardEditorDialog({
  open,
  onOpenChange,
  deckId,
  card,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deckId: string;
  card: StudyCardItem | null;
  onSaved: () => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{card ? "Edit card" : "Add card"}</DialogTitle>
        </DialogHeader>
        {open && (
          <CardEditorInner
            key={card?.id ?? "new-card"}
            deckId={deckId}
            card={card}
            onSaved={onSaved}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImportCardsInner({
  deckId,
  onImported,
  onClose,
}: {
  deckId: string;
  onImported: (res: { added: number; duplicatesSkipped: number }) => Promise<void>;
  onClose: () => void;
}) {
  const [content, setContent] = useState("");
  const [format, setFormat] = useState<"txt" | "csv" | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setContent(text);
    if (file.name.toLowerCase().endsWith(".csv")) {
      setFormat("csv");
    } else if (
      file.name.toLowerCase().endsWith(".txt") ||
      file.name.toLowerCase().endsWith(".tsv")
    ) {
      setFormat("txt");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) {
      setError("Choose a file or paste card text to import");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.importStudyCards(deckId, {
        content,
        format: format || undefined,
      });
      await onImported(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import cards");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <p className="text-xs opacity-65">
        Supports Anki &ldquo;Notes in Plain Text&rdquo; exports (tab-separated{" "}
        <span className="font-data">front ⇥ back ⇥ tags</span>, including{" "}
        <span className="font-data">#separator:tab</span> headers) and CSV.
        Duplicates with the same front are skipped automatically.
      </p>

      <div className="space-y-1.5">
        <Label htmlFor="import-file">Load .txt / .tsv / .csv file</Label>
        <input
          id="import-file"
          type="file"
          accept=".txt,.tsv,.csv,text/plain,text/csv"
          onChange={(e) => void handleFileChange(e)}
          className="block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-accent-surface)] file:px-3 file:py-2 file:text-xs file:font-medium"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="import-content">Or paste directly</Label>
        <textarea
          id="import-content"
          rows={6}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={"What is FSRS?\tFree Spaced Repetition Scheduler\tsrs anki"}
          className="font-data w-full rounded-xl border bg-transparent p-3 text-xs"
          style={{ borderColor: "var(--color-border)" }}
        />
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="btn-accent-outline min-h-10 rounded-xl px-4 text-sm"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="btn-accent min-h-10 rounded-xl px-4 text-sm font-medium"
        >
          {submitting ? "Importing..." : "Import cards"}
        </button>
      </div>
    </form>
  );
}

function ImportCardsDialog({
  open,
  onOpenChange,
  deckId,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deckId: string;
  onImported: (res: { added: number; duplicatesSkipped: number }) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import flashcards</DialogTitle>
        </DialogHeader>
        {open && (
          <ImportCardsInner
            deckId={deckId}
            onImported={onImported}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
