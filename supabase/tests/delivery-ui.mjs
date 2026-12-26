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
const date = new Date(Date.now() + 86400000).toISOString();
const rows = [
  ["facebook", "scheduled", "Exemple bloqué"],
  ["linkedin", "scheduled", "Exemple planifié"],
  ["facebook", "failed", "Exemple échec"],
  ["facebook", "published", "Exemple publié"],
  ["brevo", "scheduled", "Newsletter fictive"],
  ["website", "scheduled", "Article fictif"],
  ["google_business", "scheduled", "Google à confirmer"],
  ["google_business", "scheduled", "Google confirmé"],
].map(([channel, status, title], i) => ({
  id: "00000000-0000-4000-8000-00000000000" + i,
  title,
  status,
  channel,
  content: "Exemple fictif",
  news_id: channel === "website" ? "article" : null,
  news: channel === "website" ? { title } : null,
  group_id: null,
  scheduled_at: status === "scheduled" ? date : null,
  published_at: status === "published" ? date : null,
  updated_at: date,
  created_at: date,
  link_url: null,
  image_url: null,
  google_business_delivery: i === 7 ? { phase: "scheduled", requestedAt: date } : null,
  brevo_send_approved_at: null,
}));
rows[5].wordpress_post_id = 71;
const writes = [];
const adapter = http.createServer((req, res) => {
  const url = new URL(req.url, mock);
  res.setHeader("content-type", "application/json");
  const json = (value) => res.end(JSON.stringify(value));
  if (req.method !== "GET") {
    writes.push(req.method);
    res.statusCode = 405;
    return json({});
  }
  if (url.pathname === "/auth/v1/user") return json({ id: "local-10" });
  const article = {
    id: "article",
    status: "scheduled",
    title: "Article fictif",
    created_at: date,
    updated_at: date,
    content: "Texte de test",
    publications: [rows[5]],
  };
  if (url.pathname === "/rest/v1/news")
    return json(
      req.headers.accept.includes("object+json") ? article : [article],
    );
  if (url.pathname === "/rest/v1/publications") {
    if (url.searchParams.get("news_id") === "eq.article") {
      return json([
        rows[5],
        ...["facebook", "brevo", "linkedin", "google_business"].map(
          (channel, i) => ({
            ...rows[0],
            id: "related-" + i,
            channel,
            news_id: "article",
            status: i === 0 ? "scheduled" : "draft",
          }),
        ),
      ]);
    }
    const id = url.searchParams.get("id")?.slice(3);
    const selected = rows.filter(
      (r) =>
        (!id || id === r.id) &&
        (!url.searchParams.has("news_id") || !r.news_id),
    );
    return json(
      req.headers.accept.includes("object+json") ? selected[0] : selected,
    );
  }
  return json([]);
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
      WORDPRESS_NATIVE_SCHEDULING: "true",
      VERCEL_ENV: "preview",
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
  await page.goto(base + "/planning");
  await page.getByText("Diffusions bloquées", { exact: true }).waitFor();
  for (const [i, expected] of [
    [0, /Bloquée.*Facebook.*production/s],
    [1, /Planifiée/],
    [2, /Échec/],
    [3, /Publiée/],
    [4, /Bloquée.*Brevo/s],
    [5, /Bloquée.*WordPress/s],
    [6, /Bloquée.*Confirme la programmation/s],
    [7, /Planifiée/],
  ]) {
    const row = page.locator("a").filter({ hasText: rows[i].title }).first();
    assert.match(await row.innerText(), expected);
  }
  console.log(
    "Planning : bloquée, planifiée, en échec, publiée, WordPress et Brevo OK",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByText(rows[0].title, { exact: true }).first().click();
  await page.waitForURL(base + "/publications/" + rows[0].id);
  await page
    .getByText("Diffusion automatique bloquée dans Office", { exact: true })
    .waitFor();
  assert.ok(
    await page.getByRole("button", { name: "Publier maintenant" }).isDisabled(),
  );
  assert.ok(
    await page
      .getByRole("button", {
        name: /Annuler la planification|Déprogrammer|Annuler la programmation/,
      })
      .isEnabled(),
  );
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(base + "/");
  await page.getByText("Actions en attente").waitFor();
  await page
    .locator("a")
    .filter({ hasText: "Exemple bloqué" })
    .getByText(/Diffusion automatique bloquée/)
    .waitFor();
  await page.goto(base + "/news");
  await page
    .locator('a[href="/news/article"]')
    .getByText(/automatique WordPress/)
    .waitFor();
  let wp = { success: true, status: "future", date };
  const actions = [];
  await page.route("**/wordpress-schedule", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      actions.push(body.action);
      if (body.action === "cancel") wp = { success: true, status: "draft", date: null };
      if (body.action === "schedule") wp = { success: true, status: "future", date };
    }
    await route.fulfill({ json: wp });
  });
  await page.goto(base + "/news/article?channel=facebook");
  const panel = page.locator("section").filter({ hasText: "Actualiser le statut WordPress" }).last();
  await panel.getByText(/Programmé sur WordPress/).first().waitFor();
  const wpInput = panel.locator("input[type=datetime-local]");
  const paris = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(date)).replace(" ", "T");
  assert.equal(await wpInput.inputValue(), paris);
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const button of ["Modifier la programmation", "Annuler la programmation", "Publier maintenant", "Actualiser le statut WordPress"]) {
      const box = await panel.getByRole("button", { name: button }).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, button + " à " + width);
    }
  }
  for (const name of ["Modifier la programmation", "Annuler la programmation", "Programmer sur WordPress"]) {
    if (name === "Programmer sur WordPress") await wpInput.fill(paris);
    page.once("dialog", dialog => dialog.accept());
    await Promise.all([page.waitForResponse(r => r.url().endsWith("/wordpress-schedule") && r.request().method() === "POST"),
      panel.getByRole("button", { name }).click()]);
  }
  await panel.getByRole("button", { name: "Modifier la programmation" }).waitFor();
  assert.deepEqual(actions, ["schedule", "cancel", "schedule"]);
  console.log("WordPress simulé : Paris, commandes à 1366 et 390 px, déplacement, annulation et programmation OK");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page
    .getByText(/automatique WordPress/)
    .first()
    .waitFor();
  await page
    .getByText(/Facebook est réservée/)
    .first()
    .waitFor();
  console.log(
    "Tableau de bord, actualité WordPress et déclinaison Facebook OK",
  );
  await page.goto(base + "/publications/" + rows[6].id);
  await page.getByText("Échéance Office à confirmer chez Google").waitFor();
  const input = page.locator('input[type="datetime-local"]');
  const expected = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(date)).replace(" ", "T");
  assert.equal(await input.inputValue(), expected);
  await page.getByRole("button", { name: "Confirmer la programmation sur Google" }).click(); // dialogue refusé par Playwright
  await page.goto(base + "/publications/" + rows[7].id);
  await page.getByText("Programmé sur Google", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Modifier la programmation" }).waitFor();
  await page.getByRole("button", { name: "Annuler la programmation" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Publier maintenant" }).count(), 0);
  console.log("Google : ancienne date à confirmer, état programmé, modification et annulation disponibles");
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, []);
  console.log(
    "Chrome : mobile, éditeur, verrou manuel, reprise disponible, aucune écriture OK",
  );
} finally {
  await browser?.close();
  app.kill();
  adapter.closeAllConnections();
  adapter.close();
}
