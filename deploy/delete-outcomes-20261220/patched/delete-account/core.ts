// Account deletion (GDPR Art. 17) as pure logic, testable with fakes.
// Order matters: public Storage objects are removed FIRST. If that fails the
// Auth user is kept, so the student can retry and no publicly reachable photo
// outlives the account. Deleting the Auth user cascades every database row
// that references the profile (listings, messages, memberships, reports filed,
// saved items, notices, quota ledgers).
import { HttpError } from "../_shared/http.ts";

export const CONFIRMATION_PHRASE = "DELETE MY ACCOUNT";
/** Deletion re-verifies the password on the server: a stolen access token alone cannot erase an account. */
export const BUCKETS = ["listing-media", "avatars"] as const;

export type StorageEntry = { name: string; id: string | null };
export interface DeleteAccountDeps {
  list(bucket: string, prefix: string, offset: number): Promise<StorageEntry[]>;
  remove(bucket: string, paths: string[]): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  /** Asked only after deleteUser failed: a lost answer does not mean a lost request. Throws if it cannot tell. */
  userExists(userId: string): Promise<boolean>;
  /** Rate-limited admission for password checks (false = too many attempts). */
  admitAttempt(userId: string): Promise<boolean>;
  /** True only if the password is correct for this email (checked against Supabase Auth). */
  verifyPassword(email: string, password: string): Promise<boolean>;
}

/** What is KNOWN about a failed deletion, so the app never claims more than happened. */
export type DeletionState = {
  /** Files confirmed removed (whole batches that Storage acknowledged). */
  filesRemoved: number;
  /** A remove call failed: some files of that batch may or may not be gone. */
  filesUncertain: boolean;
  /** false: the account still exists. null: nobody could tell; never shown as either. */
  accountDeleted: false | null;
};
/** An HttpError whose response carries extra, stable fields (`deletion`, `reason`). */
export class DetailedHttpError extends HttpError {
  constructor(status: number, code: string, message: string, readonly extra: Record<string, unknown>) {
    super(status, code, message);
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAGE = 100;
const MAX_OBJECTS = 5000;

/** Every object path under `<userId>/` in a bucket, folders expanded one level deep at a time. */
export async function collectUserObjects(deps: DeleteAccountDeps, bucket: string, userId: string): Promise<string[]> {
  const files: string[] = [];
  const folders = [userId];
  while (folders.length) {
    const prefix = folders.shift()!;
    for (let offset = 0; ; offset += PAGE) {
      const page = await deps.list(bucket, prefix, offset);
      for (const entry of page) {
        if (!entry.name || entry.name.includes("/") || entry.name === "." || entry.name === "..") continue;
        const path = `${prefix}/${entry.name}`;
        // Supabase Storage lists folders with id === null.
        if (entry.id === null) folders.push(path); else files.push(path);
        if (files.length > MAX_OBJECTS) throw new HttpError(503, "STORAGE_LIMIT", "Too many stored files; contact support");
      }
      if (page.length < PAGE) break;
    }
  }
  return files;
}

export async function deleteAccount(
  deps: DeleteAccountDeps,
  user: { id: string; email?: string | null },
  confirmation: unknown,
  password: unknown,
): Promise<{ removedObjects: number }> {
  if (!uuid.test(user.id)) throw new HttpError(400, "IDENTITY", "Invalid account");
  if (confirmation !== CONFIRMATION_PHRASE)
    throw new HttpError(400, "CONFIRMATION", `Type ${CONFIRMATION_PHRASE} to confirm`);
  // Both password failures keep the legacy code and text; `reason` tells them apart.
  if (typeof password !== "string" || password.length < 1 || password.length > 200 || !user.email)
    throw new DetailedHttpError(401, "REAUTH_REQUIRED", "Enter your password to confirm", { reason: "missing" });
  if (!(await deps.admitAttempt(user.id)))
    throw new HttpError(429, "RATE_LIMIT", "Too many attempts. Try again in an hour.");
  if (!(await deps.verifyPassword(user.email, password)))
    throw new DetailedHttpError(401, "REAUTH_REQUIRED", "That password did not work", { reason: "wrong" });
  // From here on, every failure reports exactly what is known to have happened. Legacy codes
  // and texts are kept where they are true, so deployed clients keep working.
  let removed = 0;
  const failed = (status: number, code: string, message: string, uncertain: boolean, accountDeleted: false | null = false) =>
    new DetailedHttpError(status, code, message, {
      deletion: { filesRemoved: removed, filesUncertain: uncertain, accountDeleted } satisfies DeletionState,
    });
  for (const bucket of BUCKETS) {
    let paths: string[];
    try {
      paths = await collectUserObjects(deps, bucket, user.id);
    } catch (err) {
      // Listing removes nothing. Before any removal the legacy text ("nothing was deleted")
      // is true; after one it is not.
      if (removed === 0 && err instanceof HttpError) throw failed(err.status, err.code, err.message, false);
      if (err instanceof HttpError && err.code === "STORAGE_LIMIT") throw failed(err.status, err.code, err.message, false);
      throw failed(503, "STORAGE", "Some files were removed, but the rest could not be listed; your account was not deleted; retry", false);
    }
    for (let i = 0; i < paths.length; i += PAGE) {
      const batch = paths.slice(i, i + PAGE);
      // Defence in depth: never remove anything outside the caller's prefix.
      if (!batch.every(p => p.startsWith(`${user.id}/`))) throw failed(500, "PATH", "Unexpected storage path", false);
      try {
        await deps.remove(bucket, batch);
      } catch {
        // A failed remove call may have removed part of its batch: uncertain.
        throw failed(503, "STORAGE", removed === 0
          ? "Could not remove stored files; your account was not deleted"
          : "Some files were removed, but not all; your account was not deleted; retry", true);
      }
      removed += batch.length;
    }
  }
  try {
    await deps.deleteUser(user.id);
  } catch {
    // The deletion may have gone through although its answer did not arrive. Ask before saying anything.
    const exists = await deps.userExists(user.id).catch(() => null);
    if (exists === false) return { removedObjects: removed };
    if (exists === null) throw failed(503, "ACCOUNT_UNCONFIRMED", "It could not be confirmed whether the account was deleted; check before trying again", false, null);
    // Only claim removed files when there were some (legacy text, kept for deployed clients).
    throw removed > 0
      ? failed(503, "AUTH", "Files were removed but the account could not be deleted; retry", false)
      : failed(503, "ACCOUNT_DELETE_FAILED", "The account could not be deleted and no files were removed; retry", false);
  }
  return { removedObjects: removed };
}
