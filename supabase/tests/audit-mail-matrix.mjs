// Routes réelles et RPC réelles. Seuls Supabase HTTP, le logo et SMTP sont simulés.
// La sélection de la base éphémère est vérifiée dans audit-mail-sql.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { confirmation } from "./audit-mail-fixture.mjs";
import { testLoader } from "./load-ts.mjs";

const require = createRequire(import.meta.url);
const modes = [
  "initial",
  "resend",
  "follow",
  "test-initial",
  "test-resend",
  "test-follow",
];
const address = "atelier@example.invalid";
const kind = (mode) => mode.replace("test-", "");
const trial = (mode) => mode.startsWith("test-");
async function first(db, sql, args = []) {
  return (await db.query(sql, args)).rows[0];
}

async function fixture(db, mode) {
  const company = randomUUID(),
    audit = randomUUID(),
    id = randomUUID();
  await db.query("insert into companies(id,name) values($1,'Atelier')", [
    company,
  ]);
  await db.query(
    "insert into website_audits(id,company_id,website_url,summary) values($1,$2,'https://atelier.invalid','Fictif')",
    [audit, company],
  );
  const status = { initial: "ready", resend: "sent", follow: "follow_up" }[
    kind(mode)
  ];
  await db.query(
    `insert into audit_prospections
    (id,company_id,website_audit_id,subject,email_content,recipient_email,status,sent_at,follow_up_at)
    values ($1,$2,$3,'Projet','Bonjour',$4,$5,case when $5<>'ready' then now()-interval '10 days' end,
      case when $5='follow_up' then now()-interval '1 day' end)`,
    [id, company, audit, address, status],
  );
  if (status !== "ready")
    await db.query(
      `insert into audit_prospection_messages(audit_prospection_id,message_type,recipient_email,subject,email_content,sent_at)
    select id,'initial',recipient_email,subject,email_content,sent_at from audit_prospections where id=$1`,
      [id],
    );
  return id;
}
const row = async (db, id) =>
  (
    await first(
      db,
      "select to_json(p) r from audit_prospections p where id=$1",
      [id],
    )
  ).r;
const messages = async (db, id) =>
  (
    await db.query(
      "select * from audit_prospection_messages where audit_prospection_id=$1 order by sent_at",
      [id],
    )
  ).rows;

function session(db) {
  const state = {};
  const api = {
    from(table) {
      let key;
      async function get() {
        if (table === "companies")
          return {
            data: await first(db, "select name from companies where id=$1", [
              key,
            ]),
          };
        if (table === "commercial_email_tests")
          return {
            data: await first(
              db,
              "select id,status from commercial_email_tests where prospection_id=$1 order by ordinal desc limit 1",
              [key],
            ),
          };
        assert.equal(table, "audit_prospections");
        return { data: await row(db, key) };
      }
      return {
        select() {
          return this;
        },
        eq(_, v) {
          key = v;
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        maybeSingle: get,
        single: get,
      };
    },
    async rpc(name, input) {
      assert.ok(
        [
          "audit_mail_action",
          "finish_commercial_test",
          "reserve_commercial_test",
          "prospection_allowed",
        ].includes(name),
      );
      if (
        state.archiveFailure &&
        (input.p_action === "archive" || input.p_status === "accepted")
      )
        return { error: true };
      const sql =
        "select " +
        name +
        "(" +
        Object.keys(input)
          .map((k, i) => k + " => $" + (i + 1))
          .join(",") +
        ") as data";
      return first(db, sql, Object.values(input));
    },
  };
  const load = testLoader(
    {
      "@/lib/office-sales-user": { officeUser: async () => true },
      "@/lib/supabase-admin": { supabaseAdmin: api },
      "@/lib/audit-prospection-messages": {
        getAuditProspectionMessages: (id) => messages(db, id),
        getLatestAuditProspectionMessage: async (id) =>
          (await messages(db, id)).at(-1),
      },
      "@/lib/audit-prospection-pdfs": {},
      "node:fs/promises": { readFile: async () => Buffer.from("logo") },
      "node:path": require("node:path"),
      nodemailer: {
        createTransport: () => ({
          verify: async () => state.verify?.(),
          sendMail: async (m) => {
            state.count++;
            await state.smtp?.();
            return {
              accepted: [typeof m.to === "string" ? m.to : address],
              rejected: [],
              messageId: "simulation-" + randomUUID(),
            };
          },
        }),
      },
    },
    {
      process: {
        cwd: () => ".",
        env: {
          OFFICE_ALLOWED_USER_ID: "local",
          OVH_SMTP_HOST: "mock.invalid",
          OVH_SMTP_USER: "demo@example.invalid",
          OVH_SMTP_PASSWORD: "dummy",
        },
      },
    },
  );
  const path = "app/api/audit-prospections/[id]/";
  const initial = load(path + "send/route.ts"),
    follow = load(path + "follow-up/send/route.ts");
  async function prepare(id, mode) {
    const p = await row(db, id);
    const previous = (await messages(db, id)).at(-1)?.id ?? null;
    const body = {
      ...confirmation(p),
      previous,
      confirmedRecipientEmail: p.recipient_email,
      ...(kind(mode) === "follow"
        ? {
            due: p.follow_up_at,
            previousMessageId: previous,
            subject: "Relance",
            emailContent: "Suite à notre échange",
          }
        : { sendMode: kind(mode) }),
    };
    const method = trial(mode) ? "PUT" : "POST";
    async function invoke(test) {
      const result = await (kind(mode) === "follow" ? follow : initial)[method](
        new Request("http://localhost", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, test }),
        }),
        { params: Promise.resolve({ id }) },
      );
      return { status: result.status, ...(await result.json()) };
    }
    if (!trial(mode)) return () => invoke();
    const quote = await invoke({ stage: "prepare" });
    // Si le statut exclut déjà ce mode, refaire la requête pendant l'opération.
    if (!quote.success) return () => invoke({ stage: "prepare" });
    return () =>
      invoke({
        stage: "confirm",
        key: quote.key,
        fingerprint: quote.fingerprint,
      });
  }
  return {
    state,
    prepare,
    reset() {
      Object.assign(state, {
        count: 0,
        smtp: null,
        verify: null,
        archiveFailure: false,
      });
    },
  };
}

export async function matrix(t, db, second) {
  const a = session(db),
    b = session(second);
  const check = (result, status) =>
    assert.equal(result.status, status, JSON.stringify(result));
  await t.test(
    "RLS et droits après remplacement des RPC | SMTP 0",
    async () => {
      for (const role of ["anon", "authenticated", "service_role"]) {
        const rights = await first(
          db,
          `select
        has_function_privilege($1,'audit_mail_action(uuid,text,timestamptz,jsonb,uuid)','execute') as act,
        has_function_privilege($1,'reserve_commercial_test(uuid,uuid,timestamptz,uuid,jsonb)','execute') as reserve,
        has_function_privilege($1,'finish_commercial_test(uuid,text,jsonb)','execute') as finish,
        has_function_privilege($1,'audit_mail_idle(uuid)','execute') as helper`,
          [role],
        );
        for (const field of ["act", "reserve", "finish"])
          assert.equal(rights[field], role === "service_role");
        assert.equal(rights.helper, false);
        for (const table of ["audit_mail_attempts", "commercial_email_tests"]) {
          const access = await first(
            db,
            `select relrowsecurity as rls,has_table_privilege($1,oid,'select') as visible,
          has_table_privilege($1,oid,'insert,update,delete') as writes from pg_class where relname=$2`,
            [role, table],
          );
          assert.equal(access.rls, true);
          assert.equal(access.visible, role === "service_role");
          assert.equal(access.writes, false);
        }
      }
    },
  );
  for (const left of modes)
    for (const right of modes) {
      await t.test(left + " puis " + right + " | SMTP 1 + 0", async () => {
        a.reset();
        b.reset();
        const id = await fixture(db, left);
        const start = await a.prepare(id, left),
          compete = await b.prepare(id, right);
        a.state.smtp = async () => {
          check(await compete(), 409);
          assert.equal(b.state.count, 0);
          assert.equal(
            (await first(second, "select audit_mail_idle($1) ok", [id])).ok,
            false,
          );
        };
        const response = await start();
        check(response, 200);
        if (left === "follow") {
          assert.equal(response.sequenceNumber, 1);
          assert.equal(
            response.nextFollowUpAt,
            (await row(db, id)).follow_up_at,
          );
        }
        assert.deepEqual([a.state.count, b.state.count], [1, 0]);
        const history = await messages(db, id);
        assert.equal(
          history.length,
          Number(kind(left) !== "initial") + Number(!trial(left)),
        );
        if (trial(left)) {
          const entry = await first(
            db,
            "select * from commercial_email_tests where prospection_id=$1",
            [id],
          );
          assert.ok(entry.smtp_started_at);
          assert.equal(entry.status, "accepted");
          assert.ok(
            (
              await first(
                db,
                "select finish_commercial_test($1,'accepted',$2) ok",
                [entry.id, entry.smtp_result],
              )
            ).ok,
          );
        } else {
          const entry = await first(
            db,
            "select * from audit_mail_attempts where prospection_id=$1",
            [id],
          );
          assert.equal(entry.status, "archived");
          assert.ok(
            (
              await first(
                second,
                "select audit_mail_action($1,'archive',null,'{}',$2) ok",
                [id, entry.id],
              )
            ).ok,
          );
          assert.deepEqual(await messages(db, id), history);
          if (left === "follow") {
            assert.equal(history.at(-1).message_type, "follow_up");
            assert.equal(history.at(-1).sequence_number, 1);
            assert.equal(
              Date.parse((await row(db, id)).follow_up_at) -
                Number(entry.responded_at),
              7 * 86400000,
            );
          }
        }
      });
    }

  for (const mode of ["follow", "test-follow", "resend", "test-resend"]) {
    for (const failure of ["timeout", "archiveFailure", "refusal"])
      await t.test(mode + " " + failure + " | SMTP 1", async () => {
        a.reset();
        b.reset();
        const id = await fixture(db, mode),
          start = await a.prepare(id, mode);
        const other = await b.prepare(
          id,
          trial(mode) ? kind(mode) : "test-" + mode,
        );
        a.state.archiveFailure = failure === "archiveFailure";
        if (!a.state.archiveFailure)
          a.state.smtp = () => {
            throw Object.assign(
              Error("mock"),
              failure === "refusal" ? { responseCode: 550 } : {},
            );
          };
        check(await start(), 502);
        const table = trial(mode)
          ? "commercial_email_tests"
          : "audit_mail_attempts";
        const entry = await first(
          db,
          "select * from " + table + " where prospection_id=$1",
          [id],
        );
        assert.equal(
          entry.status,
          failure === "refusal"
            ? "failed"
            : a.state.archiveFailure && !trial(mode)
              ? "accepted"
              : "uncertain",
        );
        if (trial(mode) && a.state.archiveFailure)
          assert.equal(entry.smtp_result.reason, "archive");
        await db.query(
          "update " +
            table +
            " set created_at=now()-interval '30 days' where id=$1",
          [entry.id],
        );
        assert.equal(
          (await first(db, "select audit_mail_idle($1) ok", [id])).ok,
          failure === "refusal",
        );
        if (failure !== "refusal") check(await other(), 409);
        assert.deepEqual([a.state.count, b.state.count], [1, 0]);
        assert.equal((await messages(db, id)).length, 1);
      });
  }
  await t.test("Deux dossiers indépendants | SMTP 1 + 1", async () => {
    a.reset();
    b.reset();
    const x = await a.prepare(await fixture(db, "follow"), "follow");
    const y = await b.prepare(
      await fixture(second, "test-initial"),
      "test-initial",
    );
    a.state.smtp = async () => check(await y(), 200);
    check(await x(), 200);
    assert.deepEqual([a.state.count, b.state.count], [1, 1]);
  });
  for (const mode of ["initial", "test-initial", "follow", "test-follow"]) {
    await t.test(
      mode + " édition pendant la réservation et réponse avant SMTP | SMTP 0",
      async () => {
        a.reset();
        b.reset();
        const id = await fixture(db, mode),
          start = await a.prepare(id, mode);
        const p = await row(db, id);
        let edited;
        a.state.verify = async () => {
          edited = (
            await first(
              second,
              "select audit_mail_action($1,'edit',$2,$3) ok",
              [id, p.updated_at, { recipient: "autre@example.invalid" }],
            )
          ).ok;
          await second.query(
            "update audit_prospections set replied_at=now() where id=$1",
            [id],
          );
        };
        check(await start(), 409);
        assert.equal(edited, false);
        assert.equal(a.state.count, 0);
        assert.equal((await row(db, id)).recipient_email, address);
      },
    );
  }
  await t.test(
    "Échéance pendant le renvoi, réévaluation sans automatisme | SMTP 1 + 0",
    async () => {
      a.reset();
      b.reset();
      const id = await fixture(db, "resend");
      await db.query(
        "update audit_prospections set status='follow_up',follow_up_at=now()+interval '1 hour' where id=$1",
        [id],
      );
      const start = await a.prepare(id, "resend");
      a.state.smtp = async () => {
        await second.query(
          "update audit_prospections set follow_up_at=now()-interval '1 second' where id=$1",
          [id],
        );
        check(await (await b.prepare(id, "follow"))(), 409);
        check(await (await b.prepare(id, "test-follow"))(), 409);
      };
      check(await start(), 200);
      check(await (await b.prepare(id, "resend"))(), 409);
      assert.deepEqual([a.state.count, b.state.count], [1, 0]);
      assert.deepEqual(
        (await messages(db, id)).map((x) => x.message_type),
        ["initial", "initial"],
      );
    },
  );
  for (const mode of ["resend", "test-resend"])
    for (const change of [
      "content",
      "deadline",
      "company",
      "opposition",
      "recipient",
    ]) {
      await t.test(mode + " " + change + " avant SMTP | SMTP 0", async () => {
        a.reset();
        const id = await fixture(db, mode),
          start = await a.prepare(id, mode);
        let modified = false;
        a.state.verify = async () => {
          const sql = {
            content:
              "update audit_prospections set email_content='remplacé' where id=$1",
            deadline:
              "update audit_prospections set follow_up_at=now() where id=$1",
            company:
              "update companies set name='Atelier modifié' where id=(select company_id from audit_prospections where id=$1)",
            opposition:
              "insert into prospection_stops(company_id,company_name,reason) select company_id,'Atelier','company' from audit_prospections where id=$1",
            recipient:
              "update audit_prospections set recipient_email='autre@example.invalid' where id=$1",
          }[change];
          await second.query(sql, [id]);
          modified = true;
        };
        check(await start(), 409);
        assert.ok(modified);
        assert.equal(a.state.count, 0);
        assert.equal(
          (await first(db, "select audit_mail_idle($1) ok", [id])).ok,
          true,
        );
      });
    }
  if (db !== second)
    for (const testFirst of [true, false]) {
      await t.test(
        "Course SQL avec verrou parent observé, test en premier " +
          testFirst +
          " | SMTP 0",
        async () => {
          const id = await fixture(db, "initial"),
            p = await row(db, id);
          const ctx = {
            mode: "initial",
            recipient: address,
            company: p.company_id,
            audit: p.website_audit_id,
            name: "Atelier",
            subject: p.subject,
            content: p.email_content,
          };
          const reserve = (client, internal) =>
            internal
              ? first(
                  client,
                  "select reserve_commercial_test($1,$2,$3,null,$4) ok",
                  [
                    id,
                    randomUUID(),
                    p.updated_at,
                    {
                      kind: "audit",
                      auditContext: ctx,
                      company: "Atelier",
                      recipient: address,
                      subject: "Test",
                      text: "A",
                      html: "B",
                      files: [],
                      actor: "local",
                      fingerprint: "dummy",
                    },
                  ],
                )
              : first(
                  client,
                  "select audit_mail_action($1,'reserve',$2,$3,$4) ok",
                  [id, p.updated_at, ctx, randomUUID()],
                );
          await db.query("begin");
          let contender,
            blocked = false;
          try {
            assert.ok((await reserve(db, testFirst)).ok);
            contender = reserve(second, !testFirst);
            for (let tries = 0; tries < 50 && !blocked; tries++) {
              blocked = (
                await first(
                  db,
                  "select pg_backend_pid()=any(pg_blocking_pids($1)) ok",
                  [second.processID],
                )
              ).ok;
              if (!blocked)
                await new Promise((resolve) => setTimeout(resolve, 5));
            }
          } finally {
            await db.query("commit");
          }
          assert.equal((await contender).ok, false);
          assert.ok(blocked);
        },
      );
    }
}
