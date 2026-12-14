import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

assert.ok(process.env.VERCEL_ENV === "preview", "Cette branche exige Preview");
assert.ok(process.env.VERCEL_GIT_COMMIT_REF === "codex/recette-10", "Branche de recette requise");
for (const name of ["META_PAGE_ACCESS_TOKEN","META_PAGE_ID","ALLOW_FACEBOOK_PUBLISHING","CRON_SECRET"]) {
  assert.ok(!process.env[name], "Configuration de diffusion inattendue en Preview");
}
console.log("RECETTE 10B - Preview confirmee, configuration Meta et cron absente");
const env = {
  ...Object.fromEntries(["PATH","Path","SystemRoot","HOME","TMP","TEMP","TMPDIR","NODE_USE_SYSTEM_CA","VERCEL_ENV"].map(k=>[k,process.env[k]])),
  NEXT_TELEMETRY_DISABLED:"1",
  NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:56510",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"test",
  SUPABASE_SECRET_KEY:"local-only",
  OFFICE_ALLOWED_USER_ID:"local-10",
  OPENAI_API_KEY:"local-only",
  ALLOW_FACEBOOK_PUBLISHING:"false",
  ALLOW_BREVO_PUBLISHING:"false",
  ALLOW_WORDPRESS_PUBLISHING:"false",
};
function run(...args) {
  const result = spawnSync(process.execPath,args,{env,stdio:"inherit"});
  assert.equal(result.status,0,"Échec dans la recette isolée");
}
run("node_modules/next/dist/bin/next","build");
run("supabase/tests/delivery-ui.mjs");
