import { strict as assert } from "node:assert";
import { CONFIRMATION_PHRASE, deleteAccount, type DeleteAccountDeps } from "./core.ts";

const user = "11111111-1111-4111-8111-111111111111";
const me = { id: user, email: "alice@example.test" };
const PASSWORD = "correct horse";

function fakes(tree: Record<string, Record<string, { name: string; id: string | null }[]>>, fail: Partial<Record<"remove" | "deleteUser" | "limit", boolean>> = {}, after: boolean | "unknown" = true) {
  const calls: string[] = [];
  const deps: DeleteAccountDeps = {
    async list(bucket, prefix, offset) {
      const all = tree[bucket]?.[prefix] ?? [];
      return all.slice(offset, offset + 100);
    },
    async remove(bucket, paths) { calls.push(`remove:${bucket}:${paths.join(",")}`); if (fail.remove) throw new Error("storage down"); },
    async deleteUser(id) { calls.push(`deleteUser:${id}`); if (fail.deleteUser) throw new Error("auth down"); },
    async userExists(id) { calls.push(`exists:${id}`); if (after === "unknown") throw new Error("auth down"); return after; },
    async admitAttempt() { calls.push("attempt"); return (fail as { limit?: boolean }).limit !== true; },
    async verifyPassword(email, password) { return email === me.email && password === PASSWORD; },
  };
  return { deps, calls };
}

Deno.test("removes every object under the user's prefix, then deletes the Auth user", async () => {
  const listing = "22222222-2222-4222-8222-222222222222";
  const { deps, calls } = fakes({
    "listing-media": {
      [user]: [{ name: listing, id: null }],
      [`${user}/${listing}`]: [{ name: "a.webp", id: "x" }, { name: "b.webp", id: "y" }],
    },
    "avatars": { [user]: [{ name: "avatar", id: "z" }] },
  });
  const result = await deleteAccount(deps, me, CONFIRMATION_PHRASE, PASSWORD);
  assert.equal(result.removedObjects, 3);
  assert.deepEqual(calls, [
    "attempt",
    `remove:listing-media:${user}/${listing}/a.webp,${user}/${listing}/b.webp`,
    `remove:avatars:${user}/avatar`,
    `deleteUser:${user}`,
  ]);
});

Deno.test("requires the exact phrase and the password, verified server-side and rate-limited", async () => {
  const { deps, calls } = fakes({});
  await assert.rejects(deleteAccount(deps, me, "delete", PASSWORD), { code: "CONFIRMATION" });
  await assert.rejects(deleteAccount(deps, me, CONFIRMATION_PHRASE, undefined), { code: "REAUTH_REQUIRED" });
  await assert.rejects(deleteAccount(deps, { id: user, email: null }, CONFIRMATION_PHRASE, PASSWORD), { code: "REAUTH_REQUIRED" });
  // A stolen access token without the password cannot delete the account.
  await assert.rejects(deleteAccount(deps, me, CONFIRMATION_PHRASE, "guess"), { code: "REAUTH_REQUIRED" });
  assert.ok(!calls.some(c => c.startsWith("remove") || c.startsWith("deleteUser")));
  const limited = fakes({}, { limit: true });
  await assert.rejects(deleteAccount(limited.deps, me, CONFIRMATION_PHRASE, PASSWORD), { code: "RATE_LIMIT" });
});

Deno.test("a storage failure keeps the account so no public file outlives it", async () => {
  const { deps, calls } = fakes({ "avatars": { [user]: [{ name: "avatar", id: "z" }] } }, { remove: true });
  await assert.rejects(deleteAccount(deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.ok(!calls.some(c => c.startsWith("deleteUser")));
});

Deno.test("ignores traversal-shaped names and paginates large folders", async () => {
  const many = Array.from({ length: 230 }, (_, i) => ({ name: `p${i}.webp`, id: String(i) }));
  const { deps, calls } = fakes({
    "listing-media": { [user]: [{ name: "..", id: null }, { name: "a/b", id: "q" }, ...many] },
  });
  const result = await deleteAccount(deps, me, CONFIRMATION_PHRASE, PASSWORD);
  assert.equal(result.removedObjects, 230);
  assert.equal(calls.filter(c => c.startsWith("remove:listing-media")).length, 3);
  assert.ok(calls.every(c => !c.includes("..") && !c.includes("a/b")));
});

// Round 2 (Codex): a failure never claims more than is known.
type Deletion = { filesRemoved: number; filesUncertain: boolean; accountDeleted: false };
async function failure(p: Promise<unknown>) {
  try { await p; } catch (err) { return err as { status: number; code: string; message: string; extra: { deletion?: Deletion; reason?: string } }; }
  throw new Error("expected a failure");
}
function tree(files: number, bucket = "listing-media") {
  return { [bucket]: { [user]: Array.from({ length: files }, (_, i) => ({ name: `f${i}.webp`, id: String(i) })) } };
}

Deno.test("account delete failing with zero files removed does not claim files were removed", async () => {
  const { deps } = fakes({}, { deleteUser: true });
  const err = await failure(deleteAccount(deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.equal(err.code, "ACCOUNT_DELETE_FAILED");
  assert.doesNotMatch(err.message, /Files were removed/);
  assert.deepEqual(err.extra.deletion, { filesRemoved: 0, filesUncertain: false, accountDeleted: false });
});

Deno.test("account delete failing after files were removed keeps the legacy code and text, with the count", async () => {
  const { deps } = fakes(tree(3), { deleteUser: true });
  const err = await failure(deleteAccount(deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.equal(err.code, "AUTH");
  assert.equal(err.message, "Files were removed but the account could not be deleted; retry");
  assert.deepEqual(err.extra.deletion, { filesRemoved: 3, filesUncertain: false, accountDeleted: false });
});

Deno.test("a remove failure is uncertain; earlier whole batches are counted as removed", async () => {
  // First batch fails: nothing confirmed, legacy text, uncertain.
  const first = fakes(tree(5), { remove: true });
  const a = await failure(deleteAccount(first.deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.deepEqual([a.code, a.message], ["STORAGE", "Could not remove stored files; your account was not deleted"]);
  assert.deepEqual(a.extra.deletion, { filesRemoved: 0, filesUncertain: true, accountDeleted: false });
  assert.ok(!first.calls.some(c => c.startsWith("deleteUser")));
  // Second batch fails after the first (100 files) succeeded.
  const second = fakes(tree(150));
  let removes = 0;
  const remove = second.deps.remove;
  second.deps.remove = async (bucket, paths) => { if (++removes === 2) throw new Error("storage down"); return remove(bucket, paths); };
  const b = await failure(deleteAccount(second.deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.equal(b.code, "STORAGE");
  assert.match(b.message, /Some files were removed, but not all/);
  assert.deepEqual(b.extra.deletion, { filesRemoved: 100, filesUncertain: true, accountDeleted: false });
  assert.ok(!second.calls.some(c => c.startsWith("deleteUser")));
});

Deno.test("a listing failure says 'nothing was deleted' only when nothing was", async () => {
  const before = fakes(tree(2));
  before.deps.list = async () => { throw Object.assign(new Error("Could not list stored files; nothing was deleted"), { status: 503, code: "STORAGE" }); };
  // A plain Error is not an HttpError: reported as a listing failure after 0 removals.
  const a = await failure(deleteAccount(before.deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.equal(a.extra.deletion?.filesRemoved, 0);
  // Avatars listing fails after listing-media files were removed.
  const after = fakes(tree(2));
  const list = after.deps.list;
  after.deps.list = async (bucket, prefix, offset) => { if (bucket === "avatars") throw new Error("down"); return list(bucket, prefix, offset); };
  const b = await failure(deleteAccount(after.deps, me, CONFIRMATION_PHRASE, PASSWORD));
  assert.equal(b.code, "STORAGE");
  assert.doesNotMatch(b.message, /nothing was deleted/);
  assert.deepEqual(b.extra.deletion, { filesRemoved: 2, filesUncertain: false, accountDeleted: false });
  assert.ok(!after.calls.some(c => c.startsWith("deleteUser")));
});

Deno.test("both password failures keep REAUTH_REQUIRED and add a stable reason; safeguards unchanged", async () => {
  const { deps, calls } = fakes(tree(1));
  const missing = await failure(deleteAccount(deps, me, CONFIRMATION_PHRASE, ""));
  assert.deepEqual([missing.code, missing.extra.reason], ["REAUTH_REQUIRED", "missing"]);
  const wrong = await failure(deleteAccount(deps, me, CONFIRMATION_PHRASE, "guess"));
  assert.deepEqual([wrong.code, wrong.message, wrong.extra.reason], ["REAUTH_REQUIRED", "That password did not work", "wrong"]);
  // The rate limit still applies before the password check; nothing was removed.
  assert.equal(calls.filter(c => c === "attempt").length, 1);
  assert.ok(!calls.some(c => c.startsWith("remove") || c.startsWith("deleteUser")));
});

Deno.test("a lost answer from Auth is checked: gone is a success, unknown is said to be unknown", async () => {
  const tree = { "avatars": { [user]: [{ name: "avatar", id: "z" }] } };
  const gone = fakes(tree, { deleteUser: true }, false);
  assert.deepEqual(await deleteAccount(gone.deps, me, CONFIRMATION_PHRASE, PASSWORD), { removedObjects: 1 });
  assert.equal(gone.calls.at(-1), `exists:${user}`);
  for (const t of [tree, {}]) await assert.rejects(deleteAccount(fakes(t, { deleteUser: true }, "unknown").deps, me, CONFIRMATION_PHRASE, PASSWORD),
    (e: { code: string; message: string; extra: { deletion: { accountDeleted: unknown } } }) => e.code === "ACCOUNT_UNCONFIRMED" && e.extra.deletion.accountDeleted === null && !/was not deleted|could not be deleted/.test(e.message));
  await assert.rejects(deleteAccount(fakes(tree, { deleteUser: true }, true).deps, me, CONFIRMATION_PHRASE, PASSWORD),
    (e: { extra: { deletion: { accountDeleted: unknown } } }) => e.extra.deletion.accountDeleted === false);
  // Nobody is asked when nothing went wrong.
  const fine = fakes(tree); await deleteAccount(fine.deps, me, CONFIRMATION_PHRASE, PASSWORD); assert.ok(!fine.calls.some(c => c.startsWith("exists")));
});
