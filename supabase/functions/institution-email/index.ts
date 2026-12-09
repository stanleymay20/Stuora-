// POST /functions/v1/institution-email  { "email": "name@university.example" }
// Requires a valid user JWT (verify_jwt=true). Sends a one-time code to the
// institutional address; the app confirms it with the confirm_institution_email RPC.
// Fails closed (503) until the GISMATE_SMTP_* and GISMATE_MAIL_FROM secrets are set.
import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { allowedOrigins, bearer, corsHeaders, HttpError, json, preflight, readJson } from "../_shared/http.ts";
import { type ChallengeResult, type InstitutionEmailDeps, smtpConfig, smtpSend, startVerification } from "./core.ts";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const origins = allowedOrigins(Deno.env.get("STUORA_ALLOWED_WEB_ORIGINS"));
if (!url || !anonKey || !serviceKey) throw new Error("institution-email is missing Supabase configuration");
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const smtp = smtpConfig(name => Deno.env.get(name));

const deps: InstitutionEmailDeps = {
  async begin(userId, email, salt, hash) {
    const { data, error } = await admin.rpc("begin_institution_email_challenge",
      { p_user: userId, p_email: email, p_code_salt: salt, p_code_hash: hash });
    if (error || !data || typeof (data as ChallengeResult).status !== "string") {
      throw new HttpError(503, "UNAVAILABLE", "Verification is temporarily unavailable");
    }
    return data as ChallengeResult;
  },
  async send(message) {
    if (!smtp) throw new Error("SMTP not configured");
    // One deadline covers TCP/TLS connect and the whole SMTP exchange.
    let conn: Deno.TlsConn | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { try { conn?.close(); } catch { /* closed */ } reject(new Error("SMTP timeout")); }, 20_000);
    });
    try {
      conn = await Promise.race([Deno.connectTls({ hostname: smtp.host, port: smtp.port }), deadline]);
      await Promise.race([smtpSend(conn, smtp, message), deadline]);
    } finally { clearTimeout(timer); }
  },
  random: bytes => crypto.getRandomValues(bytes),
};

Deno.serve(async req => {
  const early = preflight(req, origins);
  if (early) return early;
  const cors = corsHeaders(req.headers.get("Origin"), origins);
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD", "Unsupported method");
    if (!smtp) throw new HttpError(503, "NOT_CONFIGURED", "University email verification is not available yet");
    const token = bearer(req);
    const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error } = await userClient.auth.getUser(token);
    if (error || !user) throw new HttpError(401, "AUTH", "Invalid user session");
    const body = await readJson(req, 1024);
    const result = await startVerification(deps, user.id, body.email);
    return json(200, result, cors);
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { code: err.code, error: err.message }, cors);
    console.error("institution-email internal failure", err instanceof Error ? err.name : "unknown");
    return json(503, { code: "UNAVAILABLE", error: "Verification is temporarily unavailable" }, cors);
  }
});
