import { addExpense, dialog, expectToast, setupGroup } from "./helpers";
import { expect, test } from "./fixtures";

test.describe("adding people you already know", () => {
  test("pick friends without typing emails: recent people first, search with chips, Enter and Backspace", async ({ page, browser }, info) => {
    // Ana shares "Flat" with Ben, Chloe and Dev, so they're all her friends.
    const { others } = await setupGroup(page, browser, info, "Flat", "Ana", "Ben", "Chloe", "Dev");
    const [ben, chloe, dev] = others;
    // Dev is who Ana split with most recently.
    await addExpense(page, { amount: "30", description: "Pizza", exclude: ["Ben", "Chloe"] });

    // New group: pick friends straight away; Dev comes first.
    await page.goto("/groups");
    await page.getByRole("button", { name: "New group" }).first().click();
    const create = dialog(page, "New group");
    await create.getByLabel("Group name").fill("Lisbon trip");
    const createList = create.getByRole("list", { name: "Your friends" });
    await expect(createList.getByRole("checkbox").first()).toHaveAccessibleName(`Add ${dev.name}`);
    // Type and press Enter: the top match is picked, the search clears, and it shows as a chip.
    const search = create.getByLabel("Search your friends");
    await search.fill("be");
    await expect(createList.getByRole("checkbox")).toHaveCount(1);
    await search.press("Enter");
    await expect(search).toHaveValue("");
    await expect(create.getByRole("button", { name: `Remove ${ben.name}` })).toBeVisible();
    await expect(createList.getByRole("checkbox", { name: `Add ${ben.name}` })).toBeChecked();
    // Backspace in the empty field removes the last pick; tick again from the list.
    await search.press("Backspace");
    await expect(create.getByRole("button", { name: `Remove ${ben.name}` })).toHaveCount(0);
    await createList.getByRole("checkbox", { name: `Add ${ben.name}` }).click();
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
    await list.getByText(dev.name, { exact: true }).click();
    await sheet.getByRole("button", { name: `Remove ${dev.name}` }).click();
    await expect(list.getByRole("checkbox", { name: `Add ${dev.name}` })).not.toBeChecked();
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
  });
});
