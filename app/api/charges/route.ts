import { NextResponse, type NextRequest } from "next/server";
import { CHARGES_PER_HOUR, receiveCharge, userForChargeToken } from "@/lib/server/charges";
import { AppError } from "@/lib/server/errors";
import { hit } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 4096;
const BAD_TOKENS_PER_HOUR = 20;
const HOUR = 60 * 60 * 1000;

/**
 * Called by the person's iPhone shortcut after an Apple Pay payment (see lib/server/charges.ts).
 * `Authorization: Bearer <token from Account>`, JSON body { amount, merchant, card }.
 * Kept only while they have trip mode on in a group; otherwise dropped without storing anything.
 */
export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const user = await userForChargeToken(token);
  if (!user) {
    const { count } = await hit(`charges:bad-token:${ip}`, HOUR);
    if (count > BAD_TOKENS_PER_HOUR) return json({ error: "Too many attempts. Try again in an hour." }, 429);
    return json({ error: "This shortcut isn't connected. Make a new token in BillSplit → Account → Apple Pay on trips." }, 401);
  }

  const { count } = await hit(`charges:${user.id}`, HOUR);
  if (count > CHARGES_PER_HOUR) return json({ error: "That's a lot of purchases for one hour. Try again later." }, 429);

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: "That's more than a payment's details." }, 413);
  let body: unknown;
  try {
    body = (request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded")
      ? Object.fromEntries(new URLSearchParams(text))
      : JSON.parse(text || "{}");
  } catch {
    return json({ error: "Send the payment as JSON: amount, merchant and card." }, 400);
  }

  try {
    const result = await receiveCharge(user.id, body);
    return result.status === "saved"
      ? json({ status: "saved", id: result.id, message: "Added to To split in BillSplit." }, 201)
      : json({ status: "ignored", message: "Trip mode is off, so this purchase wasn't kept." }, 200);
  } catch (error) {
    if (error instanceof AppError) return json({ error: error.message }, 400);
    throw error;
  }
}

function json(data: unknown, status: number) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
