import assert from 'node:assert/strict';
import test from 'node:test';
import { testLoader } from './load-ts.mjs';

const route = 'app/api/publications/[id]/generate/route.ts';
const imageUrl = 'https://storage.example.invalid/shared.png';
const generated = {
  title: 'Vérifier son site', content: 'Testez votre formulaire après une mise à jour.',
  slug: null, seo_title: null, meta_description: null, subject: 'Maintenance',
  preview_text: 'Vérifiez votre formulaire', call_to_action: 'EN_SAVOIR_PLUS',
  link_url: null, hashtags: '#MaintenanceWeb',
};

function fixture(channel, { modelUnavailable, emptyResponse, linkedInBlocked } = {}) {
  const publication = {
    id: 'fixture-publication', channel, news_id: 'fixture-news', status: 'draft',
    content: 'Texte précédent', image_url: null, linkedin_revision: 3,
    news: { title: 'Maintenance des sites internet', content: 'Tester les formulaires après une mise à jour.',
      source_url: 'https://example.invalid/article', image_url: imageUrl },
  };
  const calls = [];

  class NotFoundError extends Error {
    status = 404;
    code = 'model_not_found';
  }
  class OpenAI {
    static NotFoundError = NotFoundError;
    responses = { create: async request => {
      calls.push({ type: 'generation', request });
      if (modelUnavailable) throw new NotFoundError('Provider diagnostic');
      return { output_text: emptyResponse ? '' : JSON.stringify(generated) };
    } };
  }
  class LinkedInWorkflowError extends Error {}

  function save(type, changes) {
    calls.push({ type, changes });
    Object.assign(publication, changes);
    return publication;
  }
  const handler = testLoader({
    openai: OpenAI,
    '@/lib/lbmedia-context': { getLbmediaContext: () => 'Contexte éditorial LBMedia' },
    '@/lib/linkedin-workflow': {
      LinkedInWorkflowError,
      linkedInMode: () => 'transactional',
      assertLinkedInEditable: async () => {
        if (linkedInBlocked) throw new LinkedInWorkflowError('Diffusion en cours.');
      },
      linkedInVisualContext: async () => ({ locked: false }),
      editLinkedIn: async (target, changes) => {
        assert.equal(target.linkedin_revision, 3);
        return save('linkedInEdit', changes);
      },
    },
    '@/lib/supabase-admin': { supabaseAdmin: { from(table) {
      assert.equal(table, 'publications');
      let patch;
      return {
        select() { return this; },
        eq(field, id) { assert.equal(field, 'id'); assert.equal(id, publication.id); return this; },
        maybeSingle: async () => ({ data: publication }),
        update(value) { patch = value; return this; },
        single: async () => ({ data: save('publicationEdit', patch) }),
      };
    } } },
  }, { process: { env: { OPENAI_API_KEY: 'mock' } } })(route).POST;

  function generate() {
    return handler(new Request('https://office.example.invalid/', { method: 'POST' }), {
      params: Promise.resolve({ id: publication.id }),
    });
  }
  return { publication, calls, generate };
}

for (const channel of ['facebook', 'linkedin', 'brevo', 'google_business', 'website']) {
  test(`génère et enregistre le contenu de ${channel} avec le modèle de remplacement`, async () => {
    const f = fixture(channel);
    const response = await f.generate();
    assert.equal(response.status, 200);
    const result = await response.json();
    const request = f.calls[0].request;
    assert.equal(request.model, 'gpt-6.1-terra');
    assert.equal(request.text.format.type, 'json_schema');
    assert.equal(request.text.format.strict, true);
    assert.match(request.input, /Maintenance des sites internet/);
    assert.deepEqual(f.calls.map(call => call.type), ['generation', channel === 'linkedin' ? 'linkedInEdit' : 'publicationEdit']);
    assert.equal(result.publication.content, generated.content);
    assert.equal(result.publication.status, 'draft');
    if (['facebook', 'linkedin', 'google_business'].includes(channel)) assert.equal(result.publication.image_url, imageUrl);
    if (channel === 'linkedin') assert.equal(result.publication.hashtags, generated.hashtags);
    if (channel === 'brevo') assert.equal(result.publication.subject, generated.subject);
    if (channel === 'website') assert.equal(result.publication.title, generated.title);
  });
}

test('un 404 fournisseur est expliqué et le texte précédent est conservé', async () => {
  const f = fixture('facebook', { modelUnavailable: true });
  const response = await f.generate();
  assert.equal(response.status, 502);
  const result = await response.json();
  assert.equal(result.success, false);
  assert.match(result.message, /modèle.*indisponible/);
  assert.doesNotMatch(JSON.stringify(result), /Provider diagnostic/);
  assert.deepEqual(f.calls.map(call => call.type), ['generation']);
  assert.equal(f.publication.content, 'Texte précédent');
});

test('une réponse sans texte ne remplace pas le contenu existant', async () => {
  const f = fixture('linkedin', { emptyResponse: true });
  assert.equal((await f.generate()).status, 500);
  assert.deepEqual(f.calls.map(call => call.type), ['generation']);
  assert.equal(f.publication.content, 'Texte précédent');
});

test('le verrou LinkedIn empêche la génération avant tout appel au fournisseur', async () => {
  const f = fixture('linkedin', { linkedInBlocked: true });
  assert.equal((await f.generate()).status, 409);
  assert.deepEqual(f.calls, []);
  assert.equal(f.publication.content, 'Texte précédent');
});
