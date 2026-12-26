import {testLoader} from "./load-ts.mjs";
import {createRequire} from "node:module";
import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const pdf = createRequire(import.meta.url)("pdf-lib");
const home = "<main><h1>Atelier du Tilleul</h1><p>Menuiserie sur mesure à Bellevue. Nous fabriquons des tables et des bibliothèques en chêne. Découvrez nos réalisations.</p></main>";
const sample = {
  summary: "L’atelier présente ses meubles sur mesure. Le lien de contact se trouve uniquement dans le footer.",
  strengths: ["Les réalisations illustrent le travail du bois.", "La page de contact indique les horaires de l’atelier."],
  weaknesses: ["Le CTA de contact figure uniquement dans le footer.", "La meta description de la page des tables est vide."],
  limitations: ["Les demandes de devis reçues ne sont pas mesurées."],
  priorities: ["Ajouter un CTA de contact dans le header pour faciliter les demandes de devis.", "Décrire les tables en chêne dans la meta description pour aider les internautes à choisir le bon résultat."]
};
async function run(html = home, pages = {}, answer = sample) {
  const calls = [];
  const load = testLoader({
    "pdf-lib": pdf,
    openai: class { chat = {completions:{create: async () => ({choices:[{message:{content:JSON.stringify(answer)}}]})}} },
    "@/lib/supabase-admin": {},
  }, {
    process:{env:{OPENAI_API_KEY:"fictif"}},
    fetch: async url => {
      const path = new URL(url).pathname;
      calls.push(path);
      const body = path === "/" ? html : pages[path];
      return new Response(body ?? "", {status:body == null ? 404 : 200, headers:{"content-type":"text/html"}});
    }
  });
  const result = await (await load("app/api/audit/route.ts").POST(new Request("https://office.invalid",{
    method:"POST",body:JSON.stringify({url:"https://tilleul.example/"})
  }))).json();
  assert.equal(result.success,true,result.message);
  const audit = load("lib/audit-record.ts").auditRecord({...result,websiteUrl:result.url});
  const diagnosis = load("lib/website-audits.ts").getWebsiteAuditCommercialDiagnosis(audit);
  return {load, audit, diagnosis, calls, ...result.legalCompliance};
}

test("Rapport de démonstration", async () => {
  const {load,audit,diagnosis} = await run(home+'<footer><a href="/contact">Contact</a></footer><a href="/tables">Tables</a>',{
    "/contact":"Horaires de l’atelier du lundi au vendredi de 9 h à 17 h. Venez découvrir nos collections et discuter de vos projets sur place.",
    "/tables":"Tables en chêne réalisées sur mesure dans notre atelier. Découvrez les modèles disponibles et les finitions proposées."
  });
  const buffer = await load("lib/audit-prospection-report.ts").generateClientReportPdf({audit,diagnosis,companyName:"Atelier du Tilleul (exemple fictif)"});
  if (process.env.DEMO_PDF) fs.writeFileSync(process.env.DEMO_PDF,buffer);
  if (process.env.LEGACY_PDF) {
    const historical = {...audit,...sample};
    const diagnosis = load("lib/website-audits.ts").getWebsiteAuditCommercialDiagnosis(historical);
    const copy = await load("lib/audit-prospection-report.ts").generateClientReportPdf({
      audit: historical,diagnosis,companyName:"Atelier du Tilleul (exemple fictif)"
    });
    assert.ok(copy.equals(fs.readFileSync(process.env.LEGACY_PDF)), "PDF historique inchangé");
  }
  assert.ok(buffer.length > 1000);
});

const legal = "<h1>Mentions légales</h1><p>Éditeur du site : Atelier du Tilleul. Siège social à Bellevue. Hébergeur : Exemple, rue des Pins à Bellevue.</p>";
const link = '<footer><a href="/mentions-legales">Mentions légales</a></footer>';
for (const [label, html, pages, expected] of [
  ["classiques",home+link,{"/mentions-legales":legal},"detected_with_content"],
  ["non trouvées",home,{},"not_detected"],
  ["intitulé différent",home+'<nav><a href="/p42"><span>Informations l&eacute;gales</span></a></nav>',{"/p42":legal.replace("Mentions légales","Informations")},"detected_with_content"],
  ["URL encodée",home+'<a href="/mentions_l%C3%A9gales">Lire</a>',{"/mentions_l%C3%A9gales":legal},"detected_with_content"],
  ["intégrées à l’accueil",home+legal,{},"detected_with_content"],
  ["intégrées à une autre page",home+'<a href="/a-propos">À propos</a>',{"/a-propos":home.repeat(70)+legal},"detected_with_content"],
  ["lien secondaire",home+'<a href="/a-propos">À propos</a>',{"/a-propos":home+link,"/mentions-legales":legal},"detected_with_content"],
  ["page vide",home+link,{"/mentions-legales":link},"detected_insufficient"],
  ["page sans contenu pertinent",home+link,{"/mentions-legales":home.repeat(3)},"detected_insufficient"],
  ["page bloquée",home+link,{"/mentions-legales":"<title>Accès refusé</title>"},"unverified"],
  ["page inaccessible",home+link,{},"unverified"],
  ["exploration partielle",home+'<a href="/contact">Contact</a>',{},"unverified"],
  ["site dynamique",'<div id="app"></div><script>Mentions légales</script>',{},"unverified"],
  ["document non HTML",home+'<a href="/mentions-legales.pdf">Lire</a>',{},"unverified"],
]) test("Mentions légales — "+label, async () => {
  const result = await run(html,pages);
  assert.equal(result.legalNoticeStatus,expected);
  assert.equal(result.calls.length, new Set(result.calls).size);
  const issue = ["not_detected","detected_insufficient"].includes(expected);
  assert.equal(result.audit.weaknesses.filter(x=>x.includes("mentions légales")).length,Number(issue));
  assert.equal(result.audit.priorities.filter(x=>x.includes("mentions légales")).length,Number(issue));
  if (issue) assert.ok(result.diagnosis.weaknesses.website.includes(result.audit.weaknesses[0]));
  if (expected==="unverified") assert.match(result.audit.limitations[0],/reste à confirmer/);
});

test("Confidentialité, conditions et signal de gestion des cookies distincts", async () => {
  const result = await run(home+'<a href="/privacy">Confidentialité</a><a href="/cgu">Conditions générales</a><button>Gérer mes cookies</button>',{
    "/privacy":"<h1>Confidentialité</h1>Responsable du traitement, finalités et durée de conservation des données. Droit de rectification.",
    "/cgu":"Conditions générales d’utilisation. Paiement, prix et livraison des commandes passées sur le site."
  });
  assert.equal(result.privacyPolicyStatus,"detected_with_content");
  assert.equal(result.termsStatus,"detected_with_content");
  assert.equal(result.cookieConsentSignalDetected,true);
  assert.equal(result.cookieRejectSignalDetected,false);
  assert.equal(result.legalNoticeStatus,"not_detected");
});

test("Le modèle ne peut ni masquer ni répéter le constat",async()=>{
  const {audit} = await run(home,{}, {...sample,summary:"Les mentions légales sont conformes. Atelier de menuiserie.",
    strengths:["Mentions légales complètes."],weaknesses:["Pas de mentions légales."],priorities:["Ajouter les mentions légales."]});
  assert.equal(audit.summary,"Atelier de menuiserie.");
  assert.equal(audit.strengths.length,0);
  assert.equal(audit.weaknesses.length,1);
  assert.equal(audit.priorities.length,1);
});

test("Vocabulaire et conservation des sources",()=>{
  const {clientText,reportScope} = testLoader()("lib/audit-report-copy.ts");
  const source = 'WordPress https://example.invalid/CTA/footer « le CTA dans le footer » `le CTA` id_CTA';
  assert.equal(clientText(source),source);
  assert.equal(clientText("<code>le CTA dans le footer</code>"),"<code>le CTA dans le footer</code>");
  assert.equal(reportScope({limitations:["Ancien audit"]}),undefined);
  assert.doesNotMatch(clientText("Un CTA dans le header de la landing page. Vérifier l’UX mobile et les backlinks."),/CTA|header|landing page|UX|backlinks/);
});

test("Descriptions de pages — sujet, accords et contractions", () => {
  const {clientText} = testLoader()("lib/audit-report-copy.ts");
  for (const [source, expected] of [
    [sample.weaknesses[1], "La page consacrée aux tables ne comporte pas de description destinée aux moteurs de recherche."],
    [sample.priorities[1], "Rédiger une courte présentation des tables en chêne afin de donner aux internautes envie de découvrir cette page depuis les résultats de recherche."],
    ["La méta-description de la page du restaurant est absente.", "La page consacrée au restaurant ne comporte pas de description destinée aux moteurs de recherche."],
    ["La meta description de la page d’accueil est vide.", "La page d’accueil ne comporte pas de description destinée aux moteurs de recherche."],
    ["Les méta descriptions des pages produits sont vides.", "Les pages produits ne comportent pas de description destinée aux moteurs de recherche."],
    ["Compléter les meta descriptions.", "Compléter les descriptions destinées aux moteurs de recherche."],
    ["Décrire la carte dans la meta description.", "Rédiger une courte présentation de la carte dans les résultats de recherche."],
    ["Décrire le café dans la meta description.", "Rédiger une courte présentation du café dans les résultats de recherche."],
    ["Décrire l’atelier dans la meta description.", "Rédiger une courte présentation de l’atelier dans les résultats de recherche."],
    ["Décrire une offre dans la meta description.", "Rédiger une courte présentation d’une offre dans les résultats de recherche."],
    ["Décrire des produits dans la meta description.", "Présenter brièvement des produits dans les résultats de recherche."],
    ["Du CTA aux CTAs du footer.", "Du bouton d’action aux boutons d’action du pied de page."],
    ["Vérifier le call to action des landing pages.", "Vérifier le bouton d’action des pages de destination."],
    ["La qualité de l’alt text est à vérifier.", "La qualité du texte alternatif des images est à vérifier."],
    ["Veiller à l’internal linking.", "Veiller au maillage entre les pages."],
    ["La page « La meta description de la page des tables est vide. »", "La page « La meta description de la page des tables est vide. »"],
  ]) assert.equal(clientText(source),expected,source);
});
