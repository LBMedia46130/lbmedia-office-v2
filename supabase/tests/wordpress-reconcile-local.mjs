import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";

const { Client } = createRequire(
  path.resolve(process.env.LBMEDIA_TEST_TOOLS, "package.json"),
)("pg");
const client = new Client({
  host: "127.0.0.1",
  port: 56512,
  user: "test_10",
  database: "postgres",
  password: process.env.LOCAL_PG_TEST,
});
const sql = fs.readFileSync(
  new URL("../operations/reconcile-wordpress-2975.sql", import.meta.url),
  "utf8",
);
await client.connect();
try {
  const query = (stmt) => client.query(stmt);
  await query(`create table public.news(id int primary key, status text,updated_at timestamptz);
 create table public.publications(id int primary key,news_id int references news(id),channel text,wordpress_post_id int,status text,slug text,scheduled_at timestamptz,published_at timestamptz,published_url text,updated_at timestamptz);
 insert into news values(5,'scheduled','2026-12-12 21:58:03.353+00');
 insert into publications values(1,5,'website',2975,'scheduled','maintenance-site-internet','2026-12-14 08:00:00+00',null,'https://lbmedia.fr/?p=2975','2026-12-12 21:58:03.353+00'),(2,5,'facebook',null,'published',null,null,now(),'https://example.invalid/',now());`);
  const state = async () =>
    (
      await query(
        "select p.*,n.status as news from publications p join news n on n.id=p.news_id order by p.id",
      )
    ).rows;
  const original = await state();
  await query(sql);
  assert.deepEqual(await state(), original);
  const apply = sql.replace(/rollback;\s*$/, "commit;");
  await query(
    "alter table news add constraint simulate_failure check(status<>'published')",
  );
  await assert.rejects(query(apply), { code: "23514" });
  await query("rollback");
  assert.deepEqual(await state(), original);
  await query(
    "alter table news drop constraint simulate_failure; update publications set slug='autre' where id=1",
  );
  await assert.rejects(query(apply), /ambiguë/);
  await query("rollback");
  await query(
    "update publications set slug='maintenance-site-internet' where id=1",
  );
  await query(apply);
  const final = await state();
  assert.equal(final[0].news, "published");
  assert.equal(final[0].status, "published");
  assert.equal(final[0].scheduled_at, null);
  assert.equal(final[0].published_at.toISOString(), "2026-12-14T08:00:05.000Z");
  assert.equal(
    final[0].published_url,
    "https://lbmedia.fr/maintenance-site-internet/",
  );
  assert.deepEqual(final[1], { ...original[1], news: "published" });
  await query(apply);
  assert.deepEqual(await state(), final);
  console.log(
    "PostgreSQL local : simulation, erreur atomique, refus de divergence, confirmation, support voisin et idempotence OK",
  );
} finally {
  await client.end();
}
