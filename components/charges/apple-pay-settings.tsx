"use client";

import { Check, Copy, ExternalLink } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createChargeTokenAction, revokeChargeTokenAction } from "@/app/actions/charges";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { runAction } from "@/lib/client/run-action";

export interface ApplePaySettingsProps {
  connected: boolean;
  since: string | null;
  /** The shared iCloud link to the BillSplit shortcut, when one is set up (APPLE_PAY_SHORTCUT_URL). */
  shortcutUrl: string | null;
  /** Where the shortcut sends purchases. */
  endpoint: string;
}

/**
 * Account → "Apple Pay on trips": make the personal token the iPhone shortcut sends, and the steps
 * to set the shortcut and its automation up. The token is shown once, right after it's made.
 */
export function ApplePaySettings({ connected, since, shortcutUrl, endpoint }: ApplePaySettingsProps) {
  const [token, setToken] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function makeToken() {
    if (connected && !confirm("Make a new token? The shortcut on your iPhone stops working until you give it the new one.")) return;
    startTransition(async () => {
      const res = await runAction(() => createChargeTokenAction());
      if (!res.ok) return void toast.error(res.error);
      setToken(res.data.token);
    });
  }

  function disconnect() {
    if (!confirm("Disconnect your iPhone? Its shortcut stops sending purchases to BillSplit.")) return;
    startTransition(async () => {
      const res = await runAction(() => revokeChargeTokenAction());
      if (!res.ok) return void toast.error(res.error);
      setToken(null);
      toast.success("iPhone disconnected");
    });
  }

  return (
    <div className="space-y-4">
      <p className="-mt-1 text-body-sm text-ink-muted">
        On a trip, your iPhone can tell BillSplit about each Apple Pay purchase, and we&apos;ll ask if you want to split it. It only
        works with Apple Pay on iPhone, and only while you have trip mode on in a group. Other purchases aren&apos;t kept.
      </p>

      {token ? (
        <TokenPanel token={token} />
      ) : connected ? (
        <p className="flex items-center gap-2 text-body-sm text-ink">
          <Check className="size-[18px] text-owed" aria-hidden />
          <span>
            Connected
            {since ? (
              <>
                {" "}
                since <span suppressHydrationWarning>{new Date(since).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
              </>
            ) : null}
            .
          </span>
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button variant={connected || token ? "secondary" : "primary"} onClick={makeToken} disabled={pending}>
          {pending ? "Working…" : connected || token ? "Make a new token" : "Connect your iPhone"}
        </Button>
        {connected || token ? (
          <Button variant="ghost" onClick={disconnect} disabled={pending}>
            Disconnect
          </Button>
        ) : null}
      </div>

      {connected || token ? <SetupSteps shortcutUrl={shortcutUrl} endpoint={endpoint} open={Boolean(token)} /> : null}
    </div>
  );
}

function TokenPanel({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the token and copy it yourself.");
    }
  }
  return (
    <div className="space-y-2 rounded-[10px] border border-rule bg-surface p-3" role="status">
      <p className="text-body-sm font-semibold text-ink">Your token</p>
      <p className="text-body-sm text-ink-muted">Copy it now and paste it into the shortcut. For your safety, you won&apos;t see it again here.</p>
      <div className="flex gap-2">
        <Input readOnly value={token} aria-label="Your token" className="num min-w-0 flex-1 text-body-sm" onFocus={(e) => e.currentTarget.select()} />
        <Button variant="secondary" onClick={copy} aria-label={copied ? "Copied" : "Copy token"}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span className="sr-only md:not-sr-only">{copied ? "Copied" : "Copy"}</span>
        </Button>
      </div>
    </div>
  );
}

/** The shared shortcut (APPLE_PAY_SHORTCUT_URL) is published under this name; a hand-built one gets the other. */
const SHARED_SHORTCUT_NAME = "Log BillSplit Charges";
const HAND_BUILT_SHORTCUT_NAME = "BillSplit: add charge";

function SetupSteps({ shortcutUrl, endpoint, open }: { shortcutUrl: string | null; endpoint: string; open: boolean }) {
  const name = shortcutUrl ? SHARED_SHORTCUT_NAME : HAND_BUILT_SHORTCUT_NAME;
  return (
    <details open={open} className="group rounded-[10px] border border-rule bg-surface px-3 py-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-body-sm font-semibold text-ink">How to set up your iPhone</summary>
      <ol className="mb-2 mt-1 list-decimal space-y-3 pl-5 text-body-sm text-ink">
        {shortcutUrl ? (
          <>
            <li>
              <a href={shortcutUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm", className: "h-11" })}>
                <ExternalLink aria-hidden />
                Add the BillSplit shortcut
              </a>
              <p className="mt-1 text-ink-muted">On your iPhone, tap Add Shortcut.</p>
            </li>
            <li>
              In the Shortcuts app, tap <span className="font-semibold">{name}</span> once and paste your token. It keeps it on your
              phone. Made a new token? Tap it again and paste the new one.
            </li>
          </>
        ) : (
          <li>
            In the Shortcuts app, make a new shortcut named <span className="font-semibold">{name}</span> with one action,{" "}
            <span className="font-semibold">Get Contents of URL</span>:
            <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-muted">
              <li>
                URL: <span className="num break-all text-ink">{endpoint}</span>
              </li>
              <li>Method: POST</li>
              <li>
                Header: <span className="num text-ink">Authorization</span> set to <span className="num text-ink">Bearer</span>, a space,
                then your token
              </li>
              <li>
                Request Body: JSON, with Text fields <span className="num text-ink">amount</span>,{" "}
                <span className="num text-ink">merchant</span> and <span className="num text-ink">card</span>. Set each to Shortcut Input,
                then tap it and choose Amount, Merchant and the card name.
              </li>
            </ul>
          </li>
        )}
        <li>
          In Shortcuts, open <span className="font-semibold">Automation</span>, tap <span className="font-semibold">+</span>, choose{" "}
          <span className="font-semibold">Transaction</span>, pick your cards, and choose <span className="font-semibold">Run Immediately</span>.
        </li>
        <li>
          Tap <span className="font-semibold">New Blank Automation</span>, add <span className="font-semibold">Run Shortcut</span>, choose
          <span className="font-semibold">{name}</span>, and set its input to <span className="font-semibold">Shortcut Input</span>.
        </li>
        <li>When you travel, open the group and turn on trip mode. Push notifications need to be on for the prompts.</li>
      </ol>
    </details>
  );
}
