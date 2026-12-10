#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

command -v node >/dev/null 2>&1 || { echo 'Node.js is required (LTS 20 or 22).'; exit 1; }
command -v npm >/dev/null 2>&1 || { echo 'npm is required.'; exit 1; }

node -e "const p=require('./package.json'); if(!p.dependencies?.['@supabase/supabase-js']) process.exit(1)" || {
  echo 'Missing @supabase/supabase-js in package.json'; exit 1;
}

echo '[1/3] Installing the pinned Supabase SDK and esbuild...'
npm install --no-audit --no-fund --fetch-retries=3 --fetch-timeout=120000

echo '[2/3] Building the local Supabase browser bundle...'
npm run build:supabase

test -s supabase.bundle.js || { echo 'Build failed: supabase.bundle.js is missing or empty.'; exit 1; }
mkdir -p www
cp supabase.bundle.js www/supabase.bundle.js

echo '[3/3] Verifying bundle output...'
node - <<'NODE'
const fs=require('fs');
const p='supabase.bundle.js';
const s=fs.readFileSync(p,'utf8');
if(s.length < 20000) throw new Error('Bundle is unexpectedly small.');
if(!s.includes('createClient')) throw new Error('createClient export not found in bundle.');
console.log(`OK: ${p} (${s.length.toLocaleString()} chars)`);
console.log('OK: www/supabase.bundle.js copied.');
NODE
