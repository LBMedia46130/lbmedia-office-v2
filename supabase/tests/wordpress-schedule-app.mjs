import assert from 'node:assert/strict';
import test from 'node:test';
import { future, wordpressFixture } from './wordpress-schedule-fixture.mjs';
import { testLoader } from './load-ts.mjs';

test('programme, déplace et annule sans modifier Elementor, le visuel, le slug et le SEO', async () => {
  const f = wordpressFixture();
  const { parisScheduleInput } = f.load('lib/wordpress-schedule-time.ts');
  const before = structuredClone(f.remote);
  for (const time of [future(10), future(20)]) {
    const response = await f.wordpress('POST', { action: 'schedule', date: parisScheduleInput(time) });
    assert.equal(response.status, 200);
    const confirmed = await response.json();
    assert.equal(confirmed.date, time);
    assert.match(confirmed.link, /maintenance/);
    assert.equal(f.row.scheduled_at, time);
  }
  assert.equal((await f.wordpress('POST', { action: 'cancel' })).status, 200);
  assert.equal(f.row.status, 'draft');
  assert.equal(f.news.status, 'draft');
  assert.equal(f.row.scheduled_at, null);
  assert.deepEqual(f.remoteWrites.map(p => Object.keys(p)), [['status','date_gmt'],['status','date_gmt'],['status']]);
  for (const key of ['content','slug','meta','featured_media']) assert.deepEqual(f.remote[key], before[key]);
});

test('récupère une écriture dont la réponse a été perdue sans seconde écriture', async () => {
  const f = wordpressFixture();
  const { parisScheduleInput } = f.load('lib/wordpress-schedule-time.ts');
  f.state.loseResponse = true;
  assert.equal((await f.wordpress('POST', { action: 'schedule', date: parisScheduleInput(future(10)) })).status, 200);
  assert.equal(f.remoteWrites.length, 1);
  assert.equal(f.row.status, 'scheduled');
});

test('publication immédiate et resynchronisation du statut sans second envoi', async () => {
  const f = wordpressFixture();
  assert.equal((await f.wordpress('POST', { action: 'publish' })).status, 200);
  assert.equal((await f.wordpress('POST', { action: 'publish' })).status, 200);
  assert.equal(f.remoteWrites.length, 1);
  assert.equal(f.row.status, 'published');
  assert.equal(f.row.published_url, f.remote.link);
});

test('scheduler natif : retard WP-Cron, confirmation ultérieure et ancienne échéance conservée si le statut diverge', async () => {
  const f = wordpressFixture({ initialStatus: 'future' });
  f.social.status = 'draft'; f.linkedIn.status = 'draft';
  const date = '2025-01-01T10:00:00.000Z';
  f.row.status = 'scheduled'; f.row.scheduled_at = date; f.remote.date_gmt = date;
  assert.match((await (await f.scheduler()).json()).results[0].message, /En attente/);
  f.remote.status = 'draft';
  assert.match((await (await f.scheduler()).json()).results[0].message, /date Office conservée/);
  assert.equal(f.row.scheduled_at, date);
  f.remote.status = 'publish';
  assert.equal((await (await f.scheduler()).json()).results[0].success, true);
  assert.equal(f.row.status, 'published');
  assert.equal(f.remoteWrites.length, 0);
});

test('transition : la programmation héritée reste traitée lorsque le mode natif est désactivé', async () => {
  const f = wordpressFixture({ native: false });
  f.social.status = 'draft'; f.linkedIn.status = 'draft';
  f.row.status = 'scheduled'; f.row.scheduled_at = '2025-01-01T10:00:00Z';
  assert.equal((await f.wordpress('POST', { action: 'schedule' })).status, 409);
  assert.equal((await (await f.scheduler()).json()).results[0].success, true);
  assert.deepEqual(f.remoteWrites, [{ status: 'publish' }]);
});

test('conversion heure de Paris, heures répétées, heures inexistantes et marge avant échéance', async () => {
  const f = wordpressFixture();
  const { wordpressScheduleInstant } = f.load('lib/wordpress-schedule-time.ts');
  assert.equal(wordpressScheduleInstant('2027-01-15T10:00'), '2027-01-15T09:00:00.000Z');
  assert.equal(wordpressScheduleInstant('2027-07-15T10:00'), '2027-07-15T08:00:00.000Z');
  assert.throws(() => wordpressScheduleInstant('2027-03-28T02:30'), /inexistante/);
  assert.throws(() => wordpressScheduleInstant('2027-10-31T02:30'), /ambiguë/);
  assert.equal((await f.wordpress('POST', { action: 'schedule', date: '2025-01-01T10:00' })).status, 400);
  assert.equal(f.remoteWrites.length, 0);
});

test('Facebook et LinkedIn bloqués avant réservation, sans changer l’horaire ; publication sans lien autorisée par le garde', async () => {
  const f = wordpressFixture({ initialStatus: 'future' });
  f.remote.date_gmt = future(10);
  const result = await f.load('lib/facebook-publishing.ts').publishFacebook(f.social.id, { scheduledAt: f.social.scheduled_at, dueAt: future(1) });
  assert.equal(result.blocked, true);
  assert.equal(f.social.status, 'scheduled');
  const li = await f.load('lib/linkedin-publish.ts').publishTransactionalLinkedIn(new Request('http://office.invalid/', {
    method: 'POST', body: JSON.stringify({ revision: 3, request_id: '031d1ae6-2646-4833-b7d7-339f6c889120' }),
  }), f.linkedIn.id, { source: 'manual', userId: 'fixture' }, () => { throw Error('Aucun envoi'); });
  assert.equal((await li.json()).blocked, true);
  assert.equal(f.writes.length, 0);
  const { wordpressSocialBlock } = f.load('lib/wordpress-social-link.ts');
  assert.equal(await wordpressSocialBlock({ ...f.social, link_url: null }), null);
  f.remote.status = 'publish'; f.state.public = true;
  assert.equal(await wordpressSocialBlock(f.social), null);
  f.row.status = 'published'; f.row.published_url = f.social.link_url;
  f.remote.password = 'fictif';
  assert.match(await wordpressSocialBlock(f.social), /En attente/);
});

test('actualisation Elementor d’un article programmé : le statut et la date restent gérés par WordPress', async () => {
  const template = [
    { id: 'title', settings: { title: 'TITRE_ARTICLE_LBMEDIA' } },
    { id: 'text', settings: { editor: 'CONTENU_ARTICLE_LBMEDIA' } },
    { id: 'image', settings: { image: { url: 'image_article_lbmedia' } } },
  ];
  const original = [
    { id: 'title', settings: { title: 'Ancien titre' } },
    { id: 'text', settings: { editor: '<p>Ancien texte</p>' } },
    { id: 'image', settings: { image: { id: 8, url: 'https://wordpress.example.invalid/photo.jpg' } } },
    { id: 'custom', settings: { title: 'Bloc Elementor à conserver' } },
  ];
  const row = { id: 'website', channel: 'website', wordpress_post_id: 71, status: 'scheduled',
    title: 'Titre', content: '## Maintenance\nUne sauvegarde **utile**.', slug: 'maintenance',
    focus_keyword: 'maintenance', seo_title: 'Titre SEO', meta_description: 'Description SEO' };
  let written;
  const load = testLoader({ '@/lib/supabase-admin': { supabaseAdmin: { from() {
    return { select() { return this; }, eq() { return this; }, update() { return this; },
      maybeSingle: async () => ({ data: row }), single: async () => ({ data: row }) };
  } } } }, {
    process: { env: { WORDPRESS_URL: 'https://wordpress.example.invalid', WORDPRESS_USERNAME: 'mock',
      WORDPRESS_APP_PASSWORD: 'mock', WORDPRESS_NATIVE_SCHEDULING: 'true' } },
    fetch: async (target, options) => {
      const url = new URL(target);
      assert.equal(url.origin, 'https://wordpress.example.invalid');
      if (options.method === 'POST') {
        assert.equal(url.pathname, '/wp-json/wp/v2/posts/71');
        written = JSON.parse(options.body);
        return Response.json({ id: 71, link: `${url.origin}/maintenance/`, status: 'future', date_gmt: future(10) });
      }
      return Response.json({ meta: { _elementor_data: JSON.stringify(url.pathname.endsWith('/2468') ? template : original) } });
    },
  });
  const response = await load('app/api/publications/[id]/publish-wordpress/route.ts').POST(new Request('http://office.invalid/', { method: 'POST' }), { params: Promise.resolve({ id: row.id }) });
  assert.equal(response.status, 200);
  assert.ok(!('status' in written) && !('date_gmt' in written));
  assert.equal(written.slug, 'maintenance');
  assert.match(written.content, /<h2>Maintenance<\/h2>/);
  assert.equal(written.meta.rank_math_title, 'Titre SEO');
  assert.equal(written.meta.rank_math_description, 'Description SEO');
  const blocks = JSON.parse(written.meta._elementor_data);
  assert.deepEqual(blocks.slice(2), original.slice(2));
});

test('deux demandes concurrentes et répétition de la même date : une écriture et relecture indépendante', async () => {
  const f = wordpressFixture();
  const date = f.load('lib/wordpress-schedule-time.ts').parisScheduleInput(future(20));
  const schedule = () => f.wordpress('POST', { action: 'schedule', date });
  const results = await Promise.all([schedule(), schedule()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(f.remoteReads.length, 3);
  assert.equal((await schedule()).status, 200);
  assert.equal(f.remoteWrites.length, 1);
  assert.equal(f.row.wordpress_schedule_state, 'future');
});

test('panne avant demande, puis relecture indisponible : verrou maintenu jusqu’à vérification', async () => {
  const f = wordpressFixture();
  const date = f.load('lib/wordpress-schedule-time.ts').parisScheduleInput(future(20));
  f.state.offline = true;
  const schedule = () => f.wordpress('POST', { action: 'schedule', date });
  const error = await schedule();
  assert.equal(error.status, 502);
  assert.match((await error.json()).message, /non confirmé/);
  assert.equal(f.remoteWrites.length, 0);
  f.state.offline = false;
  f.state.failReadback = true;
  assert.equal((await schedule()).status, 502);
  assert.equal(f.row.status, 'draft');
  f.state.failReadback = false;
  assert.equal((await schedule()).status, 409);
  assert.equal((await f.wordpress('POST', { action: 'refresh' })).status, 409);
  f.row.updated_at = future(-5);
  assert.equal((await f.wordpress('POST', { action: 'refresh' })).status, 200);
  assert.equal(f.row.status, 'scheduled');
  assert.equal(f.remoteWrites.length, 1);
});

test('article privé, lien dans le texte et date distante modifiée hors Office', async () => {
  const f = wordpressFixture({ initialStatus: 'private' });
  f.state.public = true;
  const guard = f.load('lib/wordpress-social-link.ts').wordpressSocialBlock;
  assert.match(await guard({ ...f.social, link_url: null, content: 'Lire ' + f.social.link_url }), /En attente/);
  assert.equal((await f.wordpress('POST', { action: 'publish' })).status, 409);
  f.remote.status = 'future';
  f.remote.date_gmt = future(30);
  assert.equal((await f.wordpress('POST', { action: 'cancel', expectedDate: future(20) })).status, 409);
  assert.equal(f.remoteWrites.length, 0);
});

test('alerte sociale sans décalage, puis annulation externe synchronisée sur une programmation native', async () => {
  const f = wordpressFixture();
  f.social.scheduled_at = future(15);
  f.linkedIn.scheduled_at = future(20);
  const before = structuredClone([f.social, f.linkedIn]);
  const date = f.load('lib/wordpress-schedule-time.ts').parisScheduleInput(future(20));
  const result = await (await f.wordpress('POST', { action: 'schedule', date })).json();
  assert.match(result.warning, /Facebook, LinkedIn/);
  f.remote.status = 'draft';
  await f.wordpress('POST', { action: 'refresh' });
  assert.equal(f.row.status, 'draft');
  assert.equal(f.row.scheduled_at, null);
  assert.deepEqual([f.social, f.linkedIn], before);
});

test('Google refuse une marge insuffisante sans déplacer la date ni transmettre le post', async () => {
  const { googleBusinessFixture, articleUrl } = await import('./google-business-fixture.mjs');
  const f = googleBusinessFixture();
  f.local.link_url = articleUrl;
  f.state.articlePublic = false;
  f.state.articleDate = future(20);
  const date = f.load('lib/paris-date-time.ts').parisDateTimeInput(future(21));
  const response = await f.pub('POST', { action: 'schedule', updatedAt: f.local.updated_at, date });
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /deux minutes/);
  assert.equal(f.writes.length, 0);
  assert.equal(f.calls.filter(c => c.kind === 'POST').length, 0);
});

test('deux publications immédiates concurrentes ne produisent qu’un seul envoi WordPress', async () => {
  const f = wordpressFixture();
  const publish = () => f.wordpress('POST', { action: 'publish' });
  const result = await Promise.all([publish(), publish()]);
  assert.deepEqual(result.map(r => r.status).sort(), [200, 409]);
  assert.equal(f.remoteWrites.length, 1);
  assert.equal(f.row.status, 'published');
});

test('refus WordPress et échéance très proche : aucune confirmation erronée', async () => {
  const f = wordpressFixture();
  f.state.forceStatus = 'draft';
  const date = f.load('lib/wordpress-schedule-time.ts').parisScheduleInput(future(20));
  assert.equal((await f.wordpress('POST', { action: 'schedule', date })).status, 409);
  assert.equal(f.row.scheduled_at, null);
  f.remote.status = 'future';
  f.remote.date_gmt = future(0);
  assert.equal((await f.wordpress('POST', { action: 'cancel' })).status, 409);
  assert.equal(f.remoteWrites.length, 1);
});
