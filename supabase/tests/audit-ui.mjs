// Recette du build isolé. Données fictives, aucune requête de génération ou d'envoi.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import http from "node:http";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const tools = createRequire(
  path.resolve(process.env.LBMEDIA_TEST_TOOLS, "package.json"),
);
const { chromium } = tools("playwright-core");
const local = "http://127.0.0.1:56510",
  base = "http://127.0.0.1:56511";
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, local);
assert.ok(!fs.readdirSync(".").some((f) => f.startsWith(".env")));
const mailOnly=process.env.MAIL_UI==="1";
const entries=[];
const folder = mailOnly?"build/recette-16b":"build/recette-15b";
fs.mkdirSync(folder, { recursive: true });
const id = randomUUID(),
  other = randomUUID(),
  independent = randomUUID(),
  last = randomUUID(),
  old = randomUUID();
const website = "https://atelier-lumiere.example.org/";
const company = {
  id,
  name: "Atelier Lumière",
  city: "Cahors",
  postal_code: "46000",
  website,
  sector: "Artisanat",
  email: "contact@example.invalid",
  is_active: true,
  relationship_status: "prospect",
  pipeline_stage: "new",
  created_at: "2026-09-10T12:00:00Z",
};
const companies = [
  company,
  { ...company, id: other, website: null, name: "Studio du Lot" },
];
const audit = {
  id: last,
  company_id: id,
  website_url: website,
  global_score: 76,
  positioning_score: 80,
  conversion_score: 70,
  seo_score: 84,
  local_seo_score: 68,
  geo_score: 74,
  pages_analyzed: 8,
  scoring_version: "1.1",
  technical_platform: "wordpress",
  technical_platform_label: "WordPress",
  technical_confidence: "high",
  technical_evidence: ["Structure WordPress"],
  analyzed_urls: [website],
  strengths: ["Une offre clairement présentée."],
  weaknesses: ["Présence locale à préciser."],
  limitations: [],
  priorities: ["Simplifier le formulaire de contact."],
  summary:
    "Les créations de l’atelier sont bien mises en valeur. Un accès plus direct au formulaire de devis et des informations locales plus précises faciliteraient la prise de contact.",
  created_at: "2026-12-17T09:32:00Z",
  status: "to_process",
};
const audits = [
  audit,
  {
    ...audit,
    id: independent,
    company_id: null,
    website_url: "https://jardins.example.org/",
    created_at: "2026-12-12T13:40:00Z",
  },
  {
    ...audit,
    id: old,
    website_url: "https://boutique.example.org/",
    global_score: 64,
    summary: "Bilan de la boutique en ligne.",
    created_at: "2026-10-14T12:10:00Z",
    status: "sent",
  },
  {
    ...audit,
    id: randomUUID(),
    global_score: 59,
    created_at: "2026-08-03T08:40:00Z",
    status: "completed",
  },
];
const p = {
  id: randomUUID(),
  company_id: id,
  website_audit_id: old,
  recipient_email: company.email,
  status: "draft",
  created_at: audit.created_at,
  subject: "Votre boutique",
  email_content: "Bonjour, voici une idée pour votre boutique.",
  proposal_type: "optimization",
};
let run = null,
  posts = 0;
const prospects = [p];
const attempts=[], internal=[];
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, local);
  const table = u.pathname.split("/").pop();
  res.setHeader("Content-Type", "application/json");
  const reply = (body) => res.end(JSON.stringify(body));
  if (u.pathname === "/auth/v1/user") return reply({ id: "local" });
  if (table === "website_audit_run") return reply({ acquired: false, run });
  let rows =
    { companies,audit_mail_attempts:attempts,commercial_email_tests:internal,audit_prospection_messages:entries, website_audits: audits, audit_prospections: prospects }[
      table
    ] || [];
  for (const [key, value] of u.searchParams) {
    if (value.startsWith("eq."))
      rows = rows.filter((r) => r[key] === value.slice(3));
    if (value === "is.null") rows = rows.filter((r) => !r[key]);
  }
  if (req.method === "POST" && table === "audit_prospections") {
    let data = "";
    for await (const chunk of req) data += chunk;
    const created = {
      id: randomUUID(),
      status: "draft",
      created_at: audit.created_at,
      ...JSON.parse(data),
    };
    prospects.push(created);
    return reply(created);
  }
  if (req.method === "PATCH" && table === "website_audits") {
    let data = "";
    for await (const chunk of req) data += chunk;
    for (const a of rows) Object.assign(a, JSON.parse(data));
  } else if (req.method !== "GET") return reply([]);
  res.setHeader(
    "content-range",
    "0-" + Math.max(0, rows.length - 1) + "/" + rows.length,
  );
  return reply(
    req.headers.accept?.includes("object+json") ? (rows[0] ?? null) : rows,
  );
});
await new Promise((r) => server.listen(56510, "127.0.0.1", r));
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "56511",
  ],
  {
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      OPENAI_API_KEY: "mock",
      OFFICE_ALLOWED_USER_ID: "local",
      SUPABASE_SECRET_KEY: "mock",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "mock",
    },
  },
);
let browser;
try {
  await new Promise((ok, fail) => {
    const timeout = setTimeout(() => fail(Error("Serveur local")), 15000);
    app.stdout.on("data", (s) => {
      if (/Ready in/.test(s)) {
        clearTimeout(timeout);
        ok();
      }
    });
    app.on("exit", () => fail(Error("Arrêt Next")));
  });
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
  });
  for (const width of [1440, 390]) {
    const mobile = width < 500;
    const c = await browser.newContext({
      viewport: { width, height: mobile ? 844 : 1000 },
      isMobile: mobile,
      hasTouch: mobile,
      locale: "fr-FR",
      timezoneId: "Europe/Paris",
    });
    const errors = [];
    const intercept = (route) => {
      const url = route.request().url();
      if (
        url.startsWith(
          "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/",
        ) ||
        url.startsWith("blob:" + base)
      )
        return route.continue();
      if(mailOnly&&url.includes("/preview-pdf?"))return route.fulfill({contentType:"application/pdf",headers:{"X-Pdf-Preview":"mock"},body:"%PDF-1.4"});
      if(mailOnly&&url.endsWith("/trace"))return route.fulfill({json:{success:true,trace:{sent_at:p.sent_at,sent_subject:p.subject,sent_email_content:p.email_content}}});
      if (!url.startsWith(base + "/")) return route.abort();
      if (
        url.includes("/api/audit-prospections/") &&
        url.endsWith("/test-email")
      )
        return route.fulfill({ json: [] });
      if (url.endsWith("/audit-runs") && route.request().method() === "POST") {
        posts++;
        const { runId, url } = route.request().postDataJSON();
        run = {
          id: runId,
          website_url: url,
          status: "running",
          stage: "analysis",
          company_id: id,
        };
        return route.fulfill({ json: { run } });
      }
      if (
        route.request().headers()["next-action"] &&
        url.startsWith(base + "/companies/" + id)
      )
        return route.continue();
      if (
        route.request().method() !== "GET" &&
        !(route.request().method() === "PATCH" && url.endsWith(independent))
      ) {
        errors.push("Opération inattendue " + url);
        return route.abort();
      }
      return route.continue();
    };
    await c.route("**/*", intercept);
    const session = {
      access_token: "dummy",
      refresh_token: "dummy",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: "local" },
    };
    await c.addCookies([
      {
        name: "sb-127-auth-token",
        value:
          "base64-" +
          Buffer.from(JSON.stringify(session)).toString("base64url"),
        url: base,
      },
    ]);
    const page = await c.newPage();
    page.setDefaultTimeout(7500);
    page.on("pageerror", (err) => errors.push(err.message));
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const panel = page.locator("#audits");
    const snap = async (name, el) => {
      await page.evaluate(() => document.fonts.ready);
      if (el) await el.evaluate((e) => e.scrollIntoView({ block: "start" }));
      await page.waitForTimeout(name === "pdf" ? 1600 : 300);
      const file = folder + "/" + name + "-" + width + ".png";
      await page.screenshot({ path: file });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 2,
        ),
        "Débordement " + file,
      );
    };
    console.log("Chrome", width);
    if(mailOnly){
    Object.assign(p,{status:"ready",proposal_type:"new_website",attachment_url:"stored.pdf",updated_at:audit.created_at,
      email_content:"Bonjour,\nVous trouverez ci-joint notre proposition pour votre boutique.\nBien cordialement,"})
    const open=async()=>{await page.goto(base+'/companies/'+id+'?auditId='+old);await btn('Prospection').click()}
    await open()
    const form=page.getByRole("region",{name:"Envoi commercial"})
    const box=form.getByRole("checkbox",{name:"Compte rendu d’audit"})
    const proposal=form.getByRole("checkbox",{name:"Proposition commerciale"})
    await box.waitFor()
    assert.ok(!await box.isChecked()&&!await proposal.isChecked())
    assert.ok(await btn("Envoyer l’e-mail seul").isEnabled())
    await snap("message-seul",form)
    await proposal.check()
    await page.reload();await btn('Prospection').click()
    await page.waitForFunction(()=>[...document.querySelectorAll('input[type="checkbox"]')].some(el=>el.checked))
    assert.ok(await proposal.isChecked()&&!await box.isChecked())
    await btn("Consulter le PDF").click()
    await btn("✓ Consulté · Revoir").waitFor()
    assert.ok(await btn("Envoyer l’e-mail avec la proposition").isEnabled())
    await snap("proposition",form)
    await box.check()
    assert.ok(await btn("Envoyer l’e-mail avec les deux PDF").isDisabled())
    await btn("Consulter le PDF").click()
    await form.getByText("✓ Consulté · Revoir").nth(1).waitFor()
    await snap("deux-pdf",form)
    await proposal.uncheck()
    assert.ok(await btn("Envoyer l’e-mail avec le compte rendu").isEnabled())
    Object.assign(p,{sent_at:audit.created_at,status:"sent",recipient_email:"direction@example.invalid"})
    entries.push({id:randomUUID(),audit_prospection_id:p.id,message_type:"initial",sequence_number:1,
      sent_at:p.sent_at,recipient_email:company.email,attachment_url:"stored.pdf"})
    await open()
    await proposal.waitFor()
    assert.ok(await proposal.isChecked()&&!await box.isChecked())
    await btn("Consulter le PDF").click()
    await btn("✓ Consulté · Revoir").waitFor()
    await btn("Renvoyer l’e-mail avec la proposition").click()
    const review=page.getByRole("heading",{name:/Confirmer le renvoi/})
    await review.waitFor()
    assert.ok((await form.innerText()).includes(company.email))
    assert.ok((await form.innerText()).includes(p.recipient_email))
    await snap("renvoi",review)
    await btn("Annuler").click()
    Object.assign(p,{status:"follow_up",follow_up_at:"2020-01-01T10:00:00Z"})
    for(const [journal,status] of [[attempts,"accepted"],[internal,"uncertain"]]){
      journal.push({prospection_id:p.id,status,smtp_started_at:audit.created_at})
      await open()
      const warning=page.getByText(/Envois et tests bloqués/)
      await warning.waitFor()
      assert.ok(await btn("Préparer la 1re relance").isDisabled())
      assert.equal(await form.count(),0)
      await snap("blocage-"+status,warning)
      journal.length=0
    }
    await open()
    assert.ok(await btn("Préparer la 1re relance").isEnabled())
    Object.assign(p,{status:"ready",follow_up_at:null})
    await open()
    await page.getByText(/Statut incohérent/).waitFor()
    assert.equal(await form.count(),0)
    await snap("incoherence",page.getByText(/Statut incohérent/))
    entries.length=0
    Object.assign(p,{sent_at:null,recipient_email:company.email})
    assert.deepEqual(errors,[]);await c.close();console.log("OK courriel",width);continue;
    }
    prospects.splice(1);
    // Le résultat est absent au départ. Seul le serveur simulé le rend visible.
    audits.splice(
      audits.findIndex((a) => a.id === last),
      1,
    );
    run = null;
    audits.find((a) => a.id === independent).company_id = null;
    await page.goto(base + "/companies/" + id);
    await page.waitForFunction(() =>
      document.querySelector("#audits button:nth-last-child(1):not(:disabled)"),
    );
    await snap("fiche");
    await snap("ferme", panel);
    await btn("+ Nouvel audit").click();
    const field = page.getByLabel("URL du site", { exact: true });
    assert.equal(await field.inputValue(), website);
    await snap("lancement", panel);
    await panel
      .getByRole("button", {
        name: "https://boutique.example.org/",
        exact: true,
      })
      .click();
    assert.equal(await field.inputValue(), "https://boutique.example.org/");
    await field.fill("atelier-lumiere.example.org/");
    await btn("Lancer l’audit").evaluate((button) => {
      button.click();
      button.click();
    });
    await panel.getByText(/Analyse du site en cours/).waitFor();
    const otherTab = await c.newPage();
    await otherTab.goto(base + "/companies/" + id);
    await otherTab
      .locator("#audits")
      .getByText(/Analyse du site en cours/)
      .waitFor();
    assert.ok(
      await otherTab
        .getByRole("button", { name: "+ Nouvel audit", exact: true })
        .isDisabled(),
    );
    await otherTab.close();
    await page.reload();
    await panel.getByText(/Analyse du site en cours/).waitFor();
    assert.ok(await btn("+ Nouvel audit").isDisabled());
    await snap("suivi", panel);
    assert.equal(run.website_url, website);
    audits.unshift(audit);
    run = { ...run, status: "completed", stage: "saved", audit_id: last };
    await page.waitForURL("**?auditId=" + last);
    await btn("Historique").waitFor();
    assert.equal(
      await panel.locator("select").first().locator("option").count(),
      3,
    );
    await snap("resultats", panel);
    await btn("Rapport détaillé").click();
    await page
      .frameLocator('iframe[title="Rapport interne"]')
      .getByText("Imprimer / PDF")
      .first()
      .waitFor();
    await snap("rapport", panel);
    await btn("PDF").click();
    // Le lecteur PDF de Chrome ne termine pas le chargement sous interception Playwright.
    await c.unroute("**/*", intercept);
    const response = page.waitForResponse((r) => r.url().endsWith("/pdf"));
    await btn("Prévisualiser le compte rendu").click();
    assert.equal((await response).headers()["content-type"], "application/pdf");
    await snap("pdf", mobile ? panel.locator("iframe") : panel);
    assert.ok(
      page.frames().some((f) => f.url().startsWith("chrome-extension:")),
    );
    const download = page.waitForEvent("download");
    await page.getByText("Télécharger le PDF client").click();
    assert.match((await download).suggestedFilename(), /\.pdf$/);
    await c.route("**/*", intercept);
    await btn("Prospection").click();
    await btn("Préparer la prospection").waitFor();
    await btn("Préparer la prospection").click();
    await panel.getByText("Prospection créée", { exact: true }).waitFor();
    assert.equal(prospects.length, 2);
    assert.equal(prospects[1].website_audit_id, last);
    assert.equal(prospects[1].company_id, id);
    await btn("Historique").click();
    await snap("historique", panel);
    await panel.locator("select").first().selectOption(old);
    await page.waitForURL("**?auditId=" + old);
    await panel.getByText("Bilan de la boutique en ligne.").waitFor();
    await btn("Prospection").click();

    const subject = panel.locator("input").filter({ visible: true });
    await subject.first().waitFor();
    await snap(
      "prospection",
      mobile ? panel.locator("[data-audit-dirty]").first() : panel,
    );
    await subject.first().fill("brouillon@example.invalid");
    page.once("dialog", (dialog) => dialog.dismiss());
    await panel.locator("select").first().selectOption(last);
    assert.ok(page.url().includes(old));
    assert.equal(
      await subject.first().inputValue(),
      "brouillon@example.invalid",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await panel.locator("select").first().selectOption(last);
    await page.waitForURL("**?auditId=" + last);
    run = null;
    await page.goto(base + "/companies/" + other + "?auditId=" + last);
    assert.equal(await panel.count(), 0);
    await page.goto(base + "/companies/" + other);
    await btn("+ Nouvel audit").click();
    assert.equal(await field.inputValue(), "");
    await page.goto(base + "/audit");
    await page.getByText("Non rattaché", { exact: true }).first().waitFor();
    await snap("bibliotheque", mobile ? page.locator("table") : null);
    await page.goto(base + "/audit/history");
    const row = page.locator("tr").filter({ hasText: "jardins.example.org" });
    await row.waitFor();
    await snap(
      "bibliotheque-historique",
      mobile ? page.locator("table") : null,
    );
    const filter = page.locator("select").first();
    await filter.selectOption("sent");
    await row.waitFor({ state: "detached" });
    await page.getByText("Réinitialiser les filtres").click();
    await row.waitFor();
    await row.getByText("Voir l’audit").click();
    await page.getByText(/Audit indépendant/).waitFor();
    await page.goto(base + "/audit/history");
    await row.getByText("Rattacher").click();
    await row.getByLabel("Entreprise à rattacher").selectOption(other);
    await row.getByText("Confirmer").click();
    await row.getByText("Studio du Lot").waitFor();
    assert.deepEqual(errors, []);
    await c.close();
    console.log("OK", width);
  }
  assert.equal(posts,mailOnly?0:2);
} finally {
  await browser?.close();
  app.kill();
  server.closeAllConnections();
  server.close();
}
