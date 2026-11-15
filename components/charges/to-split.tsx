"use client";

import { CreditCard, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { dismissChargeAction } from "@/app/actions/charges";
import { useAddExpense, type ChargePreset } from "@/components/shell/add-expense-context";
import { Button } from "@/components/ui/button";
import { runAction } from "@/lib/client/run-action";
import { todayInput } from "@/lib/domain/dates";
import type { PendingCharge } from "@/lib/server/charges";

/** What the add-expense form starts with for this purchase. */
function presetFor(c: PendingCharge): ChargePreset {
  const note = c.otherCurrency
    ? `This was paid in ${c.otherCurrency} (${c.amountLabel}), and ${c.group.name} uses ${c.group.currency}. Enter the amount in ${c.group.currency}.`
    : c.amountCents == null
      ? `We couldn't read the amount your phone sent (“${c.amountLabel}”). Enter it here.`
      : undefined;
  return { id: c.id, amountCents: c.amountCents, description: c.merchant, date: todayInput(new Date(c.createdAt)), note };
}

function when(date: Date) {
  const d = new Date(date);
  const sameDay = todayInput(d) === todayInput();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return sameDay ? `Today, ${time}` : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/**
 * Home's "To split": Apple Pay purchases made on a trip, waiting to be split or dismissed. Opening
 * Home from the purchase's push notification (?charge=<id>) opens the form for it straight away.
 */
export function ToSplit({ charges, openId }: { charges: PendingCharge[]; openId?: string }) {
  const { openAddExpense } = useAddExpense();
  const router = useRouter();
  const opened = useRef(false);

  const split = (c: PendingCharge) => openAddExpense({ groupId: c.group.id, charge: presetFor(c) });

  useEffect(() => {
    if (!openId || opened.current) return;
    opened.current = true;
    const c = charges.find((x) => x.id === openId);
    if (c) split(c);
    else toast("That purchase was already split or dismissed.");
    router.replace("/home", { scroll: false });
    // Only on arrival from the notification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  if (charges.length === 0) return null;
  // Usually one trip: name it once instead of on every row.
  const groups = [...new Map(charges.map((c) => [c.group.id, c.group.name])).values()];
  const oneGroup = groups.length === 1 ? groups[0] : null;
  return (
    <section aria-labelledby="to-split-heading" className="mb-8 rounded-[14px] border border-rule bg-surface px-4 pb-2 pt-4">
      <h2 id="to-split-heading" className="text-heading font-semibold">
        To split
      </h2>
      <p className="mt-0.5 text-body-sm text-ink-muted">
        Apple Pay purchases from {oneGroup ?? "your trips"}. Split them, or dismiss the ones that were just yours.
      </p>
      <ul aria-label="Purchases to split" className="mt-2">
        {charges.map((c) => (
          <ChargeRow key={c.id} charge={c} showGroup={!oneGroup} onSplit={() => split(c)} />
        ))}
      </ul>
    </section>
  );
}

function ChargeRow({ charge: c, showGroup, onSplit }: { charge: PendingCharge; showGroup: boolean; onSplit: () => void }) {
  const [pending, startTransition] = useTransition();
  const [gone, setGone] = useState(false);
  if (gone) return null;

  function dismiss() {
    startTransition(async () => {
      setGone(true);
      const res = await runAction(() => dismissChargeAction(c.id));
      if (!res.ok) {
        setGone(false);
        toast.error(res.error);
      }
    });
  }

  return (
    <li className="flex items-center gap-3 border-t border-rule py-3 first:border-t-0">
      <span aria-hidden className="hidden size-10 shrink-0 place-items-center rounded-full bg-paper text-ink-muted sm:grid">
        <CreditCard className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{c.merchant}</p>
        <p className="truncate text-body-sm text-ink-muted">
          <span className="num font-semibold text-ink">{c.amountLabel}</span>
          {c.otherCurrency ? <span className="sr-only"> in {c.otherCurrency}</span> : null}
          {". "}
          <span suppressHydrationWarning>{when(c.createdAt)}</span>
          {showGroup ? `, for ${c.group.name}` : ""}
        </p>
      </div>
      <Button size="sm" className="h-11" onClick={onSplit} disabled={pending}>
        Split
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Dismiss ${c.merchant}`} onClick={dismiss} disabled={pending}>
        <X aria-hidden />
      </Button>
    </li>
  );
}
