"use server";

import { AppError } from "@/lib/server/errors";
import { createChargeToken, dismissCharge, revokeChargeToken, startTripMode, stopTripMode } from "@/lib/server/charges";
import { hit } from "@/lib/server/rate-limit";
import { authed } from "./run";

/** A new token for the Apple Pay shortcut (shown once). Replaces the earlier one. At most 10 an hour. */
export async function createChargeTokenAction() {
  return authed(async (user) => {
    const { count } = await hit(`charge-token:${user.id}`, 60 * 60 * 1000);
    if (count > 10) throw new AppError("That's a lot of new tokens. Try again in an hour.", "RATE_LIMITED");
    return { token: await createChargeToken(user.id) };
  });
}

export async function revokeChargeTokenAction() {
  return authed((user) => revokeChargeToken(user.id));
}

/** `until`: the end of the chosen day on the person's device, as an ISO instant. */
export async function startTripModeAction(groupId: string, until: string) {
  return authed(async (user) => {
    const { until: end } = await startTripMode(user.id, groupId, until);
    return { until: end.toISOString() };
  });
}

export async function stopTripModeAction(groupId: string) {
  return authed((user) => stopTripMode(user.id, groupId));
}

export async function dismissChargeAction(chargeId: string) {
  return authed((user) => dismissCharge(user.id, chargeId));
}
