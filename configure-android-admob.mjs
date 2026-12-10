import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const appId = process.env.ADMOB_APP_ID || 'ca-app-pub-8623220506637200~6023914379';
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
const stringsPath = path.resolve('android/app/src/main/res/values/strings.xml');
if (!existsSync(manifestPath) || !existsSync(stringsPath)) {
  throw new Error('Android platform is missing. Run: npx cap add android && npx cap sync android');
}
let manifest = await readFile(manifestPath, 'utf8');
const meta = '<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="@string/admob_app_id" />';
if (manifest.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  manifest = manifest.replace(/<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"[^>]*\/>/s, meta);
} else {
  manifest = manifest.replace(/<application\b[^>]*>/, match => `${match}\n        ${meta}`);
}
await writeFile(manifestPath, manifest);
let strings = await readFile(stringsPath, 'utf8');
if (/<string\s+name="admob_app_id">/.test(strings)) {
  strings = strings.replace(/<string\s+name="admob_app_id">.*?<\/string>/s, `<string name="admob_app_id">${appId}</string>`);
} else {
  strings = strings.replace(/<resources\s*>/, match => `${match}\n    <string name="admob_app_id">${appId}</string>`);
}
await writeFile(stringsPath, strings);
const varsPath = path.resolve('android/variables.gradle');
if (existsSync(varsPath)) {
  let vars = await readFile(varsPath, 'utf8');
  vars = vars.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 24');
  await writeFile(varsPath, vars);
}
console.log('Configured AdMob App ID and Android minSdkVersion (24+).');
