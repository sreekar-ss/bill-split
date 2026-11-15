import { describe, expect, it } from "vitest";
import { parseChargeAmount, resolveChargeCurrency, tidyMerchant } from "@/lib/domain/charges";

describe("parseChargeAmount", () => {
  it.each<[unknown, number, string | null]>([
    ["$42.10", 4210, "$"],
    ["US$42.10", 4210, "USD"],
    ["CA$10.00", 1000, "CAD"],
    ["A$7.5", 750, "AUD"],
    ["€42,10", 4210, "EUR"],
    ["42,10 €", 4210, "EUR"],
    ["1.234,56 €", 123456, "EUR"],
    ["1 234,56 €", 123456, "EUR"],
    ["1 234,56 €", 123456, "EUR"],
    ["£5", 500, "GBP"],
    ["₹1,200", 120000, "INR"],
    ["EUR 42.10", 4210, "EUR"],
    ["42.10 eur", 4210, "EUR"],
    ["1,234.56", 123456, null],
    ["1,234", 123400, null],
    ["42.10", 4210, null],
    ["¥1,200", 120000, null],
    ["JPY 1,200", 120000, "JPY"],
    [42.1, 4210, null],
    [0.3, 30, null],
  ])("reads %j", (input, cents, currency) => expect(parseChargeAmount(input)).toEqual({ cents, currency }));

  it.each<unknown>(["", "abc", "-$5.00", "−5,00 €", "$0.00", 0, -3, Number.NaN, null, undefined, {}, "1.2.3,4,5", "12,3456", "$1,23,4"])(
    "rejects %j",
    (input) => expect(parseChargeAmount(input)).toBeNull(),
  );
});

describe("resolveChargeCurrency", () => {
  it("reads a bare dollar sign as the trip's dollar, otherwise US dollars", () => {
    expect(resolveChargeCurrency("$", "CAD")).toBe("CAD");
    expect(resolveChargeCurrency("$", "EUR")).toBe("USD");
    expect(resolveChargeCurrency("EUR", "USD")).toBe("EUR");
    expect(resolveChargeCurrency(null, "EUR")).toBeNull();
  });
});

describe("tidyMerchant", () => {
  it("drops payment-processor prefixes and stray whitespace", () => {
    expect(tidyMerchant("SQ *BLUE BOTTLE  ")).toBe("BLUE BOTTLE");
    expect(tidyMerchant("Café\nLisboa")).toBe("Café Lisboa");
    expect(tidyMerchant(42)).toBe("");
    expect(tidyMerchant("x".repeat(300))).toHaveLength(100);
  });
});
