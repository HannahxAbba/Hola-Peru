#!/usr/bin/env node
/*
 * One-time (and re-runnable) audio builder for ¡Hola, Perú!
 *
 *   node scripts/generate-audio.js            generate everything that's missing
 *   node scripts/generate-audio.js --no-slow  skip the slow versions (app slows normal audio instead)
 *   node scripts/generate-audio.js --dry-run  just count what would be generated
 *
 * Reads every card in cards.js and makes, for each card:
 *   audio/es/<key>.mp3       Spanish, es-PE-CamilaNeural
 *   audio/es/<key>.slow.mp3  Spanish, slower
 *   audio/en/<key>.mp3       English, en-US-JennyNeural
 *   audio/en/<key>.slow.mp3  English, slower
 * Files that already exist are skipped, so after adding cards only the new ones are made.
 * Then it writes audio/manifest.json, which tells the app which files exist.
 *
 * Needs Node 18+ and AZURE_SPEECH_KEY + AZURE_SPEECH_REGION in .env (see .env.example).
 * The key is only used here, on your computer. It is never put in the app.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'audio');
const { audioKey, speechText } = require(path.join(ROOT, 'audio-key.js'));

// ---------- .env (tiny parser, no dependencies) ----------
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnv(path.join(ROOT, '.env'));

const VOICES = {
  es: { lang: 'es-PE', voice: process.env.AZURE_VOICE_ES || 'es-PE-CamilaNeural' },
  en: { lang: 'en-US', voice: process.env.AZURE_VOICE_EN || 'en-US-JennyNeural' },
};
const SLOW_RATE = '-30%';
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

const args = new Set(process.argv.slice(2));
const WITH_SLOW = !args.has('--no-slow');
const DRY_RUN = args.has('--dry-run');


// ---------- cards ----------
function loadCards() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'cards.js'), 'utf8'), sandbox, { filename: 'cards.js' });
  const cards = [];
  for (const deck of sandbox.window.DECKS || []) {
    for (const c of deck.cards || []) {
      const es = Array.isArray(c) ? c[0] : c.es;
      const en = Array.isArray(c) ? c[1] : c.en;
      const id = deck.id + ':' + es; // must match app.js
      cards.push({ id, key: audioKey(id), es, en });
    }
  }
  return cards;
}

function jobsFor(cards) {
  const jobs = [];
  for (const card of cards) {
    for (const lang of ['es', 'en']) {
      const variants = WITH_SLOW ? [false, true] : [false];
      for (const slow of variants) {
        const rel = `${lang}/${card.key}${slow ? '.slow' : ''}.mp3`;
        jobs.push({ card, lang, slow, rel, file: path.join(AUDIO_DIR, rel), text: speechText(card[lang]) });
      }
    }
  }
  return jobs;
}

// ---------- Azure ----------
const xmlEscape = (s) => s.replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]));

function ssml({ lang, text, slow }) {
  const v = VOICES[lang];
  const body = slow ? `<prosody rate="${SLOW_RATE}">${xmlEscape(text)}</prosody>` : xmlEscape(text);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${v.lang}"><voice name="${v.voice}">${body}</voice></speak>`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesize(job, endpoint, key) {
  for (let attempt = 1; attempt <= 8; attempt++) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': key,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': OUTPUT_FORMAT,
          'User-Agent': 'hola-peru-audio-builder',
        },
        body: ssml(job),
      });
    } catch (e) {
      if (attempt === 8) throw e;
      await sleep(2000 * attempt);
      continue;
    }
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length) throw new Error('Azure returned an empty file');
      return buf;
    }
    if (res.status === 401 || res.status === 403) {
      const err = new Error(`Azure refused the key (HTTP ${res.status}). Check AZURE_SPEECH_KEY and that AZURE_SPEECH_REGION matches your resource's region.`);
      err.fatal = true;
      throw err;
    }
    if (res.status === 429 || res.status >= 500) {
      // Free tier allows about 20 requests per minute, so waiting here is normal.
      const retryAfter = Number(res.headers.get('retry-after'));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : Math.min(60000, 5000 * attempt);
      process.stdout.write(`  …Azure says slow down (HTTP ${res.status}), waiting ${Math.round(wait / 1000)}s\n`);
      await sleep(wait);
      continue;
    }
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`HTTP ${res.status} for "${job.text}": ${detail}`);
  }
  throw new Error(`Gave up on "${job.text}" after several retries`);
}

// ---------- manifest ----------
function writeManifest(cards) {
  const files = [];
  for (const card of cards) {
    for (const lang of ['es', 'en']) {
      for (const suffix of ['', '.slow']) {
        const rel = `${lang}/${card.key}${suffix}.mp3`;
        if (fs.existsSync(path.join(AUDIO_DIR, rel))) files.push(rel);
      }
    }
  }
  const manifest = { generated: new Date().toISOString(), voices: { es: VOICES.es.voice, en: VOICES.en.voice }, files };
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.writeFileSync(path.join(AUDIO_DIR, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return files.length;
}

// ---------- main ----------
(async () => {
  const cards = loadCards();
  const jobs = jobsFor(cards);
  const todo = jobs.filter((j) => !fs.existsSync(j.file));
  console.log(`${cards.length} cards · ${jobs.length} audio files wanted · ${jobs.length - todo.length} already exist · ${todo.length} to generate`);

  if (DRY_RUN || !todo.length) {
    if (!DRY_RUN) console.log(`Up to date. Manifest lists ${writeManifest(cards)} files.`);
    return;
  }

  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) {
    console.error('\nMissing AZURE_SPEECH_KEY or AZURE_SPEECH_REGION.\nCopy .env.example to .env and fill in your key and region (see README).');
    process.exit(1);
  }
  const endpoint = process.env.AZURE_SPEECH_ENDPOINT || `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`;
  if (typeof fetch !== 'function') {
    console.error('This script needs Node.js 18 or newer.');
    process.exit(1);
  }

  for (const d of ['es', 'en']) fs.mkdirSync(path.join(AUDIO_DIR, d), { recursive: true });
  let done = 0, failed = 0;
  const started = Date.now();
  for (const job of todo) {
    try {
      const buf = await synthesize(job, endpoint, key);
      const tmp = job.file + '.part';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, job.file); // never leave a half-written file that would be skipped next time
      done++;
      console.log(`✓ [${done + failed}/${todo.length}] ${job.lang}${job.slow ? ' (slow)' : ''}  ${job.text}`);
    } catch (e) {
      if (e.fatal) {
        console.error('\n✗ ' + e.message);
        writeManifest(cards);
        process.exit(1);
      }
      failed++;
      console.error(`✗ [${done + failed}/${todo.length}] ${job.lang}  ${job.text}: ${e.message}`);
    }
    if ((done + failed) % 25 === 0) writeManifest(cards); // progress survives Ctrl+C
  }
  const listed = writeManifest(cards);
  const mins = ((Date.now() - started) / 60000).toFixed(1);
  console.log(`\nDone in ${mins} min: ${done} generated, ${failed} failed. Manifest lists ${listed} files.`);
  if (failed) console.log('Run the script again to retry the ones that failed.');
  console.log('Next: deploy the folder again so your phone gets the new audio.');
})();
