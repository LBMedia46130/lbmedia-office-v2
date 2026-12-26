import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { testLoader } from "./load-ts.mjs";

const tools = createRequire(
  path.resolve(process.env.LBMEDIA_TEST_TOOLS, "package.json"),
);
const read = (file) => fs.readFileSync("supabase/" + file, "utf8");
const id = randomUUID(),
  other = randomUUID(),
  url = "https://boutique.example.invalid/";
const schema = [
  "tests/dot-schema.sql",
  "migrations/20261214205918_dot_opportunities.sql",
  "tests/dot-prospection-schema.sql",
  "migrations/20261214225015_dot_prospections.sql",
  "migrations/20261216210000_commercial_email_tests.sql",
]
  .map(read)
  .join("\n");
const migration = read("migrations/20261217183327_website_audit_runs.sql");
const http = (body = {}) =>
  new Request("http://localhost/api/companies/" + id + "/audit-runs", {
    method: "POST",
    body: JSON.stringify(body),
  });
const ctx = { params: Promise.resolve({ id }) };
const fixture = {
  companyId: id,
  websiteUrl: url,
  scoringVersion: "1.1",
  pagesAnalyzed: 1,
  analyzedUrls: [url],
  audit: {
    globalScore: 77,
    seoScore: 88,
    summary: "Bilan",
    strengths: ["Clarté"],
    priorities: ["Contact"],
  },
};
const record = testLoader()("lib/audit-record.ts").auditRecord(fixture);
const setup = `
  alter table website_audits
    add column summary text not null, add column scoring_version text,
    add column pages_analyzed int,add column analyzed_urls text[],
    add column global_score int, add column positioning_score int,
    add column conversion_score int, add column seo_score int, add column local_seo_score int,
    add column geo_score int, add column strengths text[], add column weaknesses text[],
    add column limitations text[],add column priorities text[],add column technical_platform text,
    add column technical_platform_label text,add column technical_confidence text,
    add column technical_evidence text[],add column optimization_feasibility text,
    add column redesign_feasibility text,add column new_website_feasibility text,
    add column migration_likely boolean,add column technical_note text,
    add column status text default 'to_process',add column created_at timestamptz default now();
  insert into companies(id,name) values('${id}','Entreprise A'),('${other}','Entreprise B');
  insert into website_audits(company_id,website_url,summary) values('${id}','${url}','Ancien');
  insert into audit_prospections(company_id,website_audit_id) select company_id,id from website_audits;
  grant select,update on companies to service_role;
`;
test("Migration additive 2.8.0.3, concurrence, reprise, expiration et RLS", async (t) => {
  const native = process.env.AUDIT_TEST_PG === "1";
  let db, second;
  if (native) {
    // Seulement un cluster éphémère 15B sur la boucle locale.
    const options = {
      host: "127.0.0.1",
      port: 56527,
      database: "postgres",
      user: "postgres",
      password: process.env.AUDIT_TEST_PASSWORD,
    };
    const { Client } = tools("pg");
    db = new Client(options);
    second = new Client(options);
    await db.connect();
    await second.connect();
    t.after(async () => {
      await second.end();
      await db.end();
    });
    const { rows } = await db.query(
      "select current_setting('cluster_name') as name, to_regclass('public.companies') c",
    );
    assert.equal(rows[0].name, "mission15b");
    assert.equal(rows[0].c, null);
  } else {
    db = new (tools("@electric-sql/pglite").PGlite)();
    t.after(() => db.close());
    second = db;
  }
  const exec = (sql) => (native ? db.query(sql) : db.exec(sql));
  const one = async (sql, args = [], client = db) =>
    (await client.query(sql, args)).rows[0];
  const action = async (kind, key, payload = null, client = db) =>
    (
      await one(
        "select public.website_audit_run($1,$2,$3,$4,$5) d",
        [id, kind, key, url, payload],
        client,
      )
    ).d;
  await exec(schema + "\n" + setup);
  const snapshot =
    "select to_jsonb(p) p,to_jsonb(a) a from audit_prospections p join website_audits a on a.id=p.website_audit_id";
  const old = await one(snapshot);
  await exec(migration);
  assert.deepEqual(await one(snapshot), old);
  for (const role of ["anon", "authenticated"]) {
    await exec("set role " + role);
    await assert.rejects(action("reserve", randomUUID()), /permission denied/);
    await assert.rejects(
      one("select * from website_audit_runs"),
      /permission denied/,
    );
    await exec("reset role");
  }
  await exec("set role service_role");
  if (native) await second.query("set role service_role");
  const pair = await Promise.all([
    action("reserve", randomUUID()),
    action("reserve", randomUUID(), null, second),
  ]);
  assert.equal(pair.filter((x) => x.acquired).length, 1);
  assert.equal(pair[0].run.id, pair[1].run.id);
  const key = pair[0].run.id;
  assert.equal((await action("read", null)).run.id, key);
  assert.equal((await action("reserve", key)).acquired, false);
  await action("saving", key);
  await assert.rejects(
    action("finish", key, { ...record, company_id: other }),
    /INVALID_COMPANY/,
  );
  const [a, b] = await Promise.all([
    action("finish", key, record),
    action("finish", key, record, second),
  ]);
  assert.ok(a.run.audit_id);
  assert.equal(a.run.audit_id, b.run.audit_id);
  assert.equal((await action("fail", key)).run.audit_id, a.run.audit_id);
  assert.equal((await action("reserve", key)).acquired, false);
  const row = await one("select * from website_audits where id=$1", [
    a.run.audit_id,
  ]);
  for (const [k, v] of Object.entries(record))
    assert.deepEqual(row[k], structuredClone(v));
  assert.equal(row.status, "to_process");
  await assert.rejects(
    one(
      "insert into audit_prospections(company_id,website_audit_id) values($1,$2) returning id",
      [other, a.run.audit_id],
    ),
    /audit_prospection_company_check/,
  );
  const stale = randomUUID();
  await action("reserve", stale);
  await action("saving", stale);
  await exec(
    "update website_audit_runs set updated_at=now()-interval '91 seconds' where status='running'",
  );
  assert.equal((await action("read", null)).run.status, "interrupted");
  const next = randomUUID();
  assert.ok((await action("reserve", next)).acquired);
  assert.equal((await action("finish", stale, record)).run.audit_id, null);
  await action("saving", next);
  await action("finish", next, record);
  assert.equal((await one("select count(*)::int n from website_audits")).n, 3);
  assert.deepEqual(await one(snapshot), old);
});

test("Moteur 1.1 intact, scores et synthèse de référence sur site simulé", async () => {
  const { createHash } = await import("node:crypto");
  const file = "app/api/audit/route.ts";
  // Référence a40dfd5 : figer le calcul des notes indépendamment des textes commerciaux.
  const source = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const scoring = source.slice(source.indexOf("function clampScore("), source.indexOf("function getStringArray("));
  assert.equal(createHash("sha256").update(scoring).digest("hex"), "c87f5b6bd523a1a88757cd5f58e723f40eb5954dd82d58630502cd9f9ec0b1ae");
  const html =
    '<html lang="fr"><head><title>Le jardin des arts · Cahors</title><meta name="viewport" content="width=device-width"><meta name="description" content="Découvrez nos ateliers de peinture à Cahors."></head><body><h1>Atelier de peinture à Cahors</h1><p>Nos services, nos tarifs et nos réalisations. Contactez-nous pour un devis gratuit.</p></body></html>';
  const brief = {
    summary: "Bilan",
    strengths: ["Clarté"],
    weaknesses: ["Visibilité"],
    limitations: [],
    priorities: ["Contact"],
  };
  class OpenAI {
    chat = {
      completions: {
        create: async () => ({
          choices: [{ message: { content: JSON.stringify(brief) } }],
        }),
      },
    };
  }
  const engine = testLoader(
    { openai: OpenAI },
    {
      process: { env: { OPENAI_API_KEY: "mock" } },
      fetch: async (target) => {
        assert.equal(target, url);
        return new Response(html, { headers: { "content-type": "text/html" } });
      },
    },
  )(file);
  const response = await engine.POST(http({ url }));
  const result = await response.json();
  assert.equal(result.scoringVersion, "1.1", result.message);
  function assertNotice(text) {
    assert.match(text, /mentions légales/);
    return text;
  }
  assert.deepEqual(result.audit, {
    ...brief,
    weaknesses: [assertNotice(result.audit.weaknesses[0]), ...brief.weaknesses],
    priorities: [...brief.priorities, assertNotice(result.audit.priorities[1])],
    limitations: [assertNotice(result.audit.limitations[0])],
    globalScore: 31,
    positioningScore: 15,
    conversionScore: 65,
    seoScore: 47,
    localSeoScore: 5,
    geoScore: 13,
  });
  assert.deepEqual(result.analyzedUrls, [url]);
});

function simulation(mode) {
  let calls = 0,
    run = null;
  const db = {
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: mode === "missing" ? null : { id } }),
    }),
    async rpc(name, input) {
      assert.equal(name, "website_audit_run");
      const action = input.p_action;
      const acquired = action === "reserve" && !run;
      if (acquired) run = { id: input.p_id, status: "running" };
      if (action === "finish") {
        assert.equal(input.p_result.company_id, id);
        assert.equal(input.p_result.website_url, url);
        assert.equal(input.p_result.global_score, 77);
        run = { ...run, status: "completed", audit_id: randomUUID() };
        if (mode === "lost") throw Error("réponse perdue");
      }
      if (action === "fail" && run.status === "running") run.status = "failed";
      return { data: { acquired, run } };
    },
  };
  const loader = testLoader({
    "@/lib/office-sales-user": { officeUser: async () => mode !== "denied" },
    "@/lib/supabase-admin": { supabaseAdmin: db },
    "@/app/api/audit/route": {
      POST: async () => {
        calls++;
        if (mode === "fail") throw Error("CONFIDENTIEL");
        return Response.json({ ...fixture, url, companyId: other });
      },
    },
  });
  const api = loader("app/api/companies/[id]/audit-runs/route.ts");
  const key = randomUUID();
  return {
    calls: () => calls,
    post: () => api.POST(http({ runId: key, url, companyId: other }), ctx),
    get: () => api.GET({ nextUrl: new URL("http://localhost") }, ctx),
  };
}
for (const mode of ["denied", "missing", "success", "fail", "lost"])
  test("API et rechargement sans relance : " + mode, async () => {
    const f = simulation(mode);
    const res = await f.post();
    if (mode === "denied" || mode === "missing") {
      assert.equal(res.status, mode === "denied" ? 401 : 404);
      assert.equal(f.calls(), 0);
      return;
    }
    const { run } = await res.json();
    assert.equal(run.status, mode === "fail" ? "failed" : "completed");
    assert.doesNotMatch(JSON.stringify(run), /CONFIDENTIEL/);
    assert.deepEqual((await (await f.get()).json()).run, run);
    assert.deepEqual((await (await f.post()).json()).run, run);
    assert.equal(f.calls(), 1);
  });

test("Rattachement concurrent protégé, suppression refusée avec prospection", async () => {
  const row = { id: randomUUID(), company_id: null };
  const db = {
    from(table) {
      let update,
        independent = false;
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        limit() {
          return this;
        },
        update(data) {
          update = data;
          return this;
        },
        is(field, value) {
          independent = field === "company_id" && value === null;
          return this;
        },
        async maybeSingle() {
          if (table === "companies") return { data: { id, name: "Démo" } };
          if (table === "audit_prospections") return { data: { id: "lié" } };
          if (update) {
            if (independent && row.company_id) return { data: null };
            Object.assign(row, update);
          }
          return { data: row };
        },
      };
    },
  };
  const api = testLoader({
    "@/lib/supabase-admin": { supabaseAdmin: db },
    "@/lib/office-sales-user": { officeUser: async () => true },
  })("app/api/audit/[auditId]/route.ts");
  const context = { params: Promise.resolve({ auditId: row.id }) };
  const pair = await Promise.all(
    [id, other].map((companyId) => api.PATCH(http({ companyId }), context)),
  );
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await api.DELETE(http(), context)).status, 409);
});

test("PDF client sans prospection, contrôle entreprise et empreinte de la proposition multisite", async () => {
  const company = {
    name: "Exemple",
    website: "https://principal.example.invalid/",
  };
  const source = {
    company_id: id,
    website_audit_id: randomUUID(),
    id: randomUUID(),
  };
  const loader = testLoader({
    "@/lib/office-sales-user": { officeUser: async () => true },
    "pdf-lib": createRequire(import.meta.url)("pdf-lib"),
    "@/lib/supabase-admin": {
      supabaseAdmin: {
        from(table) {
          assert.ok(["website_audits", "companies"].includes(table));
          const filters = {};
          return {
            select() {
              return this;
            },
            eq(k, v) {
              filters[k] = v;
              return this;
            },
            async maybeSingle() {
              return {
                data:
                  table === "companies"
                    ? company
                    : filters.company_id === id
                      ? record
                      : null,
              };
            },
          };
        },
      },
    },
  });
  await loader("lib/audit-prospection-pdfs.ts").loadAuditReport(source);
  const get = loader(
    "app/api/companies/[id]/audits/[auditId]/pdf/route.ts",
  ).GET;
  const preview = async (companyId, download = "") =>
    get(new Request("http://localhost/" + download), {
      params: Promise.resolve({
        id: companyId,
        auditId: source.website_audit_id,
      }),
    });
  assert.equal((await preview(other)).status, 422);
  const inline = await preview(id),
    download = await preview(id, "?download=1");
  assert.equal(inline.status, 200);
  assert.equal(inline.headers.get("X-Pdf-Preview"), null);
  assert.match(download.headers.get("Content-Disposition"), /^attachment/);
  assert.match(inline.headers.get("X-Pdf-Sha256"), /^[a-f0-9]{64}$/);
  assert.equal(
    download.headers.get("X-Pdf-Sha256"),
    inline.headers.get("X-Pdf-Sha256"),
  );
  assert.equal(
    Buffer.from(await inline.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  const { proposalPdfSource } = loader("lib/audit-prospection-pdfs.ts");
  const hash = proposalPdfSource(source, company, record);
  assert.equal(
    hash,
    proposalPdfSource(source, { ...company, website: null }, record),
  );
  assert.notEqual(
    hash,
    proposalPdfSource(source, company, {
      ...record,
      website_url: company.website,
    }),
  );
});

test("Multisite : le message, la projection et la relance utilisent l'adresse auditée", async () => {
  const primary = "https://principal.example.invalid";
  const company = { id, name: "Atelier", website: primary };
  const prospection = {
    id: randomUUID(),
    company_id: id,
    website_audit_id: randomUUID(),
    proposal_type: "redesign",
    status: "sent",
    recipient_email: "test@example.invalid",
    sent_at: "2026-01-02T10:00:00Z",
    subject: "La boutique",
    email_content: "Votre catalogue.",
    before_image_url: "https://image.example.invalid/capture.png",
  };
  const audit = { ...record, id: prospection.website_audit_id };
  const tables = {
    companies: company,
    website_audits: audit,
    audit_prospections: prospection,
  };
  const prompts = [];
  class OpenAI {
    chat = {
      completions: {
        create(payload) {
          prompts.push(JSON.stringify(payload.messages));
          throw Object.assign(new Error("Fin du test"), { status: 404 });
        },
      },
    };
  }
  const loader = testLoader(
    {
      openai: OpenAI,
      "@/lib/supabase-admin": {
        supabaseAdmin: {
          from(table) {
            return {
              select() {
                return this;
              },
              eq() {
                return this;
              },
              maybeSingle() {
                return { data: tables[table] };
              },
            };
          },
        },
      },
      "@/lib/audit-prospections": {
        getAuditProspectionById: async () => prospection,
      },
      "@/lib/audit-prospection-messages": {
        getAuditProspectionMessages: async () => [],
      },
    },
    {
      process: { env: { OPENAI_API_KEY: "mock" } },
      Blob,
      FormData,
      fetch: async (target, options) => {
        if (target === prospection.before_image_url)
          return new Response("mock", {
            headers: { "Content-Type": "image/png" },
          });
        prompts.push(options.body.get("prompt"));
        return Response.json(
          { error: { code: "model_not_found" } },
          { status: 404 },
        );
      },
    },
  );
  for (const action of [
    "generate",
    "generate-proposal",
    "follow-up/generate",
  ]) {
    const route = loader(
      "app/api/audit-prospections/[id]/" + action + "/route.ts",
    );
    const result = await route.POST(http(), {
      params: Promise.resolve({ id: prospection.id }),
    });
    assert.equal(
      result.status,
      502,
      action + " " + (await result.json()).message,
    );
    const prompt = prompts.pop();
    assert.ok(prompt.includes(url), action);
    assert.ok(!prompt.includes(primary), action);
    audit.company_id = other;
    assert.equal(
      (
        await route.POST(http(), {
          params: Promise.resolve({ id: prospection.id }),
        })
      ).status,
      404,
    );
    assert.equal(prompts.length, 0);
    audit.company_id = id;
  }
  assert.equal(company.website, primary);
});

test("Bibliothèque : audit indépendant, version et rattachement facultatif", async () => {
  const rows = [];
  const loader = testLoader({
    "@/lib/office-sales-user": { officeUser: async () => true },
    "@/lib/supabase-admin": {
      supabaseAdmin: {
        from(table) {
          assert.equal(table, "website_audits");
          return {
            insert(row) {
              rows.push(row);
              return this;
            },
            select() {
              return this;
            },
            single() {
              return { data: { ...rows.at(-1), id: randomUUID() } };
            },
          };
        },
      },
    },
  });
  const save = loader("app/api/audit/save/route.ts");
  assert.equal(
    (await save.POST(http({ ...fixture, companyId: null }))).status,
    200,
  );
  assert.equal(rows[0].company_id, null);
  assert.equal(rows[0].website_url, url);
  assert.equal(rows[0].scoring_version, "1.1");
  assert.equal((await save.POST(http(fixture))).status, 200);
  assert.equal(rows[1].company_id, id);
  assert.equal((await save.POST(http({ ...fixture, audit: {} }))).status, 400);
  assert.equal(rows.length, 2);
});
