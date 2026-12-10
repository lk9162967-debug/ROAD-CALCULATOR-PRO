import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const required = ['index.html','style.css','app.js','extras.js','modules.js','azkar.js','i18n.js','manifest.webmanifest','icon.svg','sw.js','admob.bundle.js','supabase-loader.js','supabase-rest-fallback.js',
  'icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png','app-ads.txt'];
const optional = ['supabase.bundle.js'];

const cfg = JSON.parse(await readFile('app-config.json', 'utf8'));
// GitHub Actions secrets override local placeholders at build time. Only the
// public Supabase URL and publishable/anon key are allowed here.
const supabaseUrl = process.env.SUPABASE_URL || cfg.supabaseUrl || '';
const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || cfg.supabaseKey || '';
const requireAccount = process.env.SUPABASE_REQUIRE_ACCOUNT === '1' || cfg.requireAccount === true;
const strict = process.env.REQUIRE_CONFIG === '1';
const problems = [];
if (!cfg.supportEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.supportEmail)) problems.push('supportEmail in app-config.json is missing or invalid');
if (!supabaseUrl || !supabaseKey) problems.push('Supabase URL / publishable key are not configured (cloud sign-in remains unavailable until configured)');
for (const p of problems) console.warn('WARNING: ' + p);
if (strict && problems.length) throw new Error('Release build blocked: ' + problems.join('; '));

await mkdir('www', { recursive: true });
for (const file of required) await copyFile(file, `www/${file}`);
for (const file of optional) {
  if (existsSync(file)) await copyFile(file, `www/${file}`);
  else console.warn(`WARNING: ${file} not found (run npm run build:supabase)`);
}

// Runtime config (public values only: Supabase publishable/anon key is designed to be public).
await writeFile('www/app-config.js', 'window.REP_CONFIG=' + JSON.stringify({
  supabaseUrl, supabaseKey, supportEmail: cfg.supportEmail || '', requireAccount
}) + ';\n');

// Privacy policy with the real support email injected.
const policy = (await readFile('privacy-policy.html', 'utf8')).replaceAll('{{SUPPORT_EMAIL}}', cfg.supportEmail || 'support email (not configured)');
await writeFile('www/privacy-policy.html', policy);
console.log('Prepared www/ with application assets, app-config.js and privacy-policy.html.');
