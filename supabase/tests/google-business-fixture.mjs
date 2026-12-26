import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { testLoader } from './load-ts.mjs';

const { NextRequest } = createRequire(import.meta.url)('next/server');
export const googleParent = 'accounts/10/locations/20';
export const postName = googleParent + '/localPosts/30';
export const articleUrl = 'https://wordpress.example.invalid/actualites/maintenance/';
export const imageUrl = 'https://storage.example.invalid/visuel.jpg';
export const future = hours => new Date(Math.ceil(Date.now() / 60_000) * 60_000 + hours * 3_600_000).toISOString();
export const id = 'c0d0ab3c-0000-4000-8000-000000000001';

export function googleBusinessFixture() {
  const local = { id, channel: 'google_business', status: 'ready', content: 'Découvrez nos conseils de maintenance.',
    image_url: null, link_url: '', call_to_action: '', news_id: 'news-1', scheduled_at: null,
    published_at: null, published_url: null, google_business_delivery: null, updated_at: future(-1) };
  const wordpress = { id: 'website', channel: 'website', news_id: 'news-1', wordpress_post_id: 53 };
  const credentials = { id: 'credentials', access_token: 'fixture-access', refresh_token: 'fixture-refresh',
    expires_at: future(1), updated_at: future(-1), scope: 'https://www.googleapis.com/auth/business.manage' };
  const rows = { publications: [local, wordpress], google_business_connection: [credentials], news: [{ id: 'news-1', image_url: imageUrl }] };
  const remote = { name: postName, state: 'PROCESSING', scheduledTime: null, searchUrl: 'https://www.google.com/search?q=fixture' };
  const state = { lost: false, deleted: false, articlePublic: true, reject: false, createDelay: 0, patchLost: false,
    saveLost: false, photo: true, mismatchedDate: false, wpPassword: '', cancelLost: false };
  const calls = [];
  const writes = [];

  const admin = { from(table) {
    const filters = [];
    let patch, maximum = Infinity;
    function selected() {
      const output = rows[table].filter(record => filters.every(filter => filter(record))).slice(0, maximum);
      if (patch && state.saveLost && patch.google_business_delivery?.postName) {
        state.saveLost = false;
        return { data: null, error: { message: 'Écriture simulée indisponible' } };
      }
      for (const record of output) {
        if (patch) {
          Object.assign(record, structuredClone(patch));
          writes.push({ table, ...structuredClone(patch) });
        }
      }
      return { data: structuredClone(output), error: null };
    }
    return {
      select() { return this; },
      eq(key, value) { filters.push(record => record[key] === value); return this; },
      is(key, value) { filters.push(record => (record[key] ?? null) === value); return this; },
      or(value) {
        assert.match(value, /scheduled_at\.gt\./);
        assert.match(value, /postName\.not\.is\.null/);
        filters.push(record => {
          const delivery = record.google_business_delivery;
          return delivery?.phase === 'processing' ||
            (delivery?.phase === 'uncertain' && !!delivery.postName) ||
            (delivery?.phase === 'queued' && Date.parse(record.scheduled_at) > Date.now() + 120_000) ||
            (delivery?.phase === 'scheduled' && Date.parse(record.scheduled_at) <= Date.now()) ||
            (delivery?.phase === 'submitting' && Date.parse(record.updated_at) < Date.now() - 120_000);
        });
        return this;
      },
      order() { return this; },
      limit(size) { maximum = size; return this; },
      update(data) { patch = data; return this; },
      async insert(record) { rows[table].push(record); return { data: null, error: null }; },
      async maybeSingle() { const outcome = selected(); return { ...outcome, data: outcome.data?.[0] ?? null }; },
      then(resolve) { return Promise.resolve(selected()).then(resolve); },
    };
  }};
  const env = {
    GOOGLE_BUSINESS_LOCATION: googleParent, GOOGLE_BUSINESS_CLIENT_ID: 'fixture-client', GOOGLE_BUSINESS_CLIENT_SECRET: 'fixture-secret',
    GOOGLE_BUSINESS_REDIRECT_URI: 'https://office.example.invalid/api/google-business/callback',
    WORDPRESS_URL: 'https://wordpress.example.invalid', WORDPRESS_USERNAME: 'fiction', WORDPRESS_APP_PASSWORD: 'fiction',
    ALLOW_GOOGLE_BUSINESS_PUBLISHING: 'true',
  };
  const load = testLoader({ '@/lib/supabase-admin': { supabaseAdmin: admin } }, { process: { env },
    fetch: async (target, options = {}) => {
      const url = new URL(target);
      const method = options.method ?? 'GET';
      if (url.origin === 'https://oauth2.googleapis.com') {
        assert.equal(method, 'POST');
        calls.push({ kind: options.body.get('grant_type') });
        if (state.invalidGrant) return Response.json({ error: 'invalid_grant', error_description: 'SECRET TEST À MASQUER' }, { status: 400 });
        return Response.json({ access_token: 'next-fixture-access', expires_in: 3600,
          ...(state.newRefresh ? { refresh_token: 'fixture-rotated' } : {}) });
      }
      if (url.origin === 'https://mybusinessbusinessinformation.googleapis.com') {
        assert.equal(url.pathname, '/v1/locations/20');
        return Response.json({ name: 'locations/20', title: 'LBMedia — fiche simulée', metadata: { hasVoiceOfMerchant: true } });
      }
      if (url.origin === 'https://wordpress.example.invalid') {
        calls.push({ kind: 'wordpress', path: url.pathname });
        if (url.pathname === '/wp-json/wp/v2/posts/53') {
          return Response.json({ id: 53, date_gmt: state.articleDate, status: state.articlePublic ? 'publish' : 'future', password: state.wpPassword, link: articleUrl });
        }
        assert.equal(options.headers, undefined);
        return new Response('fictif', { status: state.articlePublic ? 200 : 404 });
      }
      assert.equal(url.origin, 'https://mybusiness.googleapis.com', 'Aucun autre service autorisé');
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ kind: method, path: url.pathname, body, search: url.search });
      assert.match(url.pathname, /^\/v4\/accounts\/10\/locations\/20\/localPosts(?:\/30)?$/);
      if (method === 'POST') {
        if (state.createDelay) await new Promise(resolve => setTimeout(resolve, state.createDelay));
        state.deleted = false;
        if (state.reject) return Response.json({ error: 'fixture' }, { status: 403 });
        if (body.scheduledTime) {
          remote.state = 'SCHEDULED';
          remote.scheduledTime = state.mismatchedDate ? future(48) : body.scheduledTime;
        }
        if (state.lost) throw new Error('Réponse simulée perdue');
      }
      if (method === 'PATCH') {
        remote.scheduledTime = body.scheduledTime;
        if (state.patchLost) throw new Error('Modification simulée sans réponse');
      }
      if (method === 'DELETE') {
        state.deleted = true;
        if (state.cancelLost) throw new Error('Annulation simulée sans réponse');
        return new Response(null, { status: 204 });
      }
      if (url.pathname.endsWith('/localPosts') && method === 'GET') return Response.json({ localPosts: [] });
      return Response.json(remote, { status: state.deleted ? 404 : 200 });
    }
  });
  const pubRoute = load('app/api/publications/[id]/publish-google-business/route.ts');
  const statusRoute = load('app/api/google-business/status/route.ts');
  function pub(method = 'GET', body) {
    return pubRoute[method](new Request('https://office.example.invalid/', { method,
      ...(body ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id: local.id }) });
  }
  function oauth(type, params, cookie) {
    const path = '/api/google-business/' + type + '?' + new URLSearchParams(params);
    return load('app/api/google-business/' + type + '/route.ts').GET(new NextRequest('https://office.example.invalid' + path,
      cookie ? { headers: { Cookie: 'google_business_oauth_state=' + encodeURIComponent(cookie) } } : {}));
  }
  return { local, remote, credentials, state, calls, rows, writes, load, pub, statusRoute, oauth, env };
}
