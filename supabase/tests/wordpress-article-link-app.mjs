import assert from 'node:assert/strict';
import test from 'node:test';
import { testLoader } from './load-ts.mjs';

const origin = 'https://wordpress.example.invalid';
const env = { WORDPRESS_URL: origin, WORDPRESS_USERNAME: 'mock', WORDPRESS_APP_PASSWORD: 'mock' };

function fixture(website, post) {
  const calls = [];
  const load = testLoader({ '@/lib/supabase-admin': { supabaseAdmin: { from(table) {
    assert.equal(table, 'publications');
    return {
      select() { return this; },
      eq(field, value) { assert.equal(value, field === 'channel' ? 'website' : 'news-1'); return this; },
      maybeSingle: async () => ({ data: website }),
    };
  } } } }, { process: { env }, fetch: async (target, options) => {
    const url = new URL(target);
    calls.push(url);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/wp-json/wp/v2/posts/123');
    assert.equal(url.searchParams.get('context'), 'edit');
    assert.equal(options.method, undefined);
    assert.equal(options.redirect, 'error');
    return Response.json(post);
  } });
  return { calls, find: load('lib/wordpress-article-link.ts').getWordPressArticleLink };
}

test('le permalien WordPress enregistré après publication est repris sans requête externe', async () => {
  const url = `${origin}/actualites/maintenance/`;
  const f = fixture({ status: 'published', wordpress_post_id: 123, published_url: url });
  const result = await f.find('news-1');
  assert.equal(result.url, url);
  assert.equal(result.kind, 'public');
  assert.equal(f.calls.length, 0);
});

test('un brouillon obtient l’URL prévue à partir des données du véritable article WordPress', async () => {
  const f = fixture({ status: 'draft', wordpress_post_id: 123, published_url: `${origin}/?p=123` },
    { id: 123, status: 'future', slug: 'maintenance-confirmee', permalink_template: `${origin}/agence/%postname%/` });
  const result = await f.find('news-1');
  assert.equal(result.url, `${origin}/agence/maintenance-confirmee/`);
  assert.equal(result.kind, 'planned');
  assert.equal(f.calls.length, 1);
});

test('un slug Office seul ou une URL de prévisualisation ne produit aucun permalien', async () => {
  const absent = fixture({ status: 'draft', wordpress_post_id: null, slug: 'maintenance' });
  assert.equal(await absent.find('news-1'), null);
  assert.equal(absent.calls.length, 0);
  const preview = fixture({ status: 'draft', wordpress_post_id: 123 },
    { id: 123, status: 'draft', slug: 'maintenance', permalink_template: `${origin}/%postname%/?preview=true` });
  assert.equal(await preview.find('news-1'), null);
});
