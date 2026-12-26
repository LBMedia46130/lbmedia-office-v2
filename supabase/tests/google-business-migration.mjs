import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const moduleDir = process.env.LBMEDIA_SQL_TEST_MODULE_DIR;
if (!moduleDir) throw new Error('LBMEDIA_SQL_TEST_MODULE_DIR doit désigner une installation isolée de PGlite.');
const { PGlite } = createRequire(path.join(moduleDir, 'package.json'))('@electric-sql/pglite');
const db = new PGlite();
const sql = name => readFile(new URL('../migrations/' + name, import.meta.url), 'utf8');
try {
  await db.exec("CREATE ROLE authenticated; CREATE ROLE service_role; CREATE TABLE public.publications (" +
    "id text PRIMARY KEY, channel text NOT NULL, news_id uuid, group_id uuid, title text, content text, link_url text, " +
    "call_to_action text, image_url text, status text, scheduled_at timestamptz, published_at timestamptz, " +
    "published_url text, updated_at timestamptz); " +
    "GRANT SELECT, INSERT, UPDATE, DELETE ON public.publications TO authenticated, service_role;");
  await db.exec("INSERT INTO public.publications(id, channel, status, content, published_at, published_url) " +
    "SELECT 'ancien-'||n, 'google_business', 'published', 'Post historique', '2025-01-01T10:00:00Z', 'https://google.example.invalid/'||n " +
    "FROM generate_series(1,8) n;");
  await db.exec("INSERT INTO public.publications(id,channel,status,scheduled_at,updated_at) VALUES " +
    "('wordpress','website','scheduled','2026-12-14T08:00:00Z','2025-01-01T00:00:00Z')," +
    "('facebook','facebook','scheduled','2026-12-14T09:00:00Z','2025-01-01T00:00:00Z')," +
    "('linkedin','linkedin','scheduled','2026-12-14T09:00:00Z','2025-01-01T00:00:00Z')," +
    "('google','google_business','ready',null,'2025-01-01T00:00:00Z');");
  const dump = async () => (await db.query("SELECT id,channel,status,content,published_at,published_url,scheduled_at,updated_at FROM publications ORDER BY id")).rows;
  const before = await dump();
  await db.exec(await sql('202612130001_google_business_delivery.sql'));
  await db.exec(await sql('202612260001_wordpress_schedule.sql'));
  assert.deepEqual(await dump(), before);
  await db.exec("SET ROLE authenticated");
  await assert.rejects(db.exec("UPDATE publications SET wordpress_schedule_state='schedule' WHERE id='wordpress'"), /réservée/);
  await db.exec("RESET ROLE; SET ROLE service_role");
  await assert.rejects(db.exec("UPDATE publications SET wordpress_schedule_state='schedule' WHERE id='linkedin'"), /wordpress_schedule_channel/);
  const wpClaim = "UPDATE publications SET wordpress_schedule_state='schedule' WHERE id='wordpress' AND wordpress_schedule_state IS NULL RETURNING id";
  assert.equal((await db.query(wpClaim)).rows.length, 1);
  assert.equal((await db.query(wpClaim)).rows.length, 0);
  await assert.rejects(db.exec("DELETE FROM publications WHERE id='wordpress'"), /avant suppression/);
  await db.exec("UPDATE publications SET wordpress_schedule_state=NULL WHERE id='wordpress'; RESET ROLE");
  assert.deepEqual(await dump(), before);
  console.log('PASS WordPress : droits, réservation unique, suppression bloquée, anciennes dates intactes');
  console.log('PASS migration additive : huit archives fictives et trois programmations hors Google inchangées');
  const reserve = "UPDATE publications SET google_business_delivery='{\"phase\":\"submitting\"}', updated_at='2025-01-02T00:00:00Z' " +
    "WHERE id='google' AND updated_at='2025-01-01T00:00:00Z' RETURNING id";
  await db.exec('SET ROLE service_role');
  assert.equal((await db.query(reserve)).rows.length, 1);
  assert.equal((await db.query(reserve)).rows.length, 0);
  await assert.rejects(db.exec("UPDATE publications SET image_url='https://invalid.example/photo' WHERE id='google'"), /verrouille/);
  await assert.rejects(db.exec("DELETE FROM publications WHERE id='google'"), /diffusion Google Business/);
  console.log('PASS réservation SQL, écriture obsolète et visuel verrouillés');
  await db.exec('RESET ROLE; SET ROLE authenticated');
  await assert.rejects(db.exec("UPDATE publications SET google_business_delivery='{\"phase\":\"live\"}' WHERE id='google'"), /réservé au serveur/);
  await assert.rejects(db.exec("INSERT INTO publications(id,channel,google_business_delivery) VALUES ('autre','google_business','{\"phase\":\"live\"}')"), /réservé au serveur/);
  await db.exec('RESET ROLE; SET ROLE service_role');
  await assert.rejects(db.exec("UPDATE publications SET google_business_delivery='{\"phase\":\"live\"}' WHERE id='facebook'"), /google_business_delivery_channel/);
  await db.exec("UPDATE publications SET google_business_delivery='{\"phase\":\"cancelled\"}' WHERE id='google'");
  await db.exec("UPDATE publications SET content='Texte modifié après annulation' WHERE id='google'");
  assert.deepEqual((await dump()).filter(row => row.id !== 'google'), before.filter(row => row.id !== 'google'));
  console.log('PASS droits du serveur, périmètre Google et reprise de l’édition après annulation');
} finally { await db.close(); }
