import { strict as assert } from "node:assert";
import { CASES, qualify } from "../../../scripts/ai/qualify-model.ts";
import { cloudflareProvider } from "./providers.ts";

const MODEL = "@cf/zai-org/glm-4.7-flash";
const provider = cloudflareProvider({ CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), CLOUDFLARE_AI_TOKEN: "t", CLOUDFLARE_AI_MODEL: MODEL })!;
/** A stand-in model; `spoil` changes its otherwise perfect answer. */
const model = (spoil: (i: number, a: Record<string, unknown>) => void, usage: unknown = { total_tokens: 400 }) => {
  let i = 0;
  return (() => {
    const [, want] = CASES[i];
    const answer: Record<string, unknown> = { domain: want.domain, city: want.city ?? null, max_price_eur: want.max ? want.max / 100 : null, keywords: null };
    spoil(i++, answer);
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage })));
  }) as unknown as typeof fetch;
};

Deno.test("the qualification passes a model that is right, and reports what it used", async () => {
  const v = await qualify(provider, MODEL, model(() => {}), 0);
  assert.equal(v.pass, true, JSON.stringify(v)); assert.equal(v.totalTokens, 400 * CASES.length); assert.deepEqual(v.misses, []);
});

Deno.test("the qualification fails wrong, silent, unmetered or over-budget models", async () => {
  assert.equal((await qualify(provider, MODEL, model((i, a) => { if (i < 3) a.domain = "groups"; }), 0)).pass, false, "wrong categories");
  assert.equal((await qualify(provider, MODEL, model(() => {}, null), 0)).pass, false, "no usage reported");
  const over = await qualify(provider, MODEL, model(() => {}, { total_tokens: 19_000 }), 0);
  assert.equal(over.pass, false); assert.equal(over.overReserved, CASES.length);
  const down = await qualify(provider, MODEL, (() => Promise.resolve(new Response("{}", { status: 500 }))) as unknown as typeof fetch, 0);
  assert.equal(down.pass, false); assert.equal(down.answered, 0);
});
