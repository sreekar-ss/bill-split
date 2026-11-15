"use client";

import { Check, Search, X } from "lucide-react";
import { Checkbox } from "radix-ui";
import { useId, useMemo, useRef, useState } from "react";
import type { FriendPick } from "@/components/shell/friends-context";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { displayName } from "@/lib/utils/person";

/** Lower-case, without accents: "Zoë" matches "zoe". */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Before searching, this many recent people are listed; the rest are one tap away. */
const RECENT_COUNT = 8;

/**
 * Pick people from your friends list: a search field holding the people picked so far (as
 * removable chips) over the list. With nothing typed, the people you split with most recently
 * come first, so the usual crowd needs no typing; typing filters by name or email.
 * Keyboard: Enter picks the top match (never submits), Backspace in the empty field removes the last chip.
 * Used by Add member, New group and group settings.
 */
export function PeoplePicker({
  people,
  selected,
  onChange,
  label,
}: {
  people: FriendPick[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Accessible name of the list, e.g. "Your friends". */
  label: string;
}) {
  const inputId = useId();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  // Most recent first, then by name.
  const ordered = useMemo(
    () => [...people].sort((a, b) => (b.lastSharedAt ?? "").localeCompare(a.lastSharedAt ?? "") || a.name.localeCompare(b.name)),
    [people],
  );
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const picked = new Set(selected);
  const chips = selected.map((id) => byId.get(id)).filter((p): p is FriendPick => Boolean(p));

  const q = fold(query.trim());
  const matches = q ? ordered.filter((p) => fold(p.name).includes(q) || fold(p.email).includes(q)) : ordered;
  const limited = !q && !showAll && matches.length > RECENT_COUNT;
  const shown = limited ? matches.slice(0, RECENT_COUNT) : matches;

  function set(id: string, on: boolean) {
    onChange(on ? (picked.has(id) ? selected : [...selected, id]) : selected.filter((x) => x !== id));
    // A pick made while searching is done with that search: clear it for the next name.
    if (on && q) {
      setQuery("");
      inputRef.current?.focus();
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      // Never submits the form from here: Enter picks the top match that isn't picked yet.
      e.preventDefault();
      const first = q ? matches.find((p) => !picked.has(p.id)) : undefined;
      if (first) set(first.id, true);
    } else if (e.key === "Backspace" && query === "" && selected.length > 0) {
      onChange(selected.slice(0, -1));
    }
  }

  return (
    <div>
      <div
        className={cn(
          "flex min-h-12 flex-wrap items-center gap-1.5 rounded-[10px] border border-field bg-surface px-2.5 py-1.5",
          "focus-within:border-focus focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-focus",
        )}
        onClick={(e) => {
          if (e.target === e.currentTarget) inputRef.current?.focus();
        }}
      >
        <Search className="ml-1 size-[18px] shrink-0 text-ink-muted" aria-hidden />
        {chips.map((p) => (
          <span key={p.id} className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-ink/[0.07] pl-1 pr-0.5 text-body-sm font-medium">
            <Avatar id={p.id} name={p.name} size={24} />
            <span className="truncate pl-0.5">{displayName(p)}</span>
            <button
              type="button"
              aria-label={`Remove ${displayName(p)}`}
              onClick={() => onChange(selected.filter((x) => x !== p.id))}
              className="grid size-7 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
            >
              <X className="size-4" aria-hidden />
            </button>
          </span>
        ))}
        <label htmlFor={inputId} className="sr-only">
          Search your friends
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          enterKeyHint="done"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-controls={listId}
          placeholder={chips.length ? "Add more" : "Search by name or email"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-9 min-w-[10ch] flex-1 bg-transparent px-1 text-[1rem] text-ink outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden"
        />
      </div>

      {!q && matches.length > 0 ? <p className="mt-3 text-meta font-semibold text-ink-muted">Recent first</p> : null}
      <ul id={listId} aria-label={label} className={q ? "mt-2" : undefined}>
        {shown.map((p) => {
          const on = picked.has(p.id);
          const name = displayName(p);
          return (
            <li key={p.id}>
              <label className="grid min-h-[56px] cursor-pointer grid-cols-[44px_36px_minmax(0,1fr)] items-center gap-2 border-b border-rule py-1.5">
                <Checkbox.Root
                  checked={on}
                  onCheckedChange={(v) => set(p.id, v === true)}
                  aria-label={`Add ${name}`}
                  className="group grid size-11 place-items-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus"
                >
                  <span
                    className={cn(
                      "grid size-[22px] place-items-center rounded-[6px] border-[1.5px] border-field",
                      "group-data-[state=checked]:border-ink group-data-[state=checked]:bg-ink group-data-[state=checked]:text-surface",
                    )}
                  >
                    <Checkbox.Indicator>
                      <Check className="size-[15px]" strokeWidth={3} aria-hidden />
                    </Checkbox.Indicator>
                  </span>
                </Checkbox.Root>
                <Avatar id={p.id} name={p.name} size={36} />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="block truncate text-meta text-ink-muted">{p.email}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {limited ? (
        <Button variant="ghost" className="-ml-2 mt-1 px-2" onClick={() => setShowAll(true)}>
          Show all {matches.length} friends
        </Button>
      ) : null}
      {q && matches.length === 0 ? (
        <p className="py-3 text-body-sm text-ink-muted" role="status">
          None of your friends match &ldquo;{query.trim()}&rdquo;. Add them by email instead.
        </p>
      ) : null}
    </div>
  );
}
