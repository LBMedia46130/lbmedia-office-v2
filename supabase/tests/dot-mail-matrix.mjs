// Conserver la vraie route Dot, les deux RPC et les transactions de production.
// Le transport simulé laisse entrer le concurrent pendant le premier sendMail.
export async function dotMatrix(
  t,
  { assert, query, run, ops, work, hooks, second },
) {
  const old = ops[1],
    address = work.recipient;
  let index = 0;
  async function fresh(follow = false) {
    const [item] = await query(
      "insert into opportunities(company_id,title,dot_key,dot_payload) select company_id,title,$1,dot_payload from opportunities where id=$2 returning id",
      ["race-" + ++index, old],
    );
    ops[1] = item.id;
    assert.equal((await run(1, "save", { work })).code, 200);
    const [p] = await query(
      "select id,updated_at::text rev from audit_prospections where dot_opportunity_id=$1",
      [item.id],
    );
    const body = { confirmedRecipientEmail: address, revision: p.rev };
    if (follow) {
      await query(
        "update audit_prospections set status='follow_up',sent_at=now()-interval '10 days',follow_up_at=now()-interval '1 day' where id=$1",
        [p.id],
      );
      const [m] = await query(
        "insert into audit_prospection_messages(audit_prospection_id,message_type,recipient_email,subject,email_content,sent_at) select id,'initial',recipient_email,subject,email_content,sent_at from audit_prospections where id=$1 returning id",
        [p.id],
      );
      Object.assign(body, {
        previousMessageId: m.id,
        number: 1,
        subject: "Votre atelier",
        emailContent:
          "Bonjour, avez-vous pu réfléchir à une galerie de créations ?",
      });
    }
    const invoke = (test) => {
      ops[1] = item.id;
      return run(1, follow ? "sendFollow" : "send", { ...body, test });
    };
    const prepare = async (internal) => {
      if (!internal) return () => invoke();
      const quote = await invoke({ stage: "prepare" });
      assert.equal(quote.code, 200, JSON.stringify(quote));
      return () =>
        invoke({
          stage: "confirm",
          key: quote.key,
          fingerprint: quote.fingerprint,
        });
    };
    return { ...p, op: item.id, prepare };
  }
  async function race(x, y, expected) {
    hooks.calls = 0;
    let other;
    hooks.enter = async () => {
      hooks.enter = null;
      hooks.client = second;
      try {
        other = await y();
      } finally {
        hooks.client = null;
      }
    };
    const result = await x();
    assert.equal(result.code, 200, JSON.stringify(result));
    assert.equal(
      other?.code,
      expected === 1 ? 409 : 200,
      JSON.stringify(other),
    );
    assert.equal(hooks.calls, expected);
  }
  try {
    hooks.active = true;
    for (const follow of [false, true])
      for (const x of [false, true])
        for (const y of [false, true]) {
          await t.test(
            "Dot " +
              (follow ? "relance" : "initial") +
              " " +
              (x ? "test" : "commercial") +
              " puis " +
              (y ? "test" : "commercial") +
              " | SMTP 1+0",
            async () => {
              const p = await fresh(follow);
              await race(await p.prepare(x), await p.prepare(y), 1);
              const count = async () =>
                Number(
                  (
                    await query(
                      "select count(*) n from audit_prospection_messages where audit_prospection_id=$1",
                      [p.id],
                    )
                  )[0].n,
                );
              const expected = Number(follow) + Number(!x);
              assert.equal(await count(), expected);
              if (!x) {
                const a = hooks.accepted;
                assert.equal(a.p_id, p.op);
                const repeat = await query(
                  "select dot_prospection_write($1,$2,'accepted',$3)::text rev",
                  [p.op, a.p_revision, JSON.stringify(a.p_data)],
                );
                assert.equal(repeat[0].rev, hooks.stamp);
                assert.equal(await count(), expected);
                await assert.rejects(
                  query("select dot_prospection_write($1,$2,'accepted',$3)", [
                    p.op,
                    a.p_revision,
                    JSON.stringify({ ...a.p_data, messageId: "différent" }),
                  ]),
                  /stale/,
                );
              }
            },
          );
        }
    for (const internal of [false, true])
      for (const refused of [false, true]) {
        await t.test(
          "Dot " +
            (internal ? "test" : "commercial") +
            " " +
            (refused ? "refus 550" : "incertitude") +
            " | SMTP 1",
          async () => {
            hooks.calls = 0;
            const p = await fresh(),
              start = await p.prepare(internal);
            hooks.enter = async () => {
              throw Object.assign(
                Error("mock"),
                refused ? { responseCode: 550 } : {},
              );
            };
            const response = await start();
            hooks.enter = null;
            assert.equal(response.code, 502);
            const [record] = await query(
              "select dot_pending, dot_attempts->-1->>'result' as result, (select status from commercial_email_tests where prospection_id=p.id) as test from audit_prospections p where id=$1",
              [p.id],
            );
            assert.equal(
              internal ? record.test : record.result,
              refused ? "failed" : "uncertain",
            );
            assert.equal(!!record.dot_pending, !refused && !internal);
            if (!refused) {
              for (const trial of [true, false]) {
                const reply = await run(1, "send", {
                  confirmedRecipientEmail: address,
                  ...(trial ? { test: { stage: "prepare" } } : {}),
                });
                assert.equal(reply.code, 409);
              }
            }
            assert.equal(hooks.calls, 1);
          },
        );
      }
    await t.test(
      "Dot deux prospections indépendantes de la même entreprise | SMTP 1+1",
      async () => {
        const a = await fresh(),
          b = await fresh(true);
        await race(await a.prepare(true), await b.prepare(false), 2);
      },
    );
    if (second)
      for (const testFirst of [true, false]) {
        await t.test(
          "Dot verrou SQL observé, test en premier " + testFirst + " | SMTP 0",
          async () => {
            const p = await fresh();
            const test = (client) =>
              client.query(
                "select reserve_commercial_test($1,gen_random_uuid(),$2,null,$3)",
                [
                  p.id,
                  p.rev,
                  {
                    company: "Atelier",
                    actor: "local",
                    kind: "dot",
                    recipient: address,
                    subject: "Test",
                    text: "A",
                    html: "B",
                    files: [],
                    fingerprint: "mock",
                  },
                ],
              );
            const claim = (client) =>
              client.query("select dot_prospection_write($1,$2,'claim',$3)", [
                p.op,
                p.rev,
                {
                  token: "simulation",
                  recipient: address,
                  subject: work.subject,
                  original: work.body,
                  kind: "initial",
                  sequence: 1,
                },
              ]);
            const first = hooks.first;
            let blocked = false,
              conflict;
            await first.query("begin");
            try {
              await (testFirst ? test : claim)(first);
              conflict = (testFirst ? claim : test)(second).then(
                () => null,
                (e) => e.message,
              );
              for (let i = 0; i < 60 && !blocked; i++) {
                blocked = (
                  await first.query(
                    "select pg_backend_pid()=any(pg_blocking_pids($1)) ok",
                    [second.processID],
                  )
                ).rows[0].ok;
                if (!blocked) await new Promise((r) => setTimeout(r, 5));
              }
            } finally {
              await first.query("commit");
            }
            assert.equal(await conflict, testFirst ? "pending" : "stale");
            assert.ok(blocked);
          },
        );
      }
  } finally {
    ops[1] = old;
    hooks.active = false;
    hooks.enter = null;
    hooks.client = null;
  }
}
