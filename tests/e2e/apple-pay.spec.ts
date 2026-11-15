import type { APIRequestContext, Page } from "@playwright/test";
import { dialog, expectToast, expenseSheet, setupGroup } from "./helpers";
import { expect, test } from "./fixtures";

/** What the iPhone shortcut sends after an Apple Pay payment. */
function report(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  return request.post("/api/charges", { headers: { Authorization: `Bearer ${token}` }, data });
}

const toSplit = (page: Page) => page.getByRole("list", { name: "Purchases to split" });
const chargeRow = (page: Page, merchant: string) => toSplit(page).getByRole("listitem").filter({ hasText: merchant });

test("Apple Pay purchases on a trip: connect the iPhone, turn on trip mode, split or dismiss what arrives", async ({ page, browser, playwright }, info) => {
  const { url } = await setupGroup(page, browser, info, "Lisbon trip", "Ana", "Ben");
  // The shortcut calls from the phone, without the app's cookies.
  const phone = await playwright.request.newContext({ baseURL: info.project.use.baseURL });

  // Connect the iPhone: the token is shown once.
  await page.goto("/account#apple-pay");
  await page.getByRole("button", { name: "Connect your iPhone" }).click();
  const token = await page.getByLabel("Your token").inputValue();
  expect(token).toMatch(/^bs_/);
  await expect(page.getByText("How to set up your iPhone")).toBeVisible();

  expect((await report(phone, "bs_wrong", { amount: "$1", merchant: "X" })).status()).toBe(401);
  // Not on a trip: the purchase is dropped.
  const ignored = await report(phone, token, { amount: "$12.00", merchant: "Corner shop" });
  expect(ignored.status()).toBe(200);
  expect(await ignored.json()).toMatchObject({ status: "ignored" });

  // Turn on trip mode in the group (just for Ana).
  await page.goto(url);
  await page.getByRole("button", { name: "Turn on trip mode" }).click();
  const sheet = dialog(page, "Turn on trip mode");
  await expect(sheet.getByLabel("Until")).not.toHaveValue("");
  await sheet.getByRole("button", { name: "Turn on trip mode" }).click();
  await expectToast(page, "Trip mode on");
  await expect(page.getByText(/On until/)).toBeVisible();

  expect((await report(phone, token, { amount: "$42.10", merchant: "SQ *CAFE LISBOA", card: "Apple Card" })).status()).toBe(201);
  const bica = await report(phone, token, { amount: "9,50 €", merchant: "Bica" });
  expect(bica.status()).toBe(201);
  const bicaId = (await bica.json()).id as string;

  // Both wait in To split on Home.
  await page.goto("/home");
  await expect(toSplit(page).getByRole("listitem")).toHaveCount(2);
  await expect(chargeRow(page, "CAFE LISBOA")).toContainText("$42.10");
  await expect(chargeRow(page, "Bica")).toContainText("€9.50");
  await expect(page.getByText("Apple Pay purchases from Lisbon trip.")).toBeVisible();

  // Split one: the form starts with the purchase, split equally in the trip's group.
  await chargeRow(page, "CAFE LISBOA").getByRole("button", { name: "Split", exact: true }).click();
  const form = expenseSheet(page);
  await expect(form.getByLabel(/^Amount/)).toHaveValue("42.10");
  await expect(form.getByLabel("Description")).toHaveValue("CAFE LISBOA");
  await expect(form.getByLabel("Split with")).toHaveValue(/^g:/);
  await form.getByRole("button", { name: "Save expense" }).click();
  await expectToast(page, "Expense saved");
  await expect(chargeRow(page, "CAFE LISBOA")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("Ben owes you $21.05");

  // The push notification opens Home with the purchase's form already open.
  await page.goto(`/home?charge=${bicaId}`);
  const fromPush = expenseSheet(page);
  await expect(fromPush).toBeVisible();
  await expect(fromPush).toContainText("This was paid in EUR (€9.50), and Lisbon trip uses USD. Enter the amount in USD.");
  await expect(fromPush.getByLabel(/^Amount/)).toHaveValue("");
  await expect(page).toHaveURL(/\/home$/);
  await page.keyboard.press("Escape");

  // Dismiss the other: it's gone for good.
  await chargeRow(page, "Bica").getByRole("button", { name: "Dismiss Bica" }).click();
  await expect(chargeRow(page, "Bica")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(toSplit(page)).toHaveCount(0);

  // Turning trip mode off stops purchases being kept.
  await page.goto(url);
  await page.getByRole("button", { name: "Turn off" }).click();
  await expectToast(page, "Trip mode off");
  expect(await (await report(phone, token, { amount: "$3", merchant: "Kiosk" })).json()).toMatchObject({ status: "ignored" });
  await phone.dispose();
});
