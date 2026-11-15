/**
 * Reading the amount an iPhone shortcut reports for an Apple Pay purchase. Wallet formats it for
 * the phone's region and the payment's currency, so it can arrive as "$42.10", "42,10 €",
 * "1.234,56 €", "EUR 42.10", "CA$10.00" or a bare number. Amounts are stored as cents.
 */

export interface ChargeAmount {
  cents: number;
  /**
   * The currency the text named: an ISO code, or "$" for a bare dollar sign (US, Canadian or
   * Australian: decided against the trip's currency). Null when it named none.
   */
  currency: string | null;
}

const SYMBOLS: [RegExp, string][] = [
  [/US\$/i, "USD"],
  [/CA\$|C\$/i, "CAD"],
  [/AU\$|A\$/i, "AUD"],
  [/€/, "EUR"],
  [/£/, "GBP"],
  [/₹|\bRs\.?/i, "INR"],
  [/\$/, "$"],
];

const MAX_CENTS = 100_000_000_00;

export function parseChargeAmount(input: unknown): ChargeAmount | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    const cents = Math.round(input * 100);
    return cents > 0 && cents <= MAX_CENTS ? { cents, currency: null } : null;
  }
  if (typeof input !== "string") return null;
  const text = input.trim().slice(0, 64);
  // A refund ("-$5.00") isn't something to split.
  if (!text || /[-−]/.test(text)) return null;

  let currency: string | null = null;
  for (const [re, code] of SYMBOLS) {
    if (re.test(text)) {
      currency = code;
      break;
    }
  }
  const code = /\b([A-Z]{3})\b/.exec(text.toUpperCase());
  if (!currency && code) currency = code[1];

  // Keep digits and separators; spaces (incl. narrow no-break) and apostrophes group thousands.
  const number = text.replace(/[\s  ']/g, "").replace(/[^\d.,]/g, "");
  if (!/^\d[\d.,]*$/.test(number) && !/^[.,]\d{1,2}$/.test(number)) return null;

  // The last separator is the decimal point when one or two digits follow it; otherwise every
  // separator groups thousands ("1,234", "1.234.567").
  const last = Math.max(number.lastIndexOf("."), number.lastIndexOf(","));
  let whole = number;
  let frac = "";
  if (last >= 0 && /^\d{1,2}$/.test(number.slice(last + 1))) {
    whole = number.slice(0, last);
    frac = number.slice(last + 1);
  }
  const wholeDigits = whole.replace(/[.,]/g, "");
  if (whole && !/^\d{1,3}([.,]\d{3})*$|^\d+$/.test(whole)) return null;
  const cents = Number(wholeDigits || "0") * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) return null;
  return { cents, currency };
}

/**
 * The charge's currency against its trip's: a bare "$" counts as the trip's dollar when the trip
 * is in dollars (US, Canadian or Australian), and as US dollars otherwise.
 */
export function resolveChargeCurrency(reported: string | null, tripCurrency: string): string | null {
  if (reported !== "$") return reported;
  return ["USD", "CAD", "AUD"].includes(tripCurrency) ? tripCurrency : "USD";
}

/** Merchant names from some banks arrive as raw descriptors ("SQ *BLUE BOTTLE  "): tidy what's safe to tidy. */
export function tidyMerchant(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/^(SQ|TST|SP|PAYPAL|PP)\s*\*\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}
