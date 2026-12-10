import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Google Play requires versionCode to increase with every upload. `cap add android` always creates versionCode 1,
// so derive it from the CI run number (or a local override) and take versionName from package.json.
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const code = Number(process.env.VERSION_CODE || process.env.GITHUB_RUN_NUMBER || 1);
const gradlePath = path.resolve('android/app/build.gradle');
if (!existsSync(gradlePath)) throw new Error('Android platform is missing. Run: npx cap add android');
let g = await readFile(gradlePath, 'utf8');
g = g.replace(/versionCode\s+\d+/, `versionCode ${code}`).replace(/versionName\s+"[^"]*"/, `versionName "${pkg.version}"`);
await writeFile(gradlePath, g);
const variablesPath = path.resolve('android/variables.gradle');
if (existsSync(variablesPath)) {
  let variables = await readFile(variablesPath, 'utf8');
  if (/targetSdkVersion\s*=\s*\d+/.test(variables)) variables = variables.replace(/targetSdkVersion\s*=\s*\d+/, 'targetSdkVersion = 36');
  else variables += '\n// Google Play submission target: Android 16 (API 36).\ntargetSdkVersion = 36\n';
  if (/compileSdkVersion\s*=\s*\d+/.test(variables)) variables = variables.replace(/compileSdkVersion\s*=\s*\d+/, 'compileSdkVersion = 36');
  await writeFile(variablesPath, variables);
}
console.log(`Android versionName=${pkg.version} versionCode=${code} targetSdkVersion=36`);
