"use client";

import { Link2, Mail, UserPlus, Users } from "lucide-react";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { addFriendsToGroupAction, addMemberAction } from "@/app/actions/groups";
import { useMyFriends, type FriendPick } from "@/components/shell/friends-context";
import { useFocusFirstError } from "@/components/auth/use-focus-first-error";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { runAction } from "@/lib/client/run-action";
import { listNames } from "./format";
import { PeoplePicker } from "./people-picker";

/**
 * Email -> addMemberAction. When the email has no account yet, the service asks for a name
 * (fieldErrors.name): the "Their name" field appears and the next submit sends { email, name },
 * which adds an invited placeholder and emails them. Once shown, the name field stays (with what
 * was typed) while the email is corrected; the server ignores the name when the email has an account.
 * Other errors show the service's copy verbatim.
 */
export function AddMemberForm({ groupId, onAdded, autoFocus }: { groupId: string; onAdded?: () => void; autoFocus?: boolean }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  /** The name field has been revealed (sticky until the form is reset). */
  const [askName, setAskName] = useState(false);
  /** The service's "nobody has signed up with that email yet" copy, for the email currently entered. */
  const [noAccount, setNoAccount] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ email?: string; name?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [failures, setFailures] = useState(0);
  const formRef = useFocusFirstError(failures);
  const nameRef = useRef<HTMLInputElement>(null);

  function fail(next: { email?: string; name?: string }, message: string | null = null) {
    setErrors(next);
    setFormError(message);
    setFailures((n) => n + 1);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!email.trim()) return fail({ email: "Enter their email address." });
    if (noAccount && !name.trim()) return fail({ name: "Add their name so everyone knows who this is." });
    setErrors({});
    startTransition(async () => {
      const input = askName && name.trim() ? { email: email.trim(), name: name.trim() } : { email: email.trim() };
      const res = await runAction(() => addMemberAction(groupId, input));
      if (res.ok) {
        if (res.data.invited) {
          toast.success(`${res.data.name} invited`, { description: INVITED_DESCRIPTION });
        } else {
          toast.success("Member added", { description: `${res.data.name} is in the group now.` });
        }
        setEmail("");
        setName("");
        setAskName(false);
        setNoAccount(null);
        onAdded?.();
        return;
      }
      const fe = res.fieldErrors ?? {};
      if (fe.name && !noAccount) {
        // We've just heard there's no account for this email: show the name field and move there, without a red error.
        setAskName(true);
        setNoAccount(res.error);
        setErrors({});
        setFormError(null);
        requestAnimationFrame(() => nameRef.current?.focus());
        return;
      }
      // The service's message is the specific one ("Ben is already in this group."): show it verbatim, plus any field errors.
      fail({ email: fe.email, name: fe.name }, res.error);
    });
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
      <FormError message={formError} />
      <Field label="Email" hint="We'll add them as a friend too." error={errors.email}>
        {(p) => (
          <Input
            {...p}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={autoFocus}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              // The "nobody has signed up" note was about the old email. Keep the name field and what's in it.
              setNoAccount(null);
              if (errors.email) setErrors((x) => ({ ...x, email: undefined }));
            }}
          />
        )}
      </Field>
      {askName ? (
        // The reason is the name field's own hint, so screen readers hear it when focus lands here.
        <Field label="Their name" hint={noAccount ?? NAME_HINT} error={errors.name}>
          {(p) => (
            <Input
              {...p}
              ref={nameRef}
              autoComplete="off"
              autoCapitalize="words"
              maxLength={60}
              placeholder="e.g. Ben"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((x) => ({ ...x, name: undefined }));
              }}
            />
          )}
        </Field>
      ) : null}
      <Button type="submit" variant="primary" className="w-full sm:w-auto" disabled={pending}>
        <UserPlus aria-hidden />
        {noAccount ? (pending ? "Inviting…" : `Invite ${name.trim() || "them"}`) : pending ? "Adding…" : "Add member"}
      </Button>
    </form>
  );
}

/** Same words in both "add by email" sheets (members and friends). */
export const INVITED_DESCRIPTION = "We emailed them an invite. You can split expenses with them now.";
export const NAME_HINT = "Everyone sees this name until they join.";

/**
 * Adds the ticked friends to the group. Controlled (`selected`), so a sheet can put the submit
 * button in its footer (`<Button form={formId}>`); `inlineSubmit` renders it under the list instead.
 */
export function PickFriendsForm({
  formId,
  groupId,
  candidates,
  selected,
  onSelectedChange,
  onAdded,
  inlineSubmit = false,
}: {
  formId: string;
  groupId: string;
  candidates: FriendPick[];
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
  onAdded?: () => void;
  inlineSubmit?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (selected.length === 0) return setError("Choose at least one person.");
    setError(null);
    startTransition(async () => {
      const res = await runAction(() => addFriendsToGroupAction(groupId, selected));
      if (!res.ok) return setError(res.error);
      const names = res.data.added.map((p) => p.name);
      toast.success(names.length === 1 ? "Member added" : `${names.length} members added`, {
        description: names.length ? `${listNames(names)} ${names.length === 1 ? "is" : "are"} in the group now.` : "They were already in the group.",
      });
      onSelectedChange([]);
      onAdded?.();
    });
  }

  return (
    <form id={formId} onSubmit={submit} noValidate aria-busy={pending || undefined}>
      <FormError message={error} />
      <PeoplePicker
        people={candidates}
        selected={selected}
        onChange={(ids) => {
          setError(null);
          onSelectedChange(ids);
        }}
        label="Your friends"
      />
      {inlineSubmit ? (
        <Button type="submit" className="mt-4 w-full sm:w-auto" disabled={pending || selected.length === 0}>
          <UserPlus aria-hidden />
          {pending ? "Adding…" : addLabel(selected.length)}
        </Button>
      ) : null}
    </form>
  );
}

export const addLabel = (n: number) => (n === 0 ? "Add people" : n === 1 ? "Add 1 person" : `Add ${n} people`);

/** Friends who aren't in the group yet. */
export function useCandidates(memberIds: string[]) {
  const friends = useMyFriends();
  return useMemo(() => {
    const inGroup = new Set(memberIds);
    return friends.filter((f) => !inGroup.has(f.id));
  }, [friends, memberIds]);
}

export function AddMemberSheet({
  open,
  onOpenChange,
  groupId,
  groupName,
  memberIds = [],
  onInviteWithLink,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  groupName: string;
  /** Who's in the group already (they're left out of the friends list). */
  memberIds?: string[];
  /** When given, offers the invite link as an alternative to typing an email. */
  onInviteWithLink?: () => void;
}) {
  if (!open) return null;
  return <AddMemberSession onOpenChange={onOpenChange} groupId={groupId} groupName={groupName} memberIds={memberIds} onInviteWithLink={onInviteWithLink} />;
}

/**
 * Where focus lands when the sheet opens on the friends list. With a keyboard: the search field,
 * ready to type. On touch screens: the sheet itself, so the keyboard doesn't pop up over the
 * list (the point there is to tap people without typing).
 */
function keepKeyboardDown(event: Event) {
  const sheet = event.currentTarget as HTMLElement | null;
  event.preventDefault();
  if (window.matchMedia("(pointer: coarse)").matches) sheet?.focus();
  else sheet?.querySelector<HTMLInputElement>("input[type=search]")?.focus();
}

/** Opens on your friends list when you have friends to add; "Someone new?" switches to email. */
function AddMemberSession({
  onOpenChange,
  groupId,
  groupName,
  memberIds,
  onInviteWithLink,
}: {
  onOpenChange: (open: boolean) => void;
  groupId: string;
  groupName: string;
  memberIds: string[];
  onInviteWithLink?: () => void;
}) {
  const formId = useId();
  const candidates = useCandidates(memberIds);
  const [byEmail, setByEmail] = useState(candidates.length === 0);
  const [selected, setSelected] = useState<string[]>([]);
  const picking = !byEmail && candidates.length > 0;

  return (
    <Sheet
      open
      onOpenChange={onOpenChange}
      title="Add member"
      onOpenAutoFocus={picking ? keepKeyboardDown : undefined}
      description={picking ? `Pick friends to add to ${groupName}.` : `Add someone to ${groupName} by email.`}
      footer={
        picking ? (
          <Button type="submit" form={formId} size="lg" className="w-full" disabled={selected.length === 0}>
            <UserPlus aria-hidden />
            {addLabel(selected.length)}
          </Button>
        ) : undefined
      }
    >
      {picking ? (
        <>
          <PickFriendsForm
            formId={formId}
            groupId={groupId}
            candidates={candidates}
            selected={selected}
            onSelectedChange={setSelected}
            onAdded={() => onOpenChange(false)}
          />
          <div className="mt-5">
            <p className="text-body-sm text-ink-muted">Someone who isn&apos;t in your friends yet?</p>
            <Button variant="secondary" className="mt-3 w-full sm:w-auto" onClick={() => setByEmail(true)}>
              <Mail aria-hidden />
              Add by email
            </Button>
          </div>
        </>
      ) : (
        <>
          <AddMemberForm groupId={groupId} autoFocus onAdded={() => onOpenChange(false)} />
          {candidates.length > 0 ? (
            <Button variant="ghost" className="-ml-2 mt-3 px-2" onClick={() => setByEmail(false)}>
              <Users aria-hidden />
              Pick from your friends
            </Button>
          ) : null}
        </>
      )}
      {onInviteWithLink ? (
        <div className="mt-6 border-t border-rule pt-5">
          <p className="text-body-sm text-ink-muted">Sharing in a group chat? Send a link anyone can join with.</p>
          <Button variant="secondary" className="mt-3 w-full sm:w-auto" onClick={onInviteWithLink}>
            <Link2 aria-hidden />
            Invite with a link
          </Button>
        </div>
      ) : null}
    </Sheet>
  );
}
