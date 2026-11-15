import { dialog, expectToast, nav, setupGroup } from "./helpers";
import { expect, test } from "./fixtures";

test.describe("adding people you already know", () => {
  test("Add member lists your friends who aren't in the group yet: tick and add", async ({ page, browser }, info) => {
    // Ana shares "Flat" with Ben, Chloe and Dev, so they're all her friends.
    const { others } = await setupGroup(page, browser, info, "Flat", "Ana", "Ben", "Chloe", "Dev");
    const [ben, chloe] = others;

    await page.goto("/groups");
    await page.getByRole("button", { name: "New group" }).first().click();
    const create = dialog(page, "New group");
    await create.getByLabel("Group name").fill("Lisbon trip");
    // New group: pick friends straight away.
    await create.getByRole("list", { name: "Your friends" }).getByRole("checkbox", { name: `Add ${ben.name}` }).click();
    await create.getByRole("button", { name: "Create group" }).click();
    await expectToast(page, "Group created");
    await expect(page.getByRole("heading", { level: 1, name: "Lisbon trip" })).toBeVisible();
    await expect(page.getByText("2 members")).toBeVisible();

    // Add member opens on the friends not in the group (Ben is already in it).
    await page.getByRole("button", { name: "Add member" }).first().click();
    const sheet = dialog(page, "Add member");
    const list = sheet.getByRole("list", { name: "Your friends" });
    await expect(list.getByRole("checkbox")).toHaveCount(2);
    await expect(list.getByRole("checkbox", { name: `Add ${ben.name}` })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Add people" })).toBeDisabled();
    await list.getByText(chloe.name, { exact: true }).click(); // the whole row toggles
    await sheet.getByRole("button", { name: "Add 1 person" }).click();
    await expectToast(page, "Member added");
    await expect(sheet).toBeHidden();
    await expect(page.getByText("3 members")).toBeVisible();

    // Someone new still goes by email, from the same sheet.
    await page.getByRole("button", { name: "Add member" }).first().click();
    await sheet.getByRole("button", { name: "Add by email" }).click();
    await expect(sheet.getByLabel("Email")).toBeVisible();
    await sheet.getByRole("button", { name: "Pick from your friends" }).click();
    await expect(sheet.getByRole("list", { name: "Your friends" }).getByRole("checkbox")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(nav(page)).toBeVisible();
  });
});
