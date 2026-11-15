import { beforeEach, describe, expect, it } from "vitest";
import { exportAccountData } from "@/lib/server/account";
import {
  createChargeToken,
  dismissCharge,
  getActiveTrip,
  getChargeConnection,
  getTripModeForGroup,
  listCharges,
  purgeCharges,
  receiveCharge,
  revokeChargeToken,
  startTripMode,
  stopTripMode,
  userForChargeToken,
} from "@/lib/server/charges";
import { db } from "@/lib/server/db";
import { createExpense } from "@/lib/server/expenses";
import { addMemberByEmail, archiveGroup, createGroup, removeMember } from "@/lib/server/groups";
import { savePushSubscription, sentPushes } from "@/lib/server/push";
import { registerUser } from "@/lib/server/users";

let n = 0;
async function user(name: string) {
  n += 1;
  const u = await registerUser({ name, email: `${name.toLowerCase()}.charges.${n}@test.dev`, password: "password123" }, { ip: `192.0.2.${100 + (n % 50)}` });
  await db.user.update({ where: { id: u.id }, data: { emailVerified: true } });
  return u;
}
const keys = { p256dh: "B".repeat(87), auth: "A".repeat(22) };
const DAY = 86400000;
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString();

async function trip(currency = "EUR") {
  const [ana, ben] = await Promise.all([user("Ana"), user("Ben")]);
  const g = await createGroup(ana.id, { name: "Lisbon trip", currency });
  await addMemberByEmail(ana.id, g.id, { email: ben.email });
  return { ana, ben, g };
}

beforeEach(() => {
  sentPushes.length = 0;
});

describe("connection token", () => {
  it("is shown once, stored hashed, replaceable, revocable, and cut off by logout-everywhere", async () => {
    const ana = await user("Ana");
    expect(await getChargeConnection(ana.id)).toMatchObject({ connected: false });
    const first = await createChargeToken(ana.id);
    expect(first).toMatch(/^bs_[A-Za-z0-9_-]{40,}$/);
    const stored = await db.user.findUniqueOrThrow({ where: { id: ana.id }, select: { chargeTokenHash: true } });
    expect(stored.chargeTokenHash).not.toContain(first.slice(3));
    expect(await userForChargeToken(first)).toEqual({ id: ana.id });
    expect((await getChargeConnection(ana.id)).connected).toBe(true);

    const second = await createChargeToken(ana.id);
    expect(await userForChargeToken(first)).toBeNull();
    expect(await userForChargeToken(second)).toEqual({ id: ana.id });
    expect(await userForChargeToken("bs_nope")).toBeNull();
    expect(await userForChargeToken(undefined)).toBeNull();

    // Logout everywhere / password change bump the session version.
    await db.user.update({ where: { id: ana.id }, data: { sessionVersion: { increment: 1 } } });
    expect(await userForChargeToken(second)).toBeNull();
    expect((await getChargeConnection(ana.id)).connected).toBe(false);

    const third = await createChargeToken(ana.id);
    await revokeChargeToken(ana.id);
    expect(await userForChargeToken(third)).toBeNull();
  });
});

describe("trip mode", () => {
  it("is per person, one trip at a time, and needs a future end within 90 days", async () => {
    const { ana, ben, g } = await trip();
    const other = await createGroup(ana.id, { name: "Flat" });

    await expect(startTripMode(ana.id, g.id, inDays(-1))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(startTripMode(ana.id, g.id, inDays(120))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(startTripMode(ana.id, g.id, "soon")).rejects.toMatchObject({ code: "VALIDATION" });
    const outsider = await user("Eve");
    await expect(startTripMode(outsider.id, g.id, inDays(3))).rejects.toMatchObject({ code: "NOT_FOUND" });

    await startTripMode(ana.id, g.id, inDays(5));
    expect((await getActiveTrip(ana.id))?.id).toBe(g.id);
    expect(await getActiveTrip(ben.id)).toBeNull(); // Ana's trip mode is hers alone

    await startTripMode(ana.id, other.id, inDays(2));
    expect((await getActiveTrip(ana.id))?.id).toBe(other.id);
    expect(await getTripModeForGroup(ana.id, g.id)).toMatchObject({ until: null, elsewhere: { id: other.id, name: "Flat" } });

    await stopTripMode(ana.id, other.id);
    expect(await getActiveTrip(ana.id)).toBeNull();
  });

  it("ends with its date, when the group is archived, or when the person leaves", async () => {
    const { ana, ben, g } = await trip();
    await startTripMode(ana.id, g.id, inDays(1));
    expect(await getActiveTrip(ana.id, new Date(Date.now() + 2 * DAY))).toBeNull();

    await startTripMode(ben.id, g.id, inDays(3));
    await removeMember(ben.id, g.id, ben.id);
    expect(await getActiveTrip(ben.id)).toBeNull();

    await archiveGroup(ana.id, g.id);
    expect(await getActiveTrip(ana.id)).toBeNull();
    await expect(startTripMode(ana.id, g.id, inDays(3))).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("receiving Apple Pay purchases", () => {
  it("drops purchases when trip mode is off: nothing is stored or sent", async () => {
    const { ana } = await trip();
    await savePushSubscription(ana.id, { endpoint: `https://push.test/ana-${n}`, keys });
    expect(await receiveCharge(ana.id, { amount: "€12,00", merchant: "Pingo Doce" })).toEqual({ status: "ignored" });
    expect(await db.charge.count({ where: { userId: ana.id } })).toBe(0);
    expect(sentPushes).toHaveLength(0);
  });

  it("keeps them while on a trip, offers them by push, and lists them for splitting", async () => {
    const { ana, g } = await trip();
    await savePushSubscription(ana.id, { endpoint: `https://push.test/ana-${n}`, keys });
    await startTripMode(ana.id, g.id, inDays(5));

    const r = await receiveCharge(ana.id, { amount: "42,10 €", merchant: "SQ *CAFE LISBOA", card: "Apple Card" });
    expect(r.status).toBe("saved");
    expect(sentPushes).toEqual([
      expect.objectContaining({ title: "Split €42.10 at CAFE LISBOA?", body: "Tap to add it to Lisbon trip.", url: expect.stringMatching(/^\/home\?charge=/) }),
    ]);

    await receiveCharge(ana.id, { amount: "$30.00", merchant: "Uber" }); // dollars, in a euro group
    await receiveCharge(ana.id, { amount: "about twelve", merchant: "Market" }); // unreadable
    const list = await listCharges(ana.id);
    expect(list.map((c) => [c.merchant, c.amountCents, c.amountLabel, c.otherCurrency])).toEqual([
      ["Market", null, "about twelve", null],
      ["Uber", null, "$30.00", "USD"],
      ["CAFE LISBOA", 4210, "€42.10", null],
    ]);
    expect(list[2]).toMatchObject({ card: "Apple Card", group: { id: g.id, name: "Lisbon trip", currency: "EUR" } });

    await expect(receiveCharge(ana.id, {})).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("clears a purchase once it's split or dismissed, and only for its owner", async () => {
    const { ana, ben, g } = await trip();
    await startTripMode(ana.id, g.id, inDays(5));
    const a = await receiveCharge(ana.id, { amount: 20, merchant: "Taxi" });
    const b = await receiveCharge(ana.id, { amount: 8.5, merchant: "Gelato" });
    if (a.status !== "saved" || b.status !== "saved") throw new Error("expected saved");

    await dismissCharge(ben.id, b.id); // not his
    expect(await db.charge.count({ where: { id: b.id } })).toBe(1);
    await dismissCharge(ana.id, b.id);
    expect(await db.charge.count({ where: { id: b.id } })).toBe(0);

    await createExpense(ana.id, {
      groupId: g.id,
      description: "Taxi",
      amountCents: 2000,
      paidById: ana.id,
      date: "2026-11-15",
      split: { method: "equal", entries: [{ userId: ana.id }, { userId: ben.id }] },
      chargeId: a.id,
    });
    expect(await listCharges(ana.id)).toEqual([]);
  });

  it("hides purchases for groups you left or archived; daily clean-up removes old ones and ended trips", async () => {
    const { ana, g } = await trip();
    await startTripMode(ana.id, g.id, inDays(5));
    await receiveCharge(ana.id, { amount: "€5", merchant: "Bica" });
    expect(await listCharges(ana.id)).toHaveLength(1);
    expect(await listCharges(ana.id, new Date(Date.now() + 15 * DAY))).toHaveLength(0);

    const later = new Date(Date.now() + 15 * DAY);
    const purged = await purgeCharges(later);
    expect(purged.charges).toBeGreaterThanOrEqual(1);
    expect(await db.charge.count({ where: { userId: ana.id } })).toBe(0);
    expect((await db.groupMember.findFirstOrThrow({ where: { userId: ana.id, groupId: g.id } })).tripModeUntil).toBeNull();
  });

  it("is part of the data export", async () => {
    const { ana, g } = await trip();
    await startTripMode(ana.id, g.id, inDays(5));
    await receiveCharge(ana.id, { amount: "€5", merchant: "Bica" });
    const data = await exportAccountData(ana.id);
    expect(data.applePayPurchasesToSplit).toEqual([expect.objectContaining({ merchant: "Bica", amountCents: 500, group: "Lisbon trip" })]);
  });
});
