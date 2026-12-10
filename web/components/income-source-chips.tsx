"use client";

import { useMemo, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError, type Category } from "@/lib/api";
import { nextHabitColor } from "@/lib/habit-colors";
import { cn } from "@/lib/utils";

interface IncomeSourceChipsProps {
  categories: Category[];
  value: string;
  onChange: (slug: string) => void;
  onCategoryCreated: (created: Category) => void;
  /** Optional archived slug to keep selectable when editing historical transactions. */
  archivedSlug?: string | null;
}

export function IncomeSourceChips({
  categories,
  value,
  onChange,
  onCategoryCreated,
  archivedSlug,
}: IncomeSourceChipsProps) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sources = useMemo(() => {
    const active = categories
      .filter((c) => !c.archivedAt && (c.kind === "income" || c.kind === "both"))
      .sort((left, right) => {
        if (left.kind !== right.kind) {
          return left.kind === "income" ? -1 : 1;
        }
        return left.sortOrder - right.sortOrder;
      });

    if (active.length === 0) {
      return [{ slug: "income", name: "Income", archived: false }];
    }

    const list = active.map((c) => ({
      slug: c.slug,
      name: c.name,
      archived: false,
    }));

    if (archivedSlug && !list.some((item) => item.slug === archivedSlug)) {
      list.push({
        slug: archivedSlug,
        name: `${archivedSlug.replace(/_/g, " ")} (archived)`,
        archived: true,
      });
    }

    return list;
  }, [categories, archivedSlug]);

  async function handleCreateSource() {
    const trimmed = newName.trim();
    if (!trimmed || saving) return;

    setSaving(true);
    setError(null);
    try {
      const created = await api.createCategory({
        name: trimmed,
        kind: "income",
        countsTowardBudget: false,
        color: nextHabitColor(categories.length),
        icon: "wallet",
      });
      onCategoryCreated(created);
      onChange(created.slug);
      setNewName("");
      setAdding(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create source",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label>Source</Label>
      <div className="flex flex-wrap gap-1.5">
        {sources.map((source) => (
          <button
            key={source.slug}
            type="button"
            onClick={() => onChange(source.slug)}
            className={cn(
              "min-h-9 rounded-lg border px-3 py-1.5 text-xs transition-colors sm:text-sm",
              value === source.slug
                ? "chip-active"
                : "border-[var(--color-border)] opacity-75 hover:bg-[var(--color-surface-subtle)] hover:opacity-100",
            )}
          >
            {source.name}
          </button>
        ))}

        {!adding && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAdding(true);
            }}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-dashed border-[var(--color-border)] px-2.5 py-1.5 text-xs opacity-70 transition-colors hover:bg-[var(--color-surface-subtle)] hover:opacity-100 sm:text-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            New source
          </button>
        )}
      </div>

      {adding && (
        <div className="flex items-center gap-1.5 pt-1">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="e.g. Side gig, Salary"
            className="min-h-9 flex-1 text-xs sm:text-sm"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleCreateSource();
              } else if (e.key === "Escape") {
                setAdding(false);
                setNewName("");
              }
            }}
          />
          <Button
            type="button"
            variant="accent"
            disabled={!newName.trim() || saving}
            onClick={() => void handleCreateSource()}
            className="h-9 px-3 text-xs"
          >
            <Check className="mr-1 h-3.5 w-3.5" />
            Add
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => {
              setAdding(false);
              setNewName("");
              setError(null);
            }}
            className="h-9 px-2.5 text-xs"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {error && (
        <p className="text-xs" style={{ color: "var(--color-expense)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
