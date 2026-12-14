import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { testLoader } from "./load-ts.mjs";

const load = testLoader();
const { parseExport, publicLink } = load("lib/dot.ts");
const { preview, plan } = load("lib/dot-import.ts");
const empty = { companies: [], imported: [] };
const base = {
  entreprise: "Atelier",
  ville: "Brive",
  activites: ["web"],
  presence_site: "inconnue",
  site_internet: null,
};
const wrap = (opportunites) =>
  JSON.stringify({ source: "Dot", version: "1.1", opportunites });
const input = process.env.DOT_FIXTURE
  ? fs.readFileSync(process.env.DOT_FIXTURE, "utf8")
  : wrap([
      base,
      { ...base, entreprise: "Test B", responsable: { prenom: "A", nom: "B" } },
      {
        ...base,
        entreprise: "Test C",
        site_internet: "https://example.org",
        presence_site: "oui",
        responsable: { prenom: "B", nom: "C" },
      },
    ]);
const items = parseExport(input);

test("Fiche Dot, présences distinctes, liens et rendu du texte non fiable", () => {
  const require = createRequire(import.meta.url);
  const { renderToStaticMarkup } = require("react-dom/server");
  const { default: Details, presence } = testLoader({
    "react/jsx-runtime": require("react/jsx-runtime"),
  })("components/companies/DotDetails.tsx");
  assert.equal(presence("non", null), "Non");
  assert.equal(presence("inconnue", null), "Inconnue");
  const markup = renderToStaticMarkup(
    Details({
      item: { ...items[2], motif: "<script>alert(1)</script>" },
      companyId: "test",
    }),
  );
  assert.match(markup, /target="_blank"/);
  assert.match(markup, /\/audit\?companyId=test/);
  assert.doesNotMatch(markup, /<script>/);
});

test("Format, données incomplètes, dates, liens et doublons internes", () => {
  assert.throws(() => parseExport("{"), /JSON invalide/);
  assert.throws(
    () => parseExport(wrap([base]).replace("1.1", "1.2")),
    /Version/,
  );
  assert.throws(
    () => parseExport(wrap([base]).replace("Dot", "Autre")),
    /source/,
  );
  for (const url of [
    "javascript:alert(1)",
    "https://127.1",
    "http://[::1]",
    "https://me:password@example.org",
    "file:///tmp/x",
    "https://x.local",
  ])
    assert.equal(publicLink(url), false);
  for (const fields of [
    { sources: [{ url: "javascript:x" }] },
    { google_business: { url: "http://localhost" } },
    { reseaux_sociaux: { linkedin: "data:x" } },
    { date_detection: "2026-02-29" },
    { siren: "12" },
    { activites: ["ai"] },
    { email: [] },
    { motif: {} },
  ])
    assert.equal(preview([{ ...base, ...fields }], empty)[0].status, "invalid");
  const rows = preview(
    [base, { ville: "Brive", ...base }, { ...base, presence_site: "non" }],
    empty,
  );
  assert.equal(rows[0].status, "new");
  assert.equal(rows[1].status, "duplicate");
  assert.equal(rows[2].related, 1);
  assert.equal(rows[2].shared, 1);
  assert.equal(plan(rows, { 2: "line:1" }).batch.length, 0);
  assert.equal(plan(rows, { 0: "create", 2: "distinct" }).batch.length, 1);
  const branches = preview(
    [
      { ...base, siret: "12345678900011" },
      { ...base, siret: "12345678900022" },
    ],
    empty,
  );
  assert.equal(plan(branches, { 0: "create", 1: "distinct" }).batch.length, 2);
});
test("Indices, contacts, établissements et cible imposée", () => {
  const existing = {
    id: "test",
    name: "Ateliér",
    city: "BRIVE",
    siret: "12345678900011",
    contacts: [{ mobile: "+33 (0)6 12 34 56 78", email: "a@b.fr" }],
    website: "www.exemple.fr",
  };
  const db = { ...empty, companies: [existing] };
  for (const fields of [
    { telephone: "0612345678" },
    { email: "A@B.fr" },
    { siren: "123456789" },
    { siret: "12345678900022" },
    { site_internet: "https://exemple.fr/contact" },
  ]) {
    const rows = preview([{ ...base, entreprise: "Autre", ...fields }], db);
    assert.equal(rows[0].status, "possible");
    assert.equal(plan(rows, { 0: "create" }).batch.length, 0);
    assert.equal(plan(rows, { 0: "unknown" }).batch.length, 0);
    assert.equal(plan(rows, { 0: "test" }).batch.length, 1);
  }
  assert.equal(preview([base], db)[0].status, "possible");
  const exact = preview([{ ...base, siret: existing.siret }], db);
  assert.equal(exact[0].status, "existing");
  assert.equal(plan(exact, { 0: "distinct" }).batch.length, 0);
});

test(
  "Route, RPC et réimportations en base temporaire",
  { skip: !process.env.DOT_PGLITE && !process.env.DOT_NATIVE },
  async (t) => {
    const require = createRequire(import.meta.url);
    const native = process.env.DOT_NATIVE;
    // Aucun DSN du projet, aucune lecture des fichiers .env.
    const db = native
      ? new (require(native + "/pg").Pool)({
          host: "127.0.0.1",
          port: 55491,
          user: "dot_test",
          database: "postgres",
          password: process.env.DOT_TEST_PASSWORD,
          ssl: false,
        })
      : new (require(process.env.DOT_PGLITE).PGlite)();
    t.after(() => (native ? db.end() : db.close()));
    const exec = (sql) => (native ? db.query(sql) : db.exec(sql));
    const query = async (sql, args = []) => (await db.query(sql, args)).rows;
    if (native) {
      assert.ok(process.env.DOT_TEST_PASSWORD);
      assert.equal(
        (await query("select current_setting('cluster_name') as name"))[0].name,
        "dot_disposable",
      );
    }
    await exec(
      fs.readFileSync(new URL("./dot-schema.sql", import.meta.url), "utf8"),
    );
    await exec(
      "alter table opportunities add check(description <> 'Rollback')",
    );
    await exec(
      fs.readFileSync(
        new URL(
          "../migrations/20261214205918_dot_opportunities.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    assert.equal(
      (
        await query(
          "select has_function_privilege('authenticated','public.dot_import(text,jsonb)','execute') as ok",
        )
      )[0].ok,
      false,
    );
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const fn of ["dot_import(text,jsonb)", "dot_snapshot()"]) {
        assert.equal(
          (
            await query("select has_function_privilege($1,$2,'execute') ok", [
              role,
              fn,
            ])
          )[0].ok,
          role === "service_role",
        );
      }
    }
    let user = "other";
    const env = { OFFICE_ALLOWED_USER_ID: "allowed", VERCEL_ENV: "preview" };
    const rpc = async (name, args) => ({
      data: (
        await query(
          name === "dot_snapshot"
            ? "select dot_snapshot() as d"
            : "select dot_import($1,$2::jsonb) as d",
          args ? [args.p_revision, JSON.stringify(args.p_batch)] : [],
        )
      )[0].d,
    });
    const { POST } = testLoader(
      {
        "@/lib/supabase-admin": { supabaseAdmin: { rpc } },
        "next/headers": { cookies: async () => ({}) },
        "next/cache": { revalidatePath() {} },
        "@supabase/ssr": {
          createServerClient: () => ({
            auth: { getUser: () => ({ data: { user: { id: user } } }) },
          }),
        },
      },
      { process: { env } },
    )("app/api/companies/dot/route.ts");
    const call = (raw, choices) =>
      POST(
        new Request("http://localhost/api/companies/dot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            raw,
            choices,
            action: choices ? "import" : "preview",
          }),
        }),
      );
    assert.equal((await call(input)).status, 403);
    user = "allowed";
    assert.equal((await call(input, { 0: "create" })).status, 403);
    env.VERCEL_ENV = "development";
    const run = async (choices, raw = input) =>
      (await (await call(raw, choices)).json()).report;
    const rows = (await (await call(input)).json()).rows;
    assert.deepEqual(
      rows.map((r) => r.status),
      ["new", "new", "new"],
    );
    assert.equal((await query("select * from companies")).length, 0);
    const partial = await run({ 0: "create" });
    assert.equal(partial.created, 1);
    assert.equal(partial.skipped, 2);
    const all = { 0: "create", 1: "create", 2: "create" };
    const blocker = native && (await db.connect());
    if (blocker)
      await blocker.query("begin; lock table companies in share mode");
    const pending = Promise.all([run(all), run(all)]);
    if (blocker) {
      let waiting = 0;
      try {
        for (let i = 0; i < 100 && waiting < 2; i++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          waiting = (
            await query(
              "select count(*)::int n from pg_locks where relation='companies'::regclass and not granted",
            )
          )[0].n;
        }
      } finally {
        await blocker.query("commit");
        blocker.release();
      }
      assert.equal(waiting, 2);
    }
    const pair = await pending;
    assert.equal(pair[0].created + pair[1].created, 2);
    assert.equal((await run(all)).ignored, 3);
    const before = await query("select * from companies order by id");
    assert.equal(before.length, 3);
    assert.equal((await query("select * from company_contacts")).length, 2);
    const stored = await query("select dot_payload from opportunities");
    for (const item of items)
      assert.deepEqual(
        stored.find((r) => r.dot_payload.entreprise === item.entreprise)
          .dot_payload,
        JSON.parse(JSON.stringify(item)),
      );
    const next = wrap([
      { ...items[0], motif: "Nouveau besoin", telephone: null },
    ]);
    assert.equal((await run({ 0: "create" }, next)).created, 0);
    assert.equal((await run({ 0: partial.links[0].id }, next)).attached, 1);
    assert.deepEqual(
      await query("select * from companies order by id"),
      before,
    );
    const failed = await run(
      { 0: "create", 1: "create" },
      wrap([
        { ...base, entreprise: "Annulé", motif: "Rollback" },
        { ...base, entreprise: "Conservé" },
      ]),
    );
    assert.equal(failed.errors.length, 1);
    assert.equal(failed.created, 1);
    assert.equal(
      (await query("select * from companies where name='Annulé'")).length,
      0,
    );
    assert.equal((await query("select * from opportunities")).length, 5);
    const shared = await run(
      { 0: "create", 1: "line:1" },
      wrap([base, { ...base, motif: "Autre besoin" }]),
    );
    assert.equal(shared.created, 1);
    assert.equal(shared.attached, 1);
    assert.equal(shared.links[0].id, shared.links[1].id);
    const broken = { ...base, entreprise: "Parent annulé", motif: "Rollback" };
    const rejected = await run(
      { 0: "create", 1: "line:1" },
      wrap([broken, { ...broken, motif: "Enfant" }]),
    );
    assert.equal(rejected.errors.length, 2);
    assert.equal((await query("select * from opportunities")).length, 7);
    const old = (await rpc("dot_snapshot")).data;
    await exec("insert into companies(name) values ('Concurrent')");
    const stale = plan(preview([{ ...base, entreprise: "Autre" }], old), {
      0: "create",
    });
    assert.equal(
      (
        await rpc("dot_import", {
          p_batch: stale.batch,
          p_revision: old.revision,
        })
      ).data[0].status,
      "stale",
    );
  },
);
