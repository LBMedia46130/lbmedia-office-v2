// Essai manuel 11B bis. Aucun envoi, aucune lecture de base, aucun appel payant par défaut.
import fs from "node:fs";
import assert from "node:assert/strict";
import OpenAI from "openai";
import { testLoader } from "../supabase/tests/load-ts.mjs";

const live = process.argv.includes("--autorisation-six-appels");
const source = JSON.parse(
  fs.readFileSync(process.env.DOT_FIXTURE, "utf8").replace(/^\uFEFF/, ""),
);
assert.equal(source.version, "1.1");
assert.equal(source.source, "Dot");
assert.deepEqual(
  source.opportunites.map((o) => o.ville),
  ["Souillac", "Gramat", "Rodez"],
);
const responses = [];
let quota = 6;
let meta;
const load = testLoader({
  openai: class {
    constructor(settings) {
      this.chat = {
        completions: {
          create: async (request) => {
            assert.ok(live && quota-- > 0);
            assert.equal(settings.maxRetries, 0);
            const completion = await new OpenAI({
              ...settings,
              baseURL: "https://api.openai.com/v1",
            }).chat.completions.create(request);
            meta = { model: completion.model, usage: completion.usage };
            return completion;
          },
        },
      };
    }
  },
});
const { generate, penelopeMessages } = load("lib/dot-penelope.ts");
const { validateDot } = load("lib/dot.ts");
const { orientation } = load("lib/dot-prospection.ts");
const { openAIModels } = load("lib/openai-models.ts");
console.log("Modèle configuré", openAIModels.editorial);
const jobs = source.opportunites.flatMap((original, i) => {
  const dot = validateDot(original);
  const c = {
    dot,
    company: dot.entreprise,
    sector: dot.activite,
    city: dot.ville,
    phone: !!dot.telephone,
    addresses: [],
    audit: null,
    presence: dot.presence_site ?? "inconnue",
  };
  const work = {
    orientation: orientation(c),
    instructions: "",
    recipient: dot.email ? "disponible" : "",
    subject: "",
    body: "",
    analysis: null,
    call: "",
    useAudit: false,
  };
  return ["analysis", i === 0 ? "call" : "email"].map((task) => {
    const input = JSON.stringify(penelopeMessages(c, work, task));
    for (const forbidden of [
      dot.email,
      dot.telephone,
      dot.siren,
      dot.siret,
      dot.responsable?.nom,
      dot.responsable?.prenom,
      ...dot.sources.flatMap((s) => [s.url, s.titre]),
    ].filter(Boolean)) {
      assert.ok(!input.includes(forbidden), "Donnée superflue détectée");
    }
    return { c, work, task };
  });
});
for (const { c, work, task } of jobs) {
  console.log(c.company, work.orientation, task);
  if (!live) continue;
  meta = null;
  try {
    const result = await generate(c, work, task);
    responses.push({ company: c.company, task, ...meta, result });
  } catch (error) {
    responses.push({
      company: c.company,
      task,
      ...meta,
      error: meta
        ? "Réponse rejetée par le contrôle éditorial"
        : "Appel indisponible",
      status: error?.status,
    });
    if (!meta) {
      process.exitCode = 1;
      break;
    }
  }
}
if (live) console.log(JSON.stringify(responses, null, 2));
else console.log("Contrôle local des six requêtes terminé. Aucun appel IA.");
