/*
 * Shared by the app (browser) and scripts/generate-audio.js (Node),
 * so both always agree on audio filenames and on what gets spoken.
 */
(function (root) {
  'use strict';

  // FNV-1a 32-bit hash -> 8 hex chars. Keeps filenames unique even when
  // two cards slugify to the same text (e.g. "¿Vamos?" vs "vamos").
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  // Stable filename (without extension) for a card id like "food:¿Qué me recomienda?"
  // -> "food-que-me-recomienda-1a2b3c4d"
  function audioKey(cardId) {
    const slug = String(cardId)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/g, '');
    return slug + '-' + hash(String(cardId));
  }

  // Text that sounds right when read aloud: drop notes in (parentheses),
  // read "a / b" as "a, b", and "cansado/a" as "cansado, cansada".
  function speechText(text) {
    let t = String(text).replace(/\s*\([^)]*\)/g, '');
    const words = t.trim().split(/\s+/);
    if (words.length === 1) t = t.replace(/^(.+)o\/a$/i, '$1o, $1a');
    else t = t.replace(/(\p{L}+)o\/a\b/gu, '$1o');
    t = t.replace(/\s*\/\s*/g, ', ');
    return t.trim();
  }

  const api = { audioKey, speechText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AudioKey = api;
})(typeof window !== 'undefined' ? window : globalThis);
