#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# Disposable local Postgres-compatible database; no external calls or real secrets.
test -f .next/BUILD_ID || { echo "Run npm run build first"; exit 1; }
# Avoid touching any existing app or Postgres instance.
node --input-type=module - <<'JS'
import net from "node:net";
for (const port of [3102,55432]) await new Promise((resolve,reject)=>{
  const server=net.createServer();server.once("error",()=>reject(new Error("Test port occupied: "+port)));server.listen(port,"127.0.0.1",()=>server.close(resolve));
});
JS
tmp="$(mktemp -d)"
export DATABASE_URL='postgresql://postgres:local@127.0.0.1:55432/postgres'
export APP_ORIGIN='http://127.0.0.1:3102'
export DEMO_ACCESS_CODE='local-test-demo-access-123456'
export AGENT_KEY_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))')"
export SUPABASE_AUTH_URL='https://abcdefghijklmnopqrst.supabase.co'
export SUPABASE_AUTH_PUBLISHABLE_KEY='sb_publishable_test_only_1234567890123456'
export SUPABASE_AUTH_SECRET_KEY=''
export GOOGLE_OAUTH_CLIENT_ID=''
export GOOGLE_OAUTH_CLIENT_SECRET=''
export GOOGLE_OAUTH_REDIRECT_URI=''
export NOTION_OAUTH_CLIENT_ID=''
export NOTION_OAUTH_CLIENT_SECRET=''
export NOTION_OAUTH_REDIRECT_URI=''
export GROQ_API_KEY='test-only-groq-key'
export GROQ_VOICE_ENABLED=true
export GROQ_LIVE_ENABLED=false
export MESHMIND_ACCOUNT_ENABLED=false
export MESHMIND_REMOTE_CONNECTORS_ENABLED=false
export MESHMIND_PUBLIC_DEMO_ENABLED=true
node_modules/.bin/pglite-server -p 55432 >"$tmp/db.log" 2>&1 & DBPID=$!
APPPID=''
trap 'if [[ -n "$APPPID" ]];then kill "$APPPID" 2>/dev/null || true;fi;kill "$DBPID" 2>/dev/null || true; rm -rf "$tmp"' EXIT
for i in $(seq 1 60);do if grep -q "PGLiteSocketServer listening" "$tmp/db.log";then break;fi;kill -0 "$DBPID" || exit 1;sleep 1;done
grep -q "PGLiteSocketServer listening" "$tmp/db.log"
node --input-type=module - <<'JS'
import {Client} from "pg";import {readFileSync,readdirSync} from "node:fs";
const pg=new Client({connectionString:process.env.DATABASE_URL});await pg.connect();
await pg.query("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;");
for(const file of readdirSync("supabase/migrations").sort()){await pg.query(readFileSync("supabase/migrations/"+file,"utf8"));console.log("Applied "+file);}
await pg.end();
JS
NODE_OPTIONS="--import ./scripts/mock-product-provider.mjs" node_modules/.bin/next start -H 127.0.0.1 -p 3102 >"$tmp/app.log" 2>&1 & APPPID=$!
for i in $(seq 1 40);do if curl -fsS "$APP_ORIGIN/api/session" >/dev/null 2>&1;then break;fi;sleep 1;done
npm run test:backend
npm run test:integrations
node --import tsx scripts/smoke-product.ts
node --import tsx scripts/smoke-general.ts
node --import tsx scripts/smoke-connectors.ts
node --import tsx scripts/smoke-network.ts
kill "$APPPID" 2>/dev/null || true
wait "$APPPID" 2>/dev/null || true
APPPID=''
sleep 1
node --import tsx --conditions=react-server scripts/smoke-leases.ts

