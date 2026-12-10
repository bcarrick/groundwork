import { access, copyFile } from 'node:fs/promises';

for (const file of ['vosk.js', 'en-us.model']) {
  await access('dist-native/field/speech/' + file).catch(() => {
    throw new Error('Run npm run field:assets before building the native apps.');
  });
}
await copyFile('dist-native/field.html', 'dist-native/index.html');
