import assert from 'node:assert/strict';
import test from 'node:test';
import { testLoader } from './load-ts.mjs';

const newsRoute = 'app/api/news/[id]/generate-visual/route.ts';
const publicationRoute = 'app/api/publications/[id]/generate-visual/route.ts';
const priorUrl = 'https://storage.example.invalid/prior.png';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXdcAAAAASUVORK5CYII=', 'base64');

function fixture({ uploadFails, rpcError, noGeneratedImage, hasKey = true, groupId } = {}) {
  const news = { id: 'news-1', title: 'Maintenance des sites internet',
    content: 'Mettre à jour et sauvegarder le site web d’une entreprise de couverture.',
    image_url: priorUrl, updated_at: '2026-12-12T10:00:00Z' };
  const publications = ['facebook', 'linkedin'].map(channel => ({
    id: channel, news_id: groupId ? null : news.id, group_id: groupId ?? null,
    channel, status: 'draft', image_url: priorUrl,
  }));
  const calls = [];
  const admin = {
    from(table) {
      let id;
      return {
        select() { return this; },
        eq(field, value) {
          if (field === 'group_id') return Promise.resolve({ data: publications.filter(row => row.group_id === value) });
          id = value;
          return this;
        },
        maybeSingle: async () => ({ data: table === 'news' ? news : publications.find(row => row.id === id) }),
      };
    },
    storage: { from(bucket) {
      assert.equal(bucket, 'news-visuals');
      return {
        upload: async (path, bytes, options) => {
          calls.push({ type: 'upload', path, bytes, options });
          return { error: uploadFails ? new Error('upload failed') : null };
        },
        getPublicUrl: path => ({ data: { publicUrl: `https://storage.example.invalid/${path}` } }),
      };
    } },
    async rpc(name, args) {
      assert.equal(name, 'update_news_shared_visual');
      assert.equal(args.p_news_id, news.id);
      assert.equal(args.p_expected_updated_at, news.updated_at);
      calls.push({ type: 'swap', url: args.p_image_url });
      if (rpcError) return { error: { message: rpcError } };
      news.image_url = args.p_image_url;
      for (const publication of publications) publication.image_url = args.p_image_url;
      return { data: news };
    },
  };
  const overrides = {
    '@/lib/supabase-admin': { supabaseAdmin: admin },
    '@/lib/linkedin-workflow': {
      LinkedInWorkflowError: class extends Error {},
      linkedInVisualContext: async () => ({ locked: false, revisions: { facebook: 0, linkedin: 2 } }),
      editLinkedIn: async (publication, values, revision) => {
        assert.equal(revision, 2);
        calls.push({type:'individual-swap'});
        return Object.assign(publication, values);
      },
      linkedInRpc: async (name, args) => {
        assert.equal(name, 'update_linkedin_shared_visual');
        assert.equal(args.p_expected_revisions.linkedin, 2);
        calls.push({ type: 'group-swap' });
        for (const publication of publications) publication.image_url = args.p_image_url;
        return publications;
      },
    },
    openai: class {
      images = { generate: async input => {
        calls.push({ type: 'generate', ...input });
        return { data: noGeneratedImage ? [] : [{ b64_json: png.toString('base64') }] };
      } };
    },
  };
  const load = testLoader(overrides, { File, process: { env: hasKey ? { OPENAI_API_KEY: 'mock' } : {} } });
  return { news, publications, calls, post: load(newsRoute).POST, postPublication: load(publicationRoute).POST };
}

function context(id = 'news-1') { return { params: Promise.resolve({ id }) }; }

function request(instructions) {
  return new Request('https://office.example.invalid/', { method: 'POST', ...(instructions === undefined ? {} : {
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instructions }),
  }) });
}

function upload(bytes) {
  const body = new FormData();
  body.set('file', new File([bytes], 'image.png', { type: 'image/png' }));
  return new Request('https://office.example.invalid/', { method: 'POST', body });
}

test('la génération automatique conserve le modèle et donne la priorité à la maintenance', async () => {
  const f = fixture();
  assert.equal((await f.post(request(), context())).status, 200);
  assert.deepEqual(f.calls.map(call => call.type), ['generate', 'upload', 'swap']);
  const { prompt, model, size, quality } = f.calls[0];
  assert.match(prompt, /Maintenance des sites internet/);
  assert.match(prompt, /clientèle.*contexte secondaire/);
  assert.match(prompt, /Un écran peut être au premier plan/);
  assert.doesNotMatch(prompt, /Instructions de Laurent/);
  assert.deepEqual([model, size, quality], ['gpt-image-2', '1536x1024', 'medium']);
});

test('les consignes de composition et de style précèdent les réglages par défaut', async () => {
  const f = fixture();
  const instructions = 'Plan serré, style photo, sans chantier.';
  assert.equal((await f.post(request(instructions), context())).status, 200);
  assert.ok(f.calls[0].prompt.indexOf(instructions) > 0);
  assert.ok(f.calls[0].prompt.indexOf(instructions) < f.calls[0].prompt.indexOf('STYLE VISUEL LBMEDIA PAR DÉFAUT'));
});

test('l’import via Facebook réutilise le stockage et applique une URL commune sans clé OpenAI', async () => {
  const f = fixture({ hasKey: false });
  const response = await f.postPublication(upload(png), context('facebook'));
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls.map(call => call.type), ['upload', 'swap']);
  assert.deepEqual(f.calls[0].bytes, png);
  assert.equal(f.calls[0].options.contentType, 'image/png');
  const { image_url: url } = await response.json();
  assert.equal(f.news.image_url, url);
  assert.ok(f.publications.every(publication => publication.image_url === url));
});

test('un groupe autonome réutilise le mécanisme de visuel commun existant', async () => {
  const f = fixture({ groupId: 'group-1', hasKey: false });
  const response = await f.postPublication(upload(png), context('facebook'));
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls.map(call => call.type), ['upload', 'group-swap']);
  const { image_url: url, linked_count: count } = await response.json();
  assert.equal(count, 2);
  assert.ok(f.publications.every(publication => publication.image_url === url));
  assert.equal(f.news.image_url, priorUrl);
});

test('image déguisée, fichier trop volumineux et consigne trop longue sont rejetés avant tout changement', async () => {
  const f = fixture();
  for (const input of [upload(Buffer.from('<svg></svg>')), upload(Buffer.alloc(4 * 1024 * 1024 + 1)), request('a'.repeat(1501))]) {
    assert.equal((await f.post(input, context())).status, 400);
  }
  assert.deepEqual(f.calls, []);
  assert.equal(f.news.image_url, priorUrl);
});

test('une génération vide, un échec du stockage et un conflit préservent les visuels existants', async () => {
  const scenarios = [
    [{ noGeneratedImage: true }, 500, ['generate']],
    [{ uploadFails: true }, 500, ['generate', 'upload']],
    [{ rpcError: 'NEWS_VISUAL_STALE' }, 409, ['generate', 'upload', 'swap']],
  ];
  for (const [options, status, calls] of scenarios) {
    const f = fixture(options);
    assert.equal((await f.post(request('Sans chantier'), context())).status, status);
    assert.deepEqual(f.calls.map(call => call.type), calls);
    assert.ok([f.news, ...f.publications].every(row => row.image_url === priorUrl));
  }
});

test('Le remplacement du visuel d’une relance reste indépendant de la source', async () => {
  const f = fixture({ hasKey: false });
  const relance = f.publications.find(p => p.channel === 'linkedin');
  Object.assign(relance, {news_id:null,source_publication_id:'source',linkedin_revision:2});
  const source = Object.freeze({...relance,id:'source',status:'published',source_publication_id:null,news_id:f.news.id});
  f.publications.push(source);
  const response = await f.postPublication(upload(png), context('linkedin'));
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls.map(c=>c.type), ['upload','individual-swap']);
  assert.notEqual(relance.image_url,priorUrl);
  assert.equal(source.image_url,priorUrl);
  assert.equal(f.publications[0].image_url,priorUrl);
  assert.equal(f.news.image_url,priorUrl);
});
