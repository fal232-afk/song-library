/* Song Library — list-first gig repertoire app. Vanilla JS, no build step. */
(function () {
  'use strict';

  // ---------- storage ----------
  const LIBS = { joel: { key: 'songlib.db.v1', name: "Joel's library" }, mine: { key: 'songlib.db.mine.v1', name: 'My library' } };
  const SET_KEY = 'songlib.settings.v1';
  let DB = null;
  let SET = Object.assign({ look: 'A', lyricSize: 22, hideControls: false, lastBackup: null, lib: 'joel' }, safeJSON(localStorage.getItem(SET_KEY)) || {});
  function safeJSON(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function dbKey(lib) { return LIBS[lib || SET.lib].key; }
  // libraries live in IndexedDB (room for thousands of songs + lyrics); old copies in localStorage are moved over once
  const SDB = { db: null };
  function sdb() {
    if (SDB.db) return Promise.resolve(SDB.db);
    return new Promise((res, rej) => { const r = indexedDB.open('songlib-data', 1); r.onupgradeneeded = () => r.result.createObjectStore('libs'); r.onsuccess = () => { SDB.db = r.result; res(r.result); }; r.onerror = () => rej(r.error); });
  }
  function libPut(lib, obj) { return sdb().then(db => new Promise((res, rej) => { const tx = db.transaction('libs', 'readwrite'); tx.objectStore('libs').put(obj, lib); tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); })); }
  function libGet(lib) {
    const old = () => safeJSON(localStorage.getItem(dbKey(lib)));
    return sdb().then(db => new Promise(res => { const r = db.transaction('libs').objectStore('libs').get(lib); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }))
      .then(v => { if (v) return v; const o = old(); if (o) return libPut(lib, o).then(() => { try { localStorage.removeItem(dbKey(lib)); } catch (e) {} return o; }).catch(() => o); return null; })
      .catch(() => old());
  }
  function libDel(lib) { try { localStorage.removeItem(dbKey(lib)); } catch (e) {} return sdb().then(db => new Promise(res => { const tx = db.transaction('libs', 'readwrite'); tx.objectStore('libs').delete(lib); tx.oncomplete = res; tx.onerror = res; })).catch(() => {}); }
  function saveDB() { const lib = SET.lib; libPut(lib, DB).catch(() => { try { localStorage.setItem(dbKey(lib), JSON.stringify(DB)); } catch (e) { toast('Could not save on this device — download a backup'); } }); }
  function saveSet() { try { localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) {} }

  function fromSeed(seed) {
    const db = { v: 1, lists: [], songs: {}, events: [], currentEvent: null, favs: [], nextId: 1 };
    let max = 0;
    seed.lists.forEach(L => {
      const list = { name: L.name, sections: [] };
      L.sections.forEach(S => {
        const sec = { name: S.name || '', ids: [] };
        S.songs.forEach(x => {
          db.songs[x.id] = {
            id: x.id, title: x.title || '', tune: x.tune || '', composers: x.composers || '', singers: x.singers || '',
            key: x.key || '', keyAsWritten: x.keyAsWritten || '', meter: x.meter || '', known: !!x.known,
            youtube: x.youtube || '', youtubeIsSearch: !!x.youtubeIsSearch, aliases: x.aliases || '', lyrics: x.lyrics || ''
          };
          sec.ids.push(x.id); if (x.id > max) max = x.id;
        });
        list.sections.push(sec);
      });
      db.lists.push(list);
    });
    (seed.selections || []).forEach((s, i) => {
      db.events.push({ id: 'e' + (i + 1), title: s.title.replace(/\s*[–-]\s*[A-Z][a-z]{2} \d+$/, '') || s.title, date: s.date || '', calendar: '', playlist: s.youtubePlaylist || '', ids: s.songIds.slice() });
    });
    if (!db.events.length) db.events.push({ id: 'e1', title: 'Tonight', date: today(), calendar: '', playlist: '', ids: [] });
    db.currentEvent = db.events[db.events.length - 1].id;
    db.nextId = max + 1;
    return db;
  }
  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // ---------- own tracks (audio files kept in IndexedDB on this device) ----------
  const TDB = { db: null };
  function tdb() {
    if (TDB.db) return Promise.resolve(TDB.db);
    return new Promise((res, rej) => { const r = indexedDB.open('songlib-tracks', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks'); r.onsuccess = () => { TDB.db = r.result; res(r.result); }; r.onerror = () => rej(r.error); });
  }
  function trackPut(id, file) { return tdb().then(db => new Promise((res, rej) => { const tx = db.transaction('tracks', 'readwrite'); tx.objectStore('tracks').put({ name: file.name, type: file.type, blob: file }, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); })); }
  function trackGet(id) { return tdb().then(db => new Promise((res, rej) => { const r = db.transaction('tracks').objectStore('tracks').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); }
  function trackDel(id) { return tdb().then(db => new Promise(res => { const tx = db.transaction('tracks', 'readwrite'); tx.objectStore('tracks').delete(id); tx.oncomplete = res; tx.onerror = res; })); }

  // voice recordings ("Hum it"): one short recording per song, kept on this phone
  const memoKey = id => 'memo:' + SET.lib + ':' + id;
  function memoPut(id, blob) { return trackPut(memoKey(id), new File([blob], 'memo', { type: blob.type || 'audio/mp4' })); }
  function memoGet(id) { return trackGet(memoKey(id)); }
  function memoDel(id) { return trackDel(memoKey(id)); }

  // ---------- helpers ----------
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = () => $('#app');
  function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; app().appendChild(t); setTimeout(() => t.remove(), 2200); }
  function evSorted() {
    const t = today();
    const up = DB.events.filter(e => e.date && e.date >= t).sort((a, b) => a.date.localeCompare(b.date));
    const past = DB.events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
    const none = DB.events.filter(e => !e.date);
    return { up, past, none };
  }
  function evLabel(e) { return e.title + (e.date ? ' · ' + fmtDate(e.date) : ''); }
  function ev() { return DB.events.find(e => e.id === DB.currentEvent) || DB.events[0]; }
  function locate(id) {
    for (let li = 0; li < DB.lists.length; li++) for (let si = 0; si < DB.lists[li].sections.length; si++) {
      const i = DB.lists[li].sections[si].ids.indexOf(id); if (i >= 0) return { li, si, i };
    }
    return null;
  }
  function listTotal(L) { return L.sections.reduce((a, s) => a + s.ids.length, 0); }
  function fmtDate(d) { if (!d) return ''; const x = new Date(d + 'T12:00:00'); if (isNaN(x)) return d; return x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  function fmtTime(t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }

  // keys
  const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const ALIAS = { 'Db': 'C#', 'D#': 'Eb', 'Gb': 'F#', 'G#': 'Ab', 'A#': 'Bb' };
  function keyParts(k) {
    if (!k) return [];
    return k.split('/').map(p => p.trim()).filter(Boolean).map(p => { const m = p.match(/^([A-G][#b]?)(m?)$/); if (!m) return null; return (ALIAS[m[1]] || m[1]) + m[2]; }).filter(Boolean);
  }
  // Freygish pair: a major key + the minor key a 5th below it (E/Am, D/Gm, C/Fm) — part A freygish, part B minor
  function freygish(k) {
    const p = keyParts(k); if (p.length !== 2) return null;
    const maj = p.find(x => !/m$/.test(x)), min = p.find(x => /m$/.test(x)); if (!maj || !min) return null;
    return (ROOTS.indexOf(maj) - ROOTS.indexOf(min.slice(0, -1)) + 12) % 12 === 7 ? { a: maj, b: min } : null;
  }
  // how a key is shown: freygish pairs as Joe writes them — the major root with a small "fre" (E/Am → E fre)
  function keyHTML(k, empty) { if (!k) return esc(empty == null ? '—' : empty); const f = freygish(k); return f ? esc(f.a) + '<small class="fre">fre</small>' : esc(k); }
  function neighbors(k) { const m = k.match(/^([A-G][#b]?)(m?)$/); const i = ROOTS.indexOf(m[1]); return [ROOTS[(i + 11) % 12] + m[2], ROOTS[(i + 1) % 12] + m[2]]; }

  // lyrics
  // Lyrics format: a heading line (VERSE / Verse: / CHORUS 2 / 2nd part / פזמון:), a repeat line (2x / (x2) / x 2),
  // blank lines = a small gap between stanzas. Everything else is a lyric line.
  const LABEL_RE = /^(?:(?:\d+(?:st|nd|rd|th)?|back to|alternative|after|pre)[\s-]*)*(verse|chorus|refrain|bridge|intro|outro|part|ending|coda|tag|interlude|hook|instrumental|solo|break|end|ballad|cantorial|ad[\s-]?lib|nigun|niggun|repeat|chorus|after-chorus|pre-chorus)\b[^\n]{0,18}$/i;
  const REP_RE = /^\(?\s*(?:x|×)\s*(\d+)\s*\)?$|^\(?\s*(\d+)\s*(?:x|×)\s*\)?$/i;
  const INLINE_REP = /\s*[\(\[]?\s*(?:(?:x|×)\s*(\d+)|(\d+)\s*(?:x|×))\s*[\)\]]?\s*:?\s*$/i;
  function labelOf(t) {
    const raw = t.replace(/\s+/g, ' ').trim();
    if (raw.length > 30) return null;
    let rep = '';
    let body = raw.replace(/:\s*$/, '');
    const m = body.match(INLINE_REP);
    const stripRep = () => { if (m && m.index > 0) { rep = (m[1] || m[2]) + 'x'; body = body.slice(0, m.index).replace(/[:\-–\s]+$/, ''); } };
    if (LABEL_RE.test(body)) { stripRep(); if (LABEL_RE.test(body) || /^[A-Za-z]/.test(body)) return { label: body.toUpperCase(), rep }; }
    if (/[A-Z]/.test(body) && body === body.toUpperCase() && /^[A-Z0-9][A-Z0-9 .'’#&\-]{0,24}$/.test(body)) return { label: body, rep: '' };
    if (/:\s*$/.test(raw) && raw.length <= 20 && !/[a-z]{4,}\s+[a-z]{4,}/.test(raw)) return { label: body, rep: '' };
    return null;
  }
  function parseLyrics(text) {
    const parts = []; let cur = null;
    const start = () => { cur = { label: '', rep: '', lines: [] }; parts.push(cur); };
    (text || '').replace(/\r/g, '').split('\n').forEach(raw => {
      const t = raw.trim();
      if (!t) { if (cur && cur.lines.length && cur.lines[cur.lines.length - 1] !== '') cur.lines.push(''); return; }
      const r = t.match(REP_RE);
      if (r) { const n = (r[1] || r[2]) + 'x'; if (cur && (cur.lines.length || cur.label)) { cur.rep = n; } else { start(); cur.rep = n; } return; }
      const lb = labelOf(t);
      if (lb) { start(); cur.label = lb.label; cur.rep = lb.rep; return; }
      if (!cur) start();
      cur.lines.push(t);
    });
    parts.forEach(p => { while (p.lines.length && p.lines[p.lines.length - 1] === '') p.lines.pop(); });
    return parts.filter(p => p.lines.length || p.label);
  }
  function lyricsHTML(text, size) {
    const parts = parseLyrics(text); if (!parts.length) return '';
    return `<div class="lyrics">${parts.map((p, i) => `<div class="pblock">${p.label || p.rep ? `<div class="part"><span class="pl" dir="auto">${esc(p.label)}</span><span class="ln"></span>${p.rep ? `<span class="rep">${esc(p.rep)}</span>` : ''}</div>` : (i ? '<div class="pgap"></div>' : '')}<div class="ltext"${size ? ` style="font-size:${size}px"` : ''}>${p.lines.map(l => l ? `<div class="ll" dir="auto">${esc(l)}</div>` : '<div class="lgap"></div>').join('')}</div></div>`).join('')}</div>`;
  }
  function previewLines(text, n) { const out = []; parseLyrics(text).forEach(p => p.lines.forEach(l => { if (l) out.push(l); })); return out.slice(0, n); }

  // links
  function linkInfo(url) {
    if (!url) return { kind: '' };
    const u = url.trim();
    let m;
    if (/youtu/.test(u)) {
      if ((m = u.match(/[?&]v=([\w-]{11})/)) || (m = u.match(/youtu\.be\/([\w-]{11})/)) || (m = u.match(/\/(?:embed|shorts|live)\/([\w-]{11})/))) return { kind: /music\.youtube/.test(u) ? 'YouTube Music' : 'YouTube', vid: m[1], url: u };
      return { kind: 'YouTube search', url: u };
    }
    if (/open\.spotify\.com\/(track|album|playlist)\/(\w+)/.test(u)) { m = u.match(/open\.spotify\.com\/(track|album|playlist)\/(\w+)/); return { kind: 'Spotify', url: u, embed: 'https://open.spotify.com/embed/' + m[1] + '/' + m[2] }; }
    if (/music\.apple\.com/.test(u)) return { kind: 'Apple Music', url: u, embed: u.replace('music.apple.com', 'embed.music.apple.com') };
    return { kind: 'Link', url: u };
  }
  function firstUrl(t) { const m = (t || '').match(/https?:\/\/[^\s]+/); return m ? m[0] : ''; }
  function cleanTitle(t, author) {
    let x = (t || '').replace(/[\(\[][^\)\]]*(official|video|lyric|audio|clip|music|קליפ|הקליפ|רשמי)[^\)\]]*[\)\]]/gi, '')
      .replace(/\b(official\s+)?(music\s+)?(lyric\s+)?(video|audio)\b/gi, '').replace(/#\S+/g, '');
    x = x.split(/\s[|│]\s/)[0];
    const dash = x.split(/\s[-–—]\s/);
    let artist = '';
    if (dash.length > 1) { artist = dash[0].trim(); x = dash.slice(1).join(' - '); }
    return { title: x.replace(/\s{2,}/g, ' ').trim(), artist: artist || (author || '').replace(/\s*-\s*Topic$/i, '').trim() };
  }
  function fetchMeta(url) {
    const li = linkInfo(url); if (!li.vid) return Promise.reject();
    const watch = 'https://www.youtube.com/watch?v=' + li.vid;
    const get = u => Promise.race([fetch(u).then(r => { if (!r.ok) throw 0; return r.json(); }), new Promise((_, rej) => setTimeout(rej, 6000))]);
    return get('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(watch))
      .catch(() => get('https://noembed.com/embed?url=' + encodeURIComponent(watch)))
      .then(j => { if (!j || !j.title) throw 0; return j; });
  }
  function ytSearchUrl(s) { return 'https://www.youtube.com/results?search_query=' + encodeURIComponent((s.title + ' ' + (s.tune || '')).trim()); }

  // ---------- icons ----------
  const I = {
    star: (on) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="${on ? 'var(--accent)' : 'none'}" stroke="${on ? 'var(--accent)' : '#9A8F80'}" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`,
    heart: (on) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="${on ? 'var(--heart)' : 'none'}" stroke="${on ? 'var(--heart)' : '#9A8F80'}" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`,
    lines: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>`,
    search: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`,
    plus: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFDF8" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
    cols: (c) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1"/><rect x="9.5" y="4" width="5" height="16" rx="1"/><rect x="16" y="4" width="5" height="16" rx="1"/></svg>`,
    down: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`,
    back: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>`,
    up: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>`,
    check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>`,
    play: (c) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="${c}" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>`,
    pause: (c) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="${c}" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`,
    rw: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/></svg>`,
    ff: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v4h-4"/></svg>`,
    edit: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>`,
    cal: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1F5FBF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`
  };

  // ---------- UI state ----------
  const UI = { view: 'board', idx: 0, sec: {}, zoom: false, keyFilter: null, near: true, overlay: null, songId: null, ctx: null, edit: null, search: { q: '', scope: 'all' }, dbv: { tab: 'off', q: '' }, reorder: false, clearArm: false, gigI: 0, player: null, scroll: {} };
  const stack = [];

  function go(view, opts) { stack.push({ view: UI.view, songId: UI.songId, ctx: UI.ctx, gigI: UI.gigI }); Object.assign(UI, { view, overlay: null }, opts || {}); render(); }
  function back() { const p = stack.pop(); if (!p) { UI.view = 'board'; } else Object.assign(UI, p); UI.overlay = null; render(); }

  // ---------- render root ----------
  function render() {
    document.body.classList.toggle('lookB', SET.look === 'B');
    document.body.classList.toggle('has-ov', !!UI.overlay);
    ['S', 'L', 'XL'].forEach(z => document.body.classList.toggle('ls-' + z, (SET.listSize || 'M') === z));
    document.documentElement.style.setProperty('--lyric-size', SET.lyricSize + 'px');
    const v = UI.view;
    let html = '';
    if (v === 'board') html = boardHTML();
    else if (v === 'song') html = songHTML();
    else if (v === 'edit') html = editHTML();
    else if (v === 'search') html = searchHTML();
    else if (v === 'tonight') html = tonightHTML();
    else if (v === 'gig') html = gigHTML();
    else if (v === 'settings') html = settingsHTML();
    else if (v === 'lyr') html = lyrEditorHTML();
    else if (v === 'db') html = dbHTML();
    app().innerHTML = html + overlayHTML();
    after();
    layoutGP();
  }

  // ---------- board ----------
  function matchesKey(s) {
    if (!UI.keyFilter) return true;
    if (/fre$/.test(UI.keyFilter)) { const f = freygish(s.key); return !!f && f.a === UI.keyFilter.slice(0, -3); }
    const parts = keyParts(s.key); const want = [UI.keyFilter].concat(UI.near ? neighbors(UI.keyFilter) : []);
    return parts.some(p => want.includes(p));
  }
  function rowHTML(s, li, si) {
    const t = ev(); const on = t.ids.includes(s.id); const fav = DB.favs.includes(s.id);
    return `<div class="row" data-id="${s.id}"${li != null ? ` data-li="${li}" data-si="${si}"` : ''}>
      <button class="star" data-act="star" data-id="${s.id}" aria-label="Add to tonight">${I.star(on)}</button>
      <button class="heart kn${s.known ? ' on' : ''}" data-act="knowntog" data-id="${s.id}" aria-label="${s.known ? 'I know it (tap to unmark)' : 'Mark: I know it'}" aria-pressed="${s.known ? 'true' : 'false'}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${s.known ? 3.2 : 2}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></button>
      <button class="open" data-act="open" data-id="${s.id}">
        <span class="key rk${s.key ? '' : ' none'}" data-act="rowkey" data-id="${s.id}" role="button" aria-label="Change key">${keyHTML(s.key)}</span>
        ${s.memo ? `<span class="micb" data-act="memoplay" data-id="${s.id}" role="button" aria-label="Play your recording"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span>` : ''}
        ${s.lyrics ? '<span class="lyrmark" aria-hidden="true">≡</span>' : ''}<span class="ttl">${s.track ? '<span class="known" style="color:var(--accent)">♪ </span>' : ''}${esc(s.title)}${s.tune ? `<span class="tune">  · ${esc(s.tune)}</span>` : ''}</span>
      </button>
      ${s.lyrics ? `<button class="heart" data-act="peek" data-id="${s.id}" aria-label="Preview lyrics" style="color:var(--muted)">${I.lines}</button>` : '<span class="sp" style="width:22px;flex:none"></span>'}
    </div>`;
  }
  function colHTML(L, li) {
    const f = UI.sec[li] || null;
    const fl = UI.sec[li] || null;
    let html = `<div class="colhead" data-act="colsec" data-li="${li}" style="cursor:pointer"><span style="display:flex;flex-direction:column;line-height:1.15;min-width:0"><span>${esc(L.name)}</span>${fl ? `<small style="font-size:12px;font-weight:700;color:var(--accent)" dir="auto">${fl === '__fav' ? '♡ Favorites' : fl === '__known' ? '✓ Songs I know' : esc(fl)}</small>` : ''}</span><span style="display:flex;align-items:center;gap:6px;opacity:.8;font-weight:500;font-size:13px">${listTotal(L)} ${I.down}</span></div>`;
    let shown = 0;
    L.sections.forEach((S, si) => {
      if (f && f !== '__fav' && f !== '__known' && S.name !== f) return;
      let ids = S.ids;
      if (f === '__fav') ids = ids.filter(id => DB.favs.includes(id));
      if (f === '__known') ids = ids.filter(id => DB.songs[id] && DB.songs[id].known);
      const songs = ids.map(id => DB.songs[id]).filter(s => s && matchesKey(s) && (!SET.knownOnly || s.known));
      if (!songs.length && (f === '__fav' || f === '__known' || UI.keyFilter || SET.knownOnly)) return;
      const known = songs.filter(s => s.known).length;
      if (S.name || L.sections.length > 1) html += `<div class="sechead"><span class="n">${songs.length}${known ? ` · <b>${known} ✓</b>` : ''}</span><span class="nm" dir="auto">${esc(S.name || 'Songs')}</span></div>`;
      html += songs.map(s => rowHTML(s, li, si)).join('');
      if (!songs.length && !L.custom) html += '<div class="empty">No songs yet</div>';
      if (L.custom) html += `<button class="addsongs" data-act="addsongs" data-li="${li}" data-si="${si}">＋ Add songs${S.name ? ' to ' + esc(S.name) : ''}</button>`;
      shown += songs.length;
    });
    if (L.custom) html += `<button class="addsongs sec" data-act="addsec" data-li="${li}">＋ New category</button>`;
    else if (!listTotal(L)) html += `<div class="empty">No songs here yet.<br>Tap + to add one, or <button class="link" data-act="settings">import songs</button>.</div>`;
    else if (!shown && (f || UI.keyFilter || SET.knownOnly)) html += `<div class="empty">${f === '__fav' ? 'No favorites in this list yet — tap ♡ on a song.' : f === '__known' ? 'No songs marked ✓ known in this list yet — mark them in Edit.' : (SET.knownOnly ? 'No songs you know in this list yet — mark them ✓ in Edit.' : 'No songs match.')}</div>`;
    return `<div class="col${li === UI.idx ? ' cur' : ''}" data-li="${li}">${html}</div>`;
  }
  function headerHTML() {
    const L = DB.lists[UI.idx]; const f = UI.sec[UI.idx] || null;
    if (SET.hideControls && !UI.zoom) { const fl = f === '__fav' ? '♡ Favorites' : f === '__known' ? '✓ Songs I know' : (f || 'All songs');
      return `<div class="minihdr" id="hdr"><button class="link" style="text-decoration:none;font-size:15px;font-weight:800;flex:none;max-width:38%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-act="totop">${esc(L.name)}</button><button class="minisec" data-act="secmenu"><span dir="auto">${esc(fl)}</span>${I.down}</button><button class="btn small" data-act="hidectl">Show controls</button></div>`; }
    const favN = L.sections.reduce((a, S) => a + S.ids.filter(id => DB.favs.includes(id)).length, 0);
    const secLabel = f === '__fav' ? '♡ Favorites' : f === '__known' ? '✓ Songs I know' : (f || 'All songs');
    const secN = f === '__known' ? L.sections.reduce((a, S) => a + S.ids.filter(id => DB.songs[id] && DB.songs[id].known).length, 0) : f === '__fav' ? favN : (f ? (L.sections.find(S => S.name === f) || { ids: [] }).ids.length : listTotal(L));
    const kf = UI.keyFilter ? `Key: ${/fre$/.test(UI.keyFilter) ? UI.keyFilter.slice(0, -3) + ' fre' : UI.keyFilter}${UI.near && !/fre$/.test(UI.keyFilter) ? ' ±' : ''}` : 'Key';
    return `<div class="hdr" id="hdr">
      <div class="hrow">
        <button class="title-btn" data-act="listmenu"><span class="t">${UI.zoom ? 'All lists' : (visCols() > 1 ? 'Song Library' : esc(L.name))}</span><span class="s">${SET.lib === 'mine' ? '<b style="color:var(--accent)">My library · </b>' : ''}${SET.knownOnly && !UI.zoom ? '<b style="color:var(--ok)">✓ Only songs I know</b>' : ''}${SET.knownOnly && !UI.zoom ? '' : UI.zoom ? Object.keys(DB.songs).length + ' songs in ' + DB.lists.length + ' lists' : (visCols() > 1 ? 'Lists ' + (UI.idx + 1) + '–' + Math.min(DB.lists.length, UI.idx + visCols()) + ' of ' + DB.lists.length + ' · swipe for more' : listTotal(L) + ' songs · ' + (UI.idx + 1) + ' of ' + DB.lists.length + ' · swipe ‹ ›')}</span></button>
        <button class="ibtn${UI.zoom ? ' on' : ''}" data-act="zoom" aria-label="${UI.zoom ? 'Back to one list' : 'See all lists'}">${I.cols(UI.zoom ? (SET.look === 'B' ? 'var(--ink)' : '#F6F1E7') : 'var(--ink)')}</button>
        <button class="ibtn" data-act="search" aria-label="Search">${I.search}</button>
        <button class="ibtn knownbtn${SET.knownOnly ? ' kon' : ''}" data-act="knownonly" aria-label="${SET.knownOnly ? 'Show all songs' : 'Show only songs I know'}" aria-pressed="${SET.knownOnly ? 'true' : 'false'}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${SET.knownOnly ? '#FFFFFF' : 'var(--ok)'}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg></button>
        <button class="btn" style="min-height:40px;padding:0 10px;font-size:14px${UI.keyFilter ? ';background:var(--accent);border-color:var(--accent);color:#fff' : ''}" data-act="keys">${esc(kf)}</button>
        <button class="ibtn accent" data-act="add" aria-label="Add a song">${I.plus}</button>
      </div>
      <div class="dotsrow">
        <button class="left" data-act="hidectl">Hide controls</button>
        ${DB.lists.map((x, i) => `<button class="dot${i === UI.idx ? ' on' : ''}${x.custom ? ' mine' : ''}" data-act="golist" data-li="${i}" aria-label="Go to ${esc(x.name)}"></button>`).join('')}<button class="dotplus" data-act="newlist" aria-label="New list">+</button>
        <button class="right" data-act="settings" style="color:var(--ink)">Settings${SET.lastBackup ? '' : '<i class="setdot" title="No backup yet"></i>'}</button>
      </div>
      ${UI.zoom ? '<div style="min-height:36px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:var(--muted)">Pinch out or tap a list to open it</div>' :
      `<button class="secbtn" data-act="secmenu"><span style="display:flex;align-items:center;gap:6px">${I.down}<span style="font-size:12px;color:var(--muted)">${secN} songs</span></span><span style="display:flex;align-items:center;gap:6px"><span class="val" dir="auto">${esc(secLabel)}</span></span></button>`}
    </div>`;
  }
  function tonightBarHTML() {
    const t = ev(); const last = t.ids.length ? DB.songs[t.ids[t.ids.length - 1]] : null;
    return `<div class="tonightbar" id="tbar"><button class="a" data-act="tonight"><small>★ ADDING TO${last ? ' · LAST: ' + esc(last.title) : ''}</small><span>${esc(t.title)}${t.date ? ' · ' + esc(fmtDate(t.date)) : ''}</span></button><span class="c" data-act="tonight">${t.ids.length}</span><button class="sw" data-act="evswitch" aria-label="Switch event">${I.down.replace('var(--ink)', 'currentColor')}<small>Switch</small></button></div>`;
  }
  function boardHTML() {
    return `${headerHTML()}
      <div class="board${UI.zoom ? ' zoomed' : ''}" id="board">${DB.lists.map(colHTML).join('')}</div>
      <button class="totop hidden" id="totop" data-act="totop">${I.up}Top</button>
      ${tonightBarHTML()}`;
  }
  function refreshHeader() { const h = $('#hdr'); if (h) h.outerHTML = headerHTML(); }
  function refreshBar() { const b = $('#tbar'); if (b) b.outerHTML = tonightBarHTML(); }
  function refreshRows(id) { $$(`.row[data-id="${id}"]`).forEach(r => { r.outerHTML = rowHTML(DB.songs[id], r.dataset.li, r.dataset.si); }); }
  function refreshBoardBody() {
    const b = $('#board'); if (!b) return render();
    const left = b.scrollLeft; const tops = $$('.col', b).map(c => c.scrollTop);
    b.innerHTML = DB.lists.map(colHTML).join('');
    b.scrollLeft = left; $$('.col', b).forEach((c, i) => c.scrollTop = tops[i] || 0);
    refreshHeader();
  }

  // ---------- song ----------
  // where the song was opened from (a song can sit in several sections)
  function curPlace(id) {
    const c = UI.ctx; if (c && c.type === 'section' && c.li != null && DB.lists[c.li] && DB.lists[c.li].sections[c.si] && DB.lists[c.li].sections[c.si].ids.includes(id)) return { li: c.li, si: c.si, i: DB.lists[c.li].sections[c.si].ids.indexOf(id) };
    return locate(id);
  }
  function navTargets() {
    const id = UI.songId;
    if (UI.ctx && UI.ctx.type === 'tonight') { const ids = ev().ids; const i = ids.indexOf(id); if (i >= 0) return { prev: ids[i - 1], next: ids[i + 1], label: 'EVENT' }; }
    const loc = curPlace(id); if (!loc) return {};
    const ids = DB.lists[loc.li].sections[loc.si].ids; return { prev: ids[loc.i - 1], next: ids[loc.i + 1] };
  }
  function songHTML() {
    const s = DB.songs[UI.songId]; if (!s) return '<div class="empty">Song not found</div>';
    const loc = curPlace(s.id); const L = loc ? DB.lists[loc.li] : null; const S = loc ? L.sections[loc.si] : null;
    const backLabel = UI.ctx && UI.ctx.type === 'tonight' ? ev().title : (UI.ctx && UI.ctx.type === 'search' ? 'Search' : (UI.ctx && UI.ctx.type === 'db' ? 'Database' : (L ? L.name : 'Back')));
    const pl = places(s.id); const others = pl.filter(p => !(loc && p.li === loc.li && p.si === loc.si));
    const on = ev().ids.includes(s.id); const fav = DB.favs.includes(s.id);
    const li = linkInfo(s.youtube); const nav = navTargets();
    const parts = parseLyrics(s.lyrics);
    const canPlay = s.track || li.vid || li.embed;
    return `<div class="page">
      <div class="songhead slim">
        <div class="shrow1">
          <button class="ibtn sm ghost" data-act="back" aria-label="Back to ${esc(backLabel)}">${I.back}</button>
          <span class="songtitle" dir="auto">${esc(s.title)}${s.known ? ' <span style="color:var(--ok)">✓</span>' : ''}</span>
          <button class="ibtn sm ghost" data-act="editsong" data-id="${s.id}" aria-label="Edit song">${I.edit}</button>
        </div>
        <div class="meta rtl"><button class="key${s.key ? '' : ' none'} keybtn" data-act="songkey" data-id="${s.id}" aria-label="Key: change it or see other songs in this key">${keyHTML(s.key, '+ Key')} ▾</button>${s.tune ? `<span>${esc(s.tune)}</span>` : ''}${S && S.name ? `<span>· ${esc(S.name)}</span>` : ''}${s.meter ? `<span dir="ltr">· ${esc(s.meter)}</span>` : ''}${freygish(s.key) ? `<span class="fry" dir="ltr">freygish · B in ${esc(freygish(s.key).b)}</span>` : ''}${s.partB ? `<span>· Part B: <b>${esc(s.partB)}</b></span>` : ''}${s.otherKeys ? `<span dir="ltr">· also ${esc(s.otherKeys)}</span>` : ''}</div>
        <div class="actrow iconrow">
          <button class="ib ev${on ? ' on' : ''}" data-act="star" data-id="${s.id}" data-re="1">${I.star(on).replace(/var\(--accent\)/g, on ? 'var(--accent)' : '#FFFDF8').replace('#9A8F80', '#FFFDF8')}<span>${on ? '#' + (ev().ids.indexOf(s.id) + 1) : 'Event'}</span></button>
          <button class="ib memo${s.memo ? ' has' : ''}${MEMO.id === s.id ? ' on' : ''}" data-act="${s.memo ? 'memoplay' : 'memo'}" data-id="${s.id}" aria-label="${s.memo ? 'Play your recording' : 'Record the tune'}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>${s.memo ? '<span>▶</span>' : ''}</button>
          ${canPlay ? `<button class="ib yt${GP.songId === s.id ? ' on' : ''}" data-act="yttoggle" data-id="${s.id}" aria-label="${GP.songId === s.id ? 'Stop and close the player' : 'Play'}">${GP.songId === s.id ? '■' : I.play(GP.songId === s.id ? '#fff' : 'var(--ink)')}<span>${GP.songId === s.id ? 'Stop' : (s.track ? 'Track' : 'Play')}</span></button>`
            : `<a class="ib" href="${esc(li.url || ytSearchUrl(s))}" target="_blank" rel="noopener" aria-label="Find on YouTube"><span>Find ↗</span></a>`}
          <button class="ib" data-act="aamenu" aria-label="Text size">Aa</button>
          <button class="ib" data-act="songmore" data-id="${s.id}" aria-label="More">•••</button>
        </div>
      </div>
      <div id="playerslot"></div>
      <div class="scroll">${parts.length ? lyricsHTML(s.lyrics) + `<div style="padding:0 20px 30px"><button class="link" data-act="lyredit" data-id="${s.id}">Edit lyrics</button></div>` : `<div class="nolyrics">No lyrics yet. <button class="link" data-act="lyredit" data-id="${s.id}">Add lyrics</button></div>`}</div>
      <div class="footnav">
        <button class="navbtn" data-act="nav" data-id="${nav.prev || ''}" ${nav.prev ? '' : 'disabled style="opacity:.35"'}><small>‹ PREVIOUS</small><span>${nav.prev ? esc(DB.songs[nav.prev].title) : '—'}</span></button>
        <button class="navbtn next" data-act="nav" data-id="${nav.next || ''}" ${nav.next ? '' : 'disabled style="opacity:.35"'}><small>${nav.label ? 'NEXT IN EVENT ›' : 'NEXT ›'}</small><span>${nav.next ? esc(DB.songs[nav.next].title) : '—'}</span></button>
      </div>
    </div>`;
  }

  // ---------- player (one global YouTube player that survives navigation) ----------
  let YTready = null, ytPlayer = null, tick = null;
  const GP = { songId: null, mode: null, a: null, b: null, speed: 1, lastT: 0, ready: false, src: 'yt', url: null };
  // one set of controls for both sources: YouTube or your own audio file
  const P = {
    au: () => $('#gpa'),
    ok: () => GP.src === 'audio' ? !!P.au() : !!(ytPlayer && ytPlayer.getCurrentTime),
    playing: () => GP.src === 'audio' ? (P.au() && !P.au().paused) : (ytPlayer && ytPlayer.getPlayerState && ytPlayer.getPlayerState() === 1),
    play: () => GP.src === 'audio' ? P.au().play().catch(() => {}) : ytPlayer.playVideo(),
    pause: () => GP.src === 'audio' ? P.au().pause() : ytPlayer.pauseVideo(),
    cur: () => GP.src === 'audio' ? (P.au().currentTime || 0) : (ytPlayer.getCurrentTime() || 0),
    dur: () => GP.src === 'audio' ? (isFinite(P.au().duration) ? P.au().duration : 0) : (ytPlayer.getDuration() || 0),
    seek: t => { if (GP.src === 'audio') P.au().currentTime = t; else ytPlayer.seekTo(t, true); },
    rate: r => { if (GP.src === 'audio') { const a = P.au(); a.preservesPitch = true; a.webkitPreservesPitch = true; a.playbackRate = r; } else if (ytPlayer && ytPlayer.setPlaybackRate) ytPlayer.setPlaybackRate(r); }
  };
  function songSource(s) { return s.track ? 'audio' : (linkInfo(s.youtube).vid ? 'yt' : null); }
  function loadYT() {
    if (YTready) return YTready;
    YTready = new Promise((res, rej) => {
      if (window.YT && window.YT.Player) return res();
      window.onYouTubeIframeAPIReady = () => res();
      const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api'; sc.onerror = () => { YTready = null; rej(); };
      document.head.appendChild(sc);
    });
    return YTready;
  }
  function gpEl() {
    let el = $('#gp'); if (el) return el;
    el = document.createElement('div'); el.id = 'gp'; el.className = 'gp hidden';
    el.innerHTML = `
      <div class="gp-grip"><i></i><button class="gp-tuck" data-act="gptuck" aria-label="Shrink to a small tab">–</button></div>
      <button class="gp-tab" data-act="gptuck" aria-label="Show the video"><span class="gp-tabpp" id="pptab"></span><b id="gptabt" dir="rtl"></b><span class="gp-tabx">▢</span></button>
      <div class="gp-video"><div id="ytp"></div>
        <div class="gp-cover"><small>MY TRACK</small><b id="gcov" dir="rtl"></b><audio id="gpa" playsinline preload="auto"></audio></div>
        <button class="gp-min" data-act="gpmin">Minimize</button>
        <button class="gp-x" data-act="gpclose" aria-label="Close player">✕</button></div>
      <div class="gp-full">
        <div class="prog" data-act="seek"><div class="f" id="pf"></div><div class="lp hidden" id="plp"></div></div>
        <div class="ptimes"><span id="pt">0:00</span><span id="pst"></span><span id="pd">0:00</span></div>
        <div class="gp-row">
          <button class="gp-b" data-act="skip" data-d="-10" aria-label="Back 10 seconds">${I.rw.replace(/24/g, '20')}<small>10s</small></button>
          <button class="gp-play" data-act="pp" aria-label="Play or pause" id="ppbtn"></button>
          <button class="gp-b" data-act="skip" data-d="10" aria-label="Forward 10 seconds">${I.ff.replace(/24/g, '20')}<small>10s</small></button>
          <span class="gp-sep"></span>
          <button class="gp-c" data-act="speedmenu" id="spdbtn">1×</button>
          <button class="gp-c" data-act="setA" id="ba">A</button>
          <button class="gp-c" data-act="setB" id="bb">B</button>
          <button class="gp-c gp-clr" data-act="clearab" aria-label="Clear loop">✕</button>
          <button class="gp-c gp-sz" data-act="gpsize" aria-label="Bigger or smaller player" id="gpsz">⤢</button>
          <button class="gp-c gp-close" data-act="gpclose" aria-label="Close player">✕</button>
        </div>
        <div class="menu gp-speeds hidden" id="speedmenu">${[0.5, 0.75, 0.9, 1, 1.25].map(v => `<button class="opt" data-act="speed" data-v="${v}">${v}×${v === 1 ? ' normal' : ''}</button>`).join('')}</div>
      </div>
      <div class="gp-mini">
        <button class="gp-mt" data-act="gpexpand"><small id="gmt"></small><b id="gmn" dir="rtl"></b></button>
        <button class="gp-play sm" data-act="pp" aria-label="Play or pause" id="ppbtn2"></button>
        <button class="gp-x2" data-act="gpclose" aria-label="Close player">✕</button>
      </div>`;
    document.body.appendChild(el);
    return el;
  }
  function playSong(id, autoplay, src) {
    const s = DB.songs[id]; src = src || songSource(s); if (!src) return false;
    const li = linkInfo(s.youtube); if (src === 'yt' && !li.vid) return false;
    gpEl(); GP.songId = id; GP.a = GP.b = null; GP.lastT = 0;
    GP.mode = 'float';
    resetAB();
    // stop whichever source is not used
    if (src === 'audio') { if (ytPlayer && ytPlayer.pauseVideo && GP.ready) ytPlayer.pauseVideo(); }
    else { const a = P.au(); if (a) a.pause(); }
    GP.src = src;
    $('#gp').classList.toggle('audio', src === 'audio');
    if (src === 'audio') {
      $('#pst').textContent = 'My track'; $('#gcov').textContent = s.title;
      trackGet(id).then(t => {
        if (!t) { toast('Track not found on this phone — add it again in Edit'); closePlayer(); return; }
        const a = P.au(); if (GP.url) URL.revokeObjectURL(GP.url); GP.url = URL.createObjectURL(t.blob);
        a.src = GP.url; a.onplay = a.onpause = paintPlay; a.onended = () => { paintPlay(); onEnded(); };
        P.rate(GP.speed); if (autoplay) P.play();
        if (!tick) tick = setInterval(progress, 250);
        if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = new MediaMetadata({ title: s.title, artist: s.tune || 'Song Library' }); } catch (e) {} }
      }).catch(() => { toast('Could not open the track'); closePlayer(); });
      layoutGP(); render();
      return true;
    }
    $('#pst').textContent = li.kind;
    loadYT().then(() => {
      if (ytPlayer && GP.ready) { autoplay ? ytPlayer.loadVideoById(li.vid) : ytPlayer.cueVideoById(li.vid); ytPlayer.setPlaybackRate(GP.speed); }
      else if (!ytPlayer) {
        ytPlayer = new YT.Player('ytp', { videoId: li.vid, playerVars: { playsinline: 1, rel: 0, autoplay: autoplay ? 1 : 0 },
          events: {
            onReady: e => { GP.ready = true; e.target.setPlaybackRate(GP.speed); if (autoplay && GP.src === 'yt') e.target.playVideo(); },
            onStateChange: e => { paintPlay(); if (e.data === 0) onEnded(); }
          } });
      }
      if (!tick) tick = setInterval(progress, 250);
    }).catch(() => { toast("Couldn't reach YouTube — check the connection"); closePlayer(); });
    layoutGP(); render();
    return true;
  }
  function closePlayer() {
    if (ytPlayer && ytPlayer.stopVideo) { try { ytPlayer.stopVideo(); } catch (e) {} }
    const a = $('#gpa'); if (a) a.pause();
    GP.songId = null; GP.mode = null; UI.queue = false; layoutGP(); if (UI.view === 'song') render();
  }
  function onEnded() {
    if (!UI.queue) return;
    const ids = ev().ids; let i = ids.indexOf(GP.songId) + 1;
    while (i < ids.length && !songSource(DB.songs[ids[i]])) i++;
    if (i >= ids.length) { toast('End of Tonight'); UI.queue = false; return; }
    const follow = UI.view === 'song' && UI.songId === GP.songId;
    if (follow) UI.songId = ids[i];
    playSong(ids[i], true);
  }
  function resetAB() { const a = $('#ba'), b = $('#bb'); if (a) { a.textContent = 'A'; a.classList.remove('on'); } if (b) { b.textContent = 'B'; b.classList.remove('on'); } }
  function paintPlay() {
    const playing = P.ok() && P.playing();
    const ic = playing ? I.pause('#FFFDF8') : I.play('#FFFDF8').replace(/16/g, '24');
    ['#ppbtn', '#ppbtn2'].forEach(k => { const b = $(k); if (b) b.innerHTML = ic; });
    const pt = $('#pptab'); if (pt) pt.textContent = playing ? '❚❚' : '▶';
  }
  function progress() {
    if (!GP.songId || !P.ok()) return;
    const t = P.cur(), d = P.dur();
    if (t > 1) GP.lastT = t;
    if (GP.a != null && GP.b != null && t >= GP.b) P.seek(GP.a);
    const pf = $('#pf'); if (pf && d) pf.style.width = (t / d * 100) + '%';
    $('#pt').textContent = fmtTime(t); $('#pd').textContent = fmtTime(d);
    const gmt = $('#gmt'); if (gmt) gmt.textContent = fmtTime(t) + ' / ' + fmtTime(d) + (GP.speed !== 1 ? ' · ' + GP.speed + '×' : '') + (GP.a != null && GP.b != null ? ' · loop' : '');
    const lp = $('#plp');
    if (lp && d) { if (GP.a != null && GP.b != null) { lp.classList.remove('hidden'); lp.style.left = (GP.a / d * 100) + '%'; lp.style.width = ((GP.b - GP.a) / d * 100) + '%'; } else lp.classList.add('hidden'); }
  }
  // place the global player: a small window floating in a corner (default), or bigger —
  // docked on top of the lyrics on a phone, beside them on a tablet
  function gpBounds(w, h) {
    const appR = app().getBoundingClientRect();
    const head = app().querySelector('.songhead') || $('#hdr');
    const foot = app().querySelector('.tonightbar, .footnav');
    const top = (head ? head.getBoundingClientRect().bottom : appR.top) + 8;
    const bottom = (foot ? foot.getBoundingClientRect().top : window.innerHeight) - 8;
    return { l: appR.left + 10, r: appR.right - 10 - w, t: top, b: Math.max(top, bottom - h) };
  }
  function layoutGP() {
    const el = $('#gp'); if (!el) return;
    document.body.classList.remove('has-gp-exp', 'has-gp-mini', 'has-gp-side');
    if (!GP.songId) { el.className = 'gp hidden'; return; }
    const here = UI.view === 'song' && UI.songId === GP.songId;
    const slot = $('#playerslot');
    const appR = app().getBoundingClientRect();
    const au = GP.src === 'audio' ? ' audio' : '';
    const sz = $('#gpsz'); if (sz) sz.textContent = here && GP.mode === 'expanded' ? '⤡' : '⤢';
    el.style.transform = '';
    if (here && GP.mode === 'expanded' && slot) {
      const wide = appR.width >= 700;
      if (wide) {
        el.className = 'gp expanded side' + au; document.body.classList.add('has-gp-exp', 'has-gp-side');
        const w = Math.round(appR.width * 0.42); el.style.width = w + 'px'; el.style.left = (appR.left + 12) + 'px'; el.style.bottom = '';
        slot.style.height = '0'; el.style.top = (slot.getBoundingClientRect().top + 8) + 'px';
        document.documentElement.style.setProperty('--gp-side', (w + 24) + 'px');
      } else {
        el.className = 'gp expanded' + au; document.body.classList.add('has-gp-exp');
        el.style.left = (appR.left + 10) + 'px'; el.style.width = (appR.width - 20) + 'px'; el.style.bottom = '';
        slot.style.height = el.offsetHeight + 12 + 'px';
        el.style.top = (slot.getBoundingClientRect().top + 6) + 'px';
      }
    } else {
      el.className = 'gp float' + au; document.body.classList.add('has-gp-mini');
      if (slot) slot.style.height = '0';
      el.style.width = ''; el.style.bottom = '';
      if (GP.tuck) el.classList.add('tucked');
      const tt = $('#gptabt'); if (tt) tt.textContent = DB.songs[GP.songId] ? DB.songs[GP.songId].title : '';
      const w = el.offsetWidth || 212, h = el.offsetHeight || 170; const B = gpBounds(w, h);
      if (SET.gpPos) { el.style.left = Math.round(B.l + Math.max(0, Math.min(1, SET.gpPos.x)) * Math.max(0, B.r - B.l)) + 'px'; el.style.top = Math.round(B.t + Math.max(0, Math.min(1, SET.gpPos.y)) * Math.max(0, B.b - B.t)) + 'px'; }
      else { const c = SET.gpCorner || 'br'; el.style.left = (c[1] === 'l' ? B.l : B.r) + 'px'; el.style.top = (c[0] === 't' ? B.t : B.b) + 'px'; }
    }
    paintPlay();
  }
  // drag the small window by its handle; let go and it snaps to the nearest corner
  (function () {
    let d = null;
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest) return; const g = e.target.closest('.gp.float .gp-grip, .gp.float .gp-tab, .gp.float .gp-row'); if (!g) return;
      if (e.target.closest('.gp-tuck') || (g.classList.contains('gp-row') && e.target.closest('button'))) return;
      const el = $('#gp'); const r = el.getBoundingClientRect(); d = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, el, moved: false, src: e.target };
      try { g.setPointerCapture(e.pointerId); } catch (x) {}
    });
    document.addEventListener('pointermove', e => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return; d.moved = true; e.preventDefault();
      d.el.style.left = (d.l + dx) + 'px'; d.el.style.top = (d.t + dy) + 'px'; });
    const end = () => { if (!d) return; const moved = d.moved; const r = d.el.getBoundingClientRect(); const B = gpBounds(r.width, r.height); d = null;
      if (!moved) return; GP.dragged = Date.now();
      SET.gpPos = { x: B.r > B.l ? (r.left - B.l) / (B.r - B.l) : 0, y: B.b > B.t ? (r.top - B.t) / (B.b - B.t) : 1 }; saveSet(); layoutGP(); };
    document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  })();
  document.addEventListener('visibilitychange', () => {
    // iOS can pause/reset the video when you leave the app; pick up where it was
    if (document.visibilityState === 'visible' && GP.songId && GP.src === 'yt' && P.ok() && GP.lastT > 2 && P.cur() < 1) P.seek(GP.lastT);
    setTimeout(paintPlay, 300);
  });
  // Apple Music / Spotify: small embed inside the song page
  function openEmbed() {
    const s = DB.songs[UI.songId]; const li = linkInfo(s.youtube); const slot = $('#playerslot'); if (!slot || !li.embed) return;
    slot.style.height = '';
    slot.innerHTML = `<div class="player"><iframe src="${esc(li.embed)}" style="width:100%;height:${li.kind === 'Spotify' ? 152 : 175}px;border:0;border-radius:12px" allow="autoplay *; encrypted-media *; clipboard-write" sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"></iframe>
      <span class="note muted">${li.kind === 'Spotify' ? 'Inside the app Spotify often plays only a 30-second preview — use "Open in Spotify app" for the full song.' : 'Full song for Apple Music subscribers (sign in inside the player); others hear a preview.'} Speed and loop work with YouTube links.</span>
      <button class="btn small" data-act="closeembed">Close player</button></div>`;
  }

  // ---------- edit / add ----------
  function editHTML() {
    const e = UI.edit; const s = e.song;
    const noList = e.li < 0;
    const L = noList ? { name: 'Database', sections: [{ name: '', ids: [] }] } : DB.lists[e.li]; const S = L.sections[e.si] || L.sections[0];
    const m = (s.key || '').match(/^([A-G][#b]?)(m?)$/); const root = m ? (ALIAS[m[1]] || m[1]) : null; const minor = m ? !!m[2] : e.minor !== false;
    const li = linkInfo(s.youtube);
    const posIds = S.ids.filter(id => id !== s.id);
    const notes = { 'YouTube': ['Plays inside the app, with speed and loop.', 'var(--ok)'], 'YouTube Music': ['Plays inside the app (same player as YouTube), with speed and loop.', 'var(--ok)'], 'Apple Music': ['Plays inside the app for Apple Music subscribers; others hear a 30-second preview.', '#8A5A00'], 'Spotify': ['Opens in Spotify. Inside the app it is often only a 30-second preview.', '#8A5A00'], 'YouTube search': ['This is a search link — opens YouTube to pick the right recording.', '#8A5A00'], 'Link': ['Opens in the browser.', 'var(--muted)'], '': ['Paste a YouTube, YouTube Music, Apple Music or Spotify link.', 'var(--muted)'] };
    const nt = notes[li.kind] || notes[''];
    return `<div class="page">
      <div class="hrow" style="justify-content:space-between;padding:10px 16px;border-bottom:var(--bw) solid var(--ink)">
        <button class="back" data-act="back">Cancel</button>
        <b style="font-size:16px">${e.isNew ? 'New song' : 'Edit song'}</b>
        <button class="btn primary" style="min-height:40px" data-act="save">Save</button>
      </div>
      <div class="scroll"><div class="form">
        ${e.isNew ? `<div class="pastebox">
          <button class="btn primary" style="min-height:50px;font-size:16px" data-act="pastelink">Paste a YouTube / YouTube Music link</button>
          <span class="muted" style="font-size:12px;line-height:1.35" id="pastenote">${e.metaNote ? esc(e.metaNote) : 'In YouTube tap Share → Copy link, then tap here. The title and link fill in by themselves.'}</span>
        </div>` : ''}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="field"><span class="lbl">TITLE</span><input class="inp" dir="rtl" data-f="title" value="${esc(s.title)}" placeholder="Song title"></label>
          <label class="field"><span class="lbl">TUNE / COMPOSER</span><input class="inp" dir="rtl" data-f="tune" value="${esc(s.tune)}" placeholder="Optional"></label>
        </div>
        <label class="field"><span class="lbl">PART B STARTS WITH (OPTIONAL)</span><input class="inp" dir="rtl" data-f="partB" value="${esc(s.partB || '')}" placeholder="First words of the high part"></label>
        <div class="field">
          <div style="display:flex;align-items:center;justify-content:space-between"><span class="lbl">KEY · <span style="color:var(--accent)">${esc(s.key || 'none')}</span>${s.keyAsWritten && s.keyAsWritten !== s.key ? ` <span class="muted" style="font-weight:400;letter-spacing:0">(written as “${esc(s.keyAsWritten)}”)</span>` : ''}</span>
            <div class="seg" style="width:150px"><button class="${!minor ? 'on' : ''}" data-act="kmode" data-v="maj">Major</button><button class="${minor ? 'on' : ''}" data-act="kmode" data-v="min">Minor</button></div></div>
          <div class="grid6">${ROOTS.map(r => `<button class="kbtn" style="min-height:36px;font-size:14px${r === root ? ';background:var(--accent);border-color:var(--accent);color:#fff' : ''}" data-act="kroot" data-v="${r}">${r}${minor ? 'm' : ''}</button>`).join('')}</div>
          <div style="display:flex;gap:8px;align-items:center"><button class="link" data-act="knone">No key</button><span class="muted" style="font-size:12px">Two keys? Type them: </span><input class="inp" style="height:34px;width:110px;font-size:14px" data-f="key" value="${esc(s.key)}" placeholder="Gm / Em"></div>
        </div>
        <div style="display:flex;gap:8px;align-items:flex-end">
          <div class="field" style="flex:1"><span class="lbl">METER</span><div class="seg">${['', '4/4', '3/4', '6/8'].map(v => `<button class="${(s.meter || '') === v ? 'on' : ''}" data-act="meter" data-v="${v}">${v || '—'}</button>`).join('')}</div></div>
          <button class="btn" style="min-height:38px;font-size:13px${s.known ? ';background:var(--ok-soft);color:var(--ok);border-color:var(--ok)' : ''}" data-act="known">${s.known ? '✓ I know it' : 'Mark as known'}</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="field"><span class="lbl">LIST</span><select class="inp" data-act="elist">${DB.lists.map((x, i) => `<option value="${i}" ${i === e.li ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}${e.isNew ? '' : `<option value="-1" ${noList ? 'selected' : ''}>— No list (database only)</option>`}</select></label>
          <label class="field"><span class="lbl">SECTION</span><select class="inp" dir="auto" data-act="esec">${L.sections.map((x, i) => `<option value="${i}" ${i === e.si ? 'selected' : ''}>${esc(x.name || 'Songs')}</option>`).join('')}</select></label>
        </div>
        ${noList ? '<span class="muted" style="font-size:12px">Kept in the song database — find it with search or the Database screen.</span>' : ''}
        <div class="field"${noList ? ' style="display:none"' : ''}><span class="lbl">WHERE IN ${esc(S.name || L.name)} — <span style="color:var(--accent)">TAP THE SONG IT COMES AFTER</span></span>
          <div class="posbox" id="posbox">
            <button class="posrow${e.after === -1 ? ' new' : ''}" data-act="pos" data-v="-1"><span class="n"></span><span class="t">${e.after === -1 ? '＋ ' + esc(s.title || 'This song') + ' — at the top' : '↑ Put it at the top'}</span></button>
            ${posIds.map((id, i) => `<button class="posrow" data-act="pos" data-v="${i}"><span class="n">${i + 1}</span><span class="t">${esc(DB.songs[id].title)}</span></button>${e.after === i ? `<div class="posrow new"><span class="n">${i + 2}</span><span class="t">＋ ${esc(s.title || 'This song')} — goes here</span></div>` : ''}`).join('')}
          </div></div>
        <div class="field"><span class="lbl">TRACK LINK</span>
          <div style="display:flex;gap:6px"><input class="inp" style="font-size:13px" data-f="youtube" value="${esc(s.youtube)}" placeholder="Paste a link"><button class="btn small" data-act="pasteinto">Paste</button><a class="btn dark small" style="white-space:nowrap" href="${esc(ytSearchUrl(s))}" target="_blank" rel="noopener">Find</a></div>
          <span class="note" style="color:${nt[1]}" id="linknote">${li.kind ? '✓ ' + esc(li.kind) + ' — ' : ''}${nt[0]}</span></div>
        <div class="field"><span class="lbl">MY OWN TRACK</span>
          ${(e.trackFile || (s.track && !e.trackRemove)) ? `<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1.5px solid var(--ok);border-radius:6px;background:var(--ok-soft)"><span style="flex:1;min-width:0;font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">♪ ${esc(e.trackFile ? e.trackFile.name : s.track)}</span><button class="link" data-act="pickTrack">Replace</button><button class="link" style="color:var(--danger)" data-act="rmTrack">Remove</button></div>` :
          `<button class="btn" data-act="pickTrack">＋ Add my own track (audio file)</button>`}
          <input type="file" id="trackfile" accept="audio/*,.mp3,.m4a,.wav,.aac,.aif,.aiff" class="hidden">
          <span class="muted" style="font-size:12px">An MP3, M4A or WAV from your phone (Files, voice memo export, a band rehearsal…). Plays here with speed and loop. Kept on this phone only.</span></div>
        <div class="field"><span class="lbl">LYRICS</span>
          <button class="lyrcard" data-act="lyredit">${s.lyrics ? `<span class="lyrprev" dir="rtl">${esc(previewLines(s.lyrics, 4).join('\n'))}</span><span class="muted" style="font-size:12px">${s.lyrics.split('\n').filter(x => x.trim()).length} lines · tap to edit full screen</span>` : '<span style="font-weight:700">＋ Add lyrics</span><span class="muted" style="font-size:12px">Opens a full-screen editor with Verse / Chorus / 2x buttons</span>'}</button></div>
        ${e.isNew ? '' : `<button class="btn" style="color:var(--danger);border-color:var(--danger)" data-act="delsong">${e.delArm ? 'Tap again to delete this song' : 'Delete song'}</button>`}
      </div></div></div>`;
  }
  function startEdit(id) {
    const isNew = id == null;
    let li = UI.idx, si = 0, after;
    let song;
    if (isNew) {
      const f = UI.sec[UI.idx]; si = Math.max(0, DB.lists[li].sections.findIndex(S => S.name === f)); if (si < 0) si = 0;
      song = { id: null, title: '', tune: '', key: '', keyAsWritten: '', meter: '', known: false, youtube: '', youtubeIsSearch: false, aliases: '', lyrics: '', composers: '', singers: '' };
      after = DB.lists[li].sections[si].ids.length - 1;
    } else {
      const loc = curPlace(id); song = Object.assign({}, DB.songs[id]);
      if (loc) { li = loc.li; si = loc.si; after = loc.i - 1; } else { li = -1; si = 0; after = -1; }
      var orig = loc ? { li: loc.li, si: loc.si } : null;
    }
    go('edit', { edit: { isNew, song, li, si, after, orig: orig || null, delArm: false } });
  }
  function applyLink(text) {
    const url = firstUrl(text) || (text || '').trim(); if (!url) { toast('Nothing to paste — copy a link first'); return; }
    readForm(); const e = UI.edit; e.song.youtube = url;
    const li = linkInfo(url);
    if (!li.vid) { e.metaNote = li.kind ? '✓ ' + li.kind + ' link added' : 'Link added'; render(); return; }
    e.metaNote = 'Getting the song name…'; render();
    fetchMeta(url).then(j => {
      if (UI.edit !== e) return;
      const c = cleanTitle(j.title, j.author_name);
      if (!e.song.title) e.song.title = c.title;
      e.metaNote = '✓ ' + li.kind + ': “' + j.title + '”' + (c.artist ? ' — ' + c.artist : '') + '. Check the title, add the key, then Save.';
      render();
    }).catch(() => { if (UI.edit !== e) return; e.metaNote = '✓ Link added. Couldn’t read the name from YouTube — type the title.'; render(); const t = $('[data-f="title"]'); if (t) t.focus(); });
  }
  function readClipboard() {
    if (navigator.clipboard && navigator.clipboard.readText) return navigator.clipboard.readText();
    return Promise.reject();
  }
  function readForm() {
    const e = UI.edit; $$('[data-f]').forEach(inp => { e.song[inp.dataset.f] = inp.value; });
  }
  function saveEdit() {
    readForm(); const e = UI.edit; const s = e.song;
    s.title = s.title.trim(); if (!s.title) { toast('Give the song a title'); return; }
    s.key = s.key.trim(); const li = linkInfo(s.youtube); s.youtubeIsSearch = li.kind === 'YouTube search';
    if (e.isNew) { s.id = DB.nextId++; }
    else if (e.orig) { const ids0 = DB.lists[e.orig.li].sections[e.orig.si].ids; const i0 = ids0.indexOf(s.id); if (i0 >= 0) ids0.splice(i0, 1); }
    if (e.trackFile) { s.track = e.trackFile.name; const f = e.trackFile; trackPut(s.id, f).then(() => toast('Track saved')).catch(() => { toast('Could not save the track — phone storage may be full'); delete DB.songs[s.id].track; saveDB(); }); }
    else if (e.trackRemove && s.track) { delete s.track; trackDel(s.id); }
    DB.songs[s.id] = s;
    if (e.li >= 0) { const ids = DB.lists[e.li].sections[e.si].ids; const j = ids.indexOf(s.id); if (j >= 0) ids.splice(j, 1); ids.splice(Math.min(e.after + 1, ids.length), 0, s.id); }
    saveDB();
    stack.pop();
    if (e.isNew) { UI.view = 'board'; UI.idx = e.li; render(); toast('Added to ' + DB.lists[e.li].name); setTimeout(() => scrollToSong(s.id), 50); }
    else { UI.view = 'song'; UI.songId = s.id; if (e.li >= 0) UI.ctx = { type: 'section', li: e.li, si: e.si }; render(); toast('Saved'); }
  }
  function scrollToSong(id) { const el = $(`.col[data-li="${UI.idx}"] .row[data-id="${id}"]`); const b = $('#board'); if (b) b.scrollLeft = UI.idx * colW(b); if (el) { el.scrollIntoView({ block: 'center' }); el.style.background = 'var(--accent-soft)'; setTimeout(() => el.style.background = '', 1500); } }

  // ---------- full-screen lyrics editor ----------
  function lyrEditorHTML() {
    const L = UI.lyr; const s = DB.songs[L.id] || (UI.edit && UI.edit.song) || {};
    const tags = [['VERSE', 'Verse'], ['CHORUS', 'Chorus'], ['BRIDGE', 'Bridge'], ['2ND PART', '2nd part'], ['3RD PART', '3rd part'], ['INTRO', 'Intro'], ['OUTRO', 'Outro']];
    return `<div class="page lyred">
      <div class="hrow" style="justify-content:space-between;padding:10px 14px;border-bottom:var(--bw) solid var(--ink)">
        <button class="back" data-act="lyrcancel">Cancel</button>
        <span style="display:flex;flex-direction:column;align-items:center;line-height:1.15;min-width:0"><b style="font-size:16px">Lyrics</b><small class="muted" dir="auto" style="max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.title || '')}</small></span>
        <button class="btn primary" style="min-height:40px" data-act="lyrdone">Done</button>
      </div>
      <div style="padding:8px 14px;display:flex;flex-direction:column;gap:8px;border-bottom:1px solid var(--line2)">
        <div class="seg"><button class="${L.mode === 'write' ? 'on' : ''}" data-act="lyrmode" data-v="write">Write</button><button class="${L.mode === 'preview' ? 'on' : ''}" data-act="lyrmode" data-v="preview">Preview</button></div>
        ${L.mode === 'write' ? `<div class="lyrtools">${tags.map(t => `<button class="chip" data-act="lyrins" data-v="${t[0]}">+ ${t[1]}</button>`).join('')}<button class="chip" data-act="lyrrep">× 2</button><button class="chip" data-act="lyrgap">↵ Space</button><button class="chip" data-act="lyrpaste">Paste</button><button class="chip" data-act="lyrclean">Tidy up</button></div>` : ''}
      </div>
      ${L.mode === 'write' ? `<textarea id="lyrta" class="lyrta" dir="rtl" placeholder="Type or paste the lyrics here.&#10;&#10;Tap + Verse / + Chorus to add a heading where the cursor is, and × 2 for a repeat.">${esc(L.text)}</textarea>` :
      `<div class="scroll">${lyricsHTML(L.text) || '<div class="nolyrics">Nothing yet — switch to Write.</div>'}</div>`}
    </div>`;
  }
  function openLyr(id, from) {
    const text = from === 'edit' ? (readForm(), UI.edit.song.lyrics || '') : (DB.songs[id].lyrics || '');
    go('lyr', { lyr: { id, from, text, orig: text, mode: 'write' } });
  }
  function lyrInsert(block) {
    const ta = $('#lyrta'); if (!ta) return;
    const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
    const before = v.slice(0, a), after = v.slice(b);
    const pre = before && !before.endsWith('\n') ? '\n' : '';
    const post = after && !after.startsWith('\n') ? '\n' : (after ? '' : '\n');
    const ins = pre + block + post;
    ta.value = before + ins + after; const c = (before + ins).length; ta.focus(); ta.setSelectionRange(c, c); UI.lyr.text = ta.value;
  }
  function tidyLyrics(t) {
    return parseLyrics(t).map(p => [p.label, ...p.lines.map(l => l), p.rep].filter((x, i, arr) => x !== '' || (i > 0 && i < arr.length - 1)).join('\n')).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- search ----------
  function searchHTML() {
    return `<div class="page">
      <div style="padding:12px 14px 10px;display:flex;flex-direction:column;gap:8px;border-bottom:var(--bw) solid var(--ink)">
        <div class="hrow"><label class="sbar">${I.search}<input id="sq" dir="auto" value="${esc(UI.search.q)}" placeholder="Title, tune, or a line of lyrics" autocomplete="off"></label><button class="back" data-act="back" style="color:var(--accent)">Cancel</button></div>
        <div class="seg"><button class="${UI.search.scope === 'all' ? 'on' : ''}" data-act="scope" data-v="all">All ${DB.lists.length} lists</button><button class="${UI.search.scope === 'this' ? 'on' : ''}" data-act="scope" data-v="this">Only ${esc(DB.lists[UI.idx].name)}</button></div>
      </div>
      <div class="scroll" id="sres" style="padding:0 14px 40px">${searchResults()}</div></div>`;
  }
  function norm(t) { return (t || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[׳'"״]/g, ''); }
  function searchResults() {
    const q = norm(UI.search.q.trim()); if (!q) { const nm = Object.values(DB.songs).filter(s => s.memo).length; return '<div class="empty">Type to search every list at once.' + (nm ? `<br><br><button class="link" data-act="dbmemo">🎙 See the ${nm} song${nm === 1 ? '' : 's'} you recorded</button>` : '') + '</div>'; }
    const titles = [], lyr = [];
    DB.lists.forEach((L, li) => {
      if (UI.search.scope === 'this' && li !== UI.idx) return;
      L.sections.forEach(S => S.ids.forEach(id => {
        const s = DB.songs[id];
        if (norm(s.title + ' ' + s.tune + ' ' + s.aliases + ' ' + (s.partB || '') + ' ' + s.composers + ' ' + s.singers).includes(q)) titles.push({ s, L, S });
        else if (s.lyrics && norm(s.lyrics).includes(q)) {
          const line = s.lyrics.split('\n').find(l => norm(l).includes(q)) || '';
          lyr.push({ s, L, S, line: line.trim() });
        }
      }));
    });
    if (UI.search.scope === 'all') {
      const onList = new Set(); DB.lists.forEach(L => L.sections.forEach(S => S.ids.forEach(id => onList.add(id))));
      const DBL = { name: 'Database' };
      Object.values(DB.songs).forEach(s => {
        if (onList.has(s.id)) return; const S = { name: s.lang || 'not on a list' };
        if (norm(s.title + ' ' + s.tune + ' ' + s.aliases + ' ' + (s.partB || '')).includes(q)) titles.push({ s, L: DBL, S });
        else if (s.lyrics && norm(s.lyrics).includes(q)) { const line = s.lyrics.split('\n').find(l => norm(l).includes(q)) || ''; lyr.push({ s, L: DBL, S, line: line.trim() }); }
      });
    }
    const t = ev();
    const row = (r, sub) => `<div class="srow"><button class="row star" style="height:46px;border:none" data-act="star" data-id="${r.s.id}" aria-label="Add to tonight">${I.star(t.ids.includes(r.s.id))}</button>
      <button class="open" data-act="opensearch" data-id="${r.s.id}"><span class="key${r.s.key ? '' : ' none'}">${esc(r.s.key || '—')}</span><span class="two"><b>${esc(r.s.title)}${r.s.tune ? ` <span class="muted" style="font-weight:400;font-size:13px">· ${esc(r.s.tune)}</span>` : ''}</b><small>${sub}</small></span></button></div>`;
    const hl = (line) => { const n = norm(line); const i = n.indexOf(q); if (i < 0) return esc(line); return esc(line.slice(0, i)) + '<mark>' + esc(line.slice(i, i + q.length)) + '</mark>' + esc(line.slice(i + q.length)); };
    return `<div class="shead"><span class="muted">${titles.length} songs</span><b>IN THE TITLE</b></div>${titles.slice(0, 200).map(r => row(r, `<span dir="ltr">${esc(r.L.name)}</span> · ${esc(r.S.name)}`)).join('') || '<div class="empty">None</div>'}
      <div class="shead" style="margin-top:8px"><span class="muted">${lyr.length} songs</span><b>IN THE LYRICS</b></div>${lyr.slice(0, 100).map(r => row(r, '“' + hl(r.line) + '” · <span dir="ltr">' + esc(r.L.name) + '</span>')).join('') || '<div class="empty">None</div>'}`;
  }

  // ---------- song database (everything, including songs on no list and lyrics-only notes) ----------
  function dbHTML() {
    const onList = new Set(); DB.lists.forEach(L => L.sections.forEach(S => S.ids.forEach(id => onList.add(id))));
    const all = Object.values(DB.songs);
    const langs = []; all.forEach(s => { if (s.lang && !langs.includes(s.lang)) langs.push(s.lang); });
    const nMemo = all.filter(s => s.memo).length;
    const tabs = [['off', 'Not on a list', all.filter(s => !onList.has(s.id)).length], ['all', 'All songs', all.length]].concat(nMemo ? [['__memo', '🎙 Recorded', nMemo]] : []).concat(langs.map(l => [l, l, all.filter(s => s.lang === l).length]));
    const tab = UI.dbv.tab;
    return `<div class="page">
      <div style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;border-bottom:var(--bw) solid var(--ink)">
        <div class="hrow"><button class="back" data-act="back">${I.back}Board</button><b style="flex:1;text-align:center;margin-right:56px">Song database</b></div>
        <label class="sbar">${I.search}<input id="dbq" dir="auto" value="${esc(UI.dbv.q)}" placeholder="Filter by title or tune" autocomplete="off"></label>
        <div class="tabs">${tabs.map(t => `<button class="${tab === t[0] ? 'on' : ''}" data-act="dbtab" data-v="${esc(t[0])}" dir="auto">${esc(t[1])} <small>${t[2]}</small></button>`).join('')}</div>
      </div>
      <div class="scroll" id="dbres" style="padding:0 14px 40px">${dbResults(onList)}</div></div>`;
  }
  function dbResults(onList) {
    if (!onList) { onList = new Set(); DB.lists.forEach(L => L.sections.forEach(S => S.ids.forEach(id => onList.add(id)))); }
    const tab = UI.dbv.tab; const q = norm(UI.dbv.q.trim());
    let ss = Object.values(DB.songs).filter(s => tab === 'all' ? true : tab === 'off' ? !onList.has(s.id) : tab === '__memo' ? s.memo : s.lang === tab);
    if (q) ss = ss.filter(s => norm(s.title + ' ' + s.tune + ' ' + s.aliases).includes(q));
    ss.sort((a, b) => a.title.localeCompare(b.title, 'he'));
    const n = ss.length; ss = ss.slice(0, 300);
    return `<div class="shead"><span class="muted">${n} songs${n > 300 ? ' · showing 300, type to narrow' : ''}</span><b>${tab === 'off' ? 'NOT ON A LIST' : tab === '__memo' ? 'RECORDED' : esc(tab === 'all' ? 'ALL' : tab)}</b></div>` +
      (ss.map(s => `<div class="srow"><button class="open" data-act="dbopen" data-id="${s.id}"><span class="key${s.key ? '' : ' none'}">${keyHTML(s.key)}</span><span class="two"><b>${esc(s.title)}${s.tune ? ` <span class="muted" style="font-weight:400;font-size:13px">· ${esc(s.tune)}</span>` : ''}</b><small>${onList.has(s.id) ? '' : 'not on a list'}${s.lyrics ? (onList.has(s.id) ? '' : ' · ') + 'lyrics' + (s.lang ? ' · ' + esc(s.lang) : '') : ''}</small></span></button></div>`).join('') || '<div class="empty">Nothing here</div>');
  }

  // ---------- tonight ----------
  function tonightHTML() {
    const t = ev(); const withRec = t.ids.filter(id => songSource(DB.songs[id])).length;
    return `<div class="page">
      <div style="padding:12px 16px;display:flex;flex-direction:column;gap:8px;border-bottom:var(--bw) solid var(--ink)">
        <button class="back" data-act="back">${I.back}Board</button>
        <button data-act="evmenu" style="display:flex;align-items:flex-end;justify-content:space-between;border:none;background:none;padding:0;text-align:left">
          <span style="display:flex;flex-direction:column;line-height:1.15"><span class="lbl" style="color:var(--accent)">EVENT${t.date ? ' · ' + esc(fmtDate(t.date)).toUpperCase() : ''}</span>
            <span style="font-size:26px;font-weight:800;display:flex;align-items:center;gap:6px">${esc(t.title)}${I.down}</span>
            <span class="muted" style="font-size:13px">${t.ids.length} songs · ${withRec} with recordings</span></span>
          <span class="muted" style="font-size:12px;font-weight:700">Switch ▾</span></button>
        ${t.calendar ? `<a href="${esc(t.calendar)}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:5px;font-size:13px;font-weight:700;color:#1F5FBF">${I.cal}Open in Google Calendar</a>` : `<button class="link" style="align-self:flex-start;color:#1F5FBF;text-decoration:none;display:flex;gap:5px;align-items:center" data-act="evdetails">${I.cal}Add date / calendar link</button>`}
        <div style="display:flex;gap:8px">
          <button class="btn primary" style="flex:1.3" data-act="startgig" ${t.ids.length ? '' : 'disabled'}>Start gig</button>
          <button class="btn" style="flex:1.3" data-act="playall" ${withRec ? '' : 'disabled'}>${I.play('var(--ink)')}Play all</button>
          <button class="btn${UI.reorder ? ' dark' : ''}" style="flex:1" data-act="reorder">${UI.reorder ? 'Done' : 'Reorder'}</button>
        </div>
        <div style="display:flex;gap:16px;align-items:center">
          <button class="link" data-act="copylist">Copy list as text</button>
          <button class="link" data-act="share">Share</button>
          <button class="link" style="color:var(--danger);margin-left:auto" data-act="clear">${UI.clearArm ? 'Tap again to clear all ' + t.ids.length : 'Clear'}</button>
        </div>
      </div>
      <div class="scroll" style="padding:0 16px 40px">${t.ids.length ? t.ids.map((id, i) => { const s = DB.songs[id]; const loc = locate(id); const L = loc ? DB.lists[loc.li] : null;
        return `<div class="trow"><span class="num">${i + 1}</span>
          ${UI.reorder ? `<button class="mv" data-act="mv" data-i="${i}" data-d="-1" aria-label="Move up" ${i ? '' : 'disabled style="opacity:.3"'}>↑</button><button class="mv" data-act="mv" data-i="${i}" data-d="1" aria-label="Move down" ${i < t.ids.length - 1 ? '' : 'disabled style="opacity:.3"'}>↓</button>` : ''}
          <button class="open" style="flex:1;min-width:0;display:flex;align-items:center;gap:10px;border:none;background:none;padding:4px 0;text-align:right" data-act="opentonight" data-id="${id}">
            <span class="key${s.key ? '' : ' none'}">${keyHTML(s.key)}</span>
            <span class="two" style="flex:1;min-width:0;display:flex;flex-direction:column;direction:rtl;line-height:1.2"><b style="font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.title)}</b><small class="muted" style="font-size:12px"><span dir="ltr">${L ? esc(L.name) : ''}</span>${loc && L.sections[loc.si].name ? ' · ' + esc(L.sections[loc.si].name) : ''}</small></span></button>
          ${UI.reorder ? `<button class="mv" data-act="unstar" data-id="${id}" aria-label="Remove" style="color:var(--danger);border-color:var(--danger)">✕</button>` : ''}</div>`; }).join('') : '<div class="empty">Nothing yet. Tap ★ on any song to add it here — or long-press ★ to pick a different date.</div>'}</div></div>`;
  }
  function tonightText() { const t = ev(); return t.title + (t.date ? ' – ' + fmtDate(t.date) : '') + '\n' + t.ids.map((id, i) => { const s = DB.songs[id]; return (i + 1) + '. ' + s.title + (s.tune ? ' - ' + s.tune : '') + (s.key ? ' (' + s.key + ')' : ''); }).join('\n'); }

  // ---------- gig ----------
  let wakeLock = null;
  async function keepAwake(on) {
    try { if (on && 'wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch (e) {}
  }
  function gigHTML() {
    const ids = ev().ids; const i = Math.min(UI.gigI, ids.length - 1); const s = DB.songs[ids[i]]; const nx = DB.songs[ids[i + 1]];
    const parts = parseLyrics(s.lyrics);
    return `<div class="page gig">
      <div class="gigtop"><span style="font-size:12px;font-weight:800;letter-spacing:1.2px">GIG · ${i + 1} OF ${ids.length}</span>
        <span style="flex:1;display:flex;gap:6px;justify-content:center"><span class="pill">Screen stays on</span><span class="pill" style="color:#A8D5B2">✓ Saved on phone</span></span>
        <button class="back" style="color:#F6F1E7;font-size:13px;font-weight:800;min-height:36px" data-act="endgig">End</button></div>
      <div class="rtl" style="padding:12px 18px 6px;display:flex;align-items:center;gap:10px;border-bottom:var(--bw) solid var(--ink)">
        <span style="flex:1;font-size:30px;font-weight:800;line-height:1.1">${esc(s.title)}</span>
        <span class="key" style="height:32px;font-size:17px;padding:0 8px">${keyHTML(s.key)}</span></div>
      <div class="scroll">${parts.length ? lyricsHTML(s.lyrics) : `<div class="nolyrics">No lyrics for this song.${s.tune ? ' Tune: ' + esc(s.tune) : ''}</div>`}</div>
      <div class="footnav">
        <button class="ibtn" style="width:64px;height:64px" data-act="gigprev" aria-label="Previous song" ${i ? '' : 'disabled style="width:64px;height:64px;opacity:.3"'}>${I.back}</button>
        <button class="gignext" data-act="gignext" ${nx ? '' : 'disabled'}><span style="font-size:12px;font-weight:800;letter-spacing:1px;opacity:.8">NEXT ›</span><span dir="rtl" style="display:flex;align-items:center;gap:8px"><span style="font-size:18px;font-weight:800">${nx ? esc(nx.title) : 'End of list'}</span>${nx ? `<span style="font-size:13px;font-weight:800;padding:1px 6px;border:1.5px solid currentColor;border-radius:4px;direction:ltr">${esc(nx.key || '—')}</span>` : ''}</span></button>
      </div></div>`;
  }

  // ---------- settings / backup ----------
  function settingsHTML() {
    const n = Object.keys(DB.songs).length, ly = Object.values(DB.songs).filter(s => s.lyrics).length;
    return `<div class="page"><div class="hrow" style="padding:10px 16px;border-bottom:var(--bw) solid var(--ink)"><button class="back" data-act="back">${I.back}Board</button><b style="flex:1;text-align:center;margin-right:60px">Settings</b></div>
      <div class="scroll"><div class="form">
        <div class="card" style="${SET.lastBackup ? '' : 'border-color:var(--danger);background:#FBEAE8'}"><b style="font-size:17px;color:${SET.lastBackup ? 'var(--ok)' : 'var(--danger)'}">${SET.lastBackup ? '✓ Last backup ' + esc(new Date(SET.lastBackup).toLocaleString()) : 'Not backed up yet'}</b>
          <span style="font-size:13px">${n} songs · ${ly} with lyrics · ${DB.lists.length} lists · ${DB.events.length} event${DB.events.length === 1 ? '' : 's'}</span>
          <span class="muted" style="font-size:13px">Everything is saved on this phone. A backup file keeps it safe if the phone is lost — save it to iCloud Drive, Google Drive or Dropbox.</span></div>
        <button class="btn primary" style="min-height:50px;font-size:16px" data-act="backup">Back up now (download file)</button>
        <button class="btn" data-act="restore">Restore from a backup file</button>
        <button class="btn" data-act="csv">Download as a spreadsheet (.csv)</button>
        <div style="height:1px;background:var(--line2);margin:4px 0"></div>
        <div class="field"><span class="lbl">LIBRARY</span><div class="seg">${Object.keys(LIBS).map(k => `<button class="${SET.lib === k ? 'on' : ''}" data-act="lib" data-v="${k}">${esc(LIBS[k].name)}</button>`).join('')}</div></div>
        <button class="btn primary" data-act="importsongs">Import songs into ${esc(LIBS[SET.lib].name)}</button>
        <span class="muted" style="font-size:12px;line-height:1.4">Adds songs from an import file. Songs already in this library (same title and artist) are skipped, nothing is deleted.</span>
        <input type="file" id="importfile" accept=".json,application/json" class="hidden">
        <input type="file" id="restorefile" accept=".json,application/json" class="hidden">
        <div style="height:1px;background:var(--line2);margin:4px 0"></div>
        <div class="field"><span class="lbl">LOOK</span><div class="seg"><button class="${SET.look === 'A' ? 'on' : ''}" data-act="look" data-v="A">Look A · Linen</button><button class="${SET.look === 'B' ? 'on' : ''}" data-act="look" data-v="B">Look B · Quiet</button></div></div>
        <div class="field"><span class="lbl">SONG LIST SIZE · BIGGER = FEWER SONGS ON SCREEN</span><div class="seg">${[['S', 'Small'], ['M', 'Normal'], ['L', 'Large'], ['XL', 'X-Large']].map(v => `<button class="${(SET.listSize || 'M') === v[0] ? 'on' : ''}" data-act="listsize" data-v="${v[0]}">${v[1]}</button>`).join('')}</div></div>
        <div class="field"><span class="lbl">LYRICS SIZE · ${SET.lyricSize}px</span><div class="seg">${[18, 20, 22, 26, 30].map(v => `<button class="${SET.lyricSize === v ? 'on' : ''}" data-act="lsize" data-v="${v}">${v}</button>`).join('')}</div></div>
        ${Object.values(DB.songs).some(s => s.memo) ? `<button class="btn" data-act="memoexport">🎙 Export my recordings (${Object.values(DB.songs).filter(s => s.memo).length}) as a .zip</button>` : ''}
        <span class="muted" style="font-size:12px;line-height:1.4">Your own audio tracks and 🎙 recordings stay on this phone and are not inside the backup file — use “Export my recordings” to keep a copy. Automatic cloud backup and the same library on two phones (sync) come in a later version.</span>
        <button class="link" style="color:var(--danger);align-self:flex-start" data-act="reset">${UI.resetArm ? 'Tap again — this erases your changes and reloads the original list' : 'Reset to the original song list'}</button>
      </div></div></div>`;
  }
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  function csv() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['List', 'Section', '#', 'Title', 'Tune / Composer', 'Key', 'Meter', 'Known', 'Favorite', 'Link', 'Lyrics']];
    DB.lists.forEach(L => L.sections.forEach(S => S.ids.forEach((id, i) => { const s = DB.songs[id]; rows.push([L.name, S.name, i + 1, s.title, s.tune, s.key, s.meter, s.known ? 'yes' : '', DB.favs.includes(id) ? 'yes' : '', s.youtube, s.lyrics]); })));
    return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  }

  // import format v2: { songs: [{ ref, title, tune, key, otherKeys, meter, partB, lyrics, lang, aliases }],
  //   lists: [{ name, sections: [{ name, refs: [ref…] }] }], events: [{ title, date, archived, refs: [ref…] }] }
  // A song can sit in several sections; songs in no section live in the song database (search + Database screen).
  // v1 (older): { lists: [{ name, sections: [{ name, songs: [{ title, tune, key, … }] }] }] }
  function importSongs(d) {
    const sig = s => norm(s.title).replace(/\s+/g, ' ').trim() + '|' + norm(s.tune || '').replace(/\s+/g, ' ').trim();
    const have = {}; Object.values(DB.songs).forEach(s => { have[sig(s)] = s.id; });
    let added = 0, skipped = 0;
    const mk = x => {
      const k = sig(x); if (have[k] != null) { skipped++; return have[k]; }
      const id = DB.nextId++;
      DB.songs[id] = { id, title: x.title, tune: x.tune || '', composers: '', singers: '', key: x.key || '', keyAsWritten: x.keyAsWritten || x.key || '', otherKeys: x.otherKeys || '', meter: x.meter || '', known: !!x.known, youtube: x.youtube || '', youtubeIsSearch: false, aliases: x.aliases || '', partB: x.partB || '', lyrics: x.lyrics || '', lang: x.lang || '' };
      have[k] = id; added++; return id;
    };
    const byRef = {};
    (d.songs || []).forEach(x => { if (x && x.title) byRef[x.ref] = mk(x); });
    (d.lists || []).forEach(IL => {
      let L = DB.lists.find(x => x.name === IL.name);
      if (!L) { L = { name: IL.name, sections: [] }; DB.lists.push(L); }
      (IL.sections || []).forEach(IS => {
        let S = L.sections.find(x => x.name === (IS.name || ''));
        if (!S) { S = { name: IS.name || '', ids: [] }; L.sections.push(S); }
        const ids = (IS.refs || []).map(r => byRef[r]).concat((IS.songs || []).filter(x => x && x.title).map(mk));
        ids.forEach(id => { if (id != null && !S.ids.includes(id)) S.ids.push(id); });
      });
    });
    (d.events || []).forEach(E => {
      if (DB.events.some(e => e.title === E.title && (e.date || '') === (E.date || ''))) return;
      DB.events.push({ id: 'e' + (DB.nextId++), title: E.title, date: E.date || '', calendar: '', playlist: '', archived: !!E.archived, ids: (E.refs || []).map(r => byRef[r]).filter(id => id != null) });
    });
    // drop the empty starters once real content exists
    DB.lists = DB.lists.filter(x => !(x.name === 'My songs' && listTotal(x) === 0 && DB.lists.length > 1));
    return { added, skipped };
  }

  // one-time repair of Joel's library on phones that already loaded it: keys Joe wrote in shorthand (F/, /F, #C, Gma…)
  // or inside the title, and Joe's original list order
  const JOELFIX1 = {"58":["F/Bbm",null,null,null],"60":["F/Bbm",null,null,null],"61":["F/Bbm",null,null,null],"62":["F/Bbm",null,null,null],"63":["F/Bbm",null,null,null],"64":["F/Bbm",null,null,null],"65":["F/Bbm",null,null,null],"66":["F/Bbm",null,null,null],"67":["F/Bbm",null,null,null],"68":["F/Bbm",null,null,null],"69":["F/Bbm",null,null,null],"70":["G/Cm",null,null,null],"71":["D/Gm",null,null,null],"72":["F/Bbm",null,null,null],"73":["F/Bbm",null,null,null],"74":["F/Bbm",null,null,null],"75":["F/Bbm",null,null,null],"76":["E/Am",null,null,null],"77":["F/Bbm",null,null,null],"78":["F/Bbm",null,null,null],"79":["F/Bbm",null,null,null],"80":["D/Gm",null,null,null],"104":["F/Bbm",null,null,null],"128":["F/Bbm",null,null,null],"220":["F/Bbm",null,null,null],"258":["F/Bbm",null,null,null],"259":["F/Bbm",null,null,null],"260":["F/Bbm",null,null,null],"274":["G/Cm",null,null,null],"275":["G/Cm",null,null,null],"276":["G/Cm",null,null,null],"278":["A/Dm",null,null,null],"283":["C/Fm",null,null,null],"287":["C#",null,null,null],"304":["C#",null,null,null],"339":["C#",null,null,null],"356":["Ab",null,null,null],"370":["C/Fm",null,null,null],"372":["E/Am",null,null,null],"417":["A/Dm",null,null,null],"686":["F/G","זכור אהבת קדומים F G","זכור אהבת קדומים",null],"689":["G","יכירו בניך וידעו G","יכירו בניך וידעו",null],"690":["G","ניגון בעלזא  G","ניגון בעלזא",null],"691":["D","מה יתרון לאדם D","מה יתרון לאדם",null],"693":["D","שומרי D","שומרי",null],"694":["G","כי אני עמך G","כי אני עמך",null],"695":["G","ניגן חב״ד וועבער G","ניגן חב״ד וועבער",null],"697":["G","טייערע ברידער G","טייערע ברידער",null],"698":["F/G","ניגן מעידשער פרעגעש קרלין F G","ניגן מעידשער פרעגעש קרלין",null],"699":["G","ווערדיגער חבד G","ווערדיגער חבד",null],"700":["G","שבת שלום G","שבת שלום",null],"701":["G","מירון G","מירון",null],"702":["G","אמר ר׳ עקיבא מבד G","אמר ר׳ עקיבא מבד",null],"704":["G","האדרת והאמונה G","האדרת והאמונה",null],"705":["F#/G","האדרת דודי קאליש, יששכר F sharp or Gma","האדרת דודי קאליש, יששכר",null],"706":["F#/G","קומי רונו בלילה / שפכי כמים F sharp or G","קומי רונו בלילה / שפכי כמים",null],"709":["C","אנא אנא - י ווערדיגער C","אנא אנא - י ווערדיגער",null],"710":["F#/G","אנת הוא זן לכולא F sharp or G","אנת הוא זן לכולא",null],"711":["G","אחד יחיד G","אחד יחיד",null],"713":["G","אשרינו חב\"ד מעיזשאר G","אשרינו חב\"ד מעיזשאר",null],"715":["G","תרננה שפתי כי אזמרה לך G","תרננה שפתי כי אזמרה לך",null],"718":["G","מעין עולם הבא פריד G","מעין עולם הבא פריד",null],"719":["F/G","הנה קל ישועתי F G","הנה קל ישועתי",null],"720":["G","דע רבי האט געהייסן פריילאך זיין G","דע רבי האט געהייסן פריילאך זיין",null],"722":["D","וזכנו לראות בנים D","וזכנו לראות בנים",null],"723":["F/F#","ניגון ר משה ארי' F - F sharp","ניגון ר משה ארי'",null],"724":["C/D","כל העולם כולו גשר ברסלב C or D","כל העולם כולו גשר ברסלב",null],"725":["G","שמחה לארציך G","שמחה לארציך",null],"726":["G","שלום עליכם אביש בראדט G","שלום עליכם אביש בראדט",null],"727":["F/G","ניגוני חב\"ד  F and G Fried","ניגוני חב\"ד","פריד"],"730":["F/G","קריץ מחומר  F or G","קריץ מחומר",null],"731":["F/G","ואמרתם / בזכות התנא ש דאסקאל  F/G","ואמרתם / בזכות התנא ש דאסקאל",null],"757":["A/E",null,null,null],"766":["C",null,null,null],"821":["A/E",null,null,null],"866":["G/A/D/E",null,null,null],"872":["G",null,null,null],"883":["F",null,null,null],"891":["F",null,null,null],"892":["G",null,null,null],"894":["F#/G",null,null,null],"930":["F",null,null,null],"937":["G",null,null,null],"938":["G",null,null,null],"940":["E/F",null,null,null]};
  const JOEL_ORDER = ["1st Dance List", "2nd Dance List", "Chupah", "Meal", "Hachnosas Sefer Torah", "Kumzitz", "Rock", "Kumzitz 2"];
  function repairJoel() {
    if (SET.lib !== 'joel' || DB.fix1) return;
    Object.keys(JOELFIX1).forEach(id => { const s = DB.songs[id]; const f = JOELFIX1[id]; if (!s || s.key) return;
      if (f[1]) { if (s.title !== f[1]) return; s.keyAsWritten = s.title.slice(f[2].length).trim(); s.title = f[2]; if (f[3] && !s.tune) s.tune = f[3]; }
      s.key = f[0]; });
    if (JOEL_ORDER.every(n => DB.lists.some(L => L.name === n))) DB.lists.sort((a, b) => { const ia = JOEL_ORDER.indexOf(a.name), ib = JOEL_ORDER.indexOf(b.name); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
    DB.fix1 = true; saveDB();
  }

  function keyKind(k) { if (!k) return ''; if (freygish(k)) return 'fre'; const p = keyParts(k); return p.some(x => /m$/.test(x)) ? 'min' : (p.length ? 'maj' : ''); }
  function pickCands(o) {
    const src = DB.lists[o.src]; if (!src) return [];
    const seen = new Set(); const out = [];
    src.sections.forEach((S, i) => { if (o.ssec !== '' && String(i) !== String(o.ssec)) return; S.ids.forEach(id => { const s = DB.songs[id]; if (!s || seen.has(id)) return; seen.add(id);
      if (o.mode !== 'all' && keyKind(s.key) !== o.mode) return; if (o.known && !s.known) return; out.push(s); }); });
    return out;
  }
  function places(id) { const out = []; DB.lists.forEach((L, li) => L.sections.forEach((S, si) => { if (S.ids.includes(id)) out.push({ li, si }); })); return out; }
  function placeName(p) { const L = DB.lists[p.li]; const S = L.sections[p.si]; return L.name + (S.name ? ' › ' + S.name : ''); }

  // ---------- overlays ----------
  function overlayHTML() {
    const o = UI.overlay; if (!o) return '';
    if (o.type === 'sec') {
      const sli = o.li != null ? o.li : UI.idx; const L = DB.lists[sli]; const f = UI.sec[sli] || null;
      const favN = L.sections.reduce((a, S) => a + S.ids.filter(id => DB.favs.includes(id)).length, 0);
      const opts = [{ k: '', n: 'All songs', c: listTotal(L) }].concat(L.sections.map(S => ({ k: S.name, n: S.name || 'Songs', c: S.ids.length })));
      return `<div class="scrim top" data-act="close"><div class="menu" style="max-width:520px"><div class="mh">${esc(L.name).toUpperCase()}</div>${opts.map(x => `<button class="opt${(x.k || null) === f ? ' on' : ''}" data-act="pick-sec" data-v="${esc(x.k)}"><small>${x.c}</small><span dir="auto">${esc(x.n)}</span></button>`).join('')}</div></div>`;
    }
    if (o.type === 'lists') {
      return `<div class="scrim top" data-act="close"><div class="menu"><div class="mh">LIBRARY</div>
        <div style="padding:4px 12px 10px"><div class="seg">${Object.keys(LIBS).map(k => `<button class="${SET.lib === k ? 'on' : ''}" data-act="lib" data-v="${k}">${esc(LIBS[k].name)}</button>`).join('')}</div></div>
        <div class="mh">JUMP TO A LIST</div>${DB.lists.map((L, i) => `<button class="opt${i === UI.idx ? ' on' : ''}" data-act="golist" data-li="${i}"><span>${esc(L.name)}${L.custom ? ' <small style="color:var(--accent);font-weight:700">· my list</small>' : ''}</span><small>${listTotal(L)}</small></button>`).join('')}
        <button class="opt" data-act="newlist" style="color:var(--accent);font-weight:800">＋ New list</button>
        <button class="opt" data-act="arrange"><span>Arrange lists</span><small>move · rename · delete</small></button>
        <button class="opt" data-act="opendb" style="border-top:1.5px solid var(--line2)"><span>Song database${Object.values(DB.songs).some(s => s.lang) ? ' & lyrics' : ''}</span><small>${Object.keys(DB.songs).length}</small></button></div></div>`;
    }
    if (o.type === 'keys') {
      const counts = {}; Object.values(DB.songs).forEach(s => { keyParts(s.key).forEach(k => counts[k] = (counts[k] || 0) + 1); const f = freygish(s.key); if (f) counts[f.a + 'fre'] = (counts[f.a + 'fre'] || 0) + 1; });
      const sel = o.key !== undefined ? o.key : UI.keyFilter; const near = o.near !== undefined ? o.near : UI.near; const selFre = !!sel && /fre$/.test(sel);
      const nb = sel && !selFre ? neighbors(sel) : [];
      const kb = k => `<button class="kbtn${k === sel ? ' on' : (near && nb.includes(k) ? ' near' : '')}" data-act="kpick" data-v="${k}">${/fre$/.test(k) ? k.slice(0, -3) + '<small class="fre" style="display:inline;margin:0">fre</small>' : k}<small>${counts[k] || 0}</small></button>`;
      let total = 0; if (sel) Object.values(DB.songs).forEach(s => { if (selFre) { const f = freygish(s.key); if (f && f.a === sel.slice(0, -3)) total++; return; } const p = keyParts(s.key); if (p.includes(sel) || (near && p.some(x => nb.includes(x)))) total++; });
      const freKeys = ROOTS.filter(r => counts[r + 'fre']).map(r => r + 'fre');
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1"><span class="grab"></span>
        <div style="display:flex;align-items:center;justify-content:space-between"><b style="font-size:20px">Pick a key</b><button class="link" style="color:var(--accent);text-decoration:none;font-size:15px" data-act="kclear">Show all</button></div>
        <span class="lbl">MINOR</span><div class="grid4">${ROOTS.map(r => r + 'm').map(kb).join('')}</div>
        <span class="lbl">MAJOR</span><div class="grid4">${ROOTS.map(kb).join('')}</div>
        ${freKeys.length ? `<span class="lbl">FREYGISH</span><div class="grid4">${freKeys.map(kb).join('')}</div>` : ''}
        <button class="toggle" data-act="knear"><span><b>Include neighbouring keys</b><small>${sel && !selFre ? 'Also show ' + nb.join(' and ') : (selFre ? 'Not used for freygish' : 'Pick a key first')}</small></span><span class="switch${near ? ' on' : ''}"><i></i></span></button>
        <button class="btn dark" style="min-height:52px;font-size:16px" data-act="kapply">${sel ? 'Show ' + total + ' songs' : 'Show all songs'}</button></div></div>`;
    }
    if (o.type === 'peek') {
      const s = DB.songs[o.id]; const parts = parseLyrics(s.lyrics);
      const loc = locate(s.id); const ids = loc ? DB.lists[loc.li].sections[loc.si].ids : [];
      const pi = ids.indexOf(s.id); const prev = ids[pi - 1], next = ids[pi + 1];
      const on = ev().ids.includes(s.id);
      return `<div class="scrim" data-act="close" style="justify-content:center;align-items:center;padding:16px"><div class="menu peek" data-stop="1">
        <div class="rtl" style="display:flex;align-items:center;gap:8px;padding:12px 14px 8px;border-bottom:1px solid var(--line2)">
          <span style="flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2"><b style="font-size:20px">${esc(s.title)}</b>${s.tune ? `<small class="muted" style="font-size:13px">${esc(s.tune)}</small>` : ''}</span>
          <span class="key" style="height:26px;font-size:13px">${keyHTML(s.key)}</span></div>
        <div class="peekbody" id="peekbody">${parts.length ? lyricsHTML(s.lyrics, 19) : '<div class="nolyrics">No lyrics for this song yet.</div>'}</div>
        <div style="display:flex;gap:6px;padding:10px 12px;border-top:1px solid var(--line2)">
          <button class="ibtn" data-act="peekgo" data-id="${prev || ''}" aria-label="Previous song" ${prev ? '' : 'disabled style="opacity:.3"'}>${I.back}</button>
          <button class="ibtn" data-act="peekgo" data-id="${next || ''}" aria-label="Next song" ${next ? '' : 'disabled style="opacity:.3"'}><span style="display:inline-flex;transform:scaleX(-1)">${I.back}</span></button>
          <button class="ibtn" data-act="star" data-id="${s.id}" data-re="1" aria-label="Add to event">${I.star(on)}</button>
          <button class="btn" style="flex:1" data-act="close">Close</button>
          <button class="btn primary" style="flex:1.2" data-act="open" data-id="${s.id}">Full page</button></div>
      </div></div>`;
    }
    if (o.type === 'songkey') {
      const s = DB.songs[o.id]; const parts = keyParts(s.key); const k = parts[0] || null;
      const m = k ? k.match(/^([A-G][#b]?)(m?)$/) : null; const root = m ? m[1] : null;
      const isFry = !!freygish(s.key); const mode = o.mode || (isFry ? 'fre' : (m && !m[2] ? 'maj' : 'min')); const minor = mode === 'min';
      const curRoot = isFry ? freygish(s.key).a : root;
      const want = k ? [k].concat(o.near ? neighbors(k) : []) : [];
      const loc = locate(s.id); const L = loc ? DB.lists[loc.li] : null; const S = L ? L.sections[loc.si] : null;
      const match = id => id !== s.id && keyParts(DB.songs[id].key).some(p => want.includes(p));
      const inSec = k && S ? S.ids.filter(match) : [];
      const inList = k && L ? L.sections.filter(x => x !== S).reduce((a, x) => a.concat(x.ids.filter(match)), []) : [];
      let other = 0; if (k) DB.lists.forEach((LL, i) => { if (!loc || i !== loc.li) LL.sections.forEach(x => other += x.ids.filter(match).length); });
      const t = ev();
      const row = id => { const x = DB.songs[id]; return `<div class="srow" style="min-height:42px"><button class="star" style="width:32px;height:40px;border:none;background:none;padding:0;display:flex;align-items:center;justify-content:center" data-act="star" data-id="${id}" data-re="1" aria-label="Add to event">${I.star(t.ids.includes(id))}</button><button class="open" data-act="open" data-id="${id}"><span class="key">${keyHTML(x.key)}</span><span class="two"><b>${esc(x.title)}${x.tune ? ` <span class="muted" style="font-weight:400;font-size:13px">· ${esc(x.tune)}</span>` : ''}</b></span></button></div>`; };
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1" style="max-width:600px;width:100%;margin:0 auto"><span class="grab"></span>
        ${o.from === 'row' ? `<b dir="auto" style="font-size:16px;text-align:right">${esc(s.title)}${s.tune ? ` <span class="muted" style="font-weight:400;font-size:13px">· ${esc(s.tune)}</span>` : ''}</b>` : ''}
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><b style="font-size:19px">${k ? 'Key · <span style="color:var(--accent)">' + keyHTML(s.key) + '</span>' + (freygish(s.key) ? ' <small class="muted" style="font-weight:500">(' + esc(s.key) + ')</small>' : '') : 'Add a key'}</b>
          <div class="seg" style="width:210px"><button class="${mode === 'maj' ? 'on' : ''}" data-act="skmode" data-v="maj">Major</button><button class="${mode === 'min' ? 'on' : ''}" data-act="skmode" data-v="min">Minor</button><button class="${mode === 'fre' ? 'on' : ''}" data-act="skmode" data-v="fre">Freygish</button></div></div>
        <div class="grid6">${ROOTS.map(r => { const sel = mode === 'fre' ? (isFry && curRoot === r) : (!isFry && root === r && (!!(m && m[2])) === minor && parts.length === 1); return `<button class="kbtn" style="min-height:40px;font-size:14px${sel ? ';background:var(--accent);border-color:var(--accent);color:#fff' : ''}" data-act="skset" data-v="${r}">${r}${mode === 'min' ? 'm' : mode === 'fre' ? '<small class="fre">fre</small>' : ''}</button>`; }).join('')}</div>
        ${mode === 'fre' ? '<span class="muted" style="font-size:12px">Freygish = part A on the major, part B in the minor a 5th below (E fre → B part in Am). Transposes and filters as both.</span>' : ''}
        ${k ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small${o.two ? ' on' : ''}" style="${o.two ? 'background:var(--ink);color:var(--bg);border-color:var(--ink)' : ''}" data-act="sktwo">${o.two ? 'Now tap the 2nd key…' : '＋ Second key (e.g. ' + esc(k) + '/…)'}</button></div>` : ''}
        ${k ? `<div style="display:flex;justify-content:space-between;align-items:center"><button class="link" data-act="skclear" style="color:var(--danger)">Remove key</button><span class="muted" style="font-size:12px">Tap a note to change it — saved right away</span></div>` : '<span class="muted" style="font-size:12px">Tap a note — saved right away</span>'}
        ${o.from === 'row' ? `<button class="btn dark" style="min-height:46px" data-act="close">Done</button>` : ''}
        ${k && o.from !== 'row' ? `<div style="height:1px;background:var(--line2)"></div>
        <button class="toggle" style="min-height:44px" data-act="sknear"><span><b>Include neighbouring keys</b><small>${esc(neighbors(k).join(' and '))}</small></span><span class="switch${o.near ? ' on' : ''}"><i></i></span></button>
        <div style="max-height:38dvh;overflow-y:auto">
          <div class="shead"><span class="muted">${inSec.length}</span><b dir="auto">ALSO IN ${esc(k)}${o.near ? ' ±' : ''} · ${esc(S && S.name ? S.name : 'THIS SECTION')}</b></div>
          ${inSec.slice(0, 60).map(row).join('') || '<div class="empty">None in this section</div>'}
          ${inList.length ? `<div class="shead" style="margin-top:6px"><span class="muted">${inList.length}</span><b>REST OF ${esc(L.name).toUpperCase()}</b></div>${inList.slice(0, 60).map(row).join('')}` : ''}
        </div>
        <button class="btn dark" style="min-height:48px" data-act="skboard">Show all ${esc(k)}${o.near ? ' ±' : ''} songs on the Board${other ? ` (+${other} in other lists)` : ''}</button>` : ''}
      </div></div>`;
    }
    if (o.type === 'events') {
      const { up, past, none: none0 } = evSorted(); const none = none0.filter(e => !e.archived); const arch = none0.filter(e => e.archived);
      const item = e => `<button class="opt${e.id === DB.currentEvent ? ' on' : ''}" data-act="pickev" data-v="${e.id}" style="min-height:52px"><span style="display:flex;flex-direction:column;align-items:flex-start"><span>${esc(e.title)}</span><small>${e.date ? esc(fmtDate(e.date)) + (e.date === today() ? ' · today' : '') : 'no date'}</small></span><small>${e.ids.length} songs${e.id === DB.currentEvent ? ' · ★ adding here' : ''}</small></button>`;
      return `<div class="scrim top" data-act="close"><div class="menu">
        <button class="opt" data-act="newevsheet" style="color:var(--accent);font-weight:800">＋ New event</button>
        ${up.length ? `<div class="mh">UPCOMING</div>${up.map(item).join('')}` : ''}
        ${none.length ? `<div class="mh">NO DATE</div>${none.map(item).join('')}` : ''}
        ${past.length ? `<div class="mh">PAST</div>${past.map(item).join('')}` : ''}
        ${arch.length ? `<button class="opt" data-act="pastgigs" style="font-weight:800"><span>Old gig lists</span><small>${arch.length} ${o.showPast ? '▴' : '▾'}</small></button>${o.showPast ? arch.map(item).join('') : ''}` : ''}
        <button class="opt" data-act="evdetails" style="font-weight:500">Rename / change date of “${esc(ev().title)}”…</button></div></div>`;
    }
    if (o.type === 'newev') {
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1"><span class="grab"></span><b style="font-size:18px">New event</b>
        <label class="field"><span class="lbl">NAME</span><input class="inp" id="nevt" placeholder="e.g. Schwartz wedding"></label>
        <label class="field"><span class="lbl">DATE</span><input class="inp" id="nevd" type="date" value="${today()}"></label>
        <label class="field"><span class="lbl">START WITH SONGS FROM (OPTIONAL)</span><select class="inp" id="nevc"><option value="">Empty — I'll add songs</option>${DB.events.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(e => `<option value="${e.id}">${esc(evLabel(e))} (${e.ids.length})</option>`).join('')}</select></label>
        <button class="btn primary" style="min-height:50px" data-act="createev">Create — ★ will add here</button></div></div>`;
    }
    if (o.type === 'addto') {
      const sid = o.id; const sg = DB.songs[sid]; const { up, past, none: none0 } = evSorted(); const none = none0.filter(e => !e.archived);
      const item = e => { const has = e.ids.includes(sid); return `<button class="opt${has ? ' on' : ''}" data-act="toggleto" data-v="${e.id}" style="min-height:50px"><span style="display:flex;flex-direction:column;align-items:flex-start"><span>${esc(e.title)}</span><small>${e.date ? esc(fmtDate(e.date)) : 'no date'} · ${e.ids.length} songs</small></span><span style="font-size:18px;color:var(--accent)">${has ? '★' : '☆'}</span></button>`; };
      return `<div class="scrim" data-act="close" style="justify-content:center;padding:16px"><div class="menu" data-stop="1" style="margin:0">
        <div class="mh" style="font-size:13px;letter-spacing:0;color:var(--ink);padding:12px" dir="auto">Add “${esc(sg.title)}” to…</div>
        ${up.concat(none).map(item).join('')}${past.length ? `<div class="mh">PAST</div>${past.slice(0, 5).map(item).join('')}` : ''}
        <button class="opt" data-act="newevsheet" style="color:var(--accent)">＋ New event</button>
        <button class="opt" data-act="close" style="justify-content:center">Done</button></div></div>`;
    }
    if (o.type === 'memo') return memoSheet(o);
    if (o.type === 'aa') return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1" style="gap:10px"><span class="grab"></span><b>Lyrics text size · <span id="aasz">${SET.lyricSize}</span>px</b>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" style="min-height:52px;font-size:16px;font-weight:800" data-act="size" data-d="-2">A−</button><button class="btn" style="min-height:52px;font-size:22px;font-weight:800" data-act="size" data-d="2">A+</button></div>
      <button class="btn dark" data-act="close">Done</button></div></div>`;
    if (o.type === 'songmore') {
      const sg = DB.songs[o.id]; const lk = linkInfo(sg.youtube); const pl = places(sg.id); const other = alsoInOther(sg);
      const it = (act, label, sub, extra) => `<button class="opt" data-act="${act}" data-id="${sg.id}"${extra || ''}><span>${label}</span>${sub ? `<small dir="auto">${sub}</small>` : ''}</button>`;
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1" style="gap:0;padding-bottom:16px"><span class="grab"></span>
        <b dir="auto" style="padding:0 4px 10px;font-size:16px;text-align:right">${esc(sg.title)}</b>
        <div class="morelist">${it('places', 'Lists this song is in', esc(pl.map(placeName).join(' · ') || 'not on a list yet'))}
        ${it('addto', 'Add to another event', 'not the one in the bottom bar')}
        ${it('memo', sg.memo ? 'Record again or delete recording' : 'Record the tune', 'sing the first few bars, up to 30 seconds')}
        ${sg.track && lk.vid ? it('listen', '▶ Play YouTube instead of my track', '', ' data-src="yt"') : ''}
        ${lk.url ? `<a class="opt" href="${esc(lk.url)}" target="_blank" rel="noopener"><span>Open in ${esc(lk.kind === 'YouTube search' ? 'YouTube' : lk.kind || 'browser')} ↗</span></a>` : `<a class="opt" href="${esc(ytSearchUrl(sg))}" target="_blank" rel="noopener"><span>Search YouTube ↗</span></a>`}
        ${it('lyredit', 'Edit lyrics', '')}
        ${it('editsong', 'Edit song', 'title, artist, link, key, list')}</div>
        ${other ? `<span class="muted" style="font-size:12px;padding:8px 4px 0">Also in ${esc(other)}</span>` : ''}
        <button class="btn" style="margin-top:10px" data-act="close">Close</button></div></div>`;
    }
    if (o.type === 'newlist') {
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1"><span class="grab"></span><b style="font-size:19px">${o.addTo != null ? 'New category in ' + esc(DB.lists[o.addTo].name) : 'New list'}</b>
        ${o.addTo != null ? '' : `<label class="field"><span class="lbl">LIST NAME</span><input class="inp" id="nlname" dir="auto" value="${esc(o.name || '')}" placeholder="Name of list"></label>`}
        <div class="field"><span class="lbl">${o.addTo != null ? 'CATEGORY NAME' : 'CATEGORIES — OPTIONAL, YOU CAN ADD MORE LATER'}</span>
          ${(o.secs || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:6px">${o.secs.map((x, i) => `<button class="chip" data-act="nlrm" data-i="${i}" dir="auto">${esc(x)} ✕</button>`).join('')}</div>` : ''}
          <div style="display:flex;gap:6px"><input class="inp" id="nlsec" dir="auto" placeholder="Name of category" style="flex:1">${o.addTo != null ? '' : '<button class="btn" data-act="nlsec" style="min-height:44px">Add</button>'}</div></div>
        <button class="btn dark" style="min-height:50px" data-act="nlcreate">${o.addTo != null ? 'Add category' : 'Create list'}</button></div></div>`;
    }
    if (o.type === 'pick') {
      const T = DB.lists[o.li], TS = T.sections[o.si]; const src = DB.lists[o.src];
      const srcOpts = DB.lists.map((L, i) => i === o.li ? '' : `<option value="${i}" ${i === o.src ? 'selected' : ''}>${esc(L.name)}</option>`).join('');
      const secOpts = `<option value="">All categories</option>` + src.sections.map((S, i) => S.name ? `<option value="${i}" ${String(i) === String(o.ssec) ? 'selected' : ''}>${esc(S.name)}</option>` : '').join('');
      const cand = pickCands(o);
      const added = new Set(TS.ids);
      return `<div class="scrim" data-act="close"><div class="sheet pick" data-stop="1"><span class="grab"></span>
        <b style="font-size:17px" dir="auto">Add to “${esc(TS.name || T.name)}”</b>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px"><select class="inp" data-act="pksrc">${srcOpts}</select><select class="inp" data-act="pksec" dir="auto">${secOpts}</select></div>
        <div class="seg">${[['all', 'All'], ['min', 'Minor'], ['maj', 'Major'], ['fre', 'Freygish']].map(m => `<button class="${o.mode === m[0] ? 'on' : ''}" data-act="pkmode" data-v="${m[0]}">${m[1]}</button>`).join('')}</div>
        <button class="toggle" style="min-height:40px" data-act="pkknown"><span><b style="color:var(--ok)">✓ Only songs I know</b></span><span class="switch${o.known ? ' on' : ''}"><i></i></span></button>
        <div class="pklist">${cand.slice(0, 400).map(s => { const has = added.has(s.id); return `<button class="pkrow${has ? ' has' : ''}${o.sel.includes(s.id) ? ' on' : ''}" data-act="pkcb" data-id="${s.id}"${has ? ' disabled' : ''}><span class="cb">${has ? '✓' : ''}</span><span class="key">${keyHTML(s.key)}</span><span class="t" dir="auto">${esc(s.title)}${s.tune ? ` <span class="muted" style="font-weight:400;font-size:12px">· ${esc(s.tune)}</span>` : ''}</span></button>`; }).join('') || '<div class="empty">No songs match</div>'}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn" data-act="pkall" style="min-height:48px">Add all ${cand.filter(s => !added.has(s.id)).length}</button><button class="btn dark" data-act="pkadd" id="pkaddbtn" style="min-height:48px">Add ${o.sel.length} selected</button></div>
      </div></div>`;
    }
    if (o.type === 'arrange') {
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1"><span class="grab"></span>
        <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:19px">Arrange lists</b><button class="link" data-act="close" style="text-decoration:none;font-weight:800">Done</button></div>
        <div style="max-height:60dvh;overflow-y:auto">${DB.lists.map((L, i) => o.edit === i ? `<div class="arow"><input class="inp" id="arname" dir="auto" value="${esc(L.name)}" style="flex:1"><button class="btn small" data-act="arsave" data-li="${i}">Save</button></div>` :
          `<div class="arow"><span class="nm" dir="auto">${esc(L.name)}${L.custom ? ' <small style="color:var(--accent);font-weight:700">my list</small>' : ''}<small class="muted"> · ${listTotal(L)}</small></span>
          <button class="ibtn sm" data-act="arup" data-li="${i}" aria-label="Move up"${i === 0 ? ' disabled' : ''}>↑</button><button class="ibtn sm" data-act="ardn" data-li="${i}" aria-label="Move down"${i === DB.lists.length - 1 ? ' disabled' : ''}>↓</button>
          ${L.custom ? `<button class="ibtn sm" data-act="aredit" data-li="${i}" aria-label="Rename">✎</button><button class="ibtn sm${o.delArm === i ? ' danger' : ''}" data-act="ardel" data-li="${i}" aria-label="Delete">${o.delArm === i ? 'Sure?' : '🗑'}</button>` : ''}</div>`).join('')}</div>
        ${o.delArm != null ? '<span class="muted" style="font-size:12px">Deleting a list only removes it from the Board — the songs stay in their other lists.</span>' : ''}
      </div></div>`;
    }
    if (o.type === 'places') {
      const sg = DB.songs[o.id];
      return `<div class="scrim" data-act="close" style="justify-content:center;padding:16px"><div class="menu" data-stop="1" style="margin:0;max-width:520px">
        <div class="mh" style="font-size:13px;letter-spacing:0;color:var(--ink);padding:12px" dir="auto">Lists for “${esc(sg.title)}” — tap to add or remove</div>
        ${DB.lists.map((L, li) => `<div class="mh">${esc(L.name).toUpperCase()}</div>` + L.sections.map((S, si) => { const has = S.ids.includes(o.id); return `<button class="opt${has ? ' on' : ''}" data-act="toggleplace" data-li="${li}" data-si="${si}" style="min-height:44px"><span dir="auto">${esc(S.name || 'Songs')}</span><span style="font-size:18px;color:var(--accent)">${has ? '✓' : '＋'}</span></button>`; }).join('')).join('')}
        <button class="opt" data-act="close" style="justify-content:center;font-weight:800">Done</button></div></div>`;
    }
    if (o.type === 'evdetails') {
      const t = ev();
      return `<div class="scrim" data-act="close"><div class="sheet" data-stop="1"><span class="grab"></span><b style="font-size:18px">Event details</b>
        <label class="field"><span class="lbl">NAME</span><input class="inp" id="evt" value="${esc(t.title)}"></label>
        <label class="field"><span class="lbl">DATE</span><input class="inp" id="evd" type="date" value="${esc(t.date)}"></label>
        <label class="field"><span class="lbl">GOOGLE CALENDAR LINK (OPTIONAL)</span><input class="inp" id="evc" value="${esc(t.calendar)}" placeholder="Paste the event link"></label>
        <div style="display:flex;gap:8px"><button class="btn" style="flex:1;color:var(--danger);border-color:var(--danger)" data-act="delev">${o.delArm ? 'Tap again to delete' : 'Delete event'}</button><button class="btn primary" style="flex:1" data-act="saveev">Save</button></div></div></div>`;
    }
    return '';
  }

  // ---------- voice recordings: play from the row, record from the song page ----------
  const MEMO = { au: null, id: null, url: null };
  function memoStop() {
    if (MEMO.au) { MEMO.au.pause(); }
    $$('.row.mplay').forEach(r => { r.classList.remove('mplay'); r.style.removeProperty('--mp'); });
    $$('.micb.on, .ib.memo.on').forEach(b => b.classList.remove('on'));
    MEMO.id = null;
  }
  function memoPlay(id) {
    if (MEMO.id === id) { memoStop(); return; }
    memoStop();
    if (GP.songId && P.ok() && P.playing()) P.pause();
    memoGet(id).then(t => {
      if (!t) { toast('Recording not found on this phone'); const sg = DB.songs[id]; if (sg) { sg.memo = false; saveDB(); render(); } return; }
      if (!MEMO.au) { MEMO.au = new Audio(); MEMO.au.setAttribute('playsinline', ''); }
      if (MEMO.url) URL.revokeObjectURL(MEMO.url);
      MEMO.url = URL.createObjectURL(t.blob); MEMO.id = id; const au = MEMO.au; au.src = MEMO.url;
      au.ontimeupdate = () => { const d = isFinite(au.duration) && au.duration ? au.duration : 30; $$(`.row[data-id="${id}"]`).forEach(r => { r.classList.add('mplay'); r.style.setProperty('--mp', Math.min(100, au.currentTime / d * 100) + '%'); }); };
      au.onended = memoStop;
      $$(`.micb[data-id="${id}"], .ib.memo`).forEach(b => b.classList.add('on'));
      au.play().catch(() => { toast('Tap again to play'); memoStop(); });
    });
  }
  const REC = { state: 'idle', mr: null, stream: null, chunks: [], blob: null, url: null, t0: 0, timer: null, ac: null, an: null, prev: null };
  function recCleanup() {
    clearInterval(REC.timer); REC.timer = null;
    if (REC.stream) REC.stream.getTracks().forEach(t => t.stop()); REC.stream = null;
    if (REC.ac) { try { REC.ac.close(); } catch (e) {} REC.ac = null; REC.an = null; }
    if (REC.prev) { REC.prev.pause(); }
  }
  function recStart() {
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Recording is not supported in this browser'); return; }
    recCleanup(); memoStop();
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } }).then(stream => {
      REC.stream = stream; REC.chunks = [];
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); REC.mr = mr;
      mr.ondataavailable = e => { if (e.data && e.data.size) REC.chunks.push(e.data); };
      mr.onstop = () => { REC.blob = new Blob(REC.chunks, { type: mr.mimeType || type || 'audio/mp4' }); REC.dur = (Date.now() - REC.t0) / 1000; recCleanup(); REC.state = 'done'; if (UI.overlay && UI.overlay.type === 'memo') render(); };
      try { const AC = window.AudioContext || window.webkitAudioContext; REC.ac = new AC(); const src = REC.ac.createMediaStreamSource(stream); REC.an = REC.ac.createAnalyser(); REC.an.fftSize = 64; src.connect(REC.an); } catch (e) {}
      mr.start(); REC.t0 = Date.now(); REC.state = 'rec'; render();
      const buf = new Uint8Array(32);
      REC.timer = setInterval(() => {
        const el = (Date.now() - REC.t0) / 1000; const tt = $('#rectime'); if (tt) tt.textContent = fmtTime(el);
        if (REC.an) { REC.an.getByteFrequencyData(buf); $$('#recwave i').forEach((b, i) => { b.style.height = Math.max(4, Math.min(34, buf[i + 1] / 6)) + 'px'; }); }
        if (el >= 30) recStop();
      }, 100);
    }).catch(() => { toast('Microphone blocked — allow it in the browser settings'); REC.state = 'idle'; render(); });
  }
  function recStop() { if (REC.mr && REC.mr.state === 'recording') REC.mr.stop(); clearInterval(REC.timer); REC.timer = null; }
  function memoSheet(o) {
    const sg = DB.songs[o.id]; const st = REC.state;
    const wave = `<div class="recwave" id="recwave">${Array.from({ length: 14 }, () => '<i></i>').join('')}</div>`;
    let body = '';
    if (st === 'rec') body = `${wave}<div class="rectime"><span id="rectime">0:00</span> <small>/ 0:30</small></div>
      <button class="recbtn on" data-act="recstop" aria-label="Stop recording"><i></i></button><span class="muted" style="font-size:13px">Recording… tap to stop</span>`;
    else if (st === 'done') body = `<div class="rectime">${fmtTime(REC.dur || 0)}</div>
      <div class="recrow"><button class="btn" data-act="recplay">▶ Play</button><button class="btn" data-act="recstart">Redo</button><button class="btn dark" data-act="reckeep">Keep</button></div>`;
    else body = `<button class="recbtn" data-act="recstart" aria-label="Start recording"><i></i></button>
      <span class="muted" style="font-size:13px">Tap and sing the first few bars — stops by itself at 0:30</span>
      ${sg.memo ? `<div class="recrow"><button class="btn" data-act="memoplay" data-id="${sg.id}">▶ Play saved recording</button><button class="btn" style="color:var(--danger)" data-act="memodel">${o.delArm ? 'Sure? Delete' : 'Delete'}</button></div><span class="muted" style="font-size:12px">Recording again replaces the saved one.</span>` : ''}`;
    return `<div class="scrim" data-act="memoclose"><div class="sheet memo" data-stop="1"><span class="grab"></span>
      <b dir="auto" style="font-size:17px;text-align:center">${esc(sg.title)}</b>${body}
      <button class="link" data-act="memoclose" style="align-self:center">Close</button></div></div>`;
  }

  // all recordings as one .zip (stored, no compression — audio is already compressed)
  function exportMemos() {
    const ss = Object.values(DB.songs).filter(s => s.memo); if (!ss.length) { toast('No recordings yet'); return; }
    toast('Preparing ' + ss.length + ' recordings…');
    Promise.all(ss.map(s => memoGet(s.id).then(t => t ? t.blob.arrayBuffer().then(buf => ({ s, buf, type: t.type || t.blob.type })) : null))).then(items => {
      items = items.filter(Boolean);
      const T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
      const crc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
      const enc = new TextEncoder(); const parts = [], central = []; let off = 0; const used = {};
      items.forEach(({ s, buf, type }) => {
        const ext = /webm/.test(type) ? 'webm' : 'm4a';
        let base = (s.title + (s.key ? ' (' + s.key.replace(/\//g, '-') + ')' : '')).replace(/[\\/:*?"<>|]/g, '').trim() || ('song ' + s.id);
        if (used[base]) base += ' ' + (++used[base]); else used[base] = 1;
        const name = enc.encode(base + '.' + ext); const data = new Uint8Array(buf); const c = crc(data);
        const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, c, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
        parts.push(new Uint8Array(h.buffer), name, data);
        const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint32(16, c, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
        central.push(new Uint8Array(ch.buffer), name); off += 30 + name.length + data.length;
      });
      const csize = central.reduce((a, b) => a + b.length, 0);
      const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, items.length, true); e.setUint16(10, items.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
      const blob = new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'song-library-recordings-' + today() + '.zip'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }).catch(() => toast('Could not export the recordings'));
  }

  // ---------- slide a finger along the dots to flip through the lists ----------
  let SCRUB = null;
  function scrubTo(li) {
    const b = $('#board'); if (!b || li === UI.idx) return;
    UI.idx = li; b.scrollLeft = li * colW(b);
    $$('.dotsrow .dot').forEach(d => d.classList.toggle('on', +d.dataset.li === li));
    $$('.col', b).forEach(c => c.classList.toggle('cur', +c.dataset.li === li));
    const t = $('#hdr .t'); if (t && !UI.zoom && visCols() === 1) t.textContent = DB.lists[li].name;
    if (navigator.vibrate) try { navigator.vibrate(6); } catch (e) {}
  }
  function nearestDot(x) { let best = null, bd = 1e9; $$('.dotsrow .dot').forEach(d => { const r = d.getBoundingClientRect(); const dd = Math.abs(r.left + r.width / 2 - x); if (dd < bd) { bd = dd; best = d; } }); return best; }
  document.addEventListener('touchstart', e => { const d = e.target.closest && e.target.closest('.dotsrow .dot'); if (!d) return; SCRUB = { moved: false }; }, { passive: true });
  document.addEventListener('touchmove', e => { if (!SCRUB) return; e.preventDefault(); SCRUB.moved = true; const d = nearestDot(e.touches[0].clientX); if (d) scrubTo(+d.dataset.li); }, { passive: false });
  document.addEventListener('touchend', () => { if (!SCRUB) return; const m = SCRUB.moved; SCRUB = null; if (m) render(); }, { passive: true });

  // ---------- after render: bind non-click events ----------
  function after() {
    const b = $('#board');
    if (b) {
      b.scrollLeft = UI.idx * colW(b);
      $$('.col', b).forEach(c => { const li = +c.dataset.li; if (UI.scroll[li]) c.scrollTop = UI.scroll[li]; });
      let t;
      b.addEventListener('scroll', () => {
        if (UI.zoom) return;
        clearTimeout(t); t = setTimeout(() => {
          if (SCRUB) return;
          const i = Math.round(b.scrollLeft / colW(b));
          if (i !== UI.idx && i >= 0 && i < DB.lists.length) { UI.idx = i; refreshHeader(); $$('.col', b).forEach(c => c.classList.toggle('cur', +c.dataset.li === i)); updateTop(); }
        }, 60);
      }, { passive: true });
      $$('.col', b).forEach(c => c.addEventListener('scroll', () => { UI.scroll[+c.dataset.li] = c.scrollTop; if (+c.dataset.li === UI.idx) updateTop(); }, { passive: true }));
      // pinch
      let d0 = null;
      b.addEventListener('touchstart', e => { if (e.touches.length === 2) d0 = dist(e.touches); }, { passive: true });
      b.addEventListener('touchmove', e => {
        if (e.touches.length === 2 && d0) { const r = dist(e.touches) / d0; if (r < 0.75 && !UI.zoom) { d0 = null; setZoom(true); } else if (r > 1.33 && UI.zoom) { d0 = null; setZoom(false); } }
      }, { passive: true });
      b.addEventListener('touchend', () => { d0 = null; }, { passive: true });
      b.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); if (e.deltaY > 3 && !UI.zoom) setZoom(true); else if (e.deltaY < -3 && UI.zoom) setZoom(false); }, { passive: false });
      // long-press a star -> add to another event
      let lps = null;
      b.addEventListener('touchstart', e => { const st = e.target.closest('.star'); if (!st || e.touches.length > 1) return; lps = setTimeout(() => { lps = 'fired'; UI.overlay = { type: 'addto', id: +st.dataset.id }; render(); }, 500); }, { passive: true });
      b.addEventListener('touchmove', () => { if (lps && lps !== 'fired') clearTimeout(lps); }, { passive: true });
      b.addEventListener('touchend', e => { if (lps === 'fired') e.preventDefault(); else if (lps) clearTimeout(lps); lps = null; });
      b.addEventListener('contextmenu', e => { const st = e.target.closest('.star'); if (!st) return; e.preventDefault(); UI.overlay = { type: 'addto', id: +st.dataset.id }; render(); });
      // long-press to preview lyrics
      let lp = null;
      b.addEventListener('touchstart', e => { const r = e.target.closest('.row'); if (!r || e.touches.length > 1 || e.target.closest('.star')) return; const s = DB.songs[+r.dataset.id]; if (!s || !s.lyrics) return; lp = setTimeout(() => { lp = 'fired'; UI.overlay = { type: 'peek', id: s.id }; render(); }, 550); }, { passive: true });
      const cancel = () => { if (lp && lp !== 'fired') clearTimeout(lp); };
      b.addEventListener('touchmove', cancel, { passive: true }); b.addEventListener('touchend', e => { if (lp === 'fired') e.preventDefault(); cancel(); lp = null; });
      updateTop();
      if (visCols() > 1) refreshHeader();
    }
    const dq = $('#dbq');
    if (dq) dq.addEventListener('input', () => { UI.dbv.q = dq.value; $('#dbres').innerHTML = dbResults(); });
    const sq = $('#sq');
    if (sq) { sq.focus(); sq.setSelectionRange(sq.value.length, sq.value.length); sq.addEventListener('input', () => { UI.search.q = sq.value; $('#sres').innerHTML = searchResults(); }); const sr = $('#sres'); sr.addEventListener('touchstart', () => sq.blur(), { passive: true }); sr.addEventListener('scroll', () => { if (document.activeElement === sq) sq.blur(); }, { passive: true }); }
    const yt = $('[data-f="youtube"]');
    if (yt) yt.addEventListener('paste', ev2 => { if (!UI.edit || !UI.edit.isNew) return; const t = (ev2.clipboardData || window.clipboardData).getData('text'); if (t) { ev2.preventDefault(); applyLink(t); } });
    if (yt) yt.addEventListener('input', () => { readForm(); const keep = { start: yt.selectionStart }; render(); const n = $('[data-f="youtube"]'); n.focus(); n.setSelectionRange(keep.start, keep.start); });
    const tt = $('[data-f="title"]');
    if (tt) tt.addEventListener('change', () => { readForm(); render(); });
    const lt = $('#lyrta'); if (lt) lt.addEventListener('input', () => { UI.lyr.text = lt.value; UI.lyr.cancelArm = false; });
    const tf = $('#trackfile');
    if (tf) tf.addEventListener('change', () => { const f = tf.files[0]; if (!f) return; if (f.size > 60 * 1024 * 1024) { toast('That file is over 60 MB — try a smaller MP3'); return; } readForm(); UI.edit.trackFile = f; UI.edit.trackRemove = false; render(); });
    const imf = $('#importfile');
    if (imf) imf.addEventListener('change', () => { const f = imf.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const d = safeJSON(r.result); if (!d || !(d.lists || d.songs)) { toast('That is not an import file'); return; } const res = importSongs(d); saveDB(); loadOther(); render(); toast(`Added ${res.added} songs${res.skipped ? ` · ${res.skipped} already here, skipped` : ''}`); }; r.readAsText(f); });
    const rf = $('#restorefile');
    if (rf) rf.addEventListener('change', () => {
      const f = rf.files[0]; if (!f) return; const r = new FileReader();
      r.onload = () => { const d = safeJSON(r.result);
        if (d && d.libraries) { Promise.all(Object.keys(d.libraries).filter(k => LIBS[k]).map(k => libPut(k, d.libraries[k]))).then(() => { DB = d.libraries[SET.lib] || DB; loadOther(); toast('Restored both libraries'); render(); }); }
        else if (d && d.songs && d.lists) { DB = d; saveDB(); toast('Restored ' + Object.keys(d.songs).length + ' songs into ' + LIBS[SET.lib].name); render(); } else toast('That file is not a Song Library backup'); };
      r.readAsText(f);
    });
    if (UI.view === 'gig') keepAwake(true); else keepAwake(false);
  }
  function visCols() { const b = $('#board'); return b ? Math.max(1, Math.round(b.clientWidth / colW(b))) : 1; }
  function colW(b) { const c = b && b.querySelector('.col'); return c ? c.offsetWidth : (b ? b.clientWidth : 1); }
  function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  function setZoom(z) { UI.zoom = z; UI.overlay = null; render(); }
  function updateTop() { const btn = $('#totop'); if (!btn) return; btn.classList.toggle('hidden', UI.zoom || !(UI.scroll[UI.idx] > 400)); }

  // ---------- clicks ----------
  document.addEventListener('click', e => {
    if (UI.view === 'board' && UI.zoom && !UI.overlay) { const c = e.target.closest('.col'); if (c) { UI.idx = +c.dataset.li; setZoom(false); return; } }
    const el = e.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, id = el.dataset.id ? +el.dataset.id : null;
    if (el.classList.contains('scrim') && e.target.closest('[data-stop]')) return; // tap inside a sheet's blank area
    switch (a) {
      case 'close': UI.overlay = null; render(); break;
      case 'star': {
        const t = ev(); const i = t.ids.indexOf(id);
        if (i >= 0) t.ids.splice(i, 1); else { t.ids.push(id); }
        saveDB();
        if (el.dataset.re || UI.view !== 'board') { if (UI.view === 'search') { $('#sres').innerHTML = searchResults(); } else render(); } else { refreshRows(id); refreshBar(); }
        if (i < 0) toast('Added to ' + t.title + ' · #' + t.ids.length);
        break; }
      case 'unstar': { const t = ev(); t.ids = t.ids.filter(x => x !== id); saveDB(); render(); break; }
      case 'fav': { const i = DB.favs.indexOf(id); if (i >= 0) DB.favs.splice(i, 1); else DB.favs.push(id); saveDB(); if (UI.view === 'board') { if (UI.sec[UI.idx] === '__fav') refreshBoardBody(); else { refreshRows(id); refreshHeader(); } } else render(); break; }
      case 'open': { if (UI.zoom) break; UI.overlay = null; const rw = el.closest('.row'); go('song', { songId: id, ctx: { type: 'section', li: rw && rw.dataset.li != null ? +rw.dataset.li : null, si: rw && rw.dataset.si != null ? +rw.dataset.si : null } }); break; }
      case 'opensearch': go('song', { songId: id, ctx: { type: 'search' } }); break;
      case 'opentonight': go('song', { songId: id, ctx: { type: 'tonight' } }); break;
      case 'peek': UI.overlay = { type: 'peek', id }; render(); break;
      case 'songkey': UI.overlay = { type: 'songkey', id, near: false }; render(); break;
      case 'rowkey': if (UI.zoom) break; UI.overlay = { type: 'songkey', id, near: false, from: 'row' }; render(); break;
      case 'sktwo': UI.overlay.two = !UI.overlay.two; render(); break;
      case 'skfry': { const s2 = DB.songs[UI.overlay.id]; const k0 = keyParts(s2.key)[0]; if (k0 && !/m$/.test(k0)) { s2.key = k0 + '/' + ROOTS[(ROOTS.indexOf(k0) + 5) % 12] + 'm'; saveDB(); render(); toast('Freygish: ' + s2.key); } break; }
      case 'skmode': { const md = el.dataset.v; UI.overlay.mode = md; const s2 = DB.songs[UI.overlay.id]; const f2 = freygish(s2.key);
        const r2 = f2 ? f2.a : ((keyParts(s2.key)[0] || '').match(/^([A-G][#b]?)/) || [])[1];
        if (r2 && keyParts(s2.key).length <= (f2 ? 2 : 1)) { s2.key = md === 'fre' ? r2 + '/' + ROOTS[(ROOTS.indexOf(r2) + 5) % 12] + 'm' : r2 + (md === 'min' ? 'm' : ''); saveDB(); }
        render(); break; }
      case 'skset': { const s2 = DB.songs[UI.overlay.id]; const cur = (keyParts(s2.key)[0] || '').match(/^([A-G][#b]?)(m?)$/); const md = UI.overlay.mode || (freygish(s2.key) ? 'fre' : (cur && !cur[2] ? 'maj' : 'min')); const r = el.dataset.v;
        const nk = md === 'fre' ? r + '/' + ROOTS[(ROOTS.indexOf(r) + 5) % 12] + 'm' : r + (md === 'min' ? 'm' : ''); s2.key = UI.overlay.two && cur ? keyParts(s2.key)[0] + '/' + nk : nk; UI.overlay.two = false; s2.keyAsWritten = s2.keyAsWritten || ''; saveDB(); render(); toast('Key saved: ' + (freygish(s2.key) ? freygish(s2.key).a + ' freygish' : s2.key)); break; }
      case 'skclear': { const s2 = DB.songs[UI.overlay.id]; s2.key = ''; saveDB(); render(); break; }
      case 'sknear': UI.overlay.near = !UI.overlay.near; render(); break;
      case 'skboard': { const s2 = DB.songs[UI.overlay.id]; const loc2 = locate(s2.id); UI.keyFilter = freygish(s2.key) ? freygish(s2.key).a + 'fre' : keyParts(s2.key)[0]; UI.near = !!UI.overlay.near; UI.overlay = null; stack.length = 0; UI.view = 'board'; if (loc2) { UI.idx = loc2.li; UI.sec[loc2.li] = null; } render(); break; }
      case 'peekgo': if (!id) break; UI.overlay = { type: 'peek', id }; render(); break;
      case 'back': back(); break;
      case 'nav': if (!id) break; UI.songId = id; render(); break;
      case 'zoom': setZoom(!UI.zoom); break;
      case 'search': go('search'); break;
      case 'keys': UI.overlay = { type: 'keys' }; render(); break;
      case 'kpick': UI.overlay.key = el.dataset.v; render(); break;
      case 'knear': UI.overlay.near = !(UI.overlay.near !== undefined ? UI.overlay.near : UI.near); render(); break;
      case 'kclear': UI.keyFilter = null; UI.overlay = null; render(); break;
      case 'kapply': { const o = UI.overlay; if (o.key !== undefined) UI.keyFilter = o.key; if (o.near !== undefined) UI.near = o.near; UI.overlay = null; render(); break; }
      case 'add': startEdit(null); break;
      case 'secmenu': UI.overlay = { type: 'sec' }; render(); break;
      case 'pick-sec': { const sli = UI.overlay.li != null ? UI.overlay.li : UI.idx; UI.sec[sli] = el.dataset.v || null; UI.scroll[sli] = 0; UI.overlay = null; render(); break; }
      case 'colsec': if (UI.zoom) break; UI.overlay = { type: 'sec', li: +el.dataset.li }; render(); break;
      case 'listmenu': if (UI.zoom) { setZoom(false); break; } UI.overlay = { type: 'lists' }; render(); break;
      case 'golist': UI.idx = +el.dataset.li; UI.overlay = null; UI.zoom = false; render(); break;
      case 'knowntog': { const sg = DB.songs[id]; sg.known = !sg.known; saveDB();
        if (UI.view === 'board') { if (SET.knownOnly || UI.sec[UI.idx] === '__known') refreshBoardBody(); else refreshRows(id); refreshHeader(); } else render();
        toast(sg.known ? '✓ Marked: I know it' : 'Unmarked'); break; }
      case 'knownonly': SET.knownOnly = !SET.knownOnly; saveSet(); render(); toast(SET.knownOnly ? 'Showing only songs you know ✓' : 'Showing all songs'); break;
      case 'lib': switchLib(el.dataset.v); break;
      case 'hidectl': SET.hideControls = !SET.hideControls; saveSet(); render(); break;
      case 'totop': { const c = $(`.col[data-li="${UI.idx}"]`); if (c) c.scrollTo({ top: 0, behavior: 'smooth' }); UI.scroll[UI.idx] = 0; break; }
      case 'tonight': go('tonight'); break;
      case 'settings': go('settings'); break;
      case 'size': SET.lyricSize = Math.max(16, Math.min(40, SET.lyricSize + +el.dataset.d)); saveSet(); document.documentElement.style.setProperty('--lyric-size', SET.lyricSize + 'px'); { const z = $('#aasz'); if (z) z.textContent = SET.lyricSize; } break;
      case 'editsong': startEdit(id); break;
      case 'listen': { const s = DB.songs[UI.songId]; const src = el.dataset.src || songSource(s); if (src) { UI.queue = false; playSong(UI.songId, true, src); } else openEmbed(); break; }
      case 'closeembed': { const sl = $('#playerslot'); if (sl) sl.innerHTML = ''; break; }
      case 'gpmin': GP.mode = 'float'; layoutGP(); if (UI.view === 'song') render(); break;
      case 'gptuck': if (GP.dragged && Date.now() - GP.dragged < 250) break; GP.tuck = !GP.tuck; layoutGP(); break;
      case 'gpsize': { const here = UI.view === 'song' && UI.songId === GP.songId; if (here && GP.mode === 'expanded') { GP.mode = 'float'; render(); } else { GP.mode = 'expanded'; if (!here) go('song', { songId: GP.songId, ctx: UI.queue ? { type: 'tonight' } : { type: 'section' } }); else render(); } break; }
      case 'yttoggle': { if (GP.songId === id) { closePlayer(); render(); break; } const sg = DB.songs[id]; const src = songSource(sg); if (src) { UI.queue = false; playSong(id, true, src); } else openEmbed(); break; }
      case 'aamenu': UI.overlay = { type: 'aa' }; render(); break;
      case 'songmore': UI.overlay = { type: 'songmore', id }; render(); break;
      case 'gpexpand': GP.mode = 'expanded'; if (!(UI.view === 'song' && UI.songId === GP.songId)) go('song', { songId: GP.songId, ctx: UI.queue ? { type: 'tonight' } : { type: 'section' } }); else render(); break;
      case 'gpclose': closePlayer(); break;
      case 'pp': if (P.ok()) { P.playing() ? P.pause() : P.play(); setTimeout(paintPlay, 150); } break;
      case 'skip': if (P.ok()) P.seek(Math.max(0, P.cur() + +el.dataset.d)); break;
      case 'seek': if (P.ok()) { const r = el.getBoundingClientRect(); P.seek((e.clientX - r.left) / r.width * P.dur()); } break;
      case 'speedmenu': $('#speedmenu').classList.toggle('hidden'); break;
      case 'speed': { const v = +el.dataset.v; GP.speed = v; P.rate(v); $('#spdbtn').textContent = v + '×'; $('#spdbtn').classList.toggle('on', v !== 1); $('#speedmenu').classList.add('hidden'); break; }
      case 'setA': if (P.ok()) { const t = P.cur(); GP.a = t; if (GP.b != null && GP.b <= t) GP.b = null; el.textContent = 'A ' + fmtTime(t); el.classList.add('on'); if (GP.b == null) { $('#bb').textContent = 'B'; $('#bb').classList.remove('on'); } } break;
      case 'setB': if (P.ok()) { const t = P.cur(); if (GP.a == null || t <= GP.a) { toast('Set A first, then B later in the song'); break; } GP.b = t; el.textContent = 'B ' + fmtTime(t); el.classList.add('on'); P.seek(GP.a); } break;
      case 'clearab': GP.a = GP.b = null; resetAB(); break;
      // edit
      case 'kmode': { readForm(); const s = UI.edit.song; const m = (s.key || '').match(/^([A-G][#b]?)(m?)$/); const minor = el.dataset.v === 'min'; UI.edit.minor = minor; if (m) s.key = m[1] + (minor ? 'm' : ''); render(); break; }
      case 'kroot': { readForm(); const minor = UI.edit.minor !== undefined ? UI.edit.minor : /m$/.test(UI.edit.song.key || 'm'); UI.edit.song.key = el.dataset.v + (minor ? 'm' : ''); render(); break; }
      case 'knone': readForm(); UI.edit.song.key = ''; render(); break;
      case 'meter': readForm(); UI.edit.song.meter = el.dataset.v; render(); break;
      case 'known': readForm(); UI.edit.song.known = !UI.edit.song.known; render(); break;
      case 'pos': readForm(); UI.edit.after = +el.dataset.v; render(); break;
      case 'save': saveEdit(); break;
      case 'lyredit': if (UI.view === 'edit') openLyr(UI.edit.song.id, 'edit'); else openLyr(id, 'song'); break;
      case 'lyrmode': { const ta = $('#lyrta'); if (ta) UI.lyr.text = ta.value; UI.lyr.mode = el.dataset.v; render(); break; }
      case 'lyrins': lyrInsert(el.dataset.v); break;
      case 'lyrrep': lyrInsert('2x'); break;
      case 'lyrgap': lyrInsert(''); break;
      case 'lyrpaste': readClipboard().then(t => { if (t) lyrInsert(t.replace(/\r/g, '')); }).catch(() => { toast('Long-press in the text and tap Paste'); const ta = $('#lyrta'); if (ta) ta.focus(); }); break;
      case 'lyrclean': { const ta = $('#lyrta'); if (!ta) break; UI.lyr.text = tidyLyrics(ta.value); ta.value = UI.lyr.text; toast('Headings, repeats and spacing tidied'); break; }
      case 'lyrcancel': { const ta = $('#lyrta'); const changed = (ta ? ta.value : UI.lyr.text) !== UI.lyr.orig; if (changed && !UI.lyr.cancelArm) { UI.lyr.cancelArm = true; if (ta) UI.lyr.text = ta.value; toast('Tap Cancel again to throw away the changes'); break; } back(); break; }
      case 'lyrdone': { const ta = $('#lyrta'); if (ta) UI.lyr.text = ta.value; const L = UI.lyr; const txt = L.text.replace(/\s+$/, '');
        if (L.from === 'edit') { stack.pop(); UI.view = 'edit'; UI.edit.song.lyrics = txt; render(); }
        else { DB.songs[L.id].lyrics = txt; saveDB(); back(); toast('Lyrics saved'); }
        break; }
      case 'pastelink': readClipboard().then(applyLink).catch(() => { toast('Long-press the link box below and tap Paste'); const y = $('[data-f="youtube"]'); if (y) y.focus(); }); break;
      case 'pasteinto': readClipboard().then(t => { if (UI.edit.isNew) applyLink(t); else { readForm(); UI.edit.song.youtube = firstUrl(t) || t.trim(); render(); } }).catch(() => { toast('Long-press the box and tap Paste'); const y = $('[data-f="youtube"]'); if (y) y.focus(); }); break;
      case 'pickTrack': readForm(); $('#trackfile').click(); break;
      case 'rmTrack': readForm(); UI.edit.trackFile = null; UI.edit.trackRemove = true; render(); break;
      case 'delsong': {
        if (!UI.edit.delArm) { readForm(); UI.edit.delArm = true; render(); break; }
        const sid = UI.edit.song.id; DB.lists.forEach(L => L.sections.forEach(S => { S.ids = S.ids.filter(i => i !== sid); }));
        trackDel(sid); delete DB.songs[sid]; DB.events.forEach(x => x.ids = x.ids.filter(i => i !== sid)); DB.favs = DB.favs.filter(i => i !== sid); saveDB();
        stack.length = 0; UI.view = 'board'; render(); toast('Song deleted'); break; }
      // search
      case 'scope': UI.search.scope = el.dataset.v; render(); break;
      // tonight
      case 'evmenu': case 'evswitch': UI.overlay = { type: 'events' }; render(); break;
      case 'newevsheet': UI.overlay = { type: 'newev', forSong: UI.overlay && UI.overlay.type === 'addto' ? UI.overlay.id : null }; render(); setTimeout(() => { const n = $('#nevt'); if (n) n.focus(); }, 50); break;
      case 'createev': {
        const name = $('#nevt').value.trim() || 'New event'; const from = DB.events.find(x => x.id === $('#nevc').value);
        const n = { id: 'e' + Date.now(), title: name, date: $('#nevd').value, calendar: '', playlist: '', ids: from ? from.ids.slice() : [] };
        const fs = UI.overlay.forSong; if (fs && !n.ids.includes(fs)) n.ids.push(fs);
        DB.events.push(n); DB.currentEvent = n.id; saveDB(); UI.overlay = null; render(); toast('★ now adds to ' + n.title); break; }
      case 'addto': UI.overlay = { type: 'addto', id }; render(); break;
      case 'places': UI.overlay = { type: 'places', id }; render(); break;
      case 'memoplay': memoPlay(id); break;
      case 'memo': REC.state = 'idle'; REC.blob = null; UI.overlay = { type: 'memo', id }; render(); break;
      case 'recstart': recStart(); break;
      case 'recstop': recStop(); break;
      case 'recplay': { if (!REC.blob) break; if (REC.url) URL.revokeObjectURL(REC.url); REC.url = URL.createObjectURL(REC.blob); if (!REC.prev) { REC.prev = new Audio(); REC.prev.setAttribute('playsinline', ''); } REC.prev.src = REC.url; REC.prev.play().catch(() => {}); break; }
      case 'reckeep': { const sid = UI.overlay.id; const b = REC.blob; if (!b) break; memoPut(sid, b).then(() => { DB.songs[sid].memo = true; saveDB(); REC.state = 'idle'; REC.blob = null; UI.overlay = null; render(); toast('🎙 Recording saved'); }).catch(() => toast('Could not save the recording')); break; }
      case 'memodel': { const o = UI.overlay; if (!o.delArm) { o.delArm = true; render(); break; } memoDel(o.id).then(() => { DB.songs[o.id].memo = false; saveDB(); UI.overlay = null; render(); toast('Recording deleted'); }); break; }
      case 'memoclose': if (REC.state === 'rec') { REC.mr.onstop = null; recStop(); } recCleanup(); REC.state = 'idle'; UI.overlay = null; render(); break;
      case 'newlist': UI.overlay = { type: 'newlist', secs: [] }; render(); setTimeout(() => { const x = $('#nlname'); if (x) x.focus(); }, 50); break;
      case 'addsec': UI.overlay = { type: 'newlist', addTo: +el.dataset.li, secs: [] }; render(); setTimeout(() => { const x = $('#nlsec'); if (x) x.focus(); }, 50); break;
      case 'nlsec': { const o = UI.overlay; const n = $('#nlname'); if (n) o.name = n.value; const v = ($('#nlsec').value || '').trim(); if (v && !o.secs.includes(v)) o.secs.push(v); render(); setTimeout(() => { const x = $('#nlsec'); if (x) x.focus(); }, 30); break; }
      case 'nlrm': { const o = UI.overlay; const n = $('#nlname'); if (n) o.name = n.value; o.secs.splice(+el.dataset.i, 1); render(); break; }
      case 'nlcreate': { const o = UI.overlay; const last = ($('#nlsec').value || '').trim(); const secs = o.secs.slice(); if (last && !secs.includes(last)) secs.push(last);
        if (o.addTo != null) { if (!secs.length) { $('#nlsec').focus(); break; } const L = DB.lists[o.addTo]; secs.forEach(n => { if (!L.sections.some(S => S.name === n)) L.sections.push({ name: n, ids: [] }); });
          L.sections = L.sections.filter(S => S.name || S.ids.length); saveDB(); UI.overlay = null; render(); toast('Category added'); break; }
        const name = ($('#nlname').value || '').trim(); if (!name) { $('#nlname').focus(); toast('Give the list a name'); break; }
        DB.lists.push({ name, custom: true, sections: secs.length ? secs.map(n => ({ name: n, ids: [] })) : [{ name: '', ids: [] }] });
        saveDB(); UI.overlay = null; UI.zoom = false; UI.idx = DB.lists.length - 1; render(); toast('List created — tap ＋ Add songs'); break; }
      case 'addsongs': { const li = +el.dataset.li, si = +el.dataset.si; const src = li === 0 ? 1 : 0; UI.overlay = { type: 'pick', li, si, src: DB.lists.length > 1 ? src : li, ssec: '', mode: 'all', known: false, sel: [] }; render(); break; }
      case 'pkmode': UI.overlay.mode = el.dataset.v; UI.overlay.sel = []; render(); break;
      case 'pkknown': UI.overlay.known = !UI.overlay.known; UI.overlay.sel = []; render(); break;
      case 'pkcb': { const o = UI.overlay; const i = o.sel.indexOf(id); if (i >= 0) o.sel.splice(i, 1); else o.sel.push(id); el.classList.toggle('on', i < 0); const b = $('#pkaddbtn'); if (b) b.textContent = 'Add ' + o.sel.length + ' selected'; break; }
      case 'pkall': case 'pkadd': { const o = UI.overlay; const S = DB.lists[o.li].sections[o.si]; const ids = a === 'pkall' ? pickCands(o).map(s => s.id) : o.sel;
        let n = 0; ids.forEach(x => { if (!S.ids.includes(x)) { S.ids.push(x); n++; } }); if (!n) { toast(a === 'pkadd' ? 'Tick some songs first' : 'Nothing new to add'); break; }
        saveDB(); o.sel = []; render(); toast(`Added ${n} song${n === 1 ? '' : 's'} — pick more or close`); break; }
      case 'arrange': UI.overlay = { type: 'arrange' }; render(); break;
      case 'arup': case 'ardn': { const i = +el.dataset.li, j = a === 'arup' ? i - 1 : i + 1; if (j < 0 || j >= DB.lists.length) break; const cur = DB.lists[UI.idx];
        [DB.lists[i], DB.lists[j]] = [DB.lists[j], DB.lists[i]]; UI.idx = DB.lists.indexOf(cur); UI.sec = {}; UI.scroll = {}; UI.overlay.delArm = null; saveDB(); render(); break; }
      case 'aredit': UI.overlay.edit = +el.dataset.li; render(); setTimeout(() => { const x = $('#arname'); if (x) x.focus(); }, 30); break;
      case 'arsave': { const v = ($('#arname').value || '').trim(); if (v) DB.lists[+el.dataset.li].name = v; UI.overlay.edit = null; saveDB(); render(); break; }
      case 'ardel': { const i = +el.dataset.li; if (UI.overlay.delArm !== i) { UI.overlay.delArm = i; render(); break; } const cur = DB.lists[UI.idx]; DB.lists.splice(i, 1);
        UI.idx = Math.max(0, DB.lists.indexOf(cur)); UI.sec = {}; UI.scroll = {}; UI.overlay.delArm = null; saveDB(); render(); toast('List deleted'); break; }
      case 'toggleplace': { const sid = UI.overlay.id; const S = DB.lists[+el.dataset.li].sections[+el.dataset.si]; const i = S.ids.indexOf(sid);
        if (i >= 0) S.ids.splice(i, 1); else S.ids.push(sid); saveDB(); render(); break; }
      case 'goplace': UI.ctx = { type: 'section', li: +el.dataset.li, si: +el.dataset.si }; render(); break;
      case 'dbtab': UI.dbv.tab = el.dataset.v; render(); break;
      case 'opendb': UI.overlay = null; go('db'); break;
      case 'dbmemo': UI.dbv.tab = '__memo'; UI.dbv.q = ''; go('db'); break;
      case 'memoexport': exportMemos(); break;
      case 'dbopen': go('song', { songId: id, ctx: { type: 'db' } }); break;
      case 'pastgigs': UI.overlay.showPast = !UI.overlay.showPast; render(); break;
      case 'toggleto': { const e2 = DB.events.find(x => x.id === el.dataset.v); const sid = UI.overlay.id; const i = e2.ids.indexOf(sid); if (i >= 0) e2.ids.splice(i, 1); else e2.ids.push(sid); saveDB(); render(); break; }
      case 'pickev': DB.currentEvent = el.dataset.v; saveDB(); UI.overlay = null; render(); toast('★ now adds to ' + ev().title); break;
      case 'newev': { const copy = el.dataset.v === 'copy'; const n = { id: 'e' + Date.now(), title: 'New event', date: today(), calendar: '', playlist: '', ids: copy ? ev().ids.slice() : [] }; DB.events.push(n); DB.currentEvent = n.id; saveDB(); UI.overlay = { type: 'evdetails' }; render(); break; }
      case 'evdetails': UI.overlay = { type: 'evdetails' }; render(); break;
      case 'saveev': { const t = ev(); t.title = $('#evt').value.trim() || t.title; t.date = $('#evd').value; t.calendar = $('#evc').value.trim(); saveDB(); UI.overlay = null; render(); break; }
      case 'delev': { if (!UI.overlay.delArm) { UI.overlay.delArm = true; render(); break; } if (DB.events.length === 1) { ev().ids = []; ev().title = 'My songs'; } else { DB.events = DB.events.filter(x => x.id !== DB.currentEvent); DB.currentEvent = DB.events[DB.events.length - 1].id; } saveDB(); UI.overlay = null; render(); break; }
      case 'reorder': UI.reorder = !UI.reorder; render(); break;
      case 'mv': { const t = ev(); const i = +el.dataset.i, j = i + +el.dataset.d; [t.ids[i], t.ids[j]] = [t.ids[j], t.ids[i]]; saveDB(); render(); break; }
      case 'copylist': { const txt = tonightText(); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Copied — paste it in WhatsApp'), () => { download('tonight.txt', txt, 'text/plain'); }); break; }
      case 'share': { const txt = tonightText(); if (navigator.share) navigator.share({ title: ev().title, text: txt }).catch(() => {}); else navigator.clipboard && navigator.clipboard.writeText(txt).then(() => toast('Copied')); break; }
      case 'clear': if (!UI.clearArm) { UI.clearArm = true; render(); setTimeout(() => { UI.clearArm = false; if (UI.view === 'tonight') render(); }, 4000); break; } ev().ids = []; UI.clearArm = false; saveDB(); render(); break;
      case 'startgig': UI.gigI = 0; go('gig'); break;
      case 'playall': { const first = ev().ids.find(x => songSource(DB.songs[x])); if (!first) break; go('song', { songId: first, ctx: { type: 'tonight' } }); UI.queue = true; GP.mode = 'expanded'; playSong(first, true); UI.queue = true; break; }
      case 'gignext': UI.gigI++; render(); $('.gig .scroll').scrollTop = 0; break;
      case 'gigprev': UI.gigI = Math.max(0, UI.gigI - 1); render(); break;
      case 'endgig': keepAwake(false); back(); break;
      // settings
      case 'backup': { const all = { format: 'song-library-backup', v: 2, libraries: {} }; const ks = Object.keys(LIBS);
        Promise.all(ks.map(k => k === SET.lib ? DB : libGet(k))).then(ds => { ds.forEach((d, i) => { if (d) all.libraries[ks[i]] = d; }); download('song-library-backup-' + today() + '.json', JSON.stringify(all), 'application/json'); SET.lastBackup = Date.now(); saveSet(); setTimeout(render, 300); }); } break;
      case 'restore': $('#restorefile').click(); break;
      case 'importsongs': $('#importfile').click(); break;
      case 'csv': download('song-library-' + today() + '.csv', csv(), 'text/csv'); break;
      case 'look': SET.look = el.dataset.v; saveSet(); render(); break;
      case 'listsize': SET.listSize = el.dataset.v; saveSet(); UI.scroll = {}; render(); break;
      case 'lsize': SET.lyricSize = +el.dataset.v; saveSet(); render(); break;
      case 'reset': if (!UI.resetArm) { UI.resetArm = true; render(); break; } UI.resetArm = false; libDel(SET.lib).then(boot); break;
    }
  });
  document.addEventListener('change', e => {
    const a = e.target.dataset.act;
    if (a === 'pksrc') { UI.overlay.src = +e.target.value; UI.overlay.ssec = ''; UI.overlay.sel = []; render(); return; }
    if (a === 'pksec') { UI.overlay.ssec = e.target.value; UI.overlay.sel = []; render(); return; }
    if (a === 'elist') { readForm(); UI.edit.li = +e.target.value; UI.edit.si = 0; UI.edit.after = UI.edit.li < 0 ? -1 : DB.lists[UI.edit.li].sections[0].ids.length - 1; render(); }
    if (a === 'esec') { readForm(); UI.edit.si = +e.target.value; UI.edit.after = DB.lists[UI.edit.li].sections[UI.edit.si].ids.filter(i => i !== UI.edit.song.id).length - 1; render(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && UI.overlay) { UI.overlay = null; render(); } });
  window.addEventListener('resize', () => { const b = $('#board'); if (b && !UI.zoom) { b.scrollLeft = UI.idx * colW(b); refreshHeader(); } layoutGP(); });

  // ---------- boot ----------
  function emptyLib() { return { v: 1, lists: [{ name: 'My songs', sections: [{ name: '', ids: [] }] }], songs: {}, events: [{ id: 'e1', title: 'My event', date: '', calendar: '', playlist: '', ids: [] }], currentEvent: 'e1', favs: [], nextId: 1 }; }
  let OTHER = null;  // the other library, read-only, for "also in" checks
  function loadOther() { const o = SET.lib === 'joel' ? 'mine' : 'joel'; OTHER = null; return libGet(o).then(d => { if (d && d.songs) { OTHER = { lib: o, names: new Set(Object.values(d.songs).map(x => norm(x.title).replace(/\s+/g, ' ').trim())) }; } }); }
  function alsoInOther(s) { return OTHER && OTHER.names.has(norm(s.title).replace(/\s+/g, ' ').trim()) ? LIBS[OTHER.lib].name : ''; }
  function switchLib(lib) { if (lib === SET.lib) return; closePlayer(); SET.lib = lib; saveSet(); Object.assign(UI, { idx: 0, sec: {}, zoom: false, keyFilter: null, scroll: {}, overlay: null }); boot(); toast('Now showing ' + LIBS[lib].name); }
  async function boot() {
    if (!LIBS[SET.lib]) SET.lib = 'joel';
    const saved = await libGet(SET.lib);
    const emptyMine = SET.lib === 'mine' && saved && saved.songs && !Object.keys(saved.songs).length;
    if (saved && saved.songs && !emptyMine) DB = saved;
    else if (SET.lib === 'mine') {
      DB = emptyLib();
      // a prepared starter for My library, if one ships with the app (my-library.json)
      try { const m = window.MY_LIBRARY_SEED || await (async () => { const r = await fetch('my-library.json'); return r.ok ? r.json() : null; })(); if (m) importSongs(m); } catch (e) {}
      saveDB();
    }
    else {
      let seed = window.SONG_LIBRARY_SEED;
      if (!seed) { try { seed = await (await fetch('song-library.json')).json(); } catch (e) { app().innerHTML = '<div class="empty">Could not load the song list.</div>'; return; } }
      DB = fromSeed(seed); saveDB();
    }
    const td = today(); const todays = DB.events.find(e => e.date === td);
    if (todays && SET.autoDay !== td && DB.currentEvent !== todays.id) { DB.currentEvent = todays.id; saveDB(); setTimeout(() => toast('Today: ' + todays.title + ' — ★ adds here'), 600); }
    SET.autoDay = td; saveSet();
    repairJoel();
    await loadOther();
    UI.view = 'board'; stack.length = 0; render();
    const q = new URLSearchParams(location.search); const shared = firstUrl((q.get('url') || '') + ' ' + (q.get('text') || '') + ' ' + (q.get('title') || ''));
    if (shared) { history.replaceState(null, '', location.pathname); startEdit(null); applyLink(shared); }
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.SONG_LIBRARY_SEED) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__songlib = { db: () => DB, edit: fn => { fn(DB); saveDB(); render(); } };  // for automated tests
  boot();
})();
