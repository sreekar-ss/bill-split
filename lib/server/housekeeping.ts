import "server-only";
import { purgeCharges } from "./charges";
import { db } from "./db";

/**
 * Data minimisation, run daily by the cron route:
 * - throttling counters (keys contain IP addresses and emails) a day after their window ends;
 * - emailed links (password reset, verify, invite) 30 days after they were used or expired;
 * - Apple Pay purchases left unsplit for 14 days, and trip modes that have ended.
 */
export async function purgeExpiredRecords(now = new Date()) {
  const dayAgo = new Date(now.getTime() - 86400000);
  const monthAgo = new Date(now.getTime() - 30 * 86400000);
  const [rateLimits, resetTokens, emailTokens, charges] = await Promise.all([
    db.rateLimit.deleteMany({ where: { resetAt: { lt: dayAgo } } }),
    db.passwordResetToken.deleteMany({ where: { OR: [{ usedAt: { lt: monthAgo } }, { expiresAt: { lt: monthAgo } }] } }),
    db.emailToken.deleteMany({ where: { OR: [{ usedAt: { lt: monthAgo } }, { expiresAt: { lt: monthAgo } }] } }),
    purgeCharges(now),
  ]);
  return { rateLimits: rateLimits.count, resetTokens: resetTokens.count, emailTokens: emailTokens.count, ...charges };
}
