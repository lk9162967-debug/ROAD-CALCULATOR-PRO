import { mkdir, writeFile, appendFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const required = ['ANDROID_KEYSTORE_BASE64','ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  throw new Error(`Missing GitHub/local signing secrets: ${missing.join(', ')}`);
}
const appDir = path.resolve('android/app');
const gradlePath = path.join(appDir, 'build.gradle');
if (!existsSync(gradlePath)) throw new Error('Android app Gradle file not found. Run npx cap add android first.');
await mkdir(appDir, { recursive: true });
const keystorePath = path.join(appDir, 'upload-keystore.jks');
await writeFile(keystorePath, Buffer.from(process.env.ANDROID_KEYSTORE_BASE64, 'base64'), { mode: 0o600 });
const signingGradle = `android {\n  signingConfigs {\n    release {\n      storeFile file("upload-keystore.jks")\n      storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")\n      keyAlias System.getenv("ANDROID_KEY_ALIAS")\n      keyPassword System.getenv("ANDROID_KEY_PASSWORD")\n    }\n  }\n  buildTypes {\n    release { signingConfig signingConfigs.release }\n  }\n}\n`;
await writeFile(path.join(appDir, 'signing.gradle'), signingGradle);
let gradle = await readFile(gradlePath, 'utf8');
if (!gradle.includes("apply from: 'signing.gradle'")) {
  await appendFile(gradlePath, "\n// Release signing configuration is generated from environment secrets.\napply from: 'signing.gradle'\n");
}
console.log('Release signing configured from environment secrets. Keystore is kept under ignored android/.');
