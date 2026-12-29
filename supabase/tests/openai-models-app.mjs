import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { testLoader } from './load-ts.mjs';

const origin = 'https://storage.example.invalid';
const article = {
  title: 'Maintenance des sites web', content: '## Sauvegardes\nUn exemple.',
  slug: 'maintenance-web', seo_title: 'Maintenance', meta_description: 'Guide LBMedia',
  focus_keyword: 'maintenance', secondary_keywords: '', image_alt: '',
};
const prior = { channel: 'facebook', status: 'draft', content: 'Une publication déjà rédigée.' };
const audit = { website_url: 'https://fixture.invalid', priorities: [], strengths: [], weaknesses: [] };
const company = { name: 'Entreprise fictive', website: audit.website_url };
const prospection = { id: 'prospection', company_id: 'company', website_audit_id: 'audit',
  proposal_type: 'redesign', status: 'sent', sent_at: '2026-01-01', subject: 'Premier contact',
  email_content: 'Nous avons vérifié votre formulaire.', recipient_email: 'test@example.invalid',
  before_image_url: `${origin}/before.png`, after_image_url: `${origin}/after.png` };
const ctx = { params: Promise.resolve({ id: 'fixture' }) };
const request = body => new Request('https://office.example.invalid/', { method: 'POST', body: JSON.stringify(body ?? {}) });
const route = path => `app/api/${path}/route.ts`;

function fixture({ generated, timeout, modelUnavailable = generated === undefined, fetch, allowWrites = false } = {}) {
  const calls = [];
  const writes = [];
  const rows = { companies: company, website_audits: audit, audit_prospections: prospection,
    news: { ...article, id: 'fixture', status: 'draft', publications: [prior] },
    publications: { ...prior, id: 'fixture', channel: 'linkedin', title: 'Maintenance', linkedin_revision: 3 } };

  class Timeout extends Error {}
  function invoke(api, payload, options) {
    calls.push({ api, payload, options });
    if (timeout) throw new Timeout();
    if (modelUnavailable) throw Object.assign(new Error('Diagnostic inaccessible au client'), { status: 404 });
    const output = JSON.stringify(generated);
    return api === 'responses' ? { status: 'completed', output_text: output }
      : { choices: [{ message: { content: output } }] };
  }
  class OpenAI {
    static APIConnectionTimeoutError = Timeout;
    constructor(settings) { this.settings = settings; }
    responses = { create: (payload, options) => invoke('responses', payload, { ...this.settings, ...options }) };
    chat = { completions: { create: payload => invoke('chat', payload) } };
    images = { generate: payload => invoke('images', payload) };
  }

  const admin = { from(table) {
    let update;
    const result = () => ({ data: update ? { ...rows[table], ...update } : rows[table] ?? null });
    return {
      select() { return this; }, eq() { return this; }, neq() { return this; },
      is() { return this; }, order() { return this; }, limit: async () => ({ data: [] }),
      maybeSingle: async () => result(), single: async () => result(),
      update(patch) {
        assert.ok(allowWrites, 'Écriture inattendue dans le test');
        update = patch;
        writes.push({ table, patch });
        return this;
      },
    };
  } };
  const load = testLoader({
    openai: OpenAI,
    '@/lib/supabase-admin': { supabaseAdmin: admin },
    '@/lib/lbmedia-context': { getLbmediaContext: () => 'Contexte permanent de LBMedia' },
    '@/lib/audit-prospections': { getAuditProspectionById: async () => prospection },
    '@/lib/audit-prospection-messages': { getAuditProspectionMessages: async () => [] },
    '@/lib/website-audits': { getWebsiteAuditById: async () => audit,
      getWebsiteAuditCommercialDiagnosis: () => ({ recommendation: { type: 'redesign' },
        weaknesses: { visibility: [], website: [] }, main_issues: [] }) },
    '@/lib/linkedin-workflow': {
      LinkedInWorkflowError: class extends Error {}, linkedInMode: () => 'transactional',
      assertLinkedInEditable: async () => {},
      editLinkedIn: async (target, patch) => ({ ...target, ...patch }),
    },
  }, { process: { env: { OPENAI_API_KEY: 'mock' } }, FormData, Blob, ...(fetch ? { fetch } : {}) });
  return { load, calls, writes };
}

for (const path of ['news/[id]/generate', 'news/[id]/generate-article']) {
  test(`${path} enregistre le brouillon simulé sans changer son statut`, async () => {
    const generated = { ...article, content: '## Sauvegardes\nNouveau brouillon.' };
    const f = fixture({ generated, allowWrites: true });
    const response = await f.load(route(path)).POST(request(), ctx);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.news.content, generated.content);
    assert.equal(body.news.status, 'draft');
    assert.deepEqual(f.writes.map(write => write.table), ['news', 'publications']);
    assert.ok(f.writes.every(write => !('status' in write.patch)));
    if (path.endsWith('generate-article')) assert.equal(body.publication.slug, generated.slug);
  });
}

test('les trois sujets Pénélope et le résultat de recherche web sont transmis à l’éditeur', async () => {
  const topics = ['Sauvegardes', 'Sécurité', 'Formulaires'].map(title => ({ title, angle: 'Un exemple', reason: 'Intérêt éditorial' }));
  const editorial = fixture({ generated: { topics } });
  const proposals = await editorial.load(route('penelope/weekly-topics')).POST(request({ channel: 'linkedin' }), ctx);
  assert.equal(proposals.status, 200);
  assert.deepEqual((await proposals.json()).topics, topics);

  const enrichment = { business_description: 'Description fictive', confidence: 'low' };
  const search = fixture({ generated: enrichment });
  const companyResult = await search.load(route('companies/[id]/web-enrichment')).POST(request(), ctx);
  assert.equal(companyResult.status, 200);
  assert.deepEqual((await companyResult.json()).enrichment, enrichment);
  assert.equal(search.calls[0].payload.tools[0].type, 'web_search');
});

const unavailableRoutes = [
  ['audit', 'chat', { url: 'https://fixture.invalid/' }],
  ['audit-prospections/[id]/generate', 'chat'],
  ['companies/[id]/web-enrichment', 'responses'],
  ['news/[id]/generate', 'responses'],
  ['news/[id]/generate-article', 'responses'],
  ['penelope/weekly-topics', 'responses'],
];

for (const [path, api, body] of unavailableRoutes) {
  test(`${path} utilise Terra et signale le refus fournisseur`, async () => {
    const f = fixture({ fetch: async url => {
      assert.match(String(url), /^https:\/\/fixture\.invalid\//);
      return new Response('<html><head><title>Fixture</title></head><body><h1>Accueil</h1></body></html>', {
        headers: { 'content-type': 'text/html' },
      });
    } });
    const result = await f.load(route(path)).POST(request(body), ctx);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].api, api);
    const { payload } = f.calls[0];
    assert.equal(payload.model, 'gpt-6.1-terra');
    assert.ok(payload.text?.format || payload.response_format);
    if (path === 'audit-prospections/[id]/generate') {
      assert.match(payload.messages[0].content, /Aucune visite, rencontre sur place/);
      assert.match(payload.messages[0].content, /nomme dès l’objet la prestation/);
      assert.match(JSON.stringify(payload.messages), /la refonte ou modernisation du site/);
    }
    if (path.includes('web-enrichment')) assert.equal(payload.tools[0].type, 'web_search');
    assert.equal(result.status, 502);
    const response = await result.json();
    assert.match(response.message, /modèle.*indisponible/);
    assert.doesNotMatch(JSON.stringify(response), /Diagnostic inaccessible/);
  });
}

test('les deux relances courtes utilisent Luna et conservent leurs formats et sorties', async () => {
  const text = 'Votre formulaire fonctionne-t-il après la mise à jour ?';
  const f = fixture({ generated: { subject: 'Vérification', emailContent: text, follow_up_text: text } });
  const commercial = await f.load(route('audit-prospections/[id]/follow-up/generate')).POST(request(), ctx);
  const social = await f.load(route('publications/[id]/generate-follow-up')).POST(request(), ctx);
  assert.equal(commercial.status, 200);
  assert.equal(social.status, 200);
  assert.equal((await commercial.json()).followUp.emailContent, text);
  assert.equal((await social.json()).publication.follow_up_text, text);
  const [chat, responses] = f.calls.map(call => call.payload);
  assert.match(chat.messages[0].content, /simple réponse par e-mail, puis le téléphone/);
  assert.equal(chat.model, 'gpt-6-luna');
  assert.equal(responses.model, 'gpt-6-luna');
  assert.equal(chat.reasoning_effort, 'low');
  assert.equal(responses.reasoning.effort, 'low');
  assert.equal(chat.response_format.type, 'json_object');
  assert.equal(responses.text.format.type, 'json_schema');
});

test('la révision reste une proposition Markdown avec les métadonnées et les déclinaisons préservées', async () => {
  const f = fixture({ generated: { content: '## Sauvegardes\nTexte révisé.' } });
  const response = await f.load(route('news/[id]/revise-article')).POST(request({
    article, instructions: 'Raccourcis le texte', sourceUrl: '',
  }), ctx);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.changes, { content: '## Sauvegardes\nTexte révisé.' });
  assert.deepEqual(result.declinations, ['facebook']);
  assert.equal(f.calls[0].payload.model, 'gpt-6.1-terra');
  assert.equal(f.calls[0].payload.text.format.strict, true);
  assert.equal(f.calls[0].options.timeout, 45_000);

  const timeout = fixture({ timeout: true });
  const failed = await timeout.load(route('news/[id]/revise-article')).POST(request({
    article, instructions: 'Raccourcis le texte', sourceUrl: '',
  }), ctx);
  assert.equal(failed.status, 504);
  assert.match((await failed.json()).message, /trop de temps/);
});

test('la projection de refonte garde GPT-Image-2 et traite un refus sans écrire de PDF ou de visuel', async () => {
  let edits = 0;
  const f = fixture({ fetch: async (url, init) => {
    if (url === prospection.before_image_url) return new Response('capture', { headers: { 'content-type': 'image/png' } });
    assert.equal(url, 'https://api.openai.com/v1/images/edits');
    assert.equal(init.body.get('model'), 'gpt-image-2');
    assert.equal(init.body.get('size'), '1536x1024');
    assert.equal(init.body.get('quality'), 'medium');
    edits++;
    return Response.json({ error: { code: 'model_not_found' } }, { status: 404 });
  } });
  const result = await f.load(route('audit-prospections/[id]/generate-proposal')).POST(request(), ctx);
  assert.equal(edits, 1);
  assert.equal(result.status, 502);
  assert.match((await result.json()).message, /modèle.*visuels.*indisponible/);
});

test('le PDF prévisualisé et le PDF stocké gardent des empreintes contrôlées sans envoi', async () => {
  const auditBuffer = Buffer.from('%PDF-1.7 audit fictif');
  let proposalBuffer = Buffer.from('%PDF-1.7 proposition fictive');
  const file = 'company/prospection/proposition-redesign-lbmedia.pdf';
  const stored = { ...prospection };
  const tables = { audit_prospections: stored, website_audits: audit, companies: company };
  const admin = {
    from(table) { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: tables[table] }) }; },
    storage: { from(bucket) {
      assert.equal(bucket, 'audit-client-reports');
      return { download: async path => {
        assert.equal(path, file);
        return { data: new Blob([proposalBuffer]) };
      } };
    } },
  };
  const load = testLoader({
    '@/lib/supabase-admin': { supabaseAdmin: admin },
    '@/lib/audit-prospection-report': { generateClientReportPdf: async () => auditBuffer },
  }, { ReadableStream, process: { env: { NEXT_PUBLIC_SUPABASE_URL: origin } } });
  const pdfs = load('lib/audit-prospection-pdfs.ts');
  stored.sent_attachment_url = stored.attachment_url = pdfs.privateProposalReference(file, pdfs.proposalPdfSource(stored, company, audit));
  const get = kind => load(route('audit-prospections/[id]/preview-pdf')).GET(new Request(`https://office.example.invalid/?kind=${kind}`), ctx);
  for (const [kind, expected] of [['audit', auditBuffer], ['proposal', proposalBuffer], ['sent-proposal', proposalBuffer]]) {
    const response = await get(kind);
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(bytes, expected);
    assert.equal(response.headers.get('x-pdf-sha256'), createHash('sha256').update(bytes).digest('hex'));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  const initial = await pdfs.loadProposalPdf(stored);
  const preview = (await get('proposal')).headers.get('x-pdf-preview');
  assert.doesNotThrow(() => pdfs.verifyPdfPreview(initial, preview));
  proposalBuffer = Buffer.from('%PDF-1.7 nouvelle version');
  const changed = await pdfs.loadProposalPdf(stored);
  assert.throws(() => pdfs.verifyPdfPreview(changed, preview), error => error.status === 409);
});
