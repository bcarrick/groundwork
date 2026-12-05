import { readFile } from 'node:fs/promises';
import { connectionTo } from './field-connection.mjs';
const { chromium, webkit } = await import(process.env.GW_PLAYWRIGHT ?? 'playwright');
if (!process.env.GW_SPEECH_FIXTURE) throw new Error('Set GW_SPEECH_FIXTURE to an English WAV saying patio or drainage.');
const source = (await readFile(process.env.GW_SPEECH_FIXTURE)).toString('base64');
const origin = process.env.GW_TEST_ORIGIN ?? 'http://127.0.0.1:5180';
for (const [name, engine] of [['Chromium', chromium], ['WebKit', webkit]]) {
  const connection = await connectionTo(origin);
  const url = connection.origin + '/field/';
  const browser = await engine.launch();
  try {
    const ctx = await browser.newContext({ permissions: ['geolocation'] });
    await connection.install(ctx);
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(name, m.type(), m.text()); });
    page.on('pageerror', e => console.log(name, 'page error', e.message));
    await page.goto(url);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.getByRole('button', { name: /Open a practice visit/ }).click();
    await page.getByRole('button', { name: 'Job pack', exact:true }).click();
    await page.getByRole('button', { name: 'Download offline English' }).click();
    await page.getByText('Offline English transcription is ready.').waitFor({timeout: 45_000});
    // A real synthetic recording is seeded as a saved memo so both engines exercise actual
    // audio decoding, WASM inference and IndexedDB updates without using the host microphone.
    await page.evaluate((base64) => new Promise((res, rej) => {
      const id = localStorage.getItem('groundwork-field-active');
      const data = Uint8Array.from(atob(base64), (s) => s.charCodeAt(0));
      const open = indexedDB.open('groundwork-field');
      open.onerror = rej;
      open.onsuccess = () => {
        const tx = open.result.transaction('visits', 'readwrite');
        const items = tx.objectStore('visits');
        const read = items.get(id);
        read.onsuccess = () => {
          const visit = read.result;
          visit.notes.push({ id: crypto.randomUUID(), zoneId: null, created: Date.now(), text: '', audio: { bytes: data.buffer, mime: 'audio/wav' } });
          items.put(visit, id);
        };
        tx.oncomplete = res; tx.onerror = rej;
      };
    }), source);
    await connection.online(page, false);
    await page.goto(url + '?offline-speech=1');
    await page.getByRole('button', { name:/^Notes/ }).click();
    await page.getByRole('button', { name:'Transcribe on device' }).click();
    try {
      await page.getByText('English transcript saved.').waitFor({timeout: 180000});
    } catch (error) {
      console.log(name, 'current status', await page.locator('.field-banner').allTextContents());
      throw error;
    }
    const text = await page.locator('.field-notes article p').textContent();
    if (!/patio|drainage/.test(text)) throw new Error(`Unexpected transcript: ${text}`);
    console.log(`${name} offline speech: ${text}`);
  } finally { await browser.close(); connection.close(); }
}
