import { describe, expect, it } from "vitest";
import { db } from "@/lib/server/db";
import { addFriendByEmail } from "@/lib/server/friends";
import { addFriendsToGroup, archiveGroup, createGroup, getGroup } from "@/lib/server/groups";
import { registerUser } from "@/lib/server/users";

let n = 0;
async function user(name: string) {
  n += 1;
  const u = await registerUser({ name, email: `${name.toLowerCase()}.pick.${n}@test.dev`, password: "password123" }, { ip: `192.0.2.${150 + (n % 50)}` });
  await db.user.update({ where: { id: u.id }, data: { emailVerified: true } });
  return u;
}

describe("adding people from your friends list", () => {
  it("creates a group with picked friends, and adds more later; only your own friends", async () => {
    const [ana, ben, chloe, eve] = await Promise.all([user("Ana"), user("Ben"), user("Chloe"), user("Eve")]);
    for (const f of [ben, chloe]) await addFriendByEmail(ana.id, { email: f.email });

    const g = await createGroup(ana.id, { name: "Lisbon trip" }, [ben.id]);
    expect((await getGroup(ana.id, g.id)).members.map((m) => m.name).sort()).toEqual(["Ana", "Ben"]);

    // Eve isn't Ana's friend: an id alone can't add her.
    await expect(addFriendsToGroup(ana.id, g.id, [eve.id])).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createGroup(ana.id, { name: "Nope" }, [eve.id])).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Eve isn't in the group: she can't add people to it.
    await expect(addFriendsToGroup(eve.id, g.id, [ana.id])).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(addFriendsToGroup(ana.id, g.id, [])).rejects.toMatchObject({ code: "VALIDATION" });

    const r = await addFriendsToGroup(ana.id, g.id, [ben.id, chloe.id, chloe.id]);
    expect(r).toEqual({ added: [expect.objectContaining({ id: chloe.id, name: "Chloe" })], alreadyIn: 1 });
    expect((await getGroup(ana.id, g.id)).members).toHaveLength(3);

    // Deleted accounts and archived groups are refused.
    await db.user.update({ where: { id: chloe.id }, data: { status: "deleted" } });
    const g2 = await createGroup(ana.id, { name: "Flat" });
    await expect(addFriendsToGroup(ana.id, g2.id, [chloe.id])).rejects.toMatchObject({ code: "NOT_FOUND" });
    await archiveGroup(ana.id, g2.id);
    await expect(addFriendsToGroup(ana.id, g2.id, [ben.id])).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
