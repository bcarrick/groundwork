import { access, copyFile, mkdir } from 'node:fs/promises';

// The Google 3D views page goes into the iPhone app's Google3D folder (Android's Gradle build copies it
// from dist-native itself).
await mkdir('ios/App/App/Google3D', { recursive: true });
await copyFile('dist-native/google3d.html', 'ios/App/App/Google3D/google3d.html');
if (process.argv.includes('--google3d')) process.exit(0);

for (const file of ['vosk.js', 'en-us.model']) {
  await access('dist-native/field/speech/' + file).catch(() => {
    throw new Error('Run npm run field:assets before building the native apps.');
  });
}
await copyFile('dist-native/field.html', 'dist-native/index.html');
