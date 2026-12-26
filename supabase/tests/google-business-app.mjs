import assert from 'node:assert/strict';
import test from 'node:test';
import { googleBusinessFixture, googleParent, postName, articleUrl, imageUrl, future } from './google-business-fixture.mjs';

const post = (fixture, action, date) => fixture.pub('POST', { action, date, updatedAt: fixture.local.updated_at });
const dates = fixture => fixture.load('lib/paris-date-time.ts');
const futureParis = (fixture, hours) => dates(fixture).parisDateTimeInput(future(hours));
const creates = fixture => fixture.calls.filter(call => call.kind === 'POST');

test('OAuth state vérifié par cookie : un callback invalide ne touche pas aux jetons', async () => {
  const f = googleBusinessFixture();
  const returnTo = '/publications/' + f.local.id;
  const connect = await f.oauth('connect', { return: returnTo });
  const authorization = new URL(connect.headers.get('location'));
  const state = authorization.searchParams.get('state');
  assert.match(state, /^[a-f0-9]{64}$/);
  assert.equal(authorization.searchParams.get('access_type'), 'offline');
  assert.match(connect.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(connect.headers.get('set-cookie'), /Secure/i);
  const mismatch = await f.oauth('callback', { state: 'a'.repeat(64), code: 'fixture' }, state + ':' + returnTo);
  assert.match(mismatch.headers.get('location'), /invalid_state/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.writes.length, 0);
  f.state.newRefresh = true;
  const success = await f.oauth('callback', { state, code: 'fixture' }, state + ':' + returnTo);
  assert.match(success.headers.get('location'), /google_business=connected/);
  assert.match(success.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(f.credentials.refresh_token, 'fixture-rotated');
});

test('la lecture des paramètres ne renouvelle rien, puis deux contrôles partagent un renouvellement', async () => {
  const f = googleBusinessFixture();
  f.credentials.expires_at = '2020-01-01T10:00:00Z';
  assert.equal((await (await f.statusRoute.GET()).json()).state, 'refresh');
  assert.equal(f.calls.length, 0);
  const results = await Promise.all([f.statusRoute.POST(), f.statusRoute.POST()]);
  for (const result of results) assert.equal((await result.json()).state, 'verified');
  assert.equal(f.calls.filter(call => call.kind === 'refresh_token').length, 1);
  assert.equal(f.credentials.scope, 'https://www.googleapis.com/auth/business.manage');
  assert.equal(f.credentials.refresh_token, 'fixture-refresh');
});

test('invalid_grant demande une reconnexion sans exposer la réponse Google ni modifier les jetons', async () => {
  const f = googleBusinessFixture();
  f.credentials.expires_at = '2020-01-01T10:00:00Z'; f.state.invalidGrant = true;
  const result = await (await f.statusRoute.POST()).json();
  assert.equal(result.state, 'reconnect');
  assert.doesNotMatch(JSON.stringify(result), /SECRET TEST|fixture-refresh/);
  assert.equal(f.writes.length, 0);
});

test('visuel commun et bouton transmis, confirmation LIVE requise pour le statut publié', async () => {
  const f = googleBusinessFixture();
  f.local.link_url = articleUrl; f.local.call_to_action = 'En savoir plus';
  assert.equal((await (await f.pub()).json()).image, imageUrl);
  assert.equal((await post(f, 'publish')).status, 200);
  assert.equal(f.local.google_business_delivery.phase, 'processing');
  assert.equal(f.local.google_business_delivery.postName, postName);
  assert.notEqual(f.local.status, 'published');
  assert.deepEqual(creates(f)[0].body.callToAction, { actionType: 'LEARN_MORE', url: articleUrl });
  assert.equal(creates(f)[0].body.media[0].sourceUrl, imageUrl);
  f.remote.state = 'LIVE';
  const synced = await f.load('lib/google-business-publishing.ts').syncGoogleBusinessPublications();
  assert.equal(synced[0].success, true);
  assert.equal(f.local.status, 'published');
  assert.equal(f.local.published_url, f.remote.searchUrl);
  assert.equal((await post(f, 'publish')).status, 409);
  assert.equal(creates(f).length, 1);
});

test('post volontaire sans visuel ni bouton, URL invalide refusée avant la réservation', async () => {
  const f = googleBusinessFixture();
  f.rows.news[0].image_url = null;
  f.local.call_to_action = 'En savoir plus'; f.local.link_url = 'javascript:alert(1)';
  assert.equal((await post(f, 'publish')).status, 400);
  assert.equal(f.writes.length, 0);
  f.local.link_url = ''; f.local.call_to_action = '';
  assert.equal((await post(f, 'publish')).status, 200);
  assert.ok(!creates(f)[0].body.media && !creates(f)[0].body.callToAction);
  assert.equal(f.calls.filter(c => c.kind === 'wordpress').length, 0);
});

test('programmer, déplacer et annuler le même post à partir de l’heure de Paris', async () => {
  const f = googleBusinessFixture();
  assert.equal((await post(f, 'schedule', futureParis(f, 24))).status, 200);
  assert.equal(f.local.google_business_delivery.phase, 'scheduled');
  assert.equal(creates(f)[0].body.scheduledTime, future(24));
  assert.equal((await post(f, 'schedule', futureParis(f, 48))).status, 200);
  assert.equal(f.local.scheduled_at, future(48));
  assert.equal(f.calls.find(c => c.kind === 'PATCH').search, '?updateMask=scheduledTime');
  assert.equal((await post(f, 'cancel')).status, 200);
  assert.equal(f.local.google_business_delivery.phase, 'cancelled');
  assert.equal(f.local.status, 'ready');
  assert.equal(f.local.scheduled_at, null);
  assert.equal(creates(f).length, 1);
});

test('une échéance différente de celle demandée reste incertaine', async () => {
  const f = googleBusinessFixture(); f.state.mismatchedDate = true;
  await post(f, 'schedule', futureParis(f, 24));
  assert.equal(f.local.google_business_delivery.phase, 'uncertain');
  assert.equal(f.local.scheduled_at, future(24));
  assert.equal(creates(f).length, 1);
});

test('relecture seule après perte de la réponse à un déplacement ou une annulation', async () => {
  const f = googleBusinessFixture();
  await post(f, 'schedule', futureParis(f, 24));
  f.state.patchLost = true;
  await post(f, 'schedule', futureParis(f, 48));
  assert.equal(f.local.google_business_delivery.phase, 'uncertain');
  assert.equal(f.local.scheduled_at, future(24));
  await post(f, 'refresh');
  assert.equal(f.local.scheduled_at, future(48));
  f.state.cancelLost = true;
  await post(f, 'cancel');
  assert.equal(f.local.google_business_delivery.phase, 'uncertain');
  await post(f, 'refresh');
  assert.equal(f.local.google_business_delivery.phase, 'cancelled');
  assert.equal(f.calls.filter(c => c.kind === 'PATCH').length, 1);
  assert.equal(f.calls.filter(c => c.kind === 'DELETE').length, 1);
  assert.equal(creates(f).length, 1);
});

test('demandes simultanées : la réservation compare la version locale', async () => {
  const f = googleBusinessFixture(); f.state.createDelay = 30;
  const result = await Promise.all([post(f, 'publish'), post(f, 'publish')]);
  assert.deepEqual(result.map(response => response.status).sort(), [200, 409]);
  assert.equal(creates(f).length, 1);
});

test('création incertaine et échec d’enregistrement après création : aucun POST rejoué', async () => {
  for (const mode of ['lost', 'saveLost']) {
    const f = googleBusinessFixture(); f.state[mode] = true;
    await post(f, 'publish');
    if (mode === 'saveLost') {
      assert.equal(f.local.google_business_delivery.phase, 'submitting');
      f.local.updated_at = future(-1);
    }
    await post(f, 'refresh');
    assert.equal(f.local.google_business_delivery.phase, 'uncertain');
    assert.equal((await post(f, 'publish')).status, 409);
    await f.load('lib/google-business-publishing.ts').syncGoogleBusinessPublications();
    assert.equal(creates(f).length, 1);
  }
});

test('refus Google : statut local explicite et correction volontaire avec trace', async () => {
  const f = googleBusinessFixture(); f.remote.state = 'REJECTED';
  await post(f, 'publish');
  assert.equal(f.local.google_business_delivery.phase, 'rejected');
  assert.equal(f.local.status, 'failed');
  assert.equal((await post(f, 'publish')).status, 409);
  await post(f, 'reset');
  assert.equal(f.local.status, 'ready');
  assert.equal(f.local.google_business_delivery.history[0].postName, postName);
});

test('article privé : échéance intacte, puis envoi qualitatif uniquement avant l’échéance', async () => {
  const f = googleBusinessFixture();
  f.state.articlePublic = false; f.local.link_url = articleUrl;
  const date = futureParis(f, 24);
  assert.equal((await post(f, 'publish')).status, 409);
  await post(f, 'schedule', date);
  assert.equal(f.local.google_business_delivery.phase, 'queued');
  assert.equal(f.local.scheduled_at, future(24));
  const run = f.load('lib/google-business-publishing.ts').syncGoogleBusinessPublications;
  await run();
  assert.equal(creates(f).length, 0);
  f.state.articlePublic = true; f.state.wpPassword = 'fictif';
  await run();
  assert.equal(creates(f).length, 0);
  f.state.wpPassword = '';
  const [result] = await run();
  assert.equal(result.pending, true);
  assert.equal(result.success, false);
  assert.equal(creates(f).length, 1);
  assert.equal(creates(f)[0].body.scheduledTime, future(24));
  assert.equal(f.local.google_business_delivery.phase, 'scheduled');
});

test('une échéance dépassée est conservée et exige une décision manuelle', async () => {
  const f = googleBusinessFixture(); f.state.articlePublic = false; f.local.link_url = articleUrl;
  await post(f, 'schedule', futureParis(f, 24));
  const past = future(-1);
  f.local.scheduled_at = past; f.local.google_business_delivery.requestedAt = past; f.local.google_business_delivery.initialRequestedAt = past;
  f.state.articlePublic = true;
  await f.load('lib/google-business-publishing.ts').syncGoogleBusinessPublications();
  assert.equal(f.local.scheduled_at, past);
  assert.equal(creates(f).length, 0);
  assert.equal((await post(f, 'publish')).status, 200);
  assert.ok(!creates(f)[0].body.scheduledTime);
  assert.equal(f.local.google_business_delivery.initialRequestedAt, past);
});

test('l’historique existant demeure intact et ne peut pas être renvoyé', async () => {
  const f = googleBusinessFixture();
  f.local.status = 'published'; f.local.published_url = 'https://www.google.com/search?q=historique';
  f.local.published_at = '2025-01-01T10:00:00Z';
  const snapshot = structuredClone(f.local);
  await post(f, 'refresh');
  assert.equal((await post(f, 'publish')).status, 409);
  await f.load('lib/google-business-publishing.ts').syncGoogleBusinessPublications();
  assert.deepEqual(f.local, snapshot);
  assert.equal(f.calls.length, 0);
});

test('conversion Europe/Paris hiver, été et changements d’heure', () => {
  const { parisDateTimeToUtc } = dates(googleBusinessFixture());
  assert.equal(parisDateTimeToUtc('2027-01-15T10:00'), '2027-01-15T09:00:00.000Z');
  assert.equal(parisDateTimeToUtc('2027-07-15T10:00'), '2027-07-15T08:00:00.000Z');
  assert.throws(() => parisDateTimeToUtc('2027-03-28T02:30'), /inexistante/);
  assert.throws(() => parisDateTimeToUtc('2027-10-31T02:30'), /ambiguë/);
});

test('fiche explicitement configurée et verrou de diffusion', async () => {
  const f = googleBusinessFixture();
  f.env.ALLOW_GOOGLE_BUSINESS_PUBLISHING = 'false';
  assert.equal((await post(f, 'publish')).status, 403);
  f.env.ALLOW_GOOGLE_BUSINESS_PUBLISHING = 'true';
  f.env.GOOGLE_BUSINESS_LOCATION = 'other.example.invalid/' + googleParent;
  assert.equal((await post(f, 'publish')).status, 503);
  assert.equal(f.calls.length, 0);
  assert.equal(f.writes.length, 0);
});

test("reprise explicite d’une date Office sans nouvelle saisie ni double envoi", async () => {
  const f = googleBusinessFixture();
  const { parisDateTimeToUtc, parisDateTimeInput } = dates(f);
  assert.equal(parisDateTimeToUtc("2026-12-29T08:10"), "2026-12-29T07:10:00.000Z");
  f.local.status = "scheduled";
  f.local.scheduled_at = future(36);
  f.local.image_url = imageUrl;
  const original = structuredClone(f.local);
  const sync = f.load("lib/google-business-publishing.ts").syncGoogleBusinessPublications;
  await sync();
  assert.deepEqual(f.local, original);
  assert.equal((await f.pub("POST")).status, 400);
  const request = { action: "schedule", date: parisDateTimeInput(original.scheduled_at), updatedAt: original.updated_at };
  assert.equal((await f.pub("POST", { ...request, updatedAt: future(-3) })).status, 409);
  assert.equal(f.calls.length, 0);
  assert.equal((await f.pub("POST", request)).status, 200);
  assert.equal((await f.pub("POST", request)).status, 409);
  await sync();
  assert.equal(creates(f).length, 1);
  assert.equal(creates(f)[0].body.scheduledTime, original.scheduled_at);
  assert.equal(creates(f)[0].body.summary, original.content);
  assert.equal(creates(f)[0].body.media[0].sourceUrl, original.image_url);
  f.remote.scheduledTime = future(72);
  assert.equal((await post(f, "cancel")).status, 409);
  assert.equal(f.state.deleted, false);
});

test("aucune création automatique si la date Office diverge de la demande validée", async () => {
  const f = googleBusinessFixture();
  f.local.status = "scheduled";
  f.local.scheduled_at = future(36);
  f.local.google_business_delivery = { phase: "queued", requestedAt: future(48) };
  await f.load("lib/google-business-publishing.ts").syncGoogleBusinessPublications();
  assert.equal(creates(f).length, 0);
});
