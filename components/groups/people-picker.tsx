"use client";

import { Check, Search } from "lucide-react";
import { Checkbox } from "radix-ui";
import { useId, useMemo, useState } from "react";
import type { FriendPick } from "@/components/shell/friends-context";
import { Avatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/utils/cn";
import { displayName } from "@/lib/utils/person";

/** Lower-case, without accents: "Zoë" matches "zoe". */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The search box appears once the list is longer than this. */
const SEARCH_FROM = 6;

/**
 * Tick people from your friends list (by name or email). Used by Add member and New group, so
 * adding someone you already know never means typing their email again.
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
  const searchId = useId();
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => [...people].sort((a, b) => a.name.localeCompare(b.name)), [people]);
  const q = fold(query.trim());
  const shown = q ? sorted.filter((p) => fold(p.name).includes(q) || fold(p.email).includes(q)) : sorted;
  const picked = new Set(selected);

  const toggle = (id: string, on: boolean) => onChange(on ? [...selected, id] : selected.filter((x) => x !== id));

  return (
    <div>
      {people.length >= SEARCH_FROM ? (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-muted" aria-hidden />
          <label htmlFor={searchId} className="sr-only">
            Search your friends
          </label>
          <Input
            id={searchId}
            type="search"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Search by name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="pl-10"
          />
        </div>
      ) : null}
      <ul aria-label={label}>
        {shown.map((p) => {
          const on = picked.has(p.id);
          const name = displayName(p);
          return (
            <li key={p.id}>
              <label className="grid min-h-[56px] cursor-pointer grid-cols-[44px_36px_minmax(0,1fr)] items-center gap-2 border-b border-rule py-1.5">
                <Checkbox.Root
                  checked={on}
                  onCheckedChange={(v) => toggle(p.id, v === true)}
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
      {shown.length === 0 ? (
        <p className="py-3 text-body-sm text-ink-muted" role="status">
          None of your friends match &ldquo;{query.trim()}&rdquo;. Add them by email instead.
        </p>
      ) : null}
    </div>
  );
}
