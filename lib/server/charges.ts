import "server-only";
import { parseChargeAmount, resolveChargeCurrency, tidyMerchant } from "@/lib/domain/charges";
import { formatMoney } from "@/lib/domain/money";
import { db } from "./db";
import { AppError, notFound } from "./errors";
import { ARCHIVED_MESSAGE } from "./groups";
import { sendPushToUser } from "./push";
import { hashToken, newToken } from "./tokens";

/**
 * Apple Pay capture while on a trip.
 *
 * The person's iPhone runs a Shortcuts automation after each Apple Pay payment, which POSTs the
 * amount, merchant and card to /api/charges with their personal token. When they have trip mode on
 * in a group, the purchase is kept as a Charge and they get a push offering to split it there.
 * When trip mode is off, the purchase is dropped on arrival: everyday spending is never stored.
 *
 * - The token only adds charges for its owner. Only its hash is stored, and logout-everywhere or a
 *   password change (sessionVersion) cuts it off.
 * - Trip mode is per person and per group, has an end date, and is on for one group at a time. It
 *   stops counting once the group is archived or the person leaves it.
 * - A charge is deleted when it's split or dismissed, and after CHARGE_TTL_DAYS at the latest.
 */

export const CHARGE_TTL_DAYS = 14;
export const TRIP_MODE_MAX_DAYS = 90;
/** Purchases one person can report an hour (a trip day rarely has more than a dozen). */
export const CHARGES_PER_HOUR = 60;
/** Unsplit charges one person can have waiting; older ones are dropped beyond it. */
const MAX_PENDING = 100;

// ── Connection token ────────────────────────────────────────────────────────────────────────

export async function getChargeConnection(userId: string) {
  const u = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { chargeTokenHash: true, chargeTokenCreatedAt: true, chargeTokenVersion: true, sessionVersion: true },
  });
  const connected = Boolean(u.chargeTokenHash) && u.chargeTokenVersion === u.sessionVersion;
  return { connected, since: connected ? u.chargeTokenCreatedAt : null };
}

/** A new token for the shortcut (replacing any earlier one). Returned once; only its hash is kept. */
export async function createChargeToken(userId: string): Promise<string> {
  const token = `bs_${newToken()}`;
  const { sessionVersion } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true } });
  await db.user.update({
    where: { id: userId },
    data: { chargeTokenHash: hashToken(token), chargeTokenCreatedAt: new Date(), chargeTokenVersion: sessionVersion },
  });
  return token;
}

export async function revokeChargeToken(userId: string) {
  await db.user.update({ where: { id: userId }, data: { chargeTokenHash: null, chargeTokenCreatedAt: null, chargeTokenVersion: null } });
}

/** The active account a shortcut's token belongs to, or null. */
export async function userForChargeToken(token: string | null | undefined): Promise<{ id: string } | null> {
  if (!token || token.length > 200) return null;
  const u = await db.user.findUnique({
    where: { chargeTokenHash: hashToken(token) },
    select: { id: true, status: true, sessionVersion: true, chargeTokenVersion: true },
  });
  if (!u || u.status !== "active" || u.chargeTokenVersion !== u.sessionVersion) return null;
  return { id: u.id };
}

// ── Trip mode ───────────────────────────────────────────────────────────────────────────────

const activeTripWhere = (userId: string, now: Date) => ({ userId, tripModeUntil: { gt: now }, group: { archivedAt: null } });

/** The group the person's Apple Pay purchases go to right now, if any. */
export async function getActiveTrip(userId: string, now = new Date()) {
  const m = await db.groupMember.findFirst({
    where: activeTripWhere(userId, now),
    orderBy: { tripModeUntil: "desc" },
    select: { tripModeUntil: true, group: { select: { id: true, name: true, currency: true } } },
  });
  return m ? { ...m.group, until: m.tripModeUntil! } : null;
}

/**
 * Turn trip mode on in a group until `until` (an instant: the end of the chosen day on the
 * person's phone). Turns it off in any other group, so purchases only ever go to one trip.
 */
export async function startTripMode(userId: string, groupId: string, until: unknown, now = new Date()) {
  const member = await db.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
    select: { group: { select: { archivedAt: true } } },
  });
  if (!member) throw notFound("group");
  if (member.group.archivedAt) throw new AppError(ARCHIVED_MESSAGE, "CONFLICT");
  const end = typeof until === "string" ? new Date(until) : null;
  if (!end || Number.isNaN(end.getTime())) throw new AppError("Choose when your trip ends.", "VALIDATION", { until: "Choose when your trip ends." });
  if (end <= now) throw new AppError("Choose a day that hasn't passed yet.", "VALIDATION", { until: "Choose a day that hasn't passed yet." });
  if (end.getTime() - now.getTime() > (TRIP_MODE_MAX_DAYS + 1) * 86400000) {
    throw new AppError(`Trip mode lasts up to ${TRIP_MODE_MAX_DAYS} days.`, "VALIDATION", { until: `Choose a day within ${TRIP_MODE_MAX_DAYS} days.` });
  }
  await db.$transaction([
    db.groupMember.updateMany({ where: { userId, groupId: { not: groupId }, tripModeUntil: { not: null } }, data: { tripModeUntil: null } }),
    db.groupMember.update({ where: { groupId_userId: { groupId, userId } }, data: { tripModeUntil: end } }),
  ]);
  return { until: end };
}

export async function stopTripMode(userId: string, groupId: string) {
  await db.groupMember.updateMany({ where: { userId, groupId }, data: { tripModeUntil: null } });
}

/** For the group page: this person's trip mode here, and where else it's on (it moves if turned on here). */
export async function getTripModeForGroup(userId: string, groupId: string, now = new Date()) {
  const [trip, connection] = await Promise.all([getActiveTrip(userId, now), getChargeConnection(userId)]);
  return {
    until: trip?.id === groupId ? trip.until : null,
    elsewhere: trip && trip.id !== groupId ? { id: trip.id, name: trip.name } : null,
    connected: connection.connected,
  };
}

// ── Receiving purchases ─────────────────────────────────────────────────────────────────────

export type ReceiveResult = { status: "ignored" } | { status: "saved"; id: string };

/**
 * A purchase reported by the person's shortcut. Kept only while they have trip mode on; then they
 * get a push offering to split it. Body: { amount, merchant, card? } as the shortcut sends them.
 */
export async function receiveCharge(userId: string, body: unknown, now = new Date()): Promise<ReceiveResult> {
  const trip = await getActiveTrip(userId, now);
  // Not travelling: drop it without storing anything.
  if (!trip) return { status: "ignored" };

  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const rawAmount = b.amount;
  const amountText = (typeof rawAmount === "number" ? String(rawAmount) : typeof rawAmount === "string" ? rawAmount : "").trim().slice(0, 64);
  const merchant = tidyMerchant(b.merchant);
  if (!amountText && !merchant) throw new AppError("Send the payment's amount and merchant.", "VALIDATION");
  const parsed = parseChargeAmount(rawAmount);
  const card = typeof b.card === "string" ? b.card.replace(/\s+/g, " ").trim().slice(0, 60) || null : null;

  const charge = await db.charge.create({
    data: {
      userId,
      groupId: trip.id,
      amountCents: parsed?.cents ?? null,
      currency: parsed ? resolveChargeCurrency(parsed.currency, trip.currency) : null,
      amountText,
      merchant: merchant || "Apple Pay purchase",
      card,
    },
    select: { id: true, amountCents: true, currency: true, amountText: true, merchant: true },
  });

  const extra = await db.charge.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_PENDING, select: { id: true } });
  if (extra.length) await db.charge.deleteMany({ where: { id: { in: extra.map((c) => c.id) } } });

  await notifyCharge({ ...charge, group: trip }, userId);
  return { status: "saved", id: charge.id };
}

function chargeAmountLabel(c: { amountCents: number | null; currency: string | null; amountText: string }, groupCurrency: string) {
  return c.amountCents != null ? formatMoney(c.amountCents, c.currency ?? groupCurrency) : c.amountText || "A purchase";
}

/** "Split €42.10 at Café Lisboa?" Never throws. */
async function notifyCharge(
  c: { id: string; amountCents: number | null; currency: string | null; amountText: string; merchant: string; group: { name: string; currency: string } },
  userId: string,
) {
  try {
    await sendPushToUser(userId, {
      title: `Split ${chargeAmountLabel(c, c.group.currency)} at ${c.merchant}?`,
      body: `Tap to add it to ${c.group.name}.`,
      url: `/home?charge=${c.id}`,
      tag: `charge-${c.id}`,
    });
  } catch (error) {
    console.error("[charges] push failed", error);
  }
}

// ── The "To split" list ─────────────────────────────────────────────────────────────────────

export interface PendingCharge {
  id: string;
  merchant: string;
  card: string | null;
  createdAt: Date;
  /** Null when the amount couldn't be read or is in another currency than the group's. */
  amountCents: number | null;
  /** What to show: "€42.10", or the text the phone sent. */
  amountLabel: string;
  /** Set when the purchase was in another currency than the group's (it can't be converted yet). */
  otherCurrency: string | null;
  group: { id: string; name: string; currency: string };
}

/** Unsplit purchases, newest first: only for groups the person is still in and that aren't archived. */
export async function listCharges(userId: string, now = new Date()): Promise<PendingCharge[]> {
  const rows = await db.charge.findMany({
    where: {
      userId,
      createdAt: { gt: new Date(now.getTime() - CHARGE_TTL_DAYS * 86400000) },
      group: { archivedAt: null, members: { some: { userId } } },
    },
    orderBy: { createdAt: "desc" },
    take: MAX_PENDING,
    select: {
      id: true,
      merchant: true,
      card: true,
      createdAt: true,
      amountCents: true,
      currency: true,
      amountText: true,
      group: { select: { id: true, name: true, currency: true } },
    },
  });
  return rows.map((r) => {
    const otherCurrency = r.currency && r.currency !== r.group.currency ? r.currency : null;
    return {
      id: r.id,
      merchant: r.merchant,
      card: r.card,
      createdAt: r.createdAt,
      amountCents: otherCurrency ? null : r.amountCents,
      amountLabel: chargeAmountLabel(r, r.group.currency),
      otherCurrency,
      group: r.group,
    };
  });
}

export async function dismissCharge(userId: string, chargeId: string) {
  await db.charge.deleteMany({ where: { id: String(chargeId).slice(0, 64), userId } });
}

/** Called once an expense made from a charge is saved. */
export async function resolveCharge(userId: string, chargeId: string | undefined, client: Pick<typeof db, "charge"> = db) {
  if (chargeId) await client.charge.deleteMany({ where: { id: chargeId, userId } });
}

/** Daily: charges past their time, and trip modes that have ended. */
export async function purgeCharges(now = new Date()) {
  const [charges, trips] = await Promise.all([
    db.charge.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - CHARGE_TTL_DAYS * 86400000) } } }),
    db.groupMember.updateMany({ where: { tripModeUntil: { lt: now } }, data: { tripModeUntil: null } }),
  ]);
  return { charges: charges.count, endedTrips: trips.count };
}
