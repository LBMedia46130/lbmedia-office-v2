import { createRequire } from "node:module";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";

const requireTools = createRequire(
  path.resolve(process.env.LBMEDIA_TEST_TOOLS, "package.json"),
);
const { chromium } = requireTools("playwright-core");
const base = "http://127.0.0.1:56511";
const mock = "http://127.0.0.1:56510";
assert.ok(
  !fs.readdirSync(".").some((f) => /^\.env(\.|$)/.test(f)),
  "Checkout de test sans fichiers .env requis",
);

const raw = fs.readFileSync(process.env.DOT_FIXTURE, "utf8");
const items = JSON.parse(raw).opportunites;
const db = new (requireTools("@electric-sql/pglite").PGlite)();
await db.exec(fs.readFileSync("supabase/tests/dot-schema.sql", "utf8"));
await db.exec(
  "insert into companies(name) values ('Historique'); insert into opportunities(company_id,title) select id,'Proposition historique' from companies;",
);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261214205918_dot_opportunities.sql",
    "utf8",
  ),
);
await db.exec("set role service_role");
const adapter = http.createServer(async (req, res) => {
  const url = new URL(req.url, mock);
  res.setHeader("content-type", "application/json");
  const send = (v) => res.end(JSON.stringify(v));
  if (url.pathname === "/auth/v1/user") return send({ id: "local-10" });
  const table = url.pathname.split("/").pop();
  if (req.method === "POST" && ["dot_snapshot", "dot_import"].includes(table)) {
    let body = "";
    for await (const chunk of req) body += chunk;
    const p = JSON.parse(body);
    const result =
      table === "dot_snapshot"
        ? await db.query("select dot_snapshot() d")
        : await db.query("select dot_import($1,$2::jsonb) d", [
            p.p_revision,
            JSON.stringify(p.p_batch),
          ]);
    return send(result.rows[0].d);
  }
  assert.equal(req.method, "GET");
  if (!["companies", "company_contacts", "opportunities"].includes(table))
    return send([]);
  const column = table === "companies" ? "id" : "company_id";
  const id = url.searchParams.get(column)?.slice(3);
  const { rows } = await db.query(
    "select * from " + table + (id ? " where " + column + "=$1" : ""),
    id ? [id] : [],
  );
  return send(req.headers.accept.includes("object+json") ? rows[0] : rows);
});
await new Promise((resolve) => adapter.listen(56510, "127.0.0.1", resolve));
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-p",
    "56511",
    "-H",
    "127.0.0.1",
  ],
  {
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      VERCEL_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_SUPABASE_URL: mock,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test",
      SUPABASE_SECRET_KEY: "local-only",
      OFFICE_ALLOWED_USER_ID: "local-10",
      ALLOW_FACEBOOK_PUBLISHING: "false",
      ALLOW_WORDPRESS_PUBLISHING: "false",
      ALLOW_BREVO_PUBLISHING: "false",
      LINKEDIN_WORKFLOW_MODE: "legacy",
    },
  },
);
let browser;
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Serveur non prêt")), 15000);
    app.stdout.on("data", (s) => {
      if (/Ready in/.test(s)) {
        clearTimeout(timer);
        resolve();
      }
    });
    app.on("exit", () => {
      clearTimeout(timer);
      reject(Error("Serveur arrêté"));
    });
  });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  await ctx.route("**/*", (r) =>
    r
      .request()
      .url()
      .startsWith(base + "/")
      ? r.continue()
      : r.abort(),
  );
  const session = {
    access_token: "dummy",
    refresh_token: "dummy",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "local-10" },
  };
  await ctx.addCookies([
    {
      name: "sb-127-auth-token",
      value:
        "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
      url: base,
    },
  ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  page.setDefaultTimeout(9000);
  await page.goto(base + "/companies/prospection");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const open = button("Importer une veille Dot");
  await open.click();
  await button("Annuler").click();
  await open.click();
  const area = page.getByLabel("Contenu JSON");
  await area.fill("{");
  await button("Analyser").click();
  await page.getByText(/JSON invalide/).waitFor();
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: base,
  });
  await page.evaluate((text) => navigator.clipboard.writeText(text), raw);
  await area.selectText();
  await page.keyboard.press("Control+v");
  await page.waitForFunction(
    (text) => document.querySelector("textarea").value.trim() === text.trim(),
    raw,
  );
  assert.ok(
    (await area.inputValue()).trim() === raw.trim(),
    "Collage incomplet",
  );
  await button("Analyser").click();
  await button("Tout désélectionner").click();
  assert.equal(await page.locator("dialog input:checked").count(), 0);
  await button("Tout sélectionner").click();
  assert.equal(await page.locator("dialog input:checked").count(), 3);
  for (const item of items)
    await page
      .locator("td")
      .filter({ hasText: item.entreprise })
      .first()
      .waitFor();
  const snap = async (name) => {
    if (process.env.DOT_SCREEN)
      await page.screenshot({
        path: path.join(process.env.DOT_SCREEN, name + ".png"),
      });
  };
  await snap("tableau");
  await page.locator("dialog summary").first().click();
  await page.getByText(items[0].motif).waitFor();
  assert.equal(
    await page.locator("dialog details[open] a[target=_blank]").count(),
    items[0].sources.length,
  );
  await snap("sources");
  await button("Modifier le JSON").click();
  await page.getByLabel("Fichier JSON").setInputFiles(process.env.DOT_FIXTURE);
  await button("Analyser").click();
  await button("Importer la sélection (3)").click();
  await page.getByText("Compte rendu de la veille").waitFor();
  await snap("bilan");
  const links = page.locator("dialog a");
  assert.equal(await links.count(), 3);
  const href = await links.last().getAttribute("href");
  await button("Relancer l’analyse").click();
  await page.getByText("Opportunité déjà importée").first().waitFor();
  assert.equal(await page.getByText("Opportunité déjà importée").count(), 3);
  await page.goto(base + href);
  await page.getByText(/Veille Dot 1.1/).click();
  await page.getByText(items[2].motif).first().waitFor();
  assert.equal(
    await page.locator('details[open] a[href^="/audit"]').count(),
    1,
  );
  await snap("fiche");
  const old = (
    await db.query(
      "select company_id from opportunities where title='Proposition historique'",
    )
  ).rows[0];
  await page.goto(base + "/companies/" + old.company_id);
  await page.getByText("Proposition historique").first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Chrome OK — collage, fichier, analyse, sélection, sources, import, bilan, doublons, fiche Dot et historique.",
  );
} finally {
  await browser?.close();
  app.kill();
  adapter.closeAllConnections();
  adapter.close();
  await db.close();
}
