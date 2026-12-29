import { createRequire } from "node:module";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { analysis, emails, script } from "./dot-simulation.mjs";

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
await db.exec(
  fs.readFileSync("supabase/tests/dot-prospection-schema.sql", "utf8"),
);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261214225015_dot_prospections.sql",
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
  if (
    req.method === "POST" &&
    [
      "sales_call_allowed",
      "qualify_prospection_stop",
      "note_shared_address",
    ].includes(table)
  ) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const p = JSON.parse(raw);
    const answer =
      table === "note_shared_address"
        ? await db.query("select note_shared_address($1,$2,$3,$4) d", [
            p.p_company,
            p.p_stop,
            p.p_address,
            p.p_note,
          ])
        : table === "sales_call_allowed"
          ? await db.query("select sales_call_allowed($1,$2,$3) d", [
              p.p_company,
              p.p_person,
              p.p_phone,
            ])
          : await db.query(
              "select qualify_prospection_stop($1,$2,$3,$4,$5) d",
              [p.p_company, p.p_record, p.p_reason, p.p_target, p.p_stop],
            );
    return send(answer.rows[0].d);
  }
  if (table === "prospection_stops")
    return send(
      (
        await db.query("select * from prospection_stops where company_id=$1", [
          url.searchParams.get("company_id").slice(3),
        ])
      ).rows,
    );
  if (req.method === "POST" && table === "dot_prospection_write") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const p = JSON.parse(raw);
    assert.equal(p.p_action, "save");
    return send(
      (
        await db.query("select dot_prospection_write($1,$2,$3,$4) d", [
          p.p_id,
          p.p_revision,
          p.p_action,
          JSON.stringify(p.p_data),
        ])
      ).rows[0].d,
    );
  }
  if (req.method === "POST" && table === "website_audit_run") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    assert.equal(JSON.parse(raw).p_action, "read");
    return send({ acquired: false, run: null });
  }
  assert.equal(req.method, "GET", table);
  if (table === "audit_prospections") {
    const id = url.searchParams.get("dot_opportunity_id")?.slice(3);
    return send(
      (
        await db.query(
          "select * from audit_prospections" +
            (id ? " where dot_opportunity_id=$1" : ""),
          id ? [id] : [],
        )
      ).rows,
    );
  }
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
      OPENAI_API_KEY: "local-only",
      OPENAI_BASE_URL: mock,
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
    if (!process.env.DOT_SCREEN) return;
    const full = [
      "analyse",
      "appel",
      "courriel",
      "reprise",
      "opposition",
    ].includes(name);
    const viewport = page.viewportSize();
    if (full) {
      await page.setViewportSize({
        width: viewport.width,
        height: await page.evaluate(
          () => document.documentElement.scrollHeight,
        ),
      });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.screenshot({
      fullPage: full,
      path: path.join(process.env.DOT_SCREEN, name + ".png"),
    });
    if (full) await page.setViewportSize(viewport);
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
  const companyLinks = await links.evaluateAll((links) =>
    links.map((a) => a.getAttribute("href")),
  );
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
  // Parcours 11B. Seule la génération est simulée, la sauvegarde utilise la RPC locale.
  let prospect = 0;
  let testCount = 0;
  let simulated = 0;
  await page.route("**/api/audit-prospections/*/test-email", route=>route.fulfill({json:[
    {created_at:"2026-12-16T19:54:23Z",test_type:"dot",subject:"[TEST LBMEDIA] Présenter votre nouvelle collection",test_recipient:"contact@lbmedia.fr",status:"accepted"}
  ]}));
  await page.route("**/api/companies/*/dot/*", async (route) => {
    const { action, work } = route.request().postDataJSON();
    if(route.request().method()==="PUT"){
      const {test}=route.request().postDataJSON();
      if(test.stage==="prepare")return route.fulfill({json:{success:true,company:"Atelier du Lot",subject:"[TEST LBMEDIA] Présenter votre nouvelle collection",files:[],key:"local",fingerprint:"mock",to:"contact@lbmedia.fr",recipient:"atelier@example.invalid"}});
      assert.equal(test.stage,"confirm");
      testCount++;
      return route.fulfill({json:{success:true,message:"Test accepté par Exchange pour contact@lbmedia.fr. Suivi commercial inchangé."}});
    }
    if (action === "save") return route.continue();
    if (action === "send") {
      const { confirmedRecipientEmail, revision } = route
        .request()
        .postDataJSON();
      const saved = (
        await db.query(
          "select * from audit_prospections where recipient_email=$1",
          [confirmedRecipientEmail],
        )
      ).rows[0];
      assert.equal(saved.subject, "Montrer les créations de Mode Créa");
      assert.equal(saved.email_content, emails[1].body);
      assert.equal(Date.parse(revision), new Date(saved.updated_at).getTime());
      simulated++;
      return route.fulfill({
        status: 409,
        json: { success: false, message: "Essai intercepté sans SMTP." },
      });
    }
    assert.ok(["analysis", "email", "call"].includes(action));
    const result =
      action === "call"
        ? { call: script }
        : action === "analysis"
          ? { analysis }
          : work.body
            ? {
                subject: "Une galerie à Gramat",
                body: "Bonjour, un échange cette semaine ?",
              }
            : emails[prospect];
    return route.fulfill({ json: { success: true, result } });
  });
  const enter = async (i) => {
    prospect = i;
    await page.goto(base + companyLinks[i], { waitUntil: "networkidle" });
    await page
      .getByRole("link", { name: "Préparer une prospection avec Pénélope" })
      .first()
      .click();
    await page.getByLabel("Approche commerciale").waitFor();
    await page.waitForLoadState("networkidle");
  };
  await enter(0);
  assert.equal(
    await page.getByLabel("Approche commerciale").inputValue(),
    "Communication Web et Radio",
  );
  await page
    .getByText(/Faits que je confirme personnellement/)
    .first()
    .click();
  await page.getByLabel("Reprise de l’établissement").check();
  await button("Préparer la trame d’appel").click();
  await page.waitForFunction(
    () =>
      document.querySelector("textarea[readonly]") ||
      Array.from(document.querySelectorAll("textarea")).some((t) =>
        t.value.includes("reprise"),
      ),
  );
  await button("Copier la trame").click();
  await page.getByText("Texte copié.").waitFor();
  await snap("appel");
  await button("Enregistrer le brouillon").click();
  await button("Brouillon enregistré").waitFor();
  await page.reload();
  await page
    .getByText("Préparer une prospection avec Pénélope", { exact: true })
    .waitFor();
  await snap("reprise");
  assert.equal(await page.locator("textarea").last().inputValue(), script);
  await db.query(
    "insert into opportunities(company_id,title,dot_key,dot_payload,dot_imported_at) select company_id,'Autre contexte','another',dot_payload || jsonb_build_object('motif','Deuxième signal distinct'),now() from opportunities where company_id=$1 and dot_key is not null",
    [companyLinks[0].split("/").pop()],
  );
  await page.reload();
  await page.getByRole("link", { name: /Autre contexte/ }).click();
  await page
    .getByText("Deuxième signal distinct", { exact: true })
    .first()
    .waitFor();
  assert.equal(await page.locator("textarea").last().inputValue(), "");
  await enter(1);
  assert.equal(
    await page.getByLabel("Approche commerciale").inputValue(),
    "Création de site internet",
  );
  await page
    .getByLabel("Instructions complémentaires pour Pénélope")
    .fill("Insister sur la proximité.");
  await button("Rédiger l’e-mail").click();
  await button("Retravailler l’e-mail").waitFor();
  await page
    .getByLabel("Objet", { exact: true })
    .fill("Montrer les créations de Mode Créa");
  await button("Retravailler l’e-mail").click();
  await page.getByText(/Objet conservé en révision/).waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll("textarea"))
    .some((t) => t.value === "Bonjour, un échange cette semaine ?"));
  assert.equal(await page.getByLabel("Objet", { exact: true }).inputValue(),
    "Montrer les créations de Mode Créa");
  await button("Restaurer la version précédente").click();
  assert.equal(
    await page.getByLabel("Objet", { exact: true }).inputValue(),
    "Montrer les créations de Mode Créa",
  );

  assert.equal(await button("Envoyer l’e-mail").isEnabled(), false);
  await page
    .getByText(/Faits que je confirme personnellement/)
    .first()
    .click();
  await page.getByLabel("Ouverture de l’établissement").check();
  assert.equal(await button("Envoyer l’e-mail").isEnabled(), true);
  await page.getByText(/Si vous ne souhaitez plus recevoir/).waitFor();
  await snap("courriel");
  const trial = button("Envoyer un e-mail de test");
  assert.ok(await trial.isDisabled());
  await button("Enregistrer le brouillon").click();
  await button("Brouillon enregistré").waitFor();
  if(process.env.DOT_SCREEN)await trial.locator("..").locator("..").screenshot({
    path:path.join(process.env.DOT_SCREEN,"actions.png")
  });
  await trial.click();
  const dialog = page.getByRole("dialog",{name:"Confirmer l’envoi de test"});
  await dialog.getByText("contact@lbmedia.fr",{exact:true}).waitFor();
  const initialViewport = page.viewportSize();
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844});
    assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
    if(process.env.DOT_SCREEN)await dialog.screenshot({path:path.join(process.env.DOT_SCREEN,"confirmation-"+width+".png")});
  }
  await button("Annuler").click();
  assert.equal(testCount,0);
  await page.setViewportSize(initialViewport);
  await trial.click();
  await button("Confirmer l’envoi du test").click();
  await page.getByText(/Test accepté par Exchange/).waitFor();
  assert.equal(testCount,1);
  assert.equal(simulated,0);
  await page.reload();
  await page.getByText(/Objet conservé en révision/).waitFor();
  await page.getByText("Historique des tests internes").click();
  await page.getByText(/Présenter votre nouvelle collection/).waitFor();
  if(process.env.DOT_SCREEN)await page.locator("details").filter({hasText:"Historique des tests internes"}).last().screenshot({path:path.join(process.env.DOT_SCREEN,"historique.png")});
  await button("E-mail").click();
  await page.getByLabel("Instructions complémentaires pour Pénélope").fill("Présentation locale");
  assert.ok(await trial.isDisabled());
  await button("Envoyer l’e-mail").click();
  await page.getByText("Essai intercepté sans SMTP.").waitFor();
  assert.equal(simulated, 1);
  await page.reload();
  await button("Brouillon enregistré").waitFor();
  await page.locator("#suivi-commercial > details > summary").click();
  await page
    .getByText("Enregistrer une opposition indépendante d’un envoi")
    .click();
  await page.getByLabel("Motif de l’arrêt").selectOption("address");
  await page
    .getByLabel("Personne ou adresse concernée")
    .selectOption(items[1].email);
  await button("Enregistrer l’opposition").click();
  await page.getByText("Documenter une adresse partagée").click();
  await page
    .getByLabel("Justification du partage")
    .fill("Accueil et direction");
  await button("Ajouter la note sans lever le blocage").click();
  await page.getByText(/Boîte partagée ·/).waitFor();
  await page.getByLabel("Motif de l’arrêt").selectOption("company");
  await button("Enregistrer l’opposition").click();
  await page.getByText(/Avant tout contact/).waitFor();
  await page
    .getByText(/Opposition de toute l’entreprise/)
    .filter({ visible: true })
    .first()
    .waitFor();
  await snap("opposition");
  await button("Trame d’appel").click();
  assert.equal(await button("Préparer la trame d’appel").isEnabled(), false);
  await enter(2);
  await button("Analyse commerciale").click();
  await button("Analyser l’opportunité").click();
  await page.getByText(analysis.signaux).waitFor();
  await snap("analyse");
  await button("E-mail").click();
  await button("Rédiger l’e-mail").click();
  await button("Retravailler l’e-mail").waitFor();
  assert.equal(
    await page.locator("textarea").last().inputValue(),
    emails[2].body,
  );
  const chosen = page.getByLabel("Approche commerciale retenue");
  assert.equal(await chosen.inputValue(), "Référencement naturel et visibilité locale");
  await chosen.selectOption("Création de site internet");
  await page.getByText(/Approche modifiée/).waitFor();
  await button("Retravailler l’e-mail").click();
  await page.waitForFunction(() => document.querySelector("input[maxlength='240']").value === "Une galerie à Gramat");
  assert.equal(await chosen.inputValue(), "Création de site internet");
  await button("Enregistrer le brouillon").click();
  await button("Brouillon enregistré").waitFor();
  await page.reload();
  assert.equal(await chosen.inputValue(), "Création de site internet");
  await page.getByText("Suggestion automatique de Pénélope").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(
    (await db.query("select * from audit_prospection_messages")).rows.length,
    0,
  );
  console.log(
    "11B Chrome OK — 3 contextes, analyse, appel, copie, e-mail, révision, restauration, brouillons, enregistrement automatique, transport intercepté, mobile.",
  );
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
