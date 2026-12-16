import assert from "node:assert/strict";
import test from "node:test";
import { testLoader } from "./load-ts.mjs";

const ctx = { params: Promise.resolve({ id: "post" }) };
const url = "https://example.invalid/maintenance/";
const title = "Site internet professionnel : pourquoi la maintenance ne doit pas être négligée";
const text = "Quand avez-vous vérifié vos sauvegardes ?";

function fixture({ channel = "linkedin", blocked = false, news = true } = {}) {
  const post = Object.freeze({ id: "post", channel, title, status: "published",
    content: "La maintenance et les sauvegardes", linkedin_revision: 8,
    news_id: news ? "article" : null, image_url: news ? "visuel" : null, link_url: null });
  const calls = [];
  const load = testLoader({
    "@/lib/supabase-admin": { supabaseAdmin: { from: () => ({
      select() { return this; }, eq() { return this; }, in() { return this; },
      limit: () => ({ data: blocked ? [{ id: "attempt" }] : [] }),
      maybeSingle: () => ({ data: post }),
    }) } },
    "@/lib/wordpress-schedule": { wordpressNativeScheduling: () => false },
    "@/lib/wordpress-article-link": { getWordPressArticleLink: async id => {
      assert.equal(id, "article");
      return { kind: "public", url };
    } },
    "@/lib/lbmedia-context": { getLbmediaContext: () => "LBMedia" },
    openai: class {
      responses = { create: payload => {
        calls.push(payload);
        return { output_text: JSON.stringify({ follow_up_text: text }) };
      } };
    },
  }, { process: { env: { OPENAI_API_KEY: "mock", LINKEDIN_WORKFLOW_MODE: "transactional" } } });
  const route = "app/api/publications/[id]/";
  return { calls, patch: () => load(route + "route.ts").PATCH(new Request(url, {
    method: "PATCH", body: JSON.stringify({ status: "published", linkedin_revision: 8 }),
  }), ctx), generate: (revision = 8) => load(route + "generate-follow-up/route.ts").POST(
    new Request(url, { method: "POST", headers: { "X-LinkedIn-Revision": String(revision) } }), ctx) };
}

test("Le PATCH historique reste interdit, la relance est proposée sans écriture", async () => {
  const f = fixture();
  const patch = await f.patch();
  assert.equal(patch.status, 409);
  assert.equal((await patch.json()).message, "Confirme d’abord la suppression sur LinkedIn pour remettre ce contenu en brouillon.");
  const result = await f.generate();
  assert.deepEqual(await result.json(), { success: true, preview: true, follow_up_text: text + "\n\n" + url });
  assert.ok(f.calls[0].input.includes(title));
  assert.ok(f.calls[0].input.includes("La maintenance et les sauvegardes"));
});

test("Post indépendant sans visuel ni article", async () => {
  const result = await fixture({ news: false }).generate();
  assert.equal((await result.json()).follow_up_text, text);
});

test("Révision obsolète, tentative incertaine et autres canaux bloqués avant IA", async () => {
  for (const [f, revision, status] of [[fixture(), 7, 409], [fixture({ blocked: true }), 8, 409],
    ...["website", "facebook", "google_business", "brevo"].map(channel => [fixture({ channel }), 8, 400])]) {
    assert.equal((await f.generate(revision)).status, status);
    assert.equal(f.calls.length, 0);
  }
});
