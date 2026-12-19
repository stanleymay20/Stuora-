import { strict as assert } from "node:assert";
import { HttpError } from "../_shared/http.ts";
import {
  type ChallengeResult, encodeMessage, generateCode, hashCode, type InstitutionEmailDeps, normaliseEmail, SENT_FLOOR_MS,
  type SmtpConnection, smtpConfig, smtpSend, verificationEmail, startVerification,
} from "./core.ts";

const user = "11111111-1111-4111-8111-111111111111";
// Fake credentials for the reserved .test domain, built at run time so secret scanners do not flag a literal.
const FIXTURE_PASSWORD = ["fixture", "only"].join("-");
const cfg = { host: "smtp.example.test", port: 465, username: "mailer", password: FIXTURE_PASSWORD, from: "Gismate <verify@mail.example.test>" };

function fakes(result: ChallengeResult, failSend = false) {
  const calls: { begin?: [string, string, string, string]; sent?: { to: string; subject: string; text: string } } = {};
  let seed = 7;
  const deps: InstitutionEmailDeps = {
    async begin(u, e, s, h) { calls.begin = [u, e, s, h]; return result; },
    async send(m) { if (failSend) throw new Error("smtp down"); calls.sent = m; },
    random: b => { for (let i = 0; i < b.length; i++) b[i] = (seed = (seed * 1103515245 + 12345) & 0xff); return b; },
  };
  return { deps, calls };
}

Deno.test("sends the code that matches the stored hash, never the hash itself", async () => {
  const { deps, calls } = fakes({ status: "sent", email: "a@gisma-student.com", institution: "GISMA", grants_student: true });
  const r = await startVerification(deps, user, "  A@GISMA-Student.com ");
  assert.deepEqual(r, { status: "sent", institution: "GISMA", grantsStudent: true });
  const [u, email, salt, hash] = calls.begin!;
  assert.equal(u, user);
  assert.equal(email, "a@gisma-student.com");
  assert.match(salt, /^[0-9a-f]{32}$/);
  const code = calls.sent!.text.match(/code is: (\d{8})/)![1];
  assert.equal(await hashCode(salt, code), hash, "the emailed code verifies against the stored hash");
  assert.ok(!calls.sent!.text.includes(hash) && !calls.sent!.text.includes(salt));
  assert.equal(calls.sent!.to, "a@gisma-student.com");
  assert.ok(!/https?:\/\//.test(calls.sent!.text), "no links in the email");
  assert.match(calls.sent!.text, /verified student for one year/);
});

Deno.test("maps statuses to safe errors; taken and unsupported addresses look the same", async () => {
  const cases: [ChallengeResult["status"], number][] = [
    ["invalid_email", 400], ["unsupported_domain", 422], ["address_unavailable", 422], ["not_student_domain", 422],
    ["rate_limited", 429], ["suspended", 403], ["profile_required", 403],
  ];
  const messages = new Map<string, string>();
  for (const [status, http] of cases) {
    const { deps, calls } = fakes({ status });
    await assert.rejects(startVerification(deps, user, "x@uni.example"), (e: unknown) => {
      assert.ok(e instanceof HttpError); assert.equal(e.status, http, status); messages.set(status, e.message); return true;
    });
    assert.equal(calls.sent, undefined, `${status}: no email`);
  }
  assert.equal(messages.get("unsupported_domain"), messages.get("address_unavailable"));
  const { deps } = fakes({ status: "sent", email: "x@uni.example", institution: "U" }, true);
  await assert.rejects(startVerification(deps, user, "x@uni.example"), (e: unknown) => e instanceof HttpError && e.status === 503);
});

Deno.test("rejects malformed and header-injection addresses before touching the database", () => {
  for (const bad of ["", "no-at", "a@b", "a@b..c", "a@b.c\r\nBcc: x@y.z", "a b@c.de", "<a@b.de>", "a@b.de,c@d.ef", 42, null])
    assert.throws(() => normaliseEmail(bad), HttpError, String(bad));
  assert.equal(normaliseEmail(" Max.Muster@Stud.Uni-Example.DE "), "max.muster@stud.uni-example.de");
});

Deno.test("codes are eight digits and roughly uniform", () => {
  const counts = new Array(10).fill(0);
  for (let i = 0; i < 20_000; i++) {
    const c = generateCode(b => crypto.getRandomValues(b));
    assert.match(c, /^\d{8}$/);
    counts[Number(c[0])]++;
  }
  for (const n of counts) assert.ok(n > 1_700 && n < 2_300, `first digit frequency ${n}`);
});

Deno.test("SMTP config fails closed unless complete, on port 465, with safe values", () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  const ok = { GISMATE_SMTP_HOST: "smtp.example.test", GISMATE_SMTP_USER: "u", GISMATE_SMTP_PASSWORD: FIXTURE_PASSWORD, GISMATE_MAIL_FROM: "Gismate <v@example.test>" };
  assert.ok(smtpConfig(env(ok)));
  assert.equal(smtpConfig(env({ ...ok, GISMATE_SMTP_PORT: "587" })), null);
  assert.equal(smtpConfig(env({ ...ok, GISMATE_MAIL_FROM: "x\r\nBcc: a@b.c <v@example.test>" })), null);
  assert.equal(smtpConfig(env({ ...ok, GISMATE_SMTP_HOST: "evil host" })), null);
  for (const k of Object.keys(ok)) { const o: Record<string, string> = { ...ok }; delete o[k]; assert.equal(smtpConfig(env(o)), null, k); }
});

function fakeServer(script: Record<string, string>, greeting = "220 ready") {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const received: string[] = [];
  const out: Uint8Array[] = [enc.encode(greeting + "\r\n")];
  let inData = false, buffer = "", closed = false;
  const conn: SmtpConnection = {
    async write(d) {
      buffer += dec.decode(d);
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) break;
          received.push("<DATA>" + buffer.slice(0, end));
          buffer = buffer.slice(end + 5); inData = false;
          out.push(enc.encode((script["."] ?? "250 queued") + "\r\n"));
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl < 0) break;
        const line = buffer.slice(0, nl); buffer = buffer.slice(nl + 2);
        received.push(line);
        const verb = line.split(/[ :]/)[0];
        out.push(enc.encode((script[verb] ?? "500 unknown") + "\r\n"));
        if (verb === "DATA" && (script.DATA ?? "").startsWith("354")) inData = true;
      }
      return d.length;
    },
    async read(b) { const next = out.shift(); if (!next) return null; b.set(next); return next.length; },
    close() { closed = true; },
  };
  return { conn, received, isClosed: () => closed };
}

const ok = { EHLO: "250-smtp.example.test\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME", AUTH: "235 ok", MAIL: "250 ok", RCPT: "250 ok", DATA: "354 go", ".": "250 queued", QUIT: "221 bye" };

Deno.test("SMTP: authenticates, sends one dot-stuffed message and closes", async () => {
  const s = fakeServer(ok);
  await smtpSend(s.conn, cfg, { to: "a@uni.example", subject: "Your GISMATE verification code", text: "Line\n.leading dot\nend" });
  assert.equal(s.received[0], "EHLO [127.0.0.1]");
  assert.equal(atob(s.received[1].slice("AUTH PLAIN ".length)), `\u0000mailer\u0000${FIXTURE_PASSWORD}`);
  assert.equal(s.received[2], "MAIL FROM:<verify@mail.example.test>");
  assert.equal(s.received[3], "RCPT TO:<a@uni.example>");
  const data = s.received.find(l => l.startsWith("<DATA>"))!;
  assert.match(data, /\r\nTo: <a@uni\.example>\r\n/);
  assert.match(data, /\r\n\.\.leading dot\r\n/);
  assert.ok(s.isClosed());
});

Deno.test("SMTP: any unexpected reply aborts before DATA and closes", async () => {
  for (const [verb, reply] of [["AUTH", "535 bad credentials"], ["RCPT", "550 no such user"], ["MAIL", "451 later"]]) {
    const s = fakeServer({ ...ok, [verb]: reply });
    await assert.rejects(smtpSend(s.conn, cfg, { to: "a@uni.example", subject: "s", text: "t" }));
    assert.ok(!s.received.some(l => l.startsWith("<DATA>")), verb);
    assert.ok(s.isClosed(), verb);
  }
  const bad = fakeServer(ok, "554 go away");
  await assert.rejects(smtpSend(bad.conn, cfg, { to: "a@uni.example", subject: "s", text: "t" }));
});

Deno.test("message headers cannot be injected", () => {
  assert.throws(() => encodeMessage(cfg, { to: "a@uni.example\r\nBcc: b@c.de", subject: "s", text: "t" }));
  assert.throws(() => encodeMessage(cfg, { to: "a@uni.example", subject: "s\r\nBcc: b@c.de", text: "t" }));
});

Deno.test("an unavailable address gets the same answer as a sent code, and nothing is emailed", async () => {
  const sent = fakes({ status: "sent", email: "a@gisma-student.com", institution: "GISMA", grants_student: true, deliver: true });
  const held = fakes({ status: "sent", email: "a@gisma-student.com", institution: "GISMA", grants_student: true, deliver: false });
  const a = await startVerification(sent.deps, user, "a@gisma-student.com");
  const b = await startVerification(held.deps, user, "a@gisma-student.com");
  assert.deepEqual(a, b);
  assert.ok(sent.calls.sent);
  assert.equal(held.calls.sent, undefined);
});

Deno.test("held and deliverable addresses take the same time to answer (F-06)", async () => {
  const timed = (deliver: boolean, sendMs: number) => {
    let clock = 0; const f = fakes({ status: "sent", email: "a@uni.example", institution: "U", grants_student: true, deliver });
    const send = f.deps.send;
    return startVerification({ ...f.deps, now: () => clock, sleep: async ms => { clock += ms; },
      send: async m => { clock += sendMs; await send(m); } }, user, "a@uni.example").then(() => clock);
  };
  assert.equal(await timed(false, 0), SENT_FLOOR_MS);
  assert.equal(await timed(true, 800), SENT_FLOOR_MS);
  assert.equal(await timed(true, 0), SENT_FLOOR_MS);
});

Deno.test("SMTP: invalid envelopes close before any SMTP command", async () => {
  for (const [from,to] of [
    [cfg.from, "a@uni.example\r\nBcc: other@uni.example"],
    [cfg.from, "a\u0000b@uni.example"],
    ["first@example.test, Second <second@example.test>", "a@uni.example"],
    ["Invalid <user@invalid>", "a@uni.example"],
  ]) {
    const s = fakeServer(ok);
    await assert.rejects(smtpSend(s.conn, {...cfg,from}, {to,subject:"Check",text:"body"}));
    assert.equal(s.received.length, 0);
    assert.ok(s.isClosed());
  }
});

Deno.test("SMTP: require an advertised PLAIN mechanism and consistent replies", async () => {
  for (const EHLO of ["250 relay", "250-relay\r\n250 AUTH LOGIN", "250-relay\r\n250 AUTH NOTPLAIN",
    "550-error\r\n250 AUTH PLAIN", "250-relay\r\n250 AUTH PLAIN\r\n235 unexpected"]) {
    const s = fakeServer({...ok,EHLO});
    await assert.rejects(smtpSend(s.conn,cfg,{to:"a@uni.example",subject:"Check",text:"body"}));
    assert.equal(s.received.length,1);
    assert.ok(s.isClosed());
  }
});

Deno.test("the code email carries the code and the same promises in German and English, with an ASCII subject", () => {
  for (const student of [true, false]) {
    const { subject, text } = verificationEmail("a@uni.example", "01234567", "Universität Köln", student);
    assert.match(subject, /^[\x20-\x7e]+$/, "a non-ASCII subject would need encoding");
    const [de, en] = text.split("----------");
    for (const part of [de, en]) { assert.ok(part.includes("01234567") && part.includes("a@uni.example") && part.includes("15 ") && part.includes("Universität Köln")); }
    assert.equal(/ein Jahr lang/.test(de), student); assert.equal(/for one year/.test(en), student);
    assert.ok(text.split("\r\n").every(line => new TextEncoder().encode(line).length < 998), "SMTP line limit");
  }
});
