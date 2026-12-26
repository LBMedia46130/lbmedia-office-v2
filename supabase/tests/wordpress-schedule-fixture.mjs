import assert from 'node:assert/strict';
import { testLoader } from './load-ts.mjs';

export const wordpressOrigin = 'https://wordpress.example.invalid';
export const wordpressId = 71;
export const future = offset => new Date(Math.ceil(Date.now() / 60_000) * 60_000 + offset * 60_000).toISOString();
export function wordpressFixture({ native = true, initialStatus = 'draft' } = {}) {
  const permalink = `${wordpressOrigin}/actualites/maintenance/`;
  const remote = { id: wordpressId, status: initialStatus, date_gmt: null, link: permalink, slug: 'maintenance',
    permalink_template: `${wordpressOrigin}/actualites/%postname%/`, content: '<h2>Maintenance</h2>',
    featured_media: 4, meta: { _elementor_data: 'fixture Elementor', rank_math_title: 'SEO fixture' } };
  const row = { id: 'website', news_id: 'news-1', channel: 'website', wordpress_post_id: wordpressId,
    status: 'draft', content: '## Maintenance', scheduled_at: null, published_at: null, published_url: null, updated_at: future(0) };
  const news = { id: 'news-1', status: 'draft' };
  const social = { id: 'facebook', news_id: 'news-1', channel: 'facebook', status: 'scheduled', link_url: permalink,
    content: 'Texte Facebook', scheduled_at: '2025-01-01T10:00:00Z' };
  const linkedIn = { ...social, id: '53724b60-d520-4678-84cf-c4990ae87a83', channel: 'linkedin', linkedin_revision: 3 };
  const writes = [];
  const remoteWrites = [];
  const remoteReads = [];
  const state = { loseResponse: false, public: false, forceStatus: null };
  const admin = { from(table) {
    const filters = [];
    let update;
    function result() {
      const rows = table === 'publications' ? [row, social, linkedIn] : table === 'news' ? [news] : [];
      const found = rows.filter(item => filters.every(filter => filter(item)));
      if (update) for (const item of found) { Object.assign(item, update); writes.push({ id: item.id, ...update }); }
      return found.map(item => ({ ...item }));
    }
    return {
      select() { return this; }, update(value) { update = value; return this; },
      eq(key, value) { filters.push(item => item[key] === value); return this; },
      is(key, value) { filters.push(item => (item[key] ?? null) === value); return this; },
      neq(key, value) { filters.push(item => item[key] !== value); return this; },
      lte(key, value) { filters.push(item => item[key] && Date.parse(item[key]) <= Date.parse(value)); return this; },
      in(key, values) { filters.push(item => values.includes(item[key])); return this; }, order() { return this; },
      maybeSingle: async () => ({ data: result()[0] ?? null }),
      then(resolve) { return Promise.resolve({ data: result() }).then(resolve); },
    };
  } };
  const load = testLoader({ '@/lib/supabase-admin': { supabaseAdmin: admin },
    '@/app/api/publications/[id]/publish-linkedin/route': { POST() { throw Error('Aucun appel LinkedIn autorisé'); } },
  }, {
    process: { env: { WORDPRESS_URL: wordpressOrigin, WORDPRESS_USERNAME: 'fiction', WORDPRESS_APP_PASSWORD: 'fiction',
      WORDPRESS_NATIVE_SCHEDULING: native ? 'true' : 'false', ALLOW_WORDPRESS_PUBLISHING: 'true',
      ALLOW_FACEBOOK_PUBLISHING: 'true', CRON_SECRET: 'fiction' } },
    fetch: async (target, options) => {
      const url = new URL(target);
      assert.equal(url.origin, wordpressOrigin, 'Aucun autre service autorisé');
      if (url.pathname === '/wp-json/wp/v2/posts/71') {
        if (options?.method === 'POST') {
          const patch = JSON.parse(options.body); remoteWrites.push(patch);
          Object.assign(remote, patch);
          if (state.forceStatus) remote.status = state.forceStatus;
          if (state.loseResponse) { state.loseResponse = false; throw Error('Réponse WordPress perdue'); }
        } else { remoteReads.push(url.href); if (state.offline || (state.failReadback && remoteWrites.length)) throw Error("offline"); }
        return Response.json(remote);
      }
      assert.equal(url.href, permalink);
      assert.equal(options?.headers, undefined, 'Le contrôle du permalien est anonyme');
      return new Response('fictif', { status: state.public ? 200 : 404 });
    },
  });
  const route = load('app/api/publications/[id]/wordpress-schedule/route.ts');
  const params = { params: Promise.resolve({ id: 'website' }) };
  const wordpress = (method, body) => route[method](new Request('http://office.invalid/', { method,
    ...(body ? { body: JSON.stringify({ expectedStatus: remote.status, expectedDate: remote.date_gmt, ...body }) } : {}) }), params);
  const scheduler = () => load('app/api/scheduler/publish-due/route.ts').GET(new Request('http://office.invalid/', {
    headers: { authorization: 'Bearer fiction' },
  }));
  return { wordpress, scheduler, load, state, remote, row, news, social, linkedIn, writes, remoteWrites, remoteReads };
}
