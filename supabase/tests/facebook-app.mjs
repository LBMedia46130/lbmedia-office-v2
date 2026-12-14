
import assert from 'node:assert/strict';
import test from 'node:test';
import { testLoader } from './load-ts.mjs';

const image = 'https://storage.example.invalid/shared.png';
const dueAt = '2024-01-01T10:00:00Z';
const oldDate = '2023-01-01T10:00:00Z';
const env = { VERCEL_ENV: 'production', CRON_SECRET: 'fake-cron', ALLOW_FACEBOOK_PUBLISHING: 'true', META_PAGE_ID: '5', META_PAGE_ACCESS_TOKEN: 'fake-meta' };

function publication(id, status, extra = {}) {
  return { id, status, channel: 'facebook', content: 'Texte fictif', link_url: 'https://example.invalid/',
    image_url: null, news_id: null, updated_at: oldDate, scheduled_at: status === 'scheduled' ? dueAt : null, ...extra };
}

function fixture(rows, { failure, saveError, news = [], config = {} } = {}) {
  const calls = [];
  const tableRows = {
    publications: rows, news,
    linkedin_connection: [{ access_token: 'fake-linkedin', organization_urn: 'urn:li:organization:17' }],
  };
  const db = { from(table) {
    assert.ok(table in tableRows, 'Écriture hors du périmètre simulé : ' + table);
    const filters = [];
    let changes;
    const run = (many) => {
      const matched = tableRows[table].filter(row => filters.every(filter => filter(row)));
      if (changes && saveError && changes.status === 'published') return { data: null, error: { message: 'Échec simulé' } };
      if (changes) matched.forEach(row => Object.assign(row, changes));
      const snapshot = matched.map(row => ({ ...row }));
      return { data: many ? snapshot : snapshot[0] ?? null, error: null };
    };
    return {
      select() { return this; },
      update(values) { changes = values; return this; },
      eq(key, value) { filters.push(row => row[key] === value); return this; },
      is(key, value) { return this.eq(key, value); },
      lte(key, value) { filters.push(row => row[key] && Date.parse(row[key]) <= Date.parse(value)); return this; },
      in(key, list) { filters.push(row => list.includes(row[key])); return this; },
      limit() { return this; },
      order: async () => run(true),
      maybeSingle: async () => run(false),
      single: async () => run(false),
    };
  }};
  const load = testLoader({
    '@/lib/supabase-admin': { supabaseAdmin: db },
    '@/lib/linkedin-workflow': { linkedInMode: () => 'legacy' },
    '@/lib/linkedin-auth': { linkedInActor: async () => ({ source: 'scheduler', userId: null }) },
    '@/lib/linkedin-publish': { publishTransactionalLinkedIn() { throw Error('Mode inattendu'); } },
  }, {
    process: { env: { ...env, ...config } },
    fetch: async (target, options) => {
      const url = new URL(target);
      calls.push({ url, options });
      if (url.hostname === 'graph.facebook.com') {
        if (failure === 'network') throw new Error('Résultat réseau inconnu');
        if (failure === 'image') return Response.json({ error: 'Image unavailable' }, { status: 400 });
        if (failure === 'meta') return Response.json({ error: 'Internal error' }, { status: 503 });
        return Response.json(url.pathname.endsWith('/photos') ? { post_id: '5_42', id: '18' } : { id: '5_42' });
      }
      if (target === image) return new Response('faux visuel', { headers: { 'Content-Type': 'image/png' } });
      if (url.pathname === '/rest/images' && url.searchParams.get('action') === 'initializeUpload') {
        return Response.json({ value: { uploadUrl: 'https://www.linkedin.com/upload-fictif', image: 'urn:li:image:17' } });
      }
      if (target === 'https://www.linkedin.com/upload-fictif') return new Response(null, { status: 201 });
      if (url.pathname.startsWith('/rest/images/')) return Response.json({ status: 'AVAILABLE' });
      if (target === 'https://api.linkedin.com/rest/posts') return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:21' } });
      throw Error('Tout appel réseau non prévu est interdit');
    },
  });
  const context = id => ({ params: Promise.resolve({ id }) });
  return {
    calls,
    manual: id => load('app/api/publications/[id]/publish-facebook/route.ts').POST(new Request('https://office.invalid', { method: 'POST' }), context(id)),
    prepare: (id, status) => load('app/api/publications/[id]/route.ts').PATCH(new Request('https://office.invalid', {
      method: 'PATCH', body: JSON.stringify({ status, prepare_facebook_publish: true }),
    }), context(id)),
    scheduler: async () => (await load('app/api/scheduler/publish-due/route.ts').GET(new Request(
      'https://office.invalid', { headers: { authorization: 'Bearer fake-cron' } },
    ))).json(),
  };
}

for (const scheduled of [false, true]) {
  for (const withImage of [false, true]) {
    test((scheduled ? 'Scheduler' : 'Manuel') + (withImage ? ' avec visuel' : ' sans visuel'), async () => {
      const row = publication('fb', scheduled ? 'scheduled' : 'ready',
        withImage ? scheduled ? { news_id: 'actualité', image_url: '  ' } : { image_url: image } : {});
      const f = fixture([row], { news: [{ id: 'actualité', image_url: image }] });
      if (scheduled) assert.equal((await f.scheduler()).published, 1);
      else assert.equal((await f.manual(row.id)).status, 200);
      const [call] = f.calls;
      assert.equal(call.url.pathname, '/v26.0/5/' + (withImage ? 'photos' : 'feed'));
      const body = new URLSearchParams(call.options.body);
      assert.equal(body.get(withImage ? 'caption' : 'message'), 'Texte fictif\n\nhttps://example.invalid/');
      assert.equal(body.get('url'), withImage ? image : null);
      assert.equal(row.status, 'published');
      assert.equal(row.published_url, 'https://www.facebook.com/5/posts/42');
      assert.ok(row.published_at.endsWith('Z'));
      assert.equal(row.scheduled_at, null);
      assert.equal((await f.scheduler()).processed, 0);
      assert.equal(f.calls.length, 1);
    });
  }
}

test('LinkedIn et Facebook publient le même visuel de groupe', async () => {
  const common = { group_id: 'groupe', image_url: image };
  const facebook = publication('fb', 'scheduled', common);
  const linkedin = publication('li', 'scheduled', { ...common, channel: 'linkedin' });
  const f = fixture([facebook, linkedin]);
  const result = await f.scheduler();
  assert.equal(result.published, 2, JSON.stringify(result));
  const fbCall = f.calls.find(call => call.url.hostname === 'graph.facebook.com');
  assert.equal(new URLSearchParams(fbCall.options.body).get('url'), image);
  const linkedinImage = f.calls.find(call => call.url.href === image);
  assert.equal(linkedinImage.options.method, 'GET');
  const linkedinPost = f.calls.find(call => call.url.pathname === '/rest/posts');
  assert.equal(JSON.parse(linkedinPost.options.body).content.media.id, 'urn:li:image:17');
  assert.equal(linkedin.image_url, facebook.image_url);
});

for (const failure of ['image', 'meta', 'network']) {
  test('Échec ' + failure + ' sans repli ni tentative automatique', async () => {
    const row = publication('fb', 'scheduled', { image_url: image, published_url: 'ancienne trace', published_at: oldDate });
    const f = fixture([row], { failure });
    const result = await f.scheduler();
    assert.equal(result.failed, 1);
    assert.match(result.results[0].message, failure === 'image' ? /visuel/ : /incertain/);
    assert.equal(row.status, 'failed');
    assert.equal(row.published_url, 'ancienne trace');
    assert.equal(row.published_at, oldDate);
    assert.equal(row.scheduled_at, dueAt);
    assert.equal((await f.scheduler()).processed, 0);
    assert.equal(f.calls.length, 1);
    assert.match(f.calls[0].url.pathname, /\/photos$/);
  });
}

test('Succès Meta puis échec de sauvegarde : aucune republication ni préparation obsolète', async () => {
  const row = publication('fb', 'scheduled', { image_url: image });
  const f = fixture([row], { saveError: true });
  assert.match((await f.scheduler()).results[0].message, /a été publié/);
  assert.equal((await f.prepare('fb', 'scheduled')).status, 409);
  assert.equal((await f.scheduler()).processed, 0);
  assert.equal((await f.manual('fb')).status, 400);
  assert.equal(f.calls.length, 1);
});

test('Scheduler et action manuelle simultanés : un seul envoi à Meta', async () => {
  const row = publication('fb', 'scheduled', { image_url: image });
  const f = fixture([row]);
  await Promise.all([f.scheduler(), f.scheduler(), f.manual('fb')]);
  assert.equal(f.calls.length, 1);
  assert.equal(row.status, 'published');
});

test('Drapeau Facebook du scheduler désactivé : programmation conservée', async () => {
  const row = publication('fb', 'scheduled');
  const f = fixture([row], { config: { ALLOW_FACEBOOK_PUBLISHING: 'false' } });
  assert.equal((await f.scheduler()).blocked, 1);
  assert.equal(row.status, 'scheduled');
  assert.equal(f.calls.length, 0);
});

for (const stage of [undefined, 'development', 'preview']) {
  test('Facebook hors production : aucun envoi ni réservation (' + String(stage) + ')', async () => {
    const row = publication('fb', 'scheduled');
    const before = { ...row };
    const f = fixture([row], { config: { VERCEL_ENV: stage } });
    assert.equal((await f.manual(row.id)).status, 403);
    assert.equal((await f.scheduler()).blocked, 1);
    assert.deepEqual(row, before);
    assert.equal(f.calls.length, 0);
  });
}

test('Motifs limités aux supports planifiés, reprise sans changement du statut', () => {
  const config = { VERCEL_ENV: 'production' };
  const load = testLoader({
    '@/lib/linkedin-workflow': { linkedInMode: () => 'paused' },
  }, { process: { env: config } });
  const { deliveryLocks } = load('lib/delivery-locks.ts');
  const { scheduledBlock } = load('lib/delivery-status.ts');
  const row = publication('fb', 'scheduled');
  for (const [channel, label] of [['website','WordPress'], ['facebook','Facebook'], ['brevo','Brevo'], ['linkedin','LinkedIn']]) {
    assert.match(scheduledBlock({ ...row, channel }, deliveryLocks()), new RegExp(label));
    for (const status of ['ready', 'draft', 'failed', 'published']) {
      assert.equal(scheduledBlock({ ...row, channel, status }, deliveryLocks()), null);
    }
  }
  config.ALLOW_FACEBOOK_PUBLISHING = 'true';
  assert.equal(scheduledBlock(row, deliveryLocks()), null);
  assert.equal(row.status, 'scheduled');
  config.ALLOW_BREVO_PUBLISHING = 'true';
  assert.match(scheduledBlock({ ...row, channel:'brevo' }, deliveryLocks()), /autorisation explicite/);
  assert.equal(scheduledBlock({ ...row, channel:'brevo', brevo_send_approved_at: oldDate }, deliveryLocks()), null);
});
