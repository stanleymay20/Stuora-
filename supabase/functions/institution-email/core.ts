// Institution email verification: issue a one-time code and email it.
// The plaintext code exists only here and in the outgoing email. SQL receives
// a random salt and SHA-256(salt + ":" + code); confirm_institution_email()
// compares hashes. All eligibility, domain policy and rate limits are enforced
// in public.begin_institution_email_challenge() — this layer cannot widen them.
import { HttpError } from "../_shared/http.ts";

export type ChallengeStatus =
  | "sent" | "profile_required" | "suspended" | "invalid_email" | "unsupported_domain"
  | "not_student_domain" | "address_unavailable" | "rate_limited";

export type ChallengeResult = { status: ChallengeStatus; email?: string; institution?: string; grants_student?: boolean; deliver?: boolean };

export type InstitutionEmailDeps = {
  begin(userId: string, email: string, salt: string, hash: string): Promise<ChallengeResult>;
  send(message: { to: string; subject: string; text: string }): Promise<void>;
  random(bytes: Uint8Array): Uint8Array;
  /** Clock and timer; injectable for tests. */
  now?(): number;
  sleep?(ms: number): Promise<void>;
};

/** Every "sent" answer takes at least this long, whether or not an email was
 * actually sent, so response time does not reveal that an address is held
 * (security review F-06). SMTP submissions slower than this still stand out;
 * the residual is documented in docs/GISMATE_SECURITY_REVIEW.md. */
export const SENT_FLOOR_MS = 3_000;

const EMAIL = /^[^@\s"<>()\\,;:]{1,64}@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function normaliseEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || /[\x00-\x1f\x7f]/.test(email) || !EMAIL.test(email)) throw new HttpError(400, "EMAIL", "Enter a valid university email address");
  return email;
}

/** Uniform 8-digit code (rejection sampling, no modulo bias). */
export function generateCode(random: InstitutionEmailDeps["random"]): string {
  const limit = Math.floor(0x1_0000_0000 / 100_000_000) * 100_000_000;
  for (;;) {
    const b = random(new Uint8Array(4));
    const n = ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3];
    if (n < limit) return String(n % 100_000_000).padStart(8, "0");
  }
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

export async function hashCode(salt: string, code: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${code}`));
  return hex(new Uint8Array(digest));
}

export function verificationEmail(to: string, code: string, institution: string, grantsStudent: boolean) {
  // Both languages in every message: the server does not know the reader's app language.
  const lines = [
    "Hallo,",
    "",
    `dein GISMATE-Bestätigungscode lautet: ${code}`,
    "",
    `Gib ihn innerhalb von 15 Minuten in der GISMATE-App ein. So bestätigst du, dass du unter ${to} (${institution}) E-Mails empfangen kannst.`,
    grantsStudent
      ? "Danach gilt dein GISMATE-Konto ein Jahr lang als verifiziertes Studierendenkonto."
      : "Das bestätigt nur die Adresse. Der Studierendenstatus an dieser Einrichtung wird gesondert geprüft.",
    "",
    "Wenn du das nicht angefordert hast, ignoriere diese E-Mail. Ohne dein GISMATE-Konto kann niemand den Code verwenden.",
    "GISMATE fragt dich nie per Telefon, Chat oder E-Mail nach diesem Code.",
    "",
    "----------",
    "",
    "Hello,",
    "",
    `Your GISMATE verification code is: ${code}`,
    "",
    `Enter it in the GISMATE app within 15 minutes to confirm that you can receive email at ${to} (${institution}).`,
    grantsStudent
      ? "Once confirmed, your GISMATE account is marked as a verified student for one year."
      : "This confirms the address only. Student status at this institution needs a separate review.",
    "",
    "If you did not ask for this, ignore this email. Nobody can use the code without your GISMATE account.",
    "GISMATE will never ask you for this code by phone, chat or email.",
  ];
  return { to, subject: "GISMATE: Code / Your verification code", text: lines.join("\r\n") };
}

// Statuses that would reveal whether someone else verified an address share one message.
const UNAVAILABLE = "We can't verify this address. If your university is missing, request it in the app.";

export async function startVerification(deps: InstitutionEmailDeps, userId: string, rawEmail: unknown) {
  const now = deps.now ?? (() => performance.now());
  const sleep = deps.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const started = now();
  const pad = async () => { const left = SENT_FLOOR_MS - (now() - started); if (left > 0) await sleep(left); };
  const email = normaliseEmail(rawEmail);
  const code = generateCode(deps.random);
  const salt = hex(deps.random(new Uint8Array(16)));
  const result = await deps.begin(userId, email, salt, await hashCode(salt, code));
  switch (result.status) {
    case "sent":
      // deliver=false: the address is unavailable (held by another account or
      // blocked). The caller gets the identical answer and nothing is sent,
      // so the endpoint cannot be used to find out who verified an address.
      if (result.deliver === false) {
        await pad();
        return { status: "sent" as const, institution: result.institution ?? null, grantsStudent: result.grants_student === true };
      }
      try {
        await deps.send(verificationEmail(result.email ?? email, code, result.institution ?? "your institution",
          result.grants_student === true));
      } catch {
        throw new HttpError(503, "MAIL", "The verification email could not be sent. Try again in a few minutes.");
      }
      await pad();
      return { status: "sent" as const, institution: result.institution ?? null, grantsStudent: result.grants_student === true };
    case "invalid_email": throw new HttpError(400, "EMAIL", "Enter a valid university email address");
    case "unsupported_domain":
    case "address_unavailable": throw new HttpError(422, "UNAVAILABLE", UNAVAILABLE);
    case "not_student_domain": throw new HttpError(422, "STAFF_DOMAIN", "This domain is for university staff and cannot confirm student status.");
    case "rate_limited": throw new HttpError(429, "RATE_LIMITED", "Too many codes requested. Try again later.");
    case "suspended": throw new HttpError(403, "SUSPENDED", "Suspended accounts cannot verify a university email.");
    case "profile_required": throw new HttpError(403, "PROFILE", "Confirm your GISMATE email and create your profile first.");
    default: throw new HttpError(503, "UNAVAILABLE", "Verification is temporarily unavailable");
  }
}

// ---------------------------------------------------------------------------
// Minimal SMTP submission over implicit TLS (port 465). Supabase Edge blocks
// outbound 25 and 587, so STARTTLS submission is not an option there.
export type SmtpConfig = { host: string; port: number; username: string; password: string; from: string };
export type SmtpConnection = {
  write(data: Uint8Array): Promise<number>;
  read(buffer: Uint8Array): Promise<number | null>;
  close(): void;
};

export function smtpConfig(env: (name: string) => string | undefined): SmtpConfig | null {
  const host = env("GISMATE_SMTP_HOST")?.trim(), username = env("GISMATE_SMTP_USER")?.trim();
  const password = env("GISMATE_SMTP_PASSWORD"), from = env("GISMATE_MAIL_FROM")?.trim();
  const port = Number(env("GISMATE_SMTP_PORT") ?? "465");
  if (!host || !username || !password || !from || port !== 465) return null;
  if (!/^[a-z0-9.-]+$/i.test(host) || !validSender(from) || /[\0\r\n]/.test(username + password)) return null;
  return { host, port, username, password, from };
}

function address(from: string): string {
  const m = from.match(/<([^<>\s]+)>$/);
  return m ? m[1] : from;
}

function validSender(from: string): boolean {
  const mailbox = address(from);
  if (mailbox.length > 254 || !EMAIL.test(mailbox.toLowerCase()) || /[\x00-\x1f\x7f]/.test(from)) return false;
  return from === mailbox || /^[^<>,;:]*<[^<>]+>$/.test(from);
}

export function encodeMessage(cfg: SmtpConfig, msg: { to: string; subject: string; text: string }, date = new Date(), id = crypto.randomUUID()): string {
  if (!validSender(cfg.from) || /[\x00-\x1f\x7f]/.test(msg.to + msg.subject) || msg.to.length > 254 || !EMAIL.test(msg.to)) throw new Error("unsafe header");
  const body = msg.text.replace(/\r?\n/g, "\r\n").split("\r\n").map(l => (l.startsWith(".") ? "." + l : l)).join("\r\n");
  return [
    `From: ${cfg.from}`,
    `To: <${msg.to}>`,
    `Subject: ${msg.subject}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${id}@${address(cfg.from).split("@")[1]}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "Auto-Submitted: auto-generated",
    "",
    body,
  ].join("\r\n");
}

export async function smtpSend(conn: SmtpConnection, cfg: SmtpConfig, msg: { to: string; subject: string; text: string }) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  let pending = "";
  async function reply(): Promise<{ code: number; text: string }> {
    for (;;) {
      const lines = pending.split("\r\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (!/^\d{3}[ -]/.test(lines[i]) || lines[i].slice(0, 3) !== lines[0].slice(0, 3)) {
          throw new Error("Malformed SMTP reply");
        }
        if (lines[i][3] === " ") {
          // No pipelining. A reply for a command we haven't sent is invalid.
          if (lines.length !== i + 2 || lines[i + 1] !== "" || pending.length > 16_384) {
            throw new Error("Unexpected SMTP reply");
          }
          const text = lines.slice(0, i + 1).join("\n");
          pending = lines.slice(i + 1).join("\r\n");
          return { code: Number(lines[i].slice(0, 3)), text };
        }
      }
      if (pending.length > 16_384) throw new Error("SMTP reply too long");
      const buf = new Uint8Array(4096);
      const n = await conn.read(buf);
      if (n === null) throw new Error("SMTP connection closed");
      pending += dec.decode(buf.subarray(0, n));
    }
  }
  async function command(line: string | null, expect: number[]) {
    if (line !== null) {
      const data = enc.encode(line + "\r\n");
      let off = 0;
      while (off < data.length) {
        const written = await conn.write(data.subarray(off));
        if (written <= 0) throw new Error("SMTP write failed");
        off += written;
      }
    }
    const r = await reply();
    if (!expect.includes(r.code)) throw new Error(`SMTP ${r.code}`);
    return r;
  }
  try {
    const message = encodeMessage(cfg, msg);
    await command(null, [220]);
    const hello = await command("EHLO [127.0.0.1]", [250]);
    const supported = hello.text.split("\n").slice(1).some(line =>
      /^250[ -]AUTH[ =]/i.test(line) && line.slice(9).toUpperCase().split(/\s+/).includes("PLAIN")
    );
    if (!supported) throw new Error("SMTP relay does not advertise AUTH PLAIN");
    const plain = btoa(String.fromCharCode(...enc.encode(`\u0000${cfg.username}\u0000${cfg.password}`)));
    await command(`AUTH PLAIN ${plain}`, [235]);
    await command(`MAIL FROM:<${address(cfg.from)}>`, [250]);
    await command(`RCPT TO:<${msg.to}>`, [250, 251]);
    await command("DATA", [354]);
    await command(message + "\r\n.", [250]);
    await command("QUIT", [221]).catch(() => undefined);
  } finally {
    conn.close();
  }
}
