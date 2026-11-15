"use client";

import { Plane } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { startTripModeAction, stopTripModeAction } from "@/app/actions/charges";
import { AppLink } from "@/components/ui/app-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { runAction } from "@/lib/client/run-action";
import { todayInput } from "@/lib/domain/dates";

const MAX_DAYS = 90;

function addDays(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return todayInput(d);
}

/** The end of the chosen day on this device, as an instant (trip mode lasts through that day). */
function endOfDay(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}

const longDay = (iso: string | Date) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export interface TripModeProps {
  groupId: string;
  groupName: string;
  /** When this person's trip mode here ends, or null when it's off. */
  until: string | null;
  /** Another group where it's on (turning it on here moves it). */
  elsewhere: { id: string; name: string } | null;
  /** Whether their iPhone shortcut has a working token (Account → Apple Pay on trips). */
  connected: boolean;
}

/** The group page's "Trip mode": this person's Apple Pay purchases are offered for this group until a date. */
export function TripMode({ groupId, groupName, until, elsewhere, connected }: TripModeProps) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function turnOff() {
    startTransition(async () => {
      const res = await runAction(() => stopTripModeAction(groupId));
      if (!res.ok) toast.error(res.error);
      else toast.success("Trip mode off");
    });
  }

  const notConnected = (
    <p className="mt-2 text-body-sm text-ink-muted">
      Your iPhone isn&apos;t connected yet.{" "}
      <AppLink href="/account#apple-pay" className="font-semibold text-ink underline underline-offset-4">
        Set it up in Account
      </AppLink>
      .
    </p>
  );

  return (
    <div className="rounded-[10px] border border-rule bg-surface px-3 py-3">
      <div className="flex items-start gap-3">
        <Plane className="mt-0.5 size-[18px] shrink-0 text-ink-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          {until ? (
            <>
              <p className="text-body-sm text-ink">
                <span className="font-semibold">On until <span suppressHydrationWarning>{longDay(until)}</span>.</span> When you pay with Apple
                Pay, we&apos;ll ask if you want to split it here.
              </p>
              {connected ? null : notConnected}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" className="h-11" onClick={() => setOpen(true)}>
                  Change end date
                </Button>
                <Button variant="ghost" size="sm" className="h-11" onClick={turnOff} disabled={pending}>
                  {pending ? "Turning off…" : "Turn off"}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-body-sm text-ink">
                Get asked to split your Apple Pay purchases while you&apos;re on this trip. It&apos;s just for you: others turn it on
                for themselves.
              </p>
              {elsewhere ? <p className="mt-2 text-body-sm text-ink-muted">It&apos;s on for {elsewhere.name} right now.</p> : null}
              <Button variant="secondary" size="sm" className="mt-2 h-11" onClick={() => setOpen(true)}>
                Turn on trip mode
              </Button>
            </>
          )}
        </div>
      </div>
      <TripModeSheet
        open={open}
        onOpenChange={setOpen}
        groupId={groupId}
        groupName={groupName}
        until={until}
        elsewhere={elsewhere}
        connected={connected}
      />
    </div>
  );
}

function TripModeSheet({
  open,
  onOpenChange,
  groupId,
  groupName,
  until,
  elsewhere,
  connected,
}: TripModeProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  if (!open) return null;
  return (
    <TripModeForm onOpenChange={onOpenChange} groupId={groupId} groupName={groupName} until={until} elsewhere={elsewhere} connected={connected} />
  );
}

function TripModeForm({ onOpenChange, groupId, groupName, until, elsewhere, connected }: TripModeProps & { onOpenChange: (open: boolean) => void }) {
  const formId = useId();
  const [day, setDay] = useState(() => (until ? todayInput(new Date(until)) : addDays(6)));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const min = todayInput();
  const max = addDays(MAX_DAYS);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!day) return setError("Choose when your trip ends.");
    if (day < min) return setError("Choose a day that hasn't passed yet.");
    if (day > max) return setError(`Choose a day within ${MAX_DAYS} days.`);
    startTransition(async () => {
      const res = await runAction(() => startTripModeAction(groupId, endOfDay(day)));
      if (!res.ok) return setError(res.fieldErrors?.until ?? res.error);
      toast.success(until ? "Trip mode updated" : "Trip mode on", { description: `Until ${longDay(res.data.until)}.` });
      onOpenChange(false);
    });
  }

  return (
    <Sheet
      open
      onOpenChange={onOpenChange}
      title={until ? "Change trip mode" : "Turn on trip mode"}
      description={`For you, in ${groupName}`}
      footer={
        <>
          {error ? (
            <div className="mb-3">
              <FormError message={error} />
            </div>
          ) : null}
          <Button type="submit" form={formId} size="lg" className="w-full" disabled={pending}>
            {pending ? "Saving…" : until ? "Save end date" : "Turn on trip mode"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-4">
        <p className="text-body-sm text-ink-muted">
          After each Apple Pay purchase on your iPhone, you&apos;ll get a notification offering to split it in {groupName}. Purchases
          you don&apos;t split wait in To split on Home for 14 days. When trip mode is off, purchases aren&apos;t kept at all.
        </p>
        {elsewhere ? <p className="text-body-sm text-ink">This turns trip mode off for {elsewhere.name}.</p> : null}
        <Field label="Until" hint="Trip mode turns itself off after this day.">
          {(p) => (
            <Input
              {...p}
              type="date"
              className="num"
              min={min}
              max={max}
              value={day}
              onChange={(e) => {
                setError(null);
                setDay(e.target.value);
              }}
            />
          )}
        </Field>
        {connected ? null : (
          <p className="rounded-[10px] border border-rule bg-paper px-3 py-2 text-body-sm text-ink-muted">
            Your iPhone isn&apos;t connected yet, so nothing will arrive until you set it up.{" "}
            <AppLink href="/account#apple-pay" className={buttonVariants({ variant: "ghost", size: "sm", className: "-mx-2 underline underline-offset-4" })}>
              Set it up in Account
            </AppLink>
          </p>
        )}
      </form>
    </Sheet>
  );
}
