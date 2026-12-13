/* ¡Hola, Perú! — flashcard app logic (plain JS, no build step) */
(() => {
  'use strict';

  // ---------------- constants ----------------
  const STORE_KEY = 'holaPeru.v1';
  const PER_LEVEL = 25;       // correct answers per level
  const ROUND_SIZE = 10;      // cards per round
  const SWIPE_DISTANCE = 90;  // px needed to count as a swipe
  const TYPE_INFO = {
    word: { label: 'Palabra', icon: '🌱' },
    phrase: { label: 'Frase', icon: '💬' },
    sentence: { label: 'Oración', icon: '🧳' },
  };
  const MIX_DECK = { id: 'mix', name: 'Mezcla de todo', nameEn: 'All decks mixed', emoji: '🎲', colors: ['#1aa6a0', '#b8266f'] };
  const reduceMotionQuery = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const reduceMotion = () => reduceMotionQuery.matches;

  // ---------------- cards ----------------
  const DECKS = Array.isArray(window.DECKS) ? window.DECKS : [];
  const ALL_CARDS = [];
  const normType = (t) => ({ w: 'word', p: 'phrase', s: 'sentence' }[t] || t || 'word');
  DECKS.forEach((deck) => {
    deck.cards = (deck.cards || []).map((c) => {
      const card = Array.isArray(c)
        ? { es: c[0], en: c[1], type: normType(c[2]) }
        : { es: c.es, en: c.en, type: normType(c.type) };
      card.id = deck.id + ':' + card.es;
      card.audioKey = window.AudioKey ? window.AudioKey.audioKey(card.id) : '';
      card.deck = deck;
      ALL_CARDS.push(card);
      return card;
    });
  });
  const deckById = (id) => (id === 'mix' ? MIX_DECK : DECKS.find((d) => d.id === id)) || DECKS[0] || MIX_DECK;
  const cardsOfDeck = (id) => (id === 'mix' ? ALL_CARDS : deckById(id).cards || []);

  // ---------------- storage (every read/write wrapped in try/catch) ----------------
  const DEFAULTS = {
    correct: 0,
    streak: 0,
    bestStreak: 0,
    lastDay: null,
    missed: {},
    settings: { direction: 'es-en', deck: DECKS[0] ? DECKS[0].id : 'mix', sound: true, autoplay: true, speechRate: 'normal' },
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return clone(DEFAULTS);
      const s = JSON.parse(raw) || {};
      const state = {
        ...clone(DEFAULTS),
        ...s,
        settings: { ...DEFAULTS.settings, ...(s.settings || {}) },
        missed: s.missed && typeof s.missed === 'object' ? s.missed : {},
      };
      state.correct = Math.max(0, Number(state.correct) || 0);
      state.streak = Math.max(0, Number(state.streak) || 0);
      if (!['es-en', 'en-es'].includes(state.settings.direction)) state.settings.direction = 'es-en';
      if (!['normal', 'slow'].includes(state.settings.speechRate)) state.settings.speechRate = 'normal';
      state.settings.autoplay = state.settings.autoplay !== false;
      if (state.settings.deck !== 'mix' && !DECKS.some((d) => d.id === state.settings.deck)) state.settings.deck = DEFAULTS.settings.deck;
      return state;
    } catch (e) {
      console.warn('Could not read saved progress', e);
      return clone(DEFAULTS);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not save progress', e);
    }
  }

  let state = loadState();

  // ---------------- levels & streak ----------------
  const levelOf = (correct) => Math.floor(correct / PER_LEVEL) + 1;
  const allowedTypes = (level) => (level >= 5 ? ['word', 'phrase', 'sentence'] : level >= 3 ? ['word', 'phrase'] : ['word']);

  function dayKey(d = new Date()) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function yesterdayKey() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return dayKey(d);
  }
  function currentStreak() {
    return state.lastDay === dayKey() || state.lastDay === yesterdayKey() ? state.streak : 0;
  }
  function bumpStreak() {
    const today = dayKey();
    if (state.lastDay === today) return;
    state.streak = state.lastDay === yesterdayKey() ? state.streak + 1 : 1;
    state.bestStreak = Math.max(state.bestStreak || 0, state.streak);
    state.lastDay = today;
  }

  // ---------------- sound (Web Audio, no files) ----------------
  const sound = (() => {
    let ctx = null;
    function ac() {
      if (!state.settings.sound) return null;
      try {
        if (!ctx) {
          const C = window.AudioContext || window.webkitAudioContext;
          if (!C) return null;
          ctx = new C();
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch (e) {
        return null;
      }
    }
    function tone(c, { freq, to, start = 0, dur = 0.3, type = 'sine', vol = 0.18, attack = 0.01 }) {
      const t = c.currentTime + start;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(c.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
    return {
      unlock() { ac(); },
      correct() {
        const c = ac(); if (!c) return;
        tone(c, { freq: 1046.5, dur: 0.35, vol: 0.12 });            // C6
        tone(c, { freq: 1568, start: 0.09, dur: 0.5, vol: 0.1 });   // G6
        tone(c, { freq: 2093, start: 0.09, dur: 0.4, vol: 0.03 });  // sparkle overtone
      },
      wrong() {
        const c = ac(); if (!c) return;
        tone(c, { freq: 280, to: 170, dur: 0.32, type: 'triangle', vol: 0.2, attack: 0.02 });
      },
      levelUp() {
        const c = ac(); if (!c) return;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, { freq: f, start: i * 0.11, dur: 0.4, type: 'triangle', vol: 0.16 }));
        [1046.5, 1318.5, 1568].forEach((f) => tone(c, { freq: f, start: 0.5, dur: 1.3, vol: 0.07 }));
        [2637, 3136, 2349, 3520, 2794].forEach((f, i) => tone(c, { freq: f, start: 0.55 + i * 0.09, dur: 0.25, vol: 0.03 }));
      },
    };
  })();

  // ---------------- pronunciation (MP3 from Azure, Web Speech fallback) ----------------
  // Separate from the sound effects above: its own toggle (autoplay) and speed setting.
  const voice = (() => {
    const audioEl = new Audio();
    audioEl.preload = 'auto';
    audioEl.setAttribute('playsinline', '');
    const synth = window.speechSynthesis || null;
    let files = new Set();
    let token = 0;          // bumps on every play/stop so stale events are ignored
    let currentBtn = null;
    let unlocked = false;
    let ready = null;

    // which MP3s exist (written by scripts/generate-audio.js)
    function loadManifest() {
      ready = fetch('audio/manifest.json')
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => {
          if (!m || !Array.isArray(m.files)) return;
          files = new Set(m.files);
          // ask the service worker to keep every MP3 for offline use (also picks up newly added cards)
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((reg) => reg.active && reg.active.postMessage({ type: 'cache-audio', files: m.files }))
              .catch(() => {});
          }
        })
        .catch(() => {});
      return ready;
    }

    // ----- fallback voices -----
    const FEMALE = /(female|mujer|paulina|m[oó]nica|marisol|ang[eé]lica|soledad|francisca|isabela|sabina|helena|laura|dalia|elvira|paloma|camila|lupe|pen[eé]lope|esperanza|valeria|samantha|allison|ava|susan|victoria|karen|moira|tessa|zira|jenny|aria|serena|fiona|nicky|joanna|salli|kendra|kimberly|ivy|emma|google us english|google español de estados unidos)/i;
    const MALE = /(male\b|jorge|juan|diego|carlos|pablo|ra[uú]l|enrique|alex\b|daniel|fred|tom\b|aaron|rishi|arthur|gordon|david|mark|guy|matthew|joey|justin|miguel|andr[eé]s|alvaro|reed|rocko|eddy|grandpa)/i;
    const cache = {};
    function pickVoice(lang) {
      if (!synth) return null;
      if (cache[lang] !== undefined) return cache[lang];
      const voices = synth.getVoices().filter((v) => v.lang && v.lang.toLowerCase().replace('_', '-').startsWith(lang));
      if (!voices.length) return null;
      const pref = lang === 'es' ? ['es-us', 'es-mx', 'es-419', 'es-pe', 'es-co', 'es-ar', 'es-es'] : ['en-us', 'en-ca', 'en-au', 'en-gb'];
      const score = (v) => {
        const l = v.lang.toLowerCase().replace('_', '-');
        const i = pref.indexOf(l);
        return (i === -1 ? 0 : (pref.length - i) * 2) + (FEMALE.test(v.name) ? 20 : 0) - (MALE.test(v.name) ? 20 : 0) + (v.localService ? 1 : 0);
      };
      cache[lang] = voices.sort((a, b) => score(b) - score(a))[0];
      return cache[lang];
    }
    if (synth && 'onvoiceschanged' in synth) {
      synth.addEventListener('voiceschanged', () => { delete cache.es; delete cache.en; });
    }

    function setPlaying(btn) {
      if (currentBtn && currentBtn !== btn) currentBtn.classList.remove('playing');
      currentBtn = btn || null;
      if (currentBtn) currentBtn.classList.add('playing');
    }
    function clearPlaying(t) {
      if (t !== undefined && t !== token) return;
      if (currentBtn) currentBtn.classList.remove('playing');
      currentBtn = null;
    }

    // stop() clears the button itself; 'ended' covers natural finishes.
    // (Not 'pause': a superseded clip's pause event arrives late and would clear the new one.)
    audioEl.addEventListener('ended', () => { if (audioEl.dataset.t === String(token)) clearPlaying(); });

    function speakFallback(text, lang, slow, t) {
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { clearPlaying(t); return; }
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(lang);
      u.lang = v ? v.lang : lang === 'es' ? 'es-US' : 'en-US';
      if (v) u.voice = v;
      u.rate = slow ? 0.7 : 0.95;
      u.onend = u.onerror = () => clearPlaying(t);
      synth.cancel();
      synth.speak(u);
    }

    // a tiny silent WAV, played during the first tap so iOS lets us play audio later without a tap
    function silentWavUrl() {
      const n = 400, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      w(36, 'data'); v.setUint32(40, n * 2, true);
      return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    }

    return {
      loadManifest,
      hasFile: (rel) => files.has(rel),
      // call inside a tap handler (Empezar / Otra ronda)
      unlock() {
        if (unlocked) return;
        unlocked = true;
        try {
          audioEl.src = silentWavUrl();
          audioEl.dataset.t = '';
          const p = audioEl.play();
          if (p && p.catch) p.catch(() => {});
        } catch (e) { /* ignore */ }
        try {
          if (synth && typeof SpeechSynthesisUtterance !== 'undefined') {
            const u = new SpeechSynthesisUtterance(' ');
            u.volume = 0;
            synth.speak(u);
          }
        } catch (e) { /* ignore */ }
      },
      speak({ text, lang, key, slow, btn }) {
        this.stop();
        const t = ++token;
        setPlaying(btn);
        const spoken = window.AudioKey ? window.AudioKey.speechText(text) : text;
        const base = lang + '/' + key;
        const hasNormal = key && files.has(base + '.mp3');
        const hasSlow = key && files.has(base + '.slow.mp3');
        if (!hasNormal && !hasSlow) { speakFallback(spoken, lang, slow, t); return; }

        const useSlowFile = slow ? hasSlow : !hasNormal;
        const rate = slow && !useSlowFile ? 0.75 : 1;
        audioEl.dataset.t = String(t);
        audioEl.src = 'audio/' + base + (useSlowFile ? '.slow.mp3' : '.mp3');
        audioEl.defaultPlaybackRate = rate;
        audioEl.playbackRate = rate;
        audioEl.preservesPitch = audioEl.webkitPreservesPitch = audioEl.mozPreservesPitch = true;
        const p = audioEl.play();
        if (p && p.catch) {
          p.catch((err) => {
            // file missing/offline and not cached, or blocked: use the phone's own voice instead
            if (t === token && err && err.name !== 'AbortError') speakFallback(spoken, lang, slow, t);
          });
        }
      },
      stop() {
        token++;
        try { audioEl.pause(); } catch (e) { /* ignore */ }
        try { if (synth && (synth.speaking || synth.pending)) synth.cancel(); } catch (e) { /* ignore */ }
        clearPlaying();
      },
      get usingFiles() { return files.size > 0; },
    };
  })();

  // ---------------- DOM helpers ----------------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const el = {
    screens: $$('.screen'),
    deckList: $('#deck-list'),
    deckSelect: $('#deck-select'),
    study: $('#study'),
    card: $('#card'),
    cardWrap: $('#card-wrap'),
    frontText: $('#front-text'),
    backText: $('#back-text'),
    frontLang: $('#front-lang'),
    backLang: $('#back-lang'),
    cardType: $('#card-type'),
    sparkles: $('#sparkles'),
    leftNum: $('#left-num'),
    studyDeck: $('#study-deck'),
    roundDone: $('#round-done'),
    roundSummary: $('#round-summary'),
    levelup: $('#levelup'),
    levelupTitle: $('#levelup-title'),
    levelupText: $('#levelup-text'),
    confirm: $('#confirm'),
    soundToggle: $('#sound-toggle'),
    autoplayToggle: $('#autoplay-toggle'),
    speakFront: $('#speak-front'),
    speakFrontSlow: $('#speak-front-slow'),
    speakBack: $('#speak-back'),
  };

  function show(screenId) {
    if (screenId !== 'study') { voice.stop(); clearTimeout(autoTimer); }
    el.screens.forEach((s) => s.classList.toggle('active', s.id === screenId));
    window.scrollTo(0, 0);
    if (screenId === 'home') renderHome();
    if (screenId === 'settings') renderSettings();
  }

  // ---------------- progress UI ----------------
  function renderProgress() {
    const level = levelOf(state.correct);
    const into = state.correct % PER_LEVEL;
    $$('.progress').forEach((p) => {
      p.setAttribute('aria-valuenow', into);
      p.querySelector('.progress-fill').style.width = (into / PER_LEVEL) * 100 + '%';
    });
    $$('.progress-text').forEach((t) => (t.textContent = into + '/' + PER_LEVEL));
    $$('.progress-next').forEach((t) => (t.textContent = 'para el Nivel ' + (level + 1)));
    $$('.level-text').forEach((t) => (t.textContent = level));
    $('#home-level').textContent = level;
  }

  function renderHome() {
    renderProgress();
    const level = levelOf(state.correct);
    const streak = currentStreak();
    $('#streak-num').textContent = streak;
    $('#streak-label').textContent = streak === 1 ? 'día' : 'días';
    $('#home-streak').classList.toggle('cold', streak === 0);
    $('#unlock-hint').textContent =
      level < 3 ? '🔒 El Nivel 3 desbloquea frases cortas 💬'
        : level < 5 ? '🔒 El Nivel 5 desbloquea oraciones de viaje 🧳'
          : '✨ ¡Todo desbloqueado! Palabras, frases y oraciones';

    const types = allowedTypes(level);
    el.deckList.innerHTML = '';
    [...DECKS, MIX_DECK].forEach((deck) => {
      const available = cardsOfDeck(deck.id).filter((c) => types.includes(c.type)).length;
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'deck-item' + (state.settings.deck === deck.id ? ' selected' : '');
      btn.style.setProperty('--deck', deck.colors[0]);
      btn.style.setProperty('--deck2', deck.colors[1]);
      btn.setAttribute('aria-pressed', state.settings.deck === deck.id);
      btn.innerHTML =
        '<span class="deck-emoji" aria-hidden="true"></span>' +
        '<span class="deck-info"><span class="deck-name"></span><br><span class="deck-sub"></span></span>' +
        '<span class="deck-check" aria-hidden="true">✓</span>';
      btn.querySelector('.deck-emoji').textContent = deck.emoji;
      btn.querySelector('.deck-name').textContent = deck.name;
      btn.querySelector('.deck-sub').textContent = deck.nameEn + ' · ' + available + ' tarjetas';
      btn.addEventListener('click', () => {
        state.settings.deck = deck.id;
        saveState();
        renderHome();
      });
      li.appendChild(btn);
      el.deckList.appendChild(li);
    });
  }

  function renderSettings() {
    $$('#dir-group button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dir === state.settings.direction)));
    $$('[data-rate]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rate === state.settings.speechRate)));
    el.autoplayToggle.checked = !!state.settings.autoplay;
    $('#voice-note').textContent = voice.usingFiles
      ? 'Voces: Camila (Perú) 🇵🇪 y Jenny (EE. UU.) 🇺🇸 · funcionan sin internet'
      : 'Usando la voz de tu teléfono. Genera los audios de Azure para escuchar a Camila (ver README).';
    el.deckSelect.innerHTML = '';
    [...DECKS, MIX_DECK].forEach((d) => {
      const o = document.createElement('option');
      o.value = d.id;
      o.textContent = d.emoji + '  ' + d.name;
      el.deckSelect.appendChild(o);
    });
    el.deckSelect.value = state.settings.deck;
    el.soundToggle.checked = !!state.settings.sound;
    const missedCount = Object.keys(state.missed).length;
    $('#settings-summary').textContent =
      'Nivel ' + levelOf(state.correct) + ' · ' + state.correct + ' respuestas correctas · ' +
      missedCount + (missedCount === 1 ? ' tarjeta para repasar' : ' tarjetas para repasar');
  }

  // ---------------- rounds ----------------
  let session = null;

  function buildRound() {
    const level = levelOf(state.correct);
    const types = allowedTypes(level);
    const newest = types[types.length - 1];
    return cardsOfDeck(state.settings.deck)
      .filter((c) => types.includes(c.type))
      .map((c) => ({
        c,
        // random order, but cards you keep missing and the newest unlocked difficulty show up more
        score: Math.random() + Math.min(state.missed[c.id] || 0, 3) * 0.6 + (level >= 3 && c.type === newest ? 0.5 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, ROUND_SIZE)
      .map((x) => x.c)
      .sort(() => Math.random() - 0.5);
  }

  function startRound() {
    sound.unlock();
    voice.unlock(); // iOS: unlock audio on this tap so auto-play works for the rest of the session
    const queue = buildRound();
    session = { queue, right: 0, wrong: 0, revealed: false, busy: false, pendingLevel: null };
    const deck = deckById(state.settings.deck);
    el.studyDeck.textContent = deck.emoji + ' ' + deck.name;
    el.study.classList.remove('done');
    el.roundDone.hidden = true;
    el.cardWrap.hidden = false;
    show('study');
    renderProgress();
    if (!queue.length) {
      finishRound('Este mazo aún no tiene tarjetas para tu nivel.');
      return;
    }
    renderCard();
  }

  function sizeClass(text) {
    return text.length > 48 ? 'xlong' : text.length > 22 ? 'long' : '';
  }

  // ---------- pronunciation on the card ----------
  let autoTimer = 0;
  function sideAudio(side) {
    const c = session && session.queue[0];
    if (!c) return null;
    const esFirst = state.settings.direction === 'es-en';
    // follows the direction setting: the front plays whatever language is on the front
    const lang = (side === 'front') === esFirst ? 'es' : 'en';
    return { text: c[lang], lang, key: c.audioKey };
  }
  function speakSide(side, forceSlow, btn) {
    clearTimeout(autoTimer);
    const a = sideAudio(side);
    if (!a) return;
    voice.speak({ ...a, slow: forceSlow || state.settings.speechRate === 'slow', btn });
  }
  function autoplayFront(delay) {
    clearTimeout(autoTimer);
    if (!state.settings.autoplay) return;
    const id = el.card.dataset.cardId;
    autoTimer = setTimeout(() => {
      if (!el.study.classList.contains('active') || !el.levelup.hidden || el.card.dataset.cardId !== id) return;
      if (el.card.classList.contains('flipped')) return;
      speakSide('front', false, el.speakFront);
    }, delay);
  }

  function renderCard(autoplay = true) {
    voice.stop(); // never let the previous card keep talking
    clearTimeout(autoTimer);
    const c = session.queue[0];
    const esFirst = state.settings.direction === 'es-en';
    const front = esFirst ? c.es : c.en;
    const back = esFirst ? c.en : c.es;

    // reset to the front instantly, without animating backwards
    el.card.classList.add('no-anim');
    el.card.classList.remove('flipped', 'shimmer');
    void el.card.offsetWidth;
    el.card.classList.remove('no-anim');

    el.frontText.textContent = front;
    el.backText.textContent = back;
    el.frontText.className = 'card-text ' + sizeClass(front);
    el.backText.className = 'card-text ' + sizeClass(back);
    el.frontLang.textContent = esFirst ? 'Español' : 'Inglés';
    el.backLang.textContent = esFirst ? 'Inglés' : 'Español';
    const info = TYPE_INFO[c.type] || TYPE_INFO.word;
    el.cardType.textContent = info.icon + ' ' + info.label;
    el.card.dataset.cardId = c.id;
    el.card.style.setProperty('--deck', c.deck.colors[0]);
    el.card.style.setProperty('--deck2', c.deck.colors[1]);
    el.card.setAttribute('aria-label', front + '. Toca para ver la respuesta.');
    el.leftNum.textContent = session.queue.length;

    session.revealed = false;
    el.study.classList.remove('revealed');

    el.cardWrap.classList.remove('enter');
    void el.cardWrap.offsetWidth;
    el.cardWrap.classList.add('enter');
    if (autoplay) autoplayFront(260);
  }

  function flip() {
    if (!session || session.busy || !session.queue.length) return;
    const nowFlipped = !el.card.classList.contains('flipped');
    el.card.classList.toggle('flipped', nowFlipped);
    el.card.setAttribute('aria-label', (nowFlipped ? el.backText : el.frontText).textContent);
    if (nowFlipped) {
      if (!session.revealed) {
        session.revealed = true;
        el.study.classList.add('revealed');
      }
      if (!reduceMotion()) {
        el.card.classList.remove('shimmer');
        void el.card.offsetWidth;
        el.card.classList.add('shimmer');
        clearTimeout(flip.t1); clearTimeout(flip.t2);
        flip.t1 = setTimeout(sparkleBurst, 430);
        flip.t2 = setTimeout(() => el.card.classList.remove('shimmer'), 800);
      }
    }
  }

  function sparkleBurst() {
    const w = el.cardWrap.clientWidth, h = el.cardWrap.clientHeight;
    const n = 12;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = 'spark' + (i % 3 === 2 ? ' dot' : '');
      // start on the card edge, fly outward
      const angle = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const ex = Math.cos(angle), ey = Math.sin(angle);
      const k = 1 / Math.max(Math.abs(ex) / (w / 2), Math.abs(ey) / (h / 2));
      s.style.left = w / 2 + ex * k * 0.96 + 'px';
      s.style.top = h / 2 + ey * k * 0.96 + 'px';
      const dist = 26 + Math.random() * 34;
      s.style.setProperty('--dx', ex * dist + 'px');
      s.style.setProperty('--dy', ey * dist + 'px');
      if (i % 3 !== 2) s.style.setProperty('--s', 12 + Math.random() * 10 + 'px');
      s.style.animationDelay = Math.random() * 0.08 + 's';
      el.sparkles.appendChild(s);
      setTimeout(() => s.remove(), 1000);
    }
  }

  function answer(isCorrect, fromDx) {
    if (!session || session.busy || !session.revealed || !session.queue.length) return;
    session.busy = true;
    voice.stop();
    clearTimeout(autoTimer);
    const card = session.queue[0];

    if (isCorrect) {
      session.queue.shift();
      session.right++;
      const before = levelOf(state.correct);
      state.correct++;
      bumpStreak();
      if (state.missed[card.id]) {
        state.missed[card.id]--;
        if (state.missed[card.id] <= 0) delete state.missed[card.id];
      }
      const after = levelOf(state.correct);
      if (after > before) session.pendingLevel = after;
      saveState();
      sound.correct();
    } else {
      // send it to the back of the line
      session.queue.push(session.queue.shift());
      session.wrong++;
      state.missed[card.id] = (state.missed[card.id] || 0) + 1;
      saveState();
      sound.wrong();
    }
    renderProgress();

    // fly the card away, then show the next one
    const dir = isCorrect ? 1 : -1;
    const wrap = el.cardWrap;
    wrap.classList.remove('enter');
    wrap.classList.add('leaving');
    if (fromDx === undefined) wrap.style.transform = 'translateX(0)';
    void wrap.offsetWidth;
    wrap.style.transform = reduceMotion() ? '' : `translateX(${dir * 130}%) rotate(${dir * 18}deg)`;
    wrap.style.opacity = '0';

    setTimeout(() => {
      wrap.classList.remove('leaving');
      wrap.style.transform = '';
      wrap.style.opacity = '';
      wrap.style.setProperty('--yes', 0);
      wrap.style.setProperty('--no', 0);
      session.busy = false;
      if (session.queue.length) renderCard(!session.pendingLevel);
      else finishRound();
      if (session.pendingLevel) {
        const lvl = session.pendingLevel;
        session.pendingLevel = null;
        showLevelUp(lvl);
      }
    }, reduceMotion() ? 220 : 320);
  }

  function finishRound(message) {
    el.study.classList.add('done');
    el.study.classList.remove('revealed');
    el.cardWrap.hidden = true;
    el.roundDone.hidden = false;
    el.leftNum.textContent = 0;
    el.roundSummary.textContent = message ||
      `Acertaste ${session.right} ${session.right === 1 ? 'tarjeta' : 'tarjetas'}` +
      (session.wrong ? ` · repasaste ${session.wrong} ${session.wrong === 1 ? 'vez' : 'veces'}` : ' · ¡sin errores! 🌟');
  }

  // ---------------- level-up celebration ----------------
  function showLevelUp(level) {
    el.levelupTitle.textContent = '¡Nivel ' + level + '!';
    el.levelupText.textContent =
      level === 3 ? '¡Desbloqueaste frases cortas! 💬'
        : level === 5 ? '¡Desbloqueaste oraciones de viaje! 🧳'
          : level < 3 ? '¡Muy bien! Sigue así, el Nivel 3 trae frases 💬'
            : level < 5 ? '¡Increíble! El Nivel 5 trae oraciones completas 🧳'
              : '¡Eres una estrella viajera! ✨';
    el.levelup.hidden = false;
    sound.levelUp();
    confetti.start();
    setTimeout(() => $('#levelup-continue').focus(), 50);
  }
  function hideLevelUp() {
    el.levelup.hidden = true;
    confetti.stop();
    if (session && session.queue.length && !el.cardWrap.hidden) autoplayFront(150);
  }

  const confetti = (() => {
    const canvas = $('#confetti');
    const ctx = canvas.getContext('2d');
    const colors = ['#ffe08a', '#f5c842', '#e8b923', '#fff4c2', '#c9921a', '#ffd34d', '#1aa6a0', '#fdf4e7'];
    let pieces = [], raf = 0, startTime = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function spawn(n, burst) {
      for (let i = 0; i < n; i++) {
        pieces.push({
          x: burst ? innerWidth / 2 + (Math.random() - 0.5) * 60 : Math.random() * innerWidth,
          y: burst ? innerHeight * 0.35 : -20 - Math.random() * 100,
          vx: burst ? (Math.random() - 0.5) * 14 : (Math.random() - 0.5) * 2,
          vy: burst ? -Math.random() * 13 - 3 : Math.random() * 2 + 2,
          w: 6 + Math.random() * 7, h: 9 + Math.random() * 9,
          rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
          wobble: Math.random() * 10,
          color: colors[(Math.random() * (Math.random() < 0.85 ? 6 : colors.length)) | 0],
          shape: Math.random() < 0.25 ? 'circle' : 'rect',
        });
      }
    }
    function frame(t) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      if (t - startTime < 2500 && pieces.length < 260) spawn(3, false);
      pieces.forEach((p) => {
        p.vy += 0.18; p.vy = Math.min(p.vy, 5.5);
        p.vx *= 0.985;
        p.wobble += 0.08;
        p.x += p.vx + Math.sin(p.wobble) * 0.8;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.wobble));
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      pieces = pieces.filter((p) => p.y < innerHeight + 40);
      if (pieces.length) raf = requestAnimationFrame(frame);
    }
    return {
      start() {
        resize();
        pieces = [];
        spawn(reduceMotion() ? 0 : 140, true);
        if (reduceMotion()) return;
        startTime = performance.now();
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      },
      stop() {
        cancelAnimationFrame(raf);
        pieces = [];
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      },
    };
  })();

  // ---------------- swipe ----------------
  let drag = null;
  let suppressClick = false;
  let cancelSpeakerPress = () => {};
  el.cardWrap.addEventListener('pointerdown', (e) => {
    if (!session || session.busy) return;
    drag = { x: e.clientX, y: e.clientY, dx: 0, active: false, id: e.pointerId };
  });
  el.cardWrap.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.active) {
      if (session.revealed && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        drag.active = true;
        cancelSpeakerPress();
        try { el.cardWrap.setPointerCapture(drag.id); } catch (err) { /* ignore */ }
        el.cardWrap.classList.remove('enter');
        el.cardWrap.style.transition = 'none';
      } else return;
    }
    drag.dx = dx;
    el.cardWrap.style.transform = `translateX(${dx}px) rotate(${dx / 16}deg)`;
    el.cardWrap.style.setProperty('--yes', Math.max(0, Math.min(1, dx / SWIPE_DISTANCE)));
    el.cardWrap.style.setProperty('--no', Math.max(0, Math.min(1, -dx / SWIPE_DISTANCE)));
  });
  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.active) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 350);
    el.cardWrap.style.transition = '';
    if (Math.abs(d.dx) >= SWIPE_DISTANCE) {
      answer(d.dx > 0, d.dx);
    } else {
      el.cardWrap.style.transition = 'transform .3s cubic-bezier(.34,1.56,.64,1)';
      el.cardWrap.style.transform = '';
      el.cardWrap.style.setProperty('--yes', 0);
      el.cardWrap.style.setProperty('--no', 0);
      setTimeout(() => (el.cardWrap.style.transition = ''), 320);
    }
  }
  el.cardWrap.addEventListener('pointerup', endDrag);
  el.cardWrap.addEventListener('pointercancel', endDrag);

  // ---------------- events ----------------
  el.card.addEventListener('click', () => {
    if (suppressClick) { suppressClick = false; return; }
    sound.unlock();
    flip();
  });
  el.card.addEventListener('keydown', (e) => {
    if (e.target !== el.card) return; // Enter/Space on a speaker button must not flip
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
  });

  // speaker buttons: tap = play (never flips), long-press = slow, 🐢 = always slow
  function bindSpeaker(btn, side, alwaysSlow) {
    let pressTimer = 0, longPressed = false;
    btn.addEventListener('pointerdown', () => {
      longPressed = false;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        longPressed = true;
        speakSide(side, true, btn);
      }, 450);
      cancelSpeakerPress = () => clearTimeout(pressTimer); // a swipe that starts here cancels the long-press
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => btn.addEventListener(ev, () => clearTimeout(pressTimer)));
    btn.addEventListener('click', (e) => {
      e.stopPropagation(); // the card flips only when the card itself is tapped
      clearTimeout(pressTimer);
      if (longPressed) { longPressed = false; return; }
      if (suppressClick) { suppressClick = false; return; } // this was the end of a swipe
      speakSide(side, alwaysSlow, btn);
    });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('keydown', (e) => e.stopPropagation());
  }
  bindSpeaker(el.speakFront, 'front', false);
  bindSpeaker(el.speakFrontSlow, 'front', true);
  bindSpeaker(el.speakBack, 'back', false);
  document.addEventListener('keydown', (e) => {
    if (!el.study.classList.contains('active') || !el.levelup.hidden) return;
    if (e.key === 'ArrowRight') answer(true);
    if (e.key === 'ArrowLeft') answer(false);
  });
  $('#right-btn').addEventListener('click', () => answer(true));
  $('#wrong-btn').addEventListener('click', () => answer(false));
  $('#start-btn').addEventListener('click', startRound);
  $('#again-btn').addEventListener('click', startRound);
  $('#home-btn').addEventListener('click', () => show('home'));
  $('#study-back').addEventListener('click', () => show('home'));
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
  $('#levelup-continue').addEventListener('click', hideLevelUp);

  $$('#dir-group button').forEach((b) =>
    b.addEventListener('click', () => {
      state.settings.direction = b.dataset.dir;
      saveState();
      renderSettings();
    }));
  $$('[data-rate]').forEach((b) =>
    b.addEventListener('click', () => {
      state.settings.speechRate = b.dataset.rate;
      saveState();
      renderSettings();
    }));
  el.autoplayToggle.addEventListener('change', () => {
    state.settings.autoplay = el.autoplayToggle.checked;
    saveState();
  });
  el.deckSelect.addEventListener('change', () => {
    state.settings.deck = el.deckSelect.value;
    saveState();
  });
  el.soundToggle.addEventListener('change', () => {
    state.settings.sound = el.soundToggle.checked;
    saveState();
    if (state.settings.sound) sound.correct();
  });

  $('#reset-btn').addEventListener('click', () => { el.confirm.hidden = false; $('#confirm-no').focus(); });
  $('#confirm-no').addEventListener('click', () => (el.confirm.hidden = true));
  el.confirm.addEventListener('click', (e) => { if (e.target === el.confirm) el.confirm.hidden = true; });
  $('#confirm-yes').addEventListener('click', () => {
    const settings = state.settings;
    state = clone(DEFAULTS);
    state.settings = settings;
    saveState();
    el.confirm.hidden = true;
    renderSettings();
    renderProgress();
  });

  // ---------------- start ----------------
  renderHome();
  voice.loadManifest();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
    });
  }
})();
