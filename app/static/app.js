/* nPlay (Pobrefy) — SPA sem build step */
'use strict';

// ------------------------------------------------------------------ utils
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMobile = () => matchMedia('(max-width: 760px)').matches;
const icon = (id, cls = 'i') => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('npeh.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('npeh.' + k, JSON.stringify(v)); } catch { /* sem storage */ } },
};

function fmt(sec) {
  if (!sec || isNaN(sec)) return '0:00';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
function fmtLong(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  return `${m} min ${sec % 60} s`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ago = (ts) => {
  const d = Math.floor(Date.now() / 1000) - ts;
  if (d < 60) return 'agora mesmo';
  if (d < 3600) return `há ${Math.floor(d / 60)} min`;
  if (d < 86400) return `há ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 30) return `há ${Math.floor(d / 86400)} dias`;
  return new Date(ts * 1000).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' });
};

async function api(path, opts = {}) {
  const o = { method: opts.method || (opts.json !== undefined ? 'POST' : 'GET'), headers: {} };
  if (opts.json !== undefined) { o.body = JSON.stringify(opts.json); o.headers['Content-Type'] = 'application/json'; }
  if (opts.body !== undefined) { o.method = opts.method || 'POST'; o.body = opts.body; o.headers['Content-Type'] = 'text/plain'; }
  const r = await fetch('/api' + path, o);
  if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('auth'); }
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.detail || r.statusText); }
  return r.json();
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

// ------------------------------------------------------------------ arte
const coverUrl = (albumId) => `/api/cover/${albumId}`;
// capas que faltam: gradientes da paleta nPlay, sempre o mesmo para o mesmo item
const pal = (k) => `pal-${[...String(k ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6}`;
function art(albumId, has, cls = '') {
  return has && albumId
    ? `<img src="${coverUrl(albumId)}" class="${cls}" loading="lazy" alt="">`
    : `<div class="ph ${pal(albumId)} ${cls}">${icon('note')}</div>`;
}
function artistArt(a, cls = '') {
  return a.cover_album
    ? `<img src="${coverUrl(a.cover_album)}" class="round ${cls}" loading="lazy" alt="">`
    : `<div class="ph round ${pal(a.id || a.name)} ${cls}">${icon('user')}</div>`;
}
function playlistArt(p, cls = '') {
  const c = p.covers || [];
  if (c.length >= 4) return `<div class="mosaic ${cls}">${c.slice(0, 4).map((id) => `<img src="${coverUrl(id)}" loading="lazy" alt="">`).join('')}</div>`;
  if (c.length) return `<img src="${coverUrl(c[0])}" class="${cls}" loading="lazy" alt="">`;
  return `<div class="ph ${pal('pl' + p.id)} ${cls}">${icon('note')}</div>`;
}
// géneros: cada família tem uma combinação fixa da paleta
const GENRE_PAL = ['#4100f5', '#f037a5', '#ff4632', '#7f3aef', '#0aa88f', '#c8ff2e', '#9bf0e1', '#e8115b', '#2d46b9', '#ff8a3d'];
const genreColor = (name) => GENRE_PAL[[...String(name)].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5) % GENRE_PAL.length];
const genreInk = (c) => (['#c8ff2e', '#9bf0e1'].includes(c) ? 'var(--ink)' : '#fff');
const genreTile = (g) => { const c = genreColor(g.name); return `<a class="genre-tile" href="#/genre/${encodeURIComponent(g.name)}" style="--gc:${c};color:${genreInk(c)}">
  <b>${esc(g.name)}</b><small>${plural(g.tracks, 'música', 'músicas')}</small>${g.covers?.[0] ? `<img src="${coverUrl(g.covers[0])}" alt="" loading="lazy">` : ''}</a>`; };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function fmtRelease(d) {
  if (!d) return '';
  const [y, m, day] = String(d).split('-');
  return day ? `${+day} ${MESES[+m - 1]} ${y}` : m ? `${MESES[+m - 1]} ${y}` : y;
}
function isNew(d) { if (!d || String(d).length < 7) return false; return Date.now() - new Date(String(d).length === 7 ? d + '-01' : d).getTime() < 1000 * 86400 * 120; }
const likedArt = (cls = '') => `<div class="liked-cover ${cls}">${icon('heart-fill')}</div>`;

async function dominantColor(src) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 12;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 12, 12);
        const d = x.getImageData(0, 0, 12, 12).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const w = 1 + (mx - mn) / 32; // valoriza cores saturadas
          r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w;
        }
        r /= n; g /= n; b /= n;
        const k = Math.max(r, g, b) > 170 ? 170 / Math.max(r, g, b) : 1; // evita brancos
        res(`rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`);
      } catch { res(null); }
    };
    img.onerror = () => res(null);
    img.src = src;
  });
}

// ------------------------------------------------------------------ registo de listas
const lists = {};       // key -> [tracks]
let listSeq = 0;
function registerList(tracks, ctx) { const k = 'l' + ++listSeq; lists[k] = { tracks, ctx }; return k; }

// ------------------------------------------------------------------ player
let S = { crossfade: 0 };            // definições (vêm do servidor)
const els = [$('#audio'), new Audio()]; // dois elementos: permitem o crossfade
// Safari (iPhone/iPad/Mac) toca Opus em Ogg mas não consegue avançar/recuar nele: pede o mesmo áudio em CAF
const SAFARI = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Android|Edg/.test(navigator.userAgent));
const streamUrl = (id) => `/api/stream/${id}${SAFARI ? '?caf=1' : ''}`;
els.forEach((e) => { e.preload = 'auto'; });
let audio = els[0];                   // o elemento "ativo" (faixa atual)
let master = 0.8, muted = false;      // volume geral
const volumeSupported = (() => { try { const t = new Audio(); t.volume = 0.5; return t.volume === 0.5; } catch { return false; } })();
const xf = { timer: null, el: null }; // el = elemento que está a desvanecer
const cfSeconds = () => (volumeSupported ? Math.min(12, Math.max(0, +S.crossfade || 0)) : 0);
function applyVolume() { els.forEach((e) => { e.muted = muted; }); if (!xf.el) audio.volume = master; }
// início e fim reais do som (o servidor mede o silêncio de cada faixa): sem pausas mortas entre músicas
const leadOf = (t) => (t && t.lead > 0.3 ? t.lead : 0);
function endOf(t, d) { return t && t.tail > 5 && t.tail < d - 0.3 ? t.tail : d; }
function killFade() {
  if (xf.timer) { clearInterval(xf.timer); xf.timer = null; }
  if (xf.el) { try { xf.el.pause(); xf.el.removeAttribute('src'); xf.el.load(); } catch { /* */ } xf.el = null; }
  audio.volume = master;
}
const P = {
  queue: [], idx: -1, original: null, manual: 0,
  shuffle: store.get('shuffle', false), repeat: store.get('repeat', 'off'),
  ctx: null, counted: false,
};
const current = () => P.queue[P.idx];

function shuffleArr(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function playList(tracks, start = 0, ctx = null, forceShuffle = null) {
  if (!tracks.length) return toast('Não há músicas para tocar');
  const artistMode = !!ctx?.key?.startsWith('artist:');
  if (artistMode && !ctx.full) {
    // a lista no ecrã (populares, recentes) é só uma parte: vai buscar todas as músicas do artista
    const id = ctx.key.split(':')[1], clicked = tracks[start];
    api(`/artists/${id}/tracks`).then((all) => {
      const i = all.findIndex((t) => t.id === clicked?.id);
      playList(all.length ? all : tracks, all.length ? Math.max(0, i) : start, { ...ctx, full: true }, forceShuffle);
    }).catch(() => playList(tracks, start, { ...ctx, full: true }, forceShuffle));
    return;
  }
  if (artistMode) {
    // tocar um artista = todas as músicas dele, em ordem aleatória e em loop (a música nunca para)
    if (!P.artistMode) P.repeatBefore = P.repeat;
    P.artistMode = true; P.repeat = 'all'; store.set('repeat', 'all');
    if (forceShuffle === null) { P.shuffle = true; store.set('shuffle', true); }
    updateModes();
  } else if (P.artistMode) {
    P.artistMode = false; P.repeat = P.repeatBefore || 'off'; store.set('repeat', P.repeat); updateModes();
  }
  if (forceShuffle !== null) { P.shuffle = forceShuffle; store.set('shuffle', P.shuffle); }
  P.ctx = ctx; P.manual = 0;
  if (P.shuffle) {
    P.original = tracks.slice();
    const first = forceShuffle && start === 0 ? Math.floor(Math.random() * tracks.length) : start;
    const rest = tracks.filter((_, i) => i !== first);
    P.queue = [tracks[first], ...shuffleArr(rest)];
    P.idx = 0;
  } else {
    P.original = null; P.queue = tracks.slice(); P.idx = start;
  }
  if (R.target) { transferTo(R.target, true); return; }   // modo controlo remoto: toca no outro dispositivo
  load(true);
}

function load(autoplay = true, at = 0) {
  const t = current();
  if (!t) return;
  P.counted = false;
  killFade();
  clearTimeout(REC.timer); REC.timer = 0; REC.tries = 0; REC.lastT = at || 0; REC.lastMove = Date.now(); REC.resumeAt = null;
  const from = at || leadOf(t);
  unprep();
  audio.src = srcFor(t.id);
  if (from) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = from; } catch { /* */ } }, { once: true });
  if (autoplay) audio.play().catch(playBlocked);
  updateNow();
  saveState();
  bufSoon();
}

function togglePlay() {
  if (R.target) return rc('toggle');
  if (!current()) {
    // sem fila: toca a lista que estiver no ecrã
    const k = $('#view [data-list]')?.dataset.list;
    if (k && lists[k]) playList(lists[k].tracks, 0, lists[k].ctx);
    return;
  }
  if (audio.paused) audio.play().catch(() => {});
  else { userPause(); }
}
// pausa pedida pelo utilizador (≠ pausa do sistema: chamada, auriculares/carro desligados)
let pausedByUser = false, sysPausedAt = 0;
function userPause() { pausedByUser = true; killFade(); audio.pause(); }
function resumePlayback() {
  if (R.target) return rc('play');
  if (!current()) return;
  if (!audio.getAttribute('src')) { const s = store.get('player', null); load(true, s?.time || 0); return; }
  audio.play().catch(playBlocked);
}

function peekNext() {
  const ok = (i) => navigator.onLine || isOff(P.queue[i]?.id) || BUF.have.has(P.queue[i]?.id);   // sem ligação: só offline/pré-carregadas
  for (let i = P.idx + 1; i < P.queue.length; i++) if (ok(i)) return i;
  if (P.repeat === 'all') for (let i = 0; i <= P.idx; i++) if (ok(i)) return i;
  return -1;
}
function next(auto = false) {
  if (R.target) return rc('next');
  if (!P.queue.length) return;
  if (auto && P.repeat === 'one') { audio.currentTime = leadOf(current()); audio.play(); return; }
  const n = peekNext();
  if (n < 0) {
    if (canRadio()) {   // a fila acabou: a rádio automática acrescenta músicas parecidas e continua
      extendRadio().then((ok) => { if (ok) next(auto); else { killFade(); audio.pause(); audio.currentTime = 0; } });
      return;
    }
    killFade(); audio.pause(); audio.currentTime = 0; return;
  }
  if (P.manual > 0) P.manual--;
  P.idx = n;
  load(true);
}

// crossfade: a nova faixa passa a ser a ativa de imediato e a anterior desvanece até ao silêncio
// a faixa seguinte é preparada uns segundos antes (já carregada e no ponto certo) para entrar sem atraso
function unprep() { if (xf.prep) { const e = xf.prep.el; if (e !== audio) { try { e.removeAttribute('src'); e.load(); } catch { /* */ } } xf.prep = null; } }
function prepNext(t) {
  if (xf.prep?.id === t.id || xf.el) return;
  const inn = els.find((e) => e !== audio);
  xf.prep = { id: t.id, el: inn };
  inn.muted = muted; inn.volume = 0; inn.preload = 'auto';
  inn.src = srcFor(t.id);
  const lead = leadOf(t);
  if (lead) inn.addEventListener('loadedmetadata', () => { try { inn.currentTime = lead; } catch { /* */ } }, { once: true });
  inn.load();
}
// curva da mistura: começa e acaba devagar (sem degraus) e mantém o volume total constante a meio
const ease = (f) => f * f * (3 - 2 * f);
function startCrossfade(nextIdx, secs) {
  killFade();
  const out = audio, inn = els.find((e) => e !== out);
  if (P.manual > 0) P.manual--;
  P.idx = nextIdx; P.counted = false;
  const t = current();
  if (xf.prep?.id !== t.id) {                       // não estava preparada: carrega agora
    inn.src = srcFor(t.id);
    const lead = leadOf(t);
    if (lead) inn.addEventListener('loadedmetadata', () => { try { inn.currentTime = lead; } catch { /* */ } }, { once: true });
  }
  xf.prep = null;
  inn.muted = muted; inn.volume = 0;
  audio = inn; REC.lastT = 0; REC.tries = 0; REC.lastMove = Date.now();
  inn.play().catch(() => {});
  xf.el = out;
  const t0 = performance.now(), dur = Math.max(800, secs * 1000);
  xf.timer = setInterval(() => {
    const f = Math.min(1, (performance.now() - t0) / dur), g = ease(f);
    out.volume = master * Math.cos((g * Math.PI) / 2);   // potência constante: sem "buraco" nem "pico" a meio
    inn.volume = master * Math.sin((g * Math.PI) / 2);
    if (f >= 1) killFade();
  }, 20);
  updateNow(); saveState(); bufSoon();
}
function prev() {
  if (R.target) return rc('prev');
  if (audio.currentTime > 3 || P.idx === 0) { audio.currentTime = 0; return; }
  P.idx--; load(true);
}
function toggleShuffle() {
  if (R.target) return rc('shuffle', { on: !remoteDev()?.state?.shuffle });
  P.shuffle = !P.shuffle; store.set('shuffle', P.shuffle);
  const cur = current();
  if (cur) {
    if (P.shuffle) {
      P.original = P.queue.slice();
      const rest = P.queue.filter((_, i) => i !== P.idx);
      P.queue = [cur, ...shuffleArr(rest)]; P.idx = 0;
    } else if (P.original) {
      P.queue = P.original; P.original = null;
      P.idx = Math.max(0, P.queue.findIndex((t) => t.id === cur.id));
    }
    P.manual = 0;
  }
  updateModes(); renderQueue(); saveState(); pushState();
}
function cycleRepeat() {
  const cur = R.target ? remoteDev()?.state?.repeat || 'off' : P.repeat;
  const nxt = { off: 'all', all: 'one', one: 'off' }[cur];
  if (R.target) return rc('repeat', { mode: nxt });
  P.artistMode = false;                                  // escolha manual: deixa de ser automática
  P.repeat = nxt;
  store.set('repeat', P.repeat); updateModes(); pushState();
}
function addToQueue(tracks, nextUp = false) {
  if (R.target) { rc('enqueue', { tracks: tracks.slice(0, 100).map(slim), next: nextUp }); return toast(nextUp ? 'Vai tocar a seguir no outro dispositivo' : 'Adicionada à fila do outro dispositivo'); }
  if (!P.queue.length) { playList(tracks, 0); return; }
  const pos = nextUp ? P.idx + 1 : P.idx + 1 + P.manual;
  P.queue.splice(pos, 0, ...tracks);
  if (P.original) P.original.push(...tracks);
  P.manual += tracks.length;
  renderQueue(); saveState();
  toast(nextUp ? 'Vai tocar a seguir' : (tracks.length > 1 ? `${tracks.length} músicas adicionadas à fila` : 'Adicionada à fila'));
}

function saveState() {
  store.set('player', { queue: P.queue.slice(0, 1000), idx: P.idx, original: P.original?.slice(0, 1000) || null, ctx: P.ctx, time: audio.currentTime || 0 });
}
function restoreState() {
  const s = store.get('player', null);
  master = store.get('volume', 0.8); applyVolume();
  if (s && s.queue?.length && s.idx >= 0) {
    Object.assign(P, { queue: s.queue, idx: Math.min(s.idx, s.queue.length - 1), original: s.original, ctx: s.ctx });
    load(false, s.time || 0);
  }
  updateModes(); updateVolume();
}

function updateModes() {
  const rs = R.target ? remoteDev()?.state || {} : null;
  const sh = rs ? !!rs.shuffle : P.shuffle, rp = rs ? rs.repeat || 'off' : P.repeat;
  for (const id of ['#btn-shuffle', '#nf-shuffle']) $(id).classList.toggle('on', sh), $(id).classList.add('dot');
  for (const id of ['#btn-repeat', '#nf-repeat']) {
    const b = $(id); b.classList.toggle('on', rp !== 'off'); b.classList.add('dot');
    b.title = { off: 'Repetir', all: 'Repetir tudo', one: 'Repetir uma' }[rp];
    b.innerHTML = icon('repeat') + (rp === 'one' ? '<small style="position:absolute;font-size:8px;font-weight:800;top:-4px;right:-5px">1</small>' : '');
  }
}

function updateNow() {
  const t = current();
  $('#player').classList.toggle('idle', !t && !R.target);
  if (!t) return;
  const src = t.has_cover ? coverUrl(t.album_id) : '/static/icons/icon-192.png';
  $('#np-cover').src = src; $('#nf-cover').src = src; $('#nf-bg').style.backgroundImage = `url(${src})`;
  $('#np-title').textContent = t.title; $('#np-title').href = `#/album/${t.album_id}`;
  $('#np-artist').textContent = t.artist; $('#np-artist').href = `#/artist/${t.artist_id}`;
  $('#nf-title').textContent = t.title; $('#nf-artist').textContent = t.artist; $('#nf-artist').dataset.goto = `#/artist/${t.artist_id}`;
  $('#nf-context').textContent = t.radio ? 'Rádio automática · parecida com o que estavas a ouvir' : P.ctx?.label ? `A tocar de ${P.ctx.label}` : 'A tocar';
  updateLikeButtons();
  document.title = `${t.title} • ${t.artist}`;
  dominantColor(src).then((c) => c && document.documentElement.style.setProperty('--np-bg', c));
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, album: t.album || '',
      artwork: [{ src: new URL(src, location.href).href, sizes: '600x600', type: 'image/jpeg' }],
    });
  }
  markPlaying(); renderQueue(); pushState();
  if (nowOpen()) loadExtras();
  if (canRadio() && P.idx >= P.queue.length - 2) extendRadio();   // prepara as próximas antes de a fila acabar
}
function updateLikeButtons() {
  const t = uiTrack(); if (!t) return;
  for (const id of ['#np-like', '#nf-like']) {
    const b = $(id); b.classList.toggle('on', !!t.liked);
    b.innerHTML = icon(t.liked ? 'heart-fill' : 'heart');
  }
}
function markPlaying() {
  const t = uiTrack(), playing = isPlayingNow();
  nowEl.classList.toggle('is-playing', playing);
  document.body.classList.toggle('is-playing', playing);
  const cv = $('#nf-canvas'); if (!cv.hidden && nowOpen()) { if (playing) cv.play().catch(() => {}); else cv.pause(); }
  $$('.tr[data-id]').forEach((r) => {
    const on = t && +r.dataset.id === t.id;
    r.classList.toggle('playing', !!on); r.classList.toggle('is-playing', !!on && playing);
  });
  $$('.lib-item[data-ctx]').forEach((el) => el.classList.toggle('playing', el.dataset.ctx === P.ctx?.key));
  const ico = playing ? 'pause' : 'play';
  $('#btn-play').innerHTML = icon(ico); $('#nf-play').innerHTML = icon(ico); $('#mini-play').innerHTML = icon(ico);
  $$('[data-play-ctx]').forEach((b) => {
    const mine = P.ctx && b.dataset.playCtx === P.ctx.key;
    b.innerHTML = icon(mine && playing ? 'pause' : 'play');
    b.classList.toggle('on', !!(mine && playing));
  });
}

let lastSave = 0;
function onTime() {
  const d = audio.duration || current()?.duration || 0, c = audio.currentTime;
  if (!seekDrag) setSlider($('#seek'), d ? c / d : 0), setSlider($('#nf-seek'), d ? c / d : 0);
  $('#t-cur').textContent = $('#nf-cur').textContent = fmt(c);
  $('#t-dur').textContent = $('#nf-dur').textContent = fmt(d);
  $('#mini-fill').style.width = (d ? (c / d) * 100 : 0) + '%';
  if (!P.counted && c > Math.min(30, d / 2)) { P.counted = true; api(`/plays/${current().id}`, { json: {} }).catch(() => {}); }
  if (Date.now() - lastSave > 5000) { lastSave = Date.now(); saveState(); }
  if ('mediaSession' in navigator && d && navigator.mediaSession.setPositionState) {
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: 1 }); } catch { /* */ }
  }
  if (nowOpen()) syncLyrics(c);
  // fim real do som (sem o silêncio final) e mistura com a seguinte
  const cf = cfSeconds(), end = endOf(current(), d);
  if (!xf.el && !audio.paused && d > 2) {
    const remaining = end - c;
    if (cf > 0 && P.repeat !== 'one') {
      const n = remaining < cf + 12 ? peekNext() : -1;
      if (n >= 0 && remaining > cf) prepNext(P.queue[n]);
      if (n >= 0 && remaining <= Math.min(cf, end / 2) && remaining > 0.4) startCrossfade(n, remaining);
    } else if (end < d - 0.3 && remaining <= 0.05) {
      next(true);                                      // salta o silêncio final: a seguinte entra logo
    }
  }
}

// ------------------------------------------------------------------ identificar música (tipo Shazam)
// Grava alguns segundos do microfone, o servidor compara com o catálogo do Shazam e procura no Deezer.
const SHZ = { state: 'idle', stream: null, rec: null, chunks: [], actx: null, an: null, data: null, raf: 0, t0: 0, ang: -2.2, tries: [], level: 0, result: null };
const NS = 'http://www.w3.org/2000/svg';
const TICKS = 72;
function shzBuild() {
  const g = $('#shz-ticks'); if (g.childElementCount) return;
  for (let i = 0; i < TICKS; i++) {
    const l = document.createElementNS(NS, 'line');
    l.setAttribute('stroke-linecap', 'round'); l.setAttribute('stroke-width', '3');
    g.appendChild(l);
  }
  const sw = $('#shz-sweep');
  for (let i = 0; i < 6; i++) { const l = document.createElementNS(NS, 'line'); l.setAttribute('stroke-linecap', 'round'); l.setAttribute('stroke-width', i === 3 ? '3.4' : '2.2'); sw.appendChild(l); }
  for (let i = 0; i < 2; i++) $('#shz-dash').appendChild(document.createElementNS(NS, 'line'));
}
const pol = (r, a) => [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
function shzDraw() {
  const now = performance.now();
  const listening = SHZ.state === 'listening';
  SHZ.ang += listening ? 0.022 : 0.004;
  // nível do microfone (0..1) e espectro para os traços
  let bins = null;
  if (SHZ.an && listening) {
    SHZ.an.getByteFrequencyData(SHZ.data); bins = SHZ.data;
    let sum = 0; for (let i = 0; i < 64; i++) sum += SHZ.data[i]; SHZ.level = SHZ.level * 0.8 + (sum / 64 / 255) * 0.2;
  } else SHZ.level *= 0.92;
  const prog = listening ? Math.min(1, (now - SHZ.t0) / 18000) : SHZ.state === 'found' ? 1 : 0;
  const ticks = $('#shz-ticks').children;
  for (let i = 0; i < TICKS; i++) {
    const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
    const v = bins ? bins[2 + Math.floor((i % (TICKS / 2)) * 1.3)] / 255 : 0;
    const len = 9 + v * 16 + (listening ? Math.sin(now / 300 + i) * 1.2 : 0);
    const [x1, y1] = pol(176, a), [x2, y2] = pol(176 + len, a);
    const done = i / TICKS < prog;
    const l = ticks[i];
    l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
    l.setAttribute('stroke', done ? '#ffffff' : '#ffffff');
    l.setAttribute('opacity', (done ? 0.95 : 0.38) + v * 0.4);
  }
  // varrimento: feixe de traços longos, um deles citric
  const sw = $('#shz-sweep').children;
  for (let i = 0; i < sw.length; i++) {
    const a = SHZ.ang + (i - 2.5) * 0.075;
    const r1 = 112 + (i === 3 ? 0 : 14), r2 = 168 - Math.abs(i - 3) * 8 + (i === 3 ? SHZ.level * 30 : 0);
    const [x1, y1] = pol(r1, a), [x2, y2] = pol(r2, a);
    sw[i].setAttribute('x1', x1); sw[i].setAttribute('y1', y1); sw[i].setAttribute('x2', x2); sw[i].setAttribute('y2', y2);
    sw[i].setAttribute('stroke', i === 3 ? '#c8ff2e' : '#ffffff');
    sw[i].setAttribute('opacity', i === 3 ? 1 : 0.85 - Math.abs(i - 3) * 0.12);
  }
  // fatia escura entre o disco e o anel, e as duas linhas tracejadas
  const a1 = SHZ.ang - 1.25, a2 = SHZ.ang + 0.15;
  const [ox1, oy1] = pol(104, a1), [ox2, oy2] = pol(104, a2), [ix2, iy2] = pol(84, a2), [ix1, iy1] = pol(84, a1);
  $('#shz-wedge').setAttribute('d', `M${ox1} ${oy1} A104 104 0 0 1 ${ox2} ${oy2} L${ix2} ${iy2} A84 84 0 0 0 ${ix1} ${iy1} Z`);
  const dl = $('#shz-dash').children;
  [[a1, 190], [a2 + 0.9, 196]].forEach(([a, r], k) => { const [x1, y1] = pol(104, a), [x2, y2] = pol(r, a); dl[k].setAttribute('x1', x1); dl[k].setAttribute('y1', y1); dl[k].setAttribute('x2', x2); dl[k].setAttribute('y2', y2); });
  $('.shz-disc').style.transform = `scale(${1 + SHZ.level * 0.06})`;
  if (!$('#shz').hidden) SHZ.raf = requestAnimationFrame(shzDraw);
}
function shzText(head, sub) { $('#shz-head').textContent = head; $('#shz-sub').textContent = sub; }
async function openShazam() {
  shzBuild(); $('#shz').hidden = false; document.body.classList.add('shz-open');
  SHZ.state = 'idle'; $('#shz-result').hidden = true; $('#shz').classList.remove('found');
  shzText('Toca para identificar', 'O nPlay ouve à tua volta e diz-te que música é');
  cancelAnimationFrame(SHZ.raf); SHZ.raf = requestAnimationFrame(shzDraw);
  shzHistory();
}
function closeShazam() { shzStop(); $('#shz').hidden = true; document.body.classList.remove('shz-open'); cancelAnimationFrame(SHZ.raf); }
function shzStop() {
  SHZ.tries.forEach(clearTimeout); SHZ.tries = [];
  try { if (SHZ.rec?.state === 'recording') SHZ.rec.stop(); } catch { /* */ }
  SHZ.stream?.getTracks().forEach((t) => t.stop()); SHZ.stream = null;
  try { SHZ.actx?.close(); } catch { /* */ } SHZ.actx = null; SHZ.an = null;
  $('#shz').classList.remove('listening');
}
async function shzListen() {
  if (SHZ.state === 'listening') { shzStop(); SHZ.state = 'idle'; shzText('Toca para identificar', 'Cancelado'); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Este browser não deixa usar o microfone');
  try {
    SHZ.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch { return toast('Sem acesso ao microfone — autoriza nas definições do browser'); }
  const playingHere = !audio.paused; if (playingHere) userPause();          // não te ouvir a ti próprio
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  SHZ.rec = new MediaRecorder(SHZ.stream, mime ? { mimeType: mime } : undefined);
  SHZ.chunks = [];
  SHZ.rec.ondataavailable = (e) => { if (e.data?.size) SHZ.chunks.push(e.data); };
  SHZ.rec.start(500);
  SHZ.actx = new (window.AudioContext || window.webkitAudioContext)();
  const src = SHZ.actx.createMediaStreamSource(SHZ.stream);
  SHZ.an = SHZ.actx.createAnalyser(); SHZ.an.fftSize = 256; SHZ.data = new Uint8Array(SHZ.an.frequencyBinCount); src.connect(SHZ.an);
  SHZ.state = 'listening'; SHZ.t0 = performance.now(); SHZ.result = null; SHZ.busy = false;
  $('#shz').classList.add('listening'); $('#shz').classList.remove('found'); $('#shz-result').hidden = true;
  shzText('A ouvir…', 'Aproxima o telemóvel da música');
  // tenta aos 6, 11 e 17 segundos com tudo o que já ouviu
  SHZ.tries = [6000, 11000, 17000].map((ms, k) => setTimeout(() => shzSend(k === 2), ms));
}
async function shzSend(last) {
  if (SHZ.state !== 'listening' || SHZ.busy) { if (last && SHZ.state === 'listening') setTimeout(() => shzSend(true), 1500); return; }
  SHZ.busy = true;
  const blob = new Blob(SHZ.chunks, { type: SHZ.rec?.mimeType || 'audio/webm' });
  if (!last) shzText('A ouvir…', 'A comparar com milhões de músicas');
  let r = null;
  try {
    const res = await fetch('/api/recognize', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'application/octet-stream' } });
    r = res.ok ? await res.json() : { error: (await res.json().catch(() => ({}))).detail || `Erro ${res.status}` };
  } catch { r = { error: 'Sem ligação ao servidor' }; }
  SHZ.busy = false;
  if (SHZ.state !== 'listening') return;
  if (r?.found) { shzStop(); SHZ.state = 'found'; shzShow(r); shzHistory(); return; }
  if (last || r?.error) {
    shzStop(); SHZ.state = 'idle';
    shzText(r?.error ? 'Não consegui identificar' : 'Não reconheci esta música', r?.error || 'Tenta mais perto da fonte do som ou numa parte com voz');
  }
}
function shzShow(r) {
  SHZ.result = r;
  const t = r.track;
  $('#shz').classList.add('found');
  shzText('Encontrei!', `${r.title} · ${r.artist}`);
  const box = $('#shz-result');
  box.innerHTML = `<div class="shz-card glass">
      <img src="${esc((t && t.cover) || r.cover || '/static/icons/icon-192.png')}" alt="">
      <div class="shz-info"><b>${esc(r.title)}</b><span class="ar-link" role="link" tabindex="0" data-dz-artist="${esc(r.artist)}" data-dz-id="${t?.artist_id || ''}">${esc(r.artist)}</span>
        ${t?.album ? `<small>${esc(t.album)}</small>` : ''}</div>
      <div class="shz-acts">
        ${r.library_id ? `<button class="primary-btn sm" data-action="shz-play">${icon('play')} Tocar</button>` : ''}
        ${t?.preview ? `<button class="ghost-btn sm" data-action="shz-preview">${icon('play')} Prévia</button>` : ''}
        ${!r.library_id && t?.in_library ? `<span class="shz-have">${icon('check')} Já está na biblioteca</span>` : ''}
        ${!r.library_id && !t?.in_library && t?.id ? `<button class="${r.library_id ? 'ghost-btn' : 'primary-btn'} sm" data-action="shz-dl">${icon('download')} ${t.pending ? 'Na fila' : 'Descarregar'}</button>` : ''}
        <button class="ghost-btn sm" data-action="shz-go">${icon('listen')} Outra</button>
      </div></div>`;
  box.hidden = false;
}
async function shzHistory() {
  let h = []; try { h = await api('/recognize/history'); } catch { return; }
  $('#shz-hist').innerHTML = h.length ? `<small>Identificadas recentemente</small><div class="shz-hrow">${h.map((x, i) => `
    <button class="shz-h" data-action="shz-hist" data-i="${i}"><img src="${esc(x.cover || '/static/icons/icon-192.png')}" alt=""><b>${esc(x.title)}</b><span>${esc(x.artist)}</span></button>`).join('')}</div>` : '<small>As músicas que identificares aparecem aqui.</small>';
  SHZ.hist = h;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#shz').hidden) closeShazam(); if (e.key === 'Escape') closeMonPop(); });

// ------------------------------------------------------------------ carro / Bluetooth: retoma ao voltar a ligar
// Quando o telemóvel liga ao CarPlay (ou a um Bluetooth), o sistema muda a saída de áudio. Se a música tinha sido
// pausada pelo sistema (não por ti) nas últimas 3 horas, volta a tocar exatamente onde estava.
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (!S.car_resume || R.target || !current() || !audio.paused || !sysPausedAt) return;
  if (Date.now() - sysPausedAt > 3 * 3600e3) return;
  setTimeout(() => { if (audio.paused && sysPausedAt) { sysPausedAt = 0; resumePlayback(); } }, 1200);
});

// ------------------------------------------------------------------ a música nunca para por conta própria
// ------------------------------------------------------------------ pré-carregamento (zonas com pouca rede)
// A música atual e as 2 seguintes são descarregadas inteiras para o telemóvel enquanto há rede; o service worker
// serve-as daí. Num túnel ou zona sem sinal a música continua e a seguinte entra na mesma.
const BUF = { name: 'pobrefy-buf-v2', have: new Set(), busy: false, timer: 0, ready: false, urls: new Map() };
// as músicas já guardadas tocam a partir de um endereço local (blob:): o iPhone avança/recua nelas sem pedir nada à rede
const srcFor = (id) => BUF.urls.get(id) || streamUrl(id);
function bufDrop(id) {
  const u = BUF.urls.get(id);
  if (u) { BUF.urls.delete(id); setTimeout(() => { if (!els.some((e) => e.src === u)) URL.revokeObjectURL(u); }, 20000); }
}
(async () => {
  try {
    const c = await caches.open(BUF.name);
    for (const r of await c.keys()) BUF.have.add(+new URL(r.url).pathname.split('/').pop());
  } catch { /* sem Cache Storage */ }
  BUF.ready = true; bufSoon();
})();
function bufWindow() {
  const ids = [], cur = current();
  if (cur) ids.push(cur.id);
  for (let i = P.idx + 1; i < P.queue.length && ids.length < 3; i++) ids.push(P.queue[i].id);
  if (P.repeat === 'all') for (let i = 0; i < P.idx && ids.length < 3; i++) ids.push(P.queue[i].id);
  return ids.filter(Boolean);
}
function bufSoon(now = false) { clearTimeout(BUF.timer); BUF.timer = setTimeout(bufPump, now ? 0 : 1500); }
async function bufPump() {
  if (BUF.busy || !BUF.ready || !('caches' in window) || R.target) return;
  BUF.busy = true;
  try {
    const want = bufWindow(), c = await caches.open(BUF.name);
    for (const id of [...BUF.have]) {
      if (!want.includes(id)) { await c.delete(`/api/stream/${id}`); BUF.have.delete(id); }
    }
    for (const id of [...BUF.urls.keys()]) if (!want.includes(id)) bufDrop(id);
    for (const id of want) {                           // endereços locais para o que já está no telemóvel
      if (BUF.urls.has(id) || !(BUF.have.has(id) || isOff(id))) continue;
      const hit = (await c.match(`/api/stream/${id}`)) || (await (await caches.open(OFF.cache)).match(`/api/stream/${id}`));
      if (hit) BUF.urls.set(id, URL.createObjectURL(await hit.blob()));
    }
    for (const id of want) {
      if (isOff(id) || BUF.have.has(id) || !navigator.onLine) continue;
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 180000);
      try {
        const r = await fetch(streamUrl(id), { signal: ctl.signal, cache: 'no-store' });
        if (!r.ok) continue;
        const blob = await r.blob();
        const len = +r.headers.get('Content-Length') || 0;
        if (blob.size < 20000 || (len && blob.size < len)) continue;          // download cortado: tenta depois
        await c.put(`/api/stream/${id}`, new Response(blob, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'audio/mpeg', 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' } }));
        BUF.have.add(id);
        if (!BUF.urls.has(id)) BUF.urls.set(id, URL.createObjectURL(blob));
      } catch { break; } finally { clearTimeout(to); }                          // sem rede: volta a tentar mais tarde
    }
  } catch { /* */ } finally { BUF.busy = false; }
}
setInterval(() => { if (navigator.onLine && current()) bufPump(); }, 30000);
window.addEventListener('online', () => bufSoon(true));

// Falhas de rede (Cloudflare, Wi-Fi ↔ dados), ficheiros a ser lidos pelo servidor, buffers que encravam:
// em vez de saltar ou parar, volta a pedir o áudio e continua no mesmo segundo.
const REC = { tries: 0, timer: 0, lastT: 0, lastMove: Date.now(), resumeAt: null };
P.want = false;                                       // o utilizador quer ouvir (play) — só uma pausa dele o desliga
function recover(reason) {
  const t = current();
  if (!t || R.target || REC.timer) return;
  const pos = REC.resumeAt ?? Math.max(audio.currentTime || 0, REC.lastT || 0);
  REC.resumeAt = pos;
  if (!navigator.onLine && !isOff(t.id)) {           // sem rede: espera por ela e continua
    window.addEventListener('online', () => recover('online'), { once: true });
    return;
  }
  REC.tries++;
  bufSoon(true);                                       // guarda a música inteira assim que houver rede
  const wait = Math.min(10000, 500 * 2 ** Math.min(REC.tries - 1, 5));
  console.info('[nPlay] a retomar', reason, 'em', pos.toFixed(1), 's (tentativa', REC.tries + ')');
  REC.timer = setTimeout(async () => {
    REC.timer = 0;
    if (current() !== t) return;
    if (REC.tries > 4) {                              // confirma se a música ainda existe no servidor
      try {
        const r = await fetch(`/api/stream/${t.id}`, { headers: { Range: 'bytes=0-1' } });
        if (r.status === 404) { REC.tries = 0; toast('Esta música já não existe no servidor — a passar à seguinte'); next(true); return; }
      } catch { /* sem rede: tenta outra vez */ }
    }
    audio.src = REC.tries > 2 ? streamUrl(t.id) : srcFor(t.id);   // se a cópia local falhar, vai à rede
    audio.addEventListener('loadedmetadata', () => { try { if (pos > 0.5) audio.currentTime = pos; } catch { /* */ } }, { once: true });
    if (pos <= 0.5) REC.resumeAt = null;
    audio.play().catch(playBlocked);
  }, wait);
}
setInterval(() => {   // vigia: a tocar mas parada há mais de 12 s (buffer encravado)
  if (!P.want || audio.paused || !current() || R.target || REC.timer || xf.el) return;
  if (Date.now() - REC.lastMove > 12000 && audio.readyState < 3) recover('encravada');
}, 4000);

function bindAudio(el) {
  el.addEventListener('play', () => { if (el !== audio) return; P.want = true; REC.lastMove = Date.now(); if (PV.key) { PV.resume = false; stopPreview(); } markPlaying(); pushState(); });
  el.addEventListener('pause', () => { if (el === audio) {
    if (!pausedByUser && !el.ended && !REC.timer && current()) sysPausedAt = Date.now();   // pausa do sistema (ex.: desligou do carro)
    if (pausedByUser) sysPausedAt = 0;
    pausedByUser = false;
    if (!REC.timer && !el.ended && !el.error) P.want = false; markPlaying(); saveState(); pushState(); } });
  el.addEventListener('seeked', () => { if (el === audio) pushState(); });
  el.addEventListener('loadedmetadata', () => { if (el === audio) pushState(); });
  el.addEventListener('ended', () => {
    if (el !== audio) return;
    // terminou antes do fim real (ligação cortada a meio do envio): retoma em vez de saltar
    const full = current()?.duration || 0;
    if (full > 10 && el.currentTime < full - 4 && REC.tries < 6) { P.want = true; recover('terminou cedo'); return; }
    next(true);
  });
  el.addEventListener('error', () => {
    if (el !== audio || !el.getAttribute('src') || !current()) return;
    P.want = true; recover('erro ' + (el.error?.code || ''));
  });
  el.addEventListener('timeupdate', () => {
    if (el !== audio) return;
    if (REC.resumeAt != null) {                        // a retomar: só conta depois de voltar ao segundo certo
      if (el.currentTime < REC.resumeAt - 0.5) { onTime(); return; }
      REC.resumeAt = null;
    }
    if (el.currentTime > REC.lastT + 0.2 || el.currentTime < REC.lastT - 1) { REC.lastMove = Date.now(); if (el.currentTime > REC.lastT + 3) REC.tries = 0; }
    if (!el.seeking) REC.lastT = el.currentTime;
    onTime();
  });
}
els.forEach(bindAudio);
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', resumePlayback);   // o "play" do carro / ecrã bloqueado continua exatamente onde estava
  ms.setActionHandler('pause', userPause);
  ms.setActionHandler('previoustrack', prev);
  ms.setActionHandler('nexttrack', () => next());
  try { ms.setActionHandler('seekto', (e) => { audio.currentTime = e.seekTime; }); } catch { /* */ }
}

// sliders
let seekDrag = false;
function setSlider(el, f) {
  f = Math.max(0, Math.min(1, f || 0));
  $('.fill', el).style.width = f * 100 + '%'; $('.knob', el).style.left = f * 100 + '%';
}
function makeSlider(el, { onInput, onCommit, dragFlag }) {
  const frac = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId); el.classList.add('drag'); dragFlag?.(true);
    const f = frac(e); setSlider(el, f); onInput?.(f);
    const move = (ev) => { const f2 = frac(ev); setSlider(el, f2); onInput?.(f2); };
    const up = (ev) => {
      el.classList.remove('drag'); dragFlag?.(false); onCommit?.(frac(ev));
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  });
}
for (const id of ['#seek', '#nf-seek']) {
  makeSlider($(id), {
    dragFlag: (v) => (seekDrag = v),
    onInput: (f) => { $('#t-cur').textContent = $('#nf-cur').textContent = fmt(f * uiDur()); },
    onCommit: (f) => seekTo(f * uiDur()),
  });
}
makeSlider($('#vol'), {
  onInput: (f) => setVolumeTo(f),
  onCommit: (f) => setVolumeTo(f, true),
});
function seekTo(t) { if (R.target) rc('seek', { t }); else if (current()) audio.currentTime = t; }
function updateVolume() {
  setSlider($('#vol'), muted ? 0 : master);
  $('#btn-vol').innerHTML = icon(muted || master === 0 ? 'mute' : 'volume');
  if (!R.target) updateVolLabels();
}

// fila
function renderQueue() {
  bufSoon();
  const panel = $('#queue-panel');
  if (panel.hidden && !$('#modal .queue-sheet')) return;
  const t = current();
  const upNext = P.queue.slice(P.idx + 1, P.idx + 81);
  const item = (tr, i, cur) => `<div class="q-item ${cur ? 'cur' : ''}" data-action="queue-jump" data-qi="${i}">
      ${art(tr.album_id, tr.has_cover)}<div class="meta"><div class="t">${esc(tr.title)}</div><div class="s">${esc(tr.artist)}</div></div>
      ${cur ? '' : `<button class="icon-btn" data-action="queue-remove" data-qi="${i}" title="Remover">${icon('close')}</button>`}</div>`;
  const html = t
    ? `<h4>A tocar</h4>${item(t, P.idx, true)}
       ${upNext.length ? `<h4>${P.manual ? 'A seguir na fila' : 'A seguir'}${P.ctx?.label ? ` · ${esc(P.ctx.label)}` : ''}</h4>` : ''}
       ${upNext.map((tr, j) => ((tr.radio && !(j ? upNext[j - 1] : t).radio) ? `<h4 class="q-radio">${icon('radio')} Rádio automática</h4>` : '') + item(tr, P.idx + 1 + j, false)).join('')}
       ${P.queue.length - P.idx - 1 > 80 ? `<p class="dl-hint">+ ${P.queue.length - P.idx - 81} músicas</p>` : ''}`
    : '<div class="empty"><h3>A fila está vazia</h3><p>Escolhe algo para ouvir.</p></div>';
  $('#queue-list').innerHTML = html;
  const sheet = $('#modal .queue-sheet .q-body'); if (sheet) sheet.innerHTML = html;
}

// ------------------------------------------------------------------ likes
async function setLike(track, on) {
  try { await api(`/likes/${track.id}`, { method: on ? 'PUT' : 'DELETE' }); } catch (e) { return toast(navigator.onLine ? e.message : 'Sem ligação: não dá para guardar o gosto'); }
  for (const l of Object.values(lists)) l.tracks.forEach((t) => { if (t.id === track.id) t.liked = on; });
  P.queue.forEach((t) => { if (t.id === track.id) t.liked = on; });
  P.original?.forEach((t) => { if (t.id === track.id) t.liked = on; });
  track.liked = on;
  $$(`.tr[data-id="${track.id}"] .like-btn`).forEach((b) => { b.classList.toggle('on', on); b.innerHTML = icon(on ? 'heart-fill' : 'heart'); });
  updateLikeButtons();
  if (on) $$(`.tr[data-id="${track.id}"] .like-btn, #np-like, #nf-like`).forEach((b) => { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); });
  toast(on ? 'Adicionada a Músicas de que gostas' : 'Removida de Músicas de que gostas');
  if (route.name === 'liked') render();
  loadLibrary();
}

// ------------------------------------------------------------------ componentes
function trackTable(tracks, ctx, { album = true, cover = true, numbers = 'index', removable = null, head = true, discs = false } = {}) {
  if (!tracks.length) return '';
  const key = registerList(tracks, ctx);
  const cls = album ? '' : 'no-album';
  let html = `<div class="tracks" data-list="${key}" data-ctx="${esc(ctx?.key || '')}">`;
  if (head) html += `<div class="tr head ${cls}"><div class="n">#</div><div>Título</div>${album ? '<div>Álbum</div>' : ''}<div class="dur">${icon('clock', 'i t')}</div><div></div></div>`;
  let lastDisc = null;
  const multiDisc = discs && new Set(tracks.map((t) => t.disc_no || 1)).size > 1;
  tracks.forEach((t, i) => {
    if (multiDisc && (t.disc_no || 1) !== lastDisc) { lastDisc = t.disc_no || 1; html += `<div class="disc">${icon('note')} Disco ${lastDisc}</div>`; }
    const n = numbers === 'track' ? (t.track_no || i + 1) : i + 1;
    html += `<div class="tr ${cls}" data-id="${t.id}" data-i="${i}" draggable="true" ${removable ? `data-entry="${t.entry_id}"` : ''}>
      <div class="n"><span>${n}</span><span class="eq"><b></b><b></b><b></b><b></b></span>${icon('play', 'i play')}</div>
      <div class="main-cell">${cover ? art(t.album_id, t.has_cover) : ''}<div style="min-width:0"><div class="tt">${esc(t.title)}${isOff(t.id) ? `<span class="off-mark" title="Disponível offline">${icon('offline')}</span>` : ''}</div>
        <div class="ta"><a class="ar-link" href="#/artist/${t.artist_id}">${esc(t.artist)}</a></div></div></div>
      ${album ? `<div class="alb"><a href="#/album/${t.album_id}">${esc(t.album || '')}</a></div>` : ''}
      <div class="dur"><button class="icon-btn add-btn" data-action="add-pl" title="Adicionar a uma playlist">${icon('addpl')}</button><button class="icon-btn like-btn ${t.liked ? 'on' : ''}" data-action="like">${icon(t.liked ? 'heart-fill' : 'heart')}</button><span class="t">${fmt(t.duration)}</span></div>
      <button class="icon-btn more" data-action="track-menu">${icon('more')}</button>
    </div>`;
  });
  return html + '</div>';
}

// nome do artista: rosa fluorescente e sempre clicável (abre o perfil com todas as músicas e álbuns)
const arLink = (name, id) => (id ? `<span class="ar-link" role="link" tabindex="0" data-goto="#/artist/${id}">${esc(name || '')}</span>` : esc(name || ''));
function card({ href, artHtml, title, sub, playCtx, round = false }) {
  return `<div class="card" data-href="${href}">
    <div class="art">${artHtml}${playCtx ? `<button class="fab" data-action="play-ctx" data-play-ctx="${playCtx}" aria-label="Reproduzir">${icon('play')}</button>` : ''}</div>
    <div class="t" ${round ? 'style="text-align:left"' : ''}>${esc(title)}</div><div class="s">${sub}</div></div>`;
}
const albumCard = (a) => card({ href: `#/album/${a.id}`, artHtml: art(a.id, a.has_cover), title: a.title, sub: `${isNew(a.release_date) ? '<span class="new-tag">Novo</span>' : ''}${esc((a.release_date || a.year || '').slice(0, 4))}${a.release_date || a.year ? ' • ' : ''}${arLink(a.artist, a.artist_id)}`, playCtx: `album:${a.id}` });
const artistCard = (a) => card({ href: `#/artist/${a.id}`, artHtml: artistArt(a), title: a.name, sub: 'Artista', playCtx: `artist:${a.id}`, round: true });
const playlistCard = (p) => card({ href: `#/playlist/${p.id}`, artHtml: playlistArt(p), title: p.name, sub: `${p.synced ? `<span class="sync-ic" title="Sincronizada">${icon('refresh')}</span>` : ''}Playlist • ${plural(p.track_count, 'música', 'músicas')}`, playCtx: `playlist:${p.id}` });
const trackCard = (t, key, i) => `<div class="card" data-action="play-from" data-list="${key}" data-i="${i}">
    <div class="art">${art(t.album_id, t.has_cover)}<button class="fab" data-action="play-from" data-list="${key}" data-i="${i}">${icon('play')}</button></div>
    <div class="t">${esc(t.title)}</div><div class="s">${arLink(t.artist, t.artist_id)}</div></div>`;

function section(title, inner, moreHref) {
  return `<section class="section"><div class="section-head"><h2>${esc(title)}</h2>${moreHref ? `<a href="${moreHref}">Mostrar tudo</a>` : ''}</div>${inner}</section>`;
}

// resolve um contexto (album:3, playlist:2, artist:1, liked) para faixas
async function ctxTracks(key) {
  const [kind, id] = key.split(':');
  if (kind === 'album') { const a = await api(`/albums/${id}`); return { tracks: a.tracks, ctx: { key, label: a.title, href: `#/album/${id}` } }; }
  if (kind === 'playlist') { const p = await api(`/playlists/${id}`); return { tracks: p.tracks, ctx: { key, label: p.name, href: `#/playlist/${id}` } }; }
  if (kind === 'artist') { const a = await api(`/artists/${id}`); const all = await api(`/artists/${id}/tracks`); return { tracks: all, ctx: { key, label: a.name, href: `#/artist/${id}`, full: true } }; }
  if (kind === 'genre') { const name = key.slice(6); const g = await api(`/genres/${encodeURIComponent(name)}`); return { tracks: g.tracks, ctx: { key, label: name, href: `#/genre/${encodeURIComponent(name)}` } }; }
  if (kind === 'liked') return { tracks: await api('/liked'), ctx: { key, label: 'Músicas de que gostas', href: '#/liked' } };
  if (kind === 'offline') return { tracks: Object.values(OFF.meta).sort((x, y) => y.at - x.at), ctx: { key, label: 'Offline', href: '#/offline' } };
  if (kind === 'all') return { tracks: await api('/tracks?limit=5000'), ctx: { key, label: 'Todas as músicas', href: '#/songs' } };
  return { tracks: [], ctx: null };
}
async function playCtx(key, shuffle = null) {
  if (P.ctx?.key === key && current() && shuffle === null) { togglePlay(); return; }
  const { tracks, ctx } = await ctxTracks(key);
  if (key.startsWith('artist:') && shuffle === null) { playList(tracks, 0, ctx, true); toast(`${ctx.label}: todas as músicas, aleatório e em loop`); return; }
  playList(tracks, 0, ctx, shuffle);
}

// ------------------------------------------------------------------ menus e modais
const menu = $('#menu');
function openMenu(x, y, html) {
  menu.innerHTML = html; menu.hidden = false;
  const r = menu.getBoundingClientRect();
  // nunca debaixo da barra de estado/Dynamic Island nem da barra inferior do iPhone
  const css = getComputedStyle(document.documentElement), sat = parseFloat(css.getPropertyValue('--sat')) || 0, sab = parseFloat(css.getPropertyValue('--sab')) || 0;
  menu.style.maxHeight = `${innerHeight - sat - sab - 24}px`;
  const h = Math.min(r.height, innerHeight - sat - sab - 24);
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(sat + 12, Math.min(y, innerHeight - h - sab - 12)) + 'px';
}
const closeMenu = () => { menu.hidden = true; menuCtx = null; };
let menuCtx = null;

function trackMenu(ev, tracks, opts = {}) {
  menuCtx = { tracks, ...opts };
  const t = tracks[0], single = tracks.length === 1;
  const html = `
    <button data-m="queue">${icon('queue')}Adicionar à fila</button>
    <button data-m="next">${icon('next')}Tocar a seguir</button>
    <button data-m="pl">${icon('addpl')}Adicionar à playlist</button>
    ${single ? `<button data-m="radio">${icon('radio')}Iniciar rádio desta música</button>` : `<button data-m="pl-from">${icon('plus')}Criar playlist com estas ${tracks.length}</button>`}
    <button data-m="offline">${icon('offline')}${single && isOff(t.id) ? 'Remover do offline' : 'Disponibilizar offline'}</button>
    ${opts.entry ? `<button data-m="remove">${icon('trash')}Remover desta playlist</button>` : ''}
    <hr>
    ${single ? `<button data-m="like">${icon(t.liked ? 'heart-fill' : 'heart')}${t.liked ? 'Remover dos gostos' : 'Guardar em Músicas de que gostas'}</button>
    <button data-m="artist">${icon('user')}Ir para o artista</button>
    <button data-m="album">${icon('note')}Ir para o álbum</button>` : ''}
    ${opts.extra || ''}`;
  const r = ev.target.closest('button,.tr,.card')?.getBoundingClientRect();
  isMobile() ? openSheet(html) : openMenu(ev.clientX || r?.left || 0, ev.clientY || r?.bottom || 0, html);
}
async function playlistPicker() {
  const pls = await api('/playlists');
  const html = `<div class="label">Adicionar à playlist</div>
    <button data-m="pl-new">${icon('plus')}Nova playlist</button><hr>
    ${pls.map((p) => `<button data-m="pl-add" data-pid="${p.id}">${icon('note')}${esc(p.name)}</button>`).join('') || '<div class="label">Ainda não tens playlists</div>'}`;
  if (isMobile()) openSheet(html); else { menu.innerHTML = html; }
}
function openSheet(html) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-card ctx-menu" style="position:static;width:100%;max-width:480px;align-self:end;margin-bottom:env(safe-area-inset-bottom)">${html}</div>`;
  m.hidden = false; m.dataset.sheet = '1';
}
const closeModal = () => { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; delete m.dataset.sheet; };

async function handleMenu(action, btn) {
  const c = menuCtx; if (!c) return;
  const { tracks } = c;
  if (action === 'pl') { closeMenu(); if ($('#modal').dataset.sheet) closeModal(); pickPlaylist(tracks); return; }
  closeMenu(); if ($('#modal').dataset.sheet) closeModal();
  if (action === 'dev-select') selectDevice(btn.dataset.did);
  if (action === 'dev-rename') renameDevice();
  if (action === 'go-account' || action === 'go-users') location.hash = '#/settings';
  if (action === 'go-users') setTimeout(() => userForm({}), 500);
  if (action === 'logout') logout();
  if (action === 'dev-kick') kickDevice(btn.dataset.did);
  if (action === 'dev-release' && R.target) { R.target = null; remoteChanged(); toast('Deixaste de controlar o outro dispositivo'); }
  if (action === 'offline') { if (tracks.every((t) => isOff(t.id))) removeOffline(tracks.map((t) => t.id)); else saveOffline(tracks); }
  if (action === 'radio') startRadio(tracks);
  if (action === 'pl-from') createPlaylistWith(tracks);
  if (action === 'queue') addToQueue(tracks);
  if (action === 'next') addToQueue(tracks, true);
  if (action === 'like') setLike(tracks[0], !tracks[0].liked);
  if (action === 'artist') location.hash = `#/artist/${tracks[0].artist_id}`;
  if (action === 'album') location.hash = `#/album/${tracks[0].album_id}`;
  if (action === 'remove') { await api(`/playlists/${c.pid}/entries/${c.entry}`, { method: 'DELETE' }); toast('Removida da playlist'); render(); loadLibrary(); }
  if (action === 'pl-add') { await api(`/playlists/${btn.dataset.pid}/tracks`, { json: { track_ids: tracks.map((t) => t.id) } }); toast(`Adicionada a ${btn.textContent.trim()}`); loadLibrary(); }
  if (action === 'pl-new') {
    const name = await promptModal('Nova playlist', tracks.length === 1 ? tracks[0].title : 'Nova playlist');
    if (!name) return;
    const p = await api('/playlists', { json: { name } });
    await api(`/playlists/${p.id}/tracks`, { json: { track_ids: tracks.map((t) => t.id) } });
    toast(`Adicionada a ${name}`); loadLibrary();
  }
  if (action === 'pl-edit') editPlaylist(c.playlist);
  if (action === 'pl-create') newPlaylist();
  if (action === 'pl-import') { const u = await promptModal('Importar playlist', '', 'Link de uma playlist do Spotify ou do Deezer'); if (u) importPlaylist(u); }
  if (action === 'pl-sync') { await api(`/playlists/${c.playlist.id}/sync`, { json: {} }); toast('A verificar a playlist original…'); refreshView(); }
  if (action === 'pl-src-toggle') { await api(`/playlists/${c.playlist.id}/source`, { method: 'PATCH', json: { enabled: !c.playlist.source.enabled } }); toast(c.playlist.source.enabled ? 'Sincronização pausada' : 'Sincronização retomada'); refreshView(); }
  if (action === 'pl-unlink') {
    if (!(await confirmModal('Deixar de sincronizar?', 'A playlist fica como está e passa a ser uma playlist normal. Novas músicas da original deixam de entrar.'))) return;
    await api(`/playlists/${c.playlist.id}/source`, { method: 'DELETE' }); toast('Já não está sincronizada'); refreshView(); loadLibrary();
  }
  if (action === 'pl-delete') {
    if (!(await confirmModal(`Apagar "${c.playlist.name}"?`, 'A playlist é apagada da biblioteca. As músicas continuam no servidor.'))) return;
    await api(`/playlists/${c.playlist.id}`, { method: 'DELETE' }); toast('Playlist apagada'); loadLibrary(); location.hash = '#/library';
  }
}

function promptModal(title, value = '', placeholder = '') {
  return new Promise((res) => {
    const m = $('#modal');
    m.innerHTML = `<form class="modal-card"><h3>${esc(title)}</h3><input name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="120" required>
      <div class="row"><button type="button" class="ghost-btn" data-x>Cancelar</button><button class="primary-btn">Guardar</button></div></form>`;
    m.hidden = false;
    const f = $('form', m), inp = $('input', f);
    inp.focus(); inp.select();
    f.onsubmit = (e) => { e.preventDefault(); closeModal(); res(inp.value.trim()); };
    $('[data-x]', f).onclick = () => { closeModal(); res(null); };
  });
}
function openModalHtml(html) { const m = $('#modal'); m.innerHTML = `<div class="modal-card glass-modal">${html}</div>`; m.hidden = false; }
function confirmModal(title, text) {
  return new Promise((res) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-card"><h3>${esc(title)}</h3><p style="color:var(--muted);margin:0 0 16px">${esc(text)}</p>
      <div class="row"><button class="ghost-btn" data-x>Cancelar</button><button class="primary-btn" data-ok>Apagar</button></div></div>`;
    m.hidden = false;
    $('[data-x]', m).onclick = () => { closeModal(); res(false); };
    $('[data-ok]', m).onclick = () => { closeModal(); res(true); };
  });
}
function editPlaylist(p) {
  const m = $('#modal');
  m.innerHTML = `<form class="modal-card"><h3>Editar detalhes</h3>
    <input name="name" value="${esc(p.name)}" maxlength="120" placeholder="Nome" required>
    <textarea name="description" rows="3" maxlength="200" placeholder="Adiciona uma descrição opcional">${esc(p.description || '')}</textarea>
    <div class="row"><button type="button" class="ghost-btn" data-x>Cancelar</button><button class="primary-btn">Guardar</button></div></form>`;
  m.hidden = false;
  const f = $('form', m); $('input', f).focus();
  $('[data-x]', f).onclick = closeModal;
  f.onsubmit = async (e) => {
    e.preventDefault();
    await api(`/playlists/${p.id}`, { method: 'PATCH', json: { name: f.name.value.trim(), description: f.description.value.trim() } });
    closeModal(); render(); loadLibrary();
  };
}
async function newPlaylist() {
  const pls = await api('/playlists');
  const p = await api('/playlists', { json: { name: `A minha playlist n.º ${pls.length + 1}` } });
  await loadLibrary(); location.hash = `#/playlist/${p.id}`;
}

// ------------------------------------------------------------------ biblioteca (sidebar)
let libFilter = store.get('libFilter', 'playlists');
async function loadLibrary() {
  $$('#lib-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === libFilter));
  const el = $('#lib-list');
  try {
    let html = '';
    if (libFilter === 'playlists') {
      const [pls, liked] = await Promise.all([api('/playlists'), api('/liked')]);
      html += `<a class="lib-item" href="#/liked" data-ctx="liked">${likedArt('cover-sm')}<div class="meta"><div class="t">Músicas de que gostas</div><div class="s">Playlist • ${plural(liked.length, 'música', 'músicas')}</div></div></a>`;
      html += pls.map((p) => `<a class="lib-item" href="#/playlist/${p.id}" data-ctx="playlist:${p.id}">${playlistArt(p, 'cover-sm')}<div class="meta"><div class="t">${esc(p.name)}</div><div class="s">${p.synced ? `<span class="sync-ic" title="Sincronizada">${icon('refresh')}</span>` : ''}Playlist • ${plural(p.track_count, 'música', 'músicas')}</div></div></a>`).join('');
    } else if (libFilter === 'albums') {
      const al = await api('/albums?sort=recent');
      html = al.map((a) => `<a class="lib-item" href="#/album/${a.id}" data-ctx="album:${a.id}">${art(a.id, a.has_cover, 'cover-sm')}<div class="meta"><div class="t">${esc(a.title)}</div><div class="s">Álbum • ${esc(a.artist)}</div></div></a>`).join('');
    } else {
      const ar = await api('/artists');
      html = ar.map((a) => `<a class="lib-item" href="#/artist/${a.id}" data-ctx="artist:${a.id}">${artistArt(a, 'cover-sm')}<div class="meta"><div class="t">${esc(a.name)}</div><div class="s">Artista</div></div></a>`).join('');
    }
    el.innerHTML = html || '<p class="dl-hint" style="padding:12px">Nada por aqui ainda.</p>';
    highlightLib(); markPlaying();
  } catch { /* login */ }
}
function highlightLib() { $$('.lib-item').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === location.hash)); }

// ------------------------------------------------------------------ vistas
const view = $('#view');
let route = { name: 'home' };
const routes = [
  [/^\/?$/, 'home'], [/^\/search$/, 'search'], [/^\/library$/, 'library'], [/^\/album\/(\d+)$/, 'album'],
  [/^\/artist\/(\d+)$/, 'artist'], [/^\/playlist\/(\d+)$/, 'playlist'], [/^\/liked$/, 'liked'],
  [/^\/downloads$/, 'downloads'], [/^\/settings$/, 'settings'], [/^\/duplicates$/, 'duplicates'], [/^\/genres$/, 'genres'], [/^\/top$/, 'top'], [/^\/genre\/(.+)$/, 'genre'], [/^\/offline$/, 'offline'], [/^\/songs$/, 'songs'], [/^\/albums$/, 'albums'], [/^\/artists$/, 'artists'],
];

async function render() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  let name = 'home', arg = null;
  for (const [re, n] of routes) { const m = path.match(re); if (m) { name = n; arg = m[1]; break; } }
  if (!navigator.onLine && name !== 'offline') { if (location.hash !== '#/offline') { location.hash = '#/offline'; return; } name = 'offline'; }
  route = { name, arg, params: new URLSearchParams(qs || '') };
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (name === 'genre' ? 'genres' : name)));
  $('#search-box').hidden = name !== 'search';
  highlightLib(); closeMenu();
  view.style.removeProperty('--hero'); $('#topbar').style.removeProperty('--topbar-bg');
  clearInterval(dlTimer); closeMonPop(); clearTimeout(plTimer); stopPreview(); clearSel();
  view.classList.toggle('quiet', quietRender);
  try {
    await VIEWS[name](arg);
  } catch (e) {
    if (e.message !== 'auth') view.innerHTML = `<div class="view-inner"><div class="empty"><h3>Algo correu mal</h3><p>${esc(e.message)}</p></div></div>`;
  }
  markPlaying();
}

async function heroColor(src) {
  if (!src) return;
  const c = await dominantColor(src);
  if (c) { view.style.setProperty('--hero', c); $('#topbar').style.setProperty('--topbar-bg', `color-mix(in srgb, ${c} 45%, #121212)`); }
}

// ------------------------------------------------------------------ widgets do início (estilo cartões de vidro)
async function loadWidgets() {
  let d; try { d = await api('/stats/summary'); } catch { return; }
  const box = $('#home-widgets'); if (!box || route.name !== 'home') return;
  const max = Math.max(1, ...d.spark);
  const today = d.spark.length - 1;
  const w = [];
  w.push(`<a class="widget w-today" href="#/songs"><small>Ouviste hoje</small>
    <div class="big">${d.today}<em>${d.today === 1 ? 'música' : 'músicas'}</em></div>
    <div class="ring">${Math.round(d.minutes_week / 7)}<small style="position:absolute;bottom:14px;font-size:10px">min/dia</small></div></a>`);
  w.push(`<div class="widget w-week"><small>Esta semana</small>
    <div class="spark">${d.spark.map((n, i) => `<i class="${i === today ? 'hi' : ''}" style="height:${Math.max(12, (n / max) * 100)}%"></i>`).join('')}</div>
    <div class="big">${d.minutes_week}<em>min</em></div></div>`);
  if (d.top_genre) w.push(`<a class="widget w-genre" href="#/genre/${encodeURIComponent(d.top_genre.g)}"><small>Género do mês</small>
    <div class="dots">${'<i></i>'.repeat(9)}</div><div class="big" style="font-size:28px;font-weight:700">${esc(d.top_genre.g)}</div></a>`);
  if (d.top_artist) w.push(`<a class="widget w-artist" href="#/artist/${d.top_artist.id}"><span class="w-photo" style="background-image:url('${d.top_artist.cover_album ? coverUrl(d.top_artist.cover_album) : ''}')"></span><small>Artista do mês</small>
    <div class="big" style="font-size:26px;font-weight:800">${esc(d.top_artist.name)}</div><small>${plural(d.top_artist.n, 'reprodução', 'reproduções')}</small></a>`);
  w.push(`<a class="widget w-lib" href="#/songs"><small>Biblioteca</small><span class="scale"></span><span class="tick"></span>
    <div class="big">${d.library}<em>músicas · ${d.library_hours} h</em></div></a>`);
  box.innerHTML = w.join('');
  if (d.top_artist) api(`/artists/${d.top_artist.id}/info`).then((inf) => { const ph = box.querySelector('.w-artist .w-photo'); if (inf.photo && ph) ph.style.backgroundImage = `url('${inf.photo}')`; }).catch(() => {});
}

// ------------------------------------------------------------------ novos lançamentos dos teus artistas
const NR = { items: [], waiting: new Set() };
const TOP = { data: null, refresh: false };
const seenRel = () => new Set(store.get('rel_seen', []));
async function loadReleases() {
  let r; try { r = await api('/releases'); } catch { return; }
  NR.items = r.items || [];
  const box = $('#rel-banner'); updateRelDot();
  if (!box || route.name !== 'home') return;
  if (!NR.items.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="rel-strip">${NR.items.map((x, i) => `
    <div class="rel-banner" style="--rc:${genreColor(x.artist)}">
      <div class="rel-bg" style="background-image:url('${esc(x.cover || '')}')"></div>
      <img class="rel-cover" src="${esc(x.cover || '')}" alt="" loading="lazy">
      <div class="rel-info">
        <small>${seenRel().has(x.id) ? '' : '<span class="new-tag">Novo</span>'}Novo lançamento · ${x.kind === 'single' ? 'Single' : x.kind === 'ep' ? 'EP' : 'Álbum'} · ${esc(fmtRelease(x.release_date))}</small>
        <b>${esc(x.title)}</b><a class="ar-link" href="#/artist/${x.artist_id}">${esc(x.artist)}</a>
        <div class="rel-acts">
          <button class="primary-btn sm" data-action="rel-play" data-i="${i}">${icon('play')} ${x.album_id ? 'Ouvir agora' : NR.waiting.has(x.id) || x.queued ? 'A descarregar…' : 'Ouvir agora'}</button>
          ${x.album_id ? '' : `<button class="ghost-btn sm" data-action="rel-preview" data-i="${i}">${icon('play')} Prévia</button>`}
        </div>
      </div>
      <button class="icon-btn rel-x" data-action="rel-dismiss" data-i="${i}" title="Dispensar">${icon('close')}</button>
    </div>`).join('')}</div>`;
  // marca como vistos depois de os mostrar
  setTimeout(() => { store.set('rel_seen', [...new Set([...seenRel(), ...NR.items.map((x) => x.id)])].slice(-200)); updateRelDot(); }, 4000);
}
function updateRelDot() {
  const seen = seenRel(); const n = NR.items.filter((x) => !seen.has(x.id)).length;
  $$('[data-nav="home"]').forEach((a) => a.classList.toggle('has-dot', n > 0));
}
async function relPlay(x) {
  if (x.album_id) { playCtx(`album:${x.album_id}`); return; }
  NR.waiting.add(x.id);
  try { await api(`/releases/${x.id}/download`, { json: {} }); } catch (e) { NR.waiting.delete(x.id); return toast(e.message); }
  toast(`A descarregar "${x.title}" — começa a tocar assim que estiver pronto`);
  loadReleases();
  const t0 = Date.now();
  const tick = async () => {
    if (!NR.waiting.has(x.id) || Date.now() - t0 > 30 * 60000) return;
    let r; try { r = await api('/releases'); } catch { r = null; }
    const got = r?.items.find((y) => y.id === x.id && y.album_id);
    if (got) {
      NR.waiting.delete(x.id); loadLibrary();
      if (!isPlayingNow()) { playCtx(`album:${got.album_id}`); toast(`A tocar o lançamento novo de ${x.artist}`); }
      else toast(`"${x.title}" já está na biblioteca`);
      if (route.name === 'home') loadReleases();
      return;
    }
    setTimeout(tick, 8000);
  };
  setTimeout(tick, 8000);
}
async function relPreview(x) {
  try {
    const d = await api(`/discover/album/${x.id}`);
    const t = d.tracks_list.find((y) => y.preview); if (!t) return toast('Este lançamento não tem prévia');
    togglePreview(t);
  } catch (e) { toast(e.message); }
}
// novidades ao abrir a app (uma vez por lançamento)
setTimeout(async () => {
  try { const r = await api('/releases'); NR.items = r.items || []; } catch { return; }
  updateRelDot();
  const seen = seenRel(); const fresh = NR.items.filter((x) => !seen.has(x.id));
  if (fresh.length && route.name !== 'home') toast(fresh.length === 1 ? `Novo lançamento de ${fresh[0].artist}: "${fresh[0].title}"` : `${fresh.length} lançamentos novos dos teus artistas — vê no início`);
}, 5000);

// últimos lançamentos do artista (Deezer), com os que faltam prontos a descarregar
const REL = { list: [] };
async function loadArtistReleases(id) {
  let r; try { r = await api(`/artists/${id}/releases`); } catch { return; }
  const box = $('#artist-releases'); if (!box || route.name !== 'artist' || route.arg !== String(id) || !r.releases?.length) return;
  REL.list = r.releases;
  const missing = r.releases.filter((x) => !x.in_library).length;
  box.innerHTML = section(missing ? `Novos lançamentos · ${missing} por descarregar` : 'Lançamentos', `<div class="grid row">${r.releases.map((al, i) => `
    <div class="card rel-card ${al.in_library ? 'have' : ''}">
      <div class="art">${dlImg(al.cover)}${al.in_library ? `<span class="rel-have">${icon('check')}Na biblioteca</span>` : `<button class="fab dl" data-action="rel-dl" data-i="${i}" title="Descarregar">${icon('download')}</button>`}</div>
      <div class="t">${esc(al.title)}</div><div class="s">${isNew(al.release_date) ? '<span class="new-tag">Novo</span>' : ''}${esc(fmtRelease(al.release_date))} · ${esc(al.kind === 'single' ? 'Single' : al.kind === 'ep' ? 'EP' : 'Álbum')}</div></div>`).join('')}</div>`);
}

async function openArtistByName(name, dzId) {
  const main = String(name).split(/,|;| feat\.? | ft\.? | & /i)[0].trim().toLowerCase();
  let ars = []; try { ars = await api('/artists'); } catch { /* */ }
  const hit = ars.find((a) => a.name.toLowerCase() === main) || ars.find((a) => a.name.toLowerCase() === String(name).toLowerCase());
  if (hit) { location.hash = `#/artist/${hit.id}`; return; }
  if (dzId) { if (route.name !== 'downloads') { location.hash = '#/downloads'; await new Promise((r) => setTimeout(r, 400)); } dlOpen('artist', dzId); return; }
  toast(`${name} ainda não está na biblioteca`);
}

function greeting() { const h = new Date().getHours(); return h < 6 ? 'Boa noite' : h < 13 ? 'Bom dia' : h < 20 ? 'Boa tarde' : 'Boa noite'; }

const DUP = { groups: [] };
const VIEWS = {
  async home() {
    const d = await api('/home');
    if (!d.stats.tracks) {
      view.innerHTML = `<div class="view-inner"><h1 class="greeting">${greeting()}</h1><div class="empty">${icon('download')}
        <h3>A tua biblioteca está vazia</h3><p>Cola um link do Spotify em Downloads, ou aponta a pasta de música existente e clica em "Atualizar biblioteca".</p>
        <a class="primary-btn" href="#/downloads">Ir para Downloads</a></div></div>`;
      return;
    }
    const sc = [`<div class="shortcut" data-href="#/liked">${likedArt()}<div class="t">Músicas de que gostas</div><button class="fab" data-action="play-ctx" data-play-ctx="liked">${icon('play')}</button></div>`];
    d.playlists.slice(0, 3).forEach((p) => sc.push(`<div class="shortcut" data-href="#/playlist/${p.id}">${playlistArt(p)}<div class="t">${esc(p.name)}</div><button class="fab" data-action="play-ctx" data-play-ctx="playlist:${p.id}">${icon('play')}</button></div>`));
    d.recent_albums.slice(0, 8 - sc.length).forEach((a) => sc.push(`<div class="shortcut" data-href="#/album/${a.id}">${art(a.id, a.has_cover)}<div class="t">${esc(a.title)}</div><button class="fab" data-action="play-ctx" data-play-ctx="album:${a.id}">${icon('play')}</button></div>`));
    let html = `<div class="view-inner"><h1 class="greeting">${greeting()}</h1>
      <p class="stats">${plural(d.stats.tracks, 'música', 'músicas')} · ${plural(d.stats.albums, 'álbum', 'álbuns')} · ${plural(d.stats.artists, 'artista', 'artistas')} · ${fmtLong(d.stats.duration)}</p>
      <div id="rel-banner"></div>
      <div id="home-widgets" class="widgets"></div>
      <div class="shortcuts">${sc.join('')}</div>`;
    if (d.recently_played.length) {
      const k = registerList(d.recently_played, { key: 'recent', label: 'Tocadas recentemente' });
      html += section('Tocadas recentemente', `<div class="grid row">${d.recently_played.map((t, i) => trackCard(t, k, i)).join('')}</div>`);
    }
    html += `<a class="top-promo" href="#/top"><div class="top-badge sm"><b>100</b><small>GLOBAL</small></div><div><b>Top 100 Global</b><span>O que o mundo está a ouvir agora · Spotify, Apple Music e Deezer</span></div>${icon('right')}</a>`;
    if (d.new_releases?.length) html += section('Lançamentos recentes', `<div class="grid row">${d.new_releases.map(albumCard).join('')}</div>`, '#/albums?sort=release');
    if (d.genres?.length > 1) html += section('Os teus géneros', `<div class="genre-row">${d.genres.slice(0, 8).map(genreTile).join('')}</div>`, '#/genres');
    html += section('Adicionados recentemente', `<div class="grid row">${d.recent_albums.map(albumCard).join('')}</div>`, '#/albums');
    if (d.top_tracks.length >= 3) html += section('As mais ouvidas este mês', trackTable(d.top_tracks.slice(0, 5), { key: 'top', label: 'As mais ouvidas' }, { head: false }));
    html += section('Os teus artistas', `<div class="grid row">${d.artists.map(artistCard).join('')}</div>`, '#/artists');
    if (d.playlists.length) html += section('As tuas playlists', `<div class="grid row">${d.playlists.map(playlistCard).join('')}</div>`, '#/library');
    view.innerHTML = html + '</div>';
    loadReleases(); loadWidgets();
    const firstCover = d.recent_albums.find((a) => a.has_cover);
    if (firstCover) {
      const c = await dominantColor(coverUrl(firstCover.id));
      if (c) view.firstElementChild.style.background = `linear-gradient(color-mix(in srgb, ${c} 45%, #121212), #121212 340px)`;
    }
  },

  async search() {
    const q = route.params.get('q') || '';
    const inp = $('#search-input');
    if (inp.value !== q) inp.value = q;
    view.innerHTML = `<div class="view-inner" id="search-results"></div>`;
    if (!isMobile() || !q) setTimeout(() => inp.focus(), 50);
    await searchResults(q);
  },

  async library() {
    const [pls, albums, artists, liked] = await Promise.all([api('/playlists'), api('/albums?sort=recent'), api('/artists'), api('/liked')]);
    const f = route.params.get('f') || 'all';
    let items = '';
    if (f === 'all' || f === 'playlists') {
      items += playlistCardLiked(liked.length);
      items += pls.map(playlistCard).join('');
    }
    if (f === 'all' || f === 'albums') items += albums.map(albumCard).join('');
    if (f === 'all' || f === 'artists') items += artists.map(artistCard).join('');
    const chip = (k, l) => `<a class="chip ${f === k ? 'active' : ''}" href="#/library?f=${k}">${l}</a>`;
    view.innerHTML = `<div class="view-inner">
      <div style="display:flex;align-items:center;justify-content:space-between"><h1 class="page-title">A tua biblioteca</h1>
      <button class="ghost-btn" data-action="new-playlist">+ Playlist</button></div>
      <div class="filters">${chip('all', 'Tudo')}${chip('playlists', 'Playlists')}${chip('albums', 'Álbuns')}${chip('artists', 'Artistas')}<a class="chip" href="#/songs">Músicas</a></div>
      <div class="grid">${items}</div></div>`;
  },

  async album(id) {
    const a = await api(`/albums/${id}`);
    const ctx = { key: `album:${id}`, label: a.title, href: `#/album/${id}` };
    const src = a.has_cover ? coverUrl(id) : null;
    view.innerHTML = `
      <div class="hero">${art(id, a.has_cover, 'hero-cover')}<div style="min-width:0">
        <div class="kind">Álbum</div><h1 class="${a.title.length > 24 ? 'long' : ''}">${esc(a.title)}</h1>
        <div class="sub"><a class="ar-link" href="#/artist/${a.artist_id}">${esc(a.artist)}</a>${a.year ? `<span class="dot">${esc(a.year)}</span>` : ''}
        <span class="dot">${plural(a.track_count, 'música', 'músicas')}, ${fmtLong(a.duration)}</span></div></div></div>
      <div class="action-bar">
        <button class="play-big" data-action="play-ctx" data-play-ctx="${ctx.key}">${icon('play')}</button>
        <button class="icon-btn ${P.shuffle ? 'on' : ''}" data-action="shuffle-ctx" data-key="${ctx.key}" title="Aleatório">${icon('shuffle')}</button>
        ${offBtn(a.tracks)}${addBtn}
        <button class="icon-btn" data-action="list-menu" title="Mais opções">${icon('more')}</button>
      </div>
      <div class="content">${trackTable(a.tracks, ctx, { album: false, cover: false, numbers: 'track', discs: true })}
        ${a.more.length ? section(`Mais de ${a.artist}`, `<div class="grid row">${a.more.map(albumCard).join('')}</div>`, `#/artist/${a.artist_id}`) : ''}
      </div>`;
    heroColor(src);
  },

  async top(refresh) {
    view.innerHTML = `<div class="view-inner"><h1 class="page-title">Top 100 Global</h1><div class="label">A juntar os rankings do Spotify, da Apple Music e do Deezer…</div></div>`;
    let d; try { d = await api('/charts/global' + (TOP.refresh ? '?refresh=1' : '')); } catch (e) { view.innerHTML = `<div class="view-inner"><h1 class="page-title">Top 100 Global</h1><div class="label">${esc(e.message)}</div></div>`; return; }
    TOP.refresh = false;
    if (route.name !== 'top') return;
    dl.tracks = d.tracks; TOP.data = d;
    const have = d.tracks.filter((t) => t.in_library).length, missing = d.tracks.filter((t) => !t.in_library && !t.pending && t.id);
    const src = Object.entries(d.sources).map(([k, v]) => `<a href="${v.url}" target="_blank" rel="noopener" class="src-chip src-${k}">${esc(v.name)}</a>`).join('');
    const badge = (k, pos) => pos ? `<span class="src-pos src-${k}" title="${esc(d.sources[k]?.name || k)}: ${pos}.º">${k[0].toUpperCase()}${pos}</span>` : '';
    view.innerHTML = `
      <div class="hero top-hero"><div class="top-badge"><b>100</b><small>GLOBAL</small></div><div style="min-width:0">
        <div class="kind">Ranking mundial</div><h1>Top 100 Global</h1>
        <div class="sub">As músicas mais tocadas no mundo agora, juntando os três rankings oficiais. Atualizado ${new Date(d.updated * 1000).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</div>
        <div class="src-chips">${src}</div></div></div>
      <div class="action-bar">
        <button class="play-big" data-action="top-play" title="Tocar as que tenho" ${have ? '' : 'disabled'}>${icon('play')}</button>
        <div class="top-stats"><b>${have}</b> na biblioteca · <b>${missing.length}</b> por descarregar</div>
        ${missing.length ? `<button class="primary-btn sm" data-action="top-dl">${icon('download')} Descarregar as ${missing.length} que faltam</button>` : ''}
        <button class="ghost-btn sm" data-action="top-refresh">${icon('refresh')} Atualizar</button>
      </div>
      <div class="content"><div class="dl-list top-list">${d.tracks.map((t, i) => `<div class="top-row"><span class="top-rank ${i < 3 ? 'p' + (i + 1) : ''}">${t.rank}</span>
        ${t.in_library ? dlRow(t, i).replace('<span class="dl-state ok"', `<button class="dl-btn ok" data-action="top-one" data-i="${i}">${icon('play')}<span>Tocar</span></button><span hidden class="dl-state ok"`) : dlRow(t, i)}
        <span class="top-src">${badge('spotify', t.sources.spotify)}${badge('apple', t.sources.apple)}${badge('deezer', t.sources.deezer)}</span></div>`).join('')}</div>
        <p class="dl-hint" style="margin-top:18px">Como é calculado: cada música ganha pontos pela posição em cada ranking (Spotify Top 50 Global, Apple Music Top 100: Global e Deezer Top Mundial) e um bónus por estar em mais de uma plataforma. Atualiza sozinho a cada 6 horas.${Object.keys(d.errors || {}).length ? ` Agora sem: ${Object.keys(d.errors).join(', ')}.` : ''}</p>
      </div>`;
    view.style.setProperty('--hero', '#4100f5');
    markPreview?.();
  },

  async genres() {
    const gs = await api('/genres');
    view.innerHTML = `<div class="view-inner"><h1 class="page-title">Géneros</h1>
      ${gs.length ? `<div class="genre-grid">${gs.map(genreTile).join('')}</div>` : '<div class="label">Ainda não há músicas na biblioteca.</div>'}
      <p class="dl-hint" style="margin-top:20px">Cada música é arrumada numa família de géneros a partir das etiquetas do ficheiro e do Deezer. As músicas novas são organizadas sozinhas, poucos segundos depois do download.</p></div>`;
  },

  async genre(name) {
    name = decodeURIComponent(name);
    const g = await api(`/genres/${encodeURIComponent(name)}`);
    const c = genreColor(name);
    const ctx = { key: `genre:${name}`, label: name, href: `#/genre/${encodeURIComponent(name)}` };
    view.innerHTML = `
      <div class="hero genre-hero" style="--hero:${c}"><div class="genre-badge" style="background:${c};color:${genreInk(c)}">${icon('note')}</div><div style="min-width:0">
        <div class="kind">Género</div><h1 class="${name.length > 20 ? 'long' : ''}">${esc(name)}</h1>
        <div class="sub">${plural(g.track_count, 'música', 'músicas')}<span class="dot">${plural(g.artists.length, 'artista', 'artistas')}</span></div></div></div>
      <div class="action-bar">
        <button class="play-big" data-action="play-ctx" data-play-ctx="${esc(ctx.key)}">${icon('play')}</button>
        <button class="icon-btn ${P.shuffle ? 'on' : ''}" data-action="shuffle-ctx" data-key="${esc(ctx.key)}" title="Aleatório">${icon('shuffle')}</button>
      </div>
      <div class="content">
        ${g.artists.length ? section('Artistas', `<div class="grid row">${g.artists.map(artistCard).join('')}</div>`) : ''}
        ${g.albums.length ? section('Lançamentos mais recentes', `<div class="grid row">${g.albums.map(albumCard).join('')}</div>`) : ''}
        ${section('Músicas, das mais novas para as mais antigas', trackTable(g.tracks.slice(0, 300), ctx))}
      </div>`;
    view.style.setProperty('--hero', c);
    $('#topbar').style.setProperty('--topbar-bg', `color-mix(in srgb, ${c} 45%, #121118)`);
  },

  async artist(id) {
    const a = await api(`/artists/${id}`);
    const ctx = { key: `artist:${id}`, label: a.name, href: `#/artist/${id}` };
    const g0 = a.genres?.[0];
    view.innerHTML = `
      <div class="hero artist-hero" id="artist-hero">
        <div class="ah-photo">${artistArt(a, 'hero-cover')}</div>
        <div style="min-width:0">
          <div class="kind">Artista${g0 ? ` · <a class="genre-mark" href="#/genre/${encodeURIComponent(g0)}" style="--gc:${genreColor(g0)}">${esc(g0)}</a>` : ''}</div>
          <h1 class="${a.name.length > 24 ? 'long' : ''}">${esc(a.name)}</h1>
          <div class="sub">${plural(a.track_count, 'música', 'músicas')} na biblioteca${a.plays ? `<span class="dot">${plural(a.plays, 'reprodução', 'reproduções')}</span>` : ''}<span class="dot" id="ah-fans"></span></div>
          ${a.genres?.length > 1 ? `<div class="genre-chips">${a.genres.slice(1).map((g) => `<a href="#/genre/${encodeURIComponent(g)}" style="--gc:${genreColor(g)}">${esc(g)}</a>`).join('')}</div>` : ''}
        </div></div>
      <div class="action-bar">
        <button class="play-big" data-action="play-ctx" data-play-ctx="${ctx.key}" title="Tocar">${icon('play')}</button>
        ${a.track_count ? `<button class="glass-pill" data-action="artist-radio" data-id="${id}" data-name="${esc(a.name)}" title="Todas as músicas de ${esc(a.name)} em ordem aleatória, misturando os álbuns">${icon('radio')}<span>Rádio de ${esc(a.name)}</span></button>` : ''}
        ${a.top_tracks.length ? addBtn : ''}
        <button class="glass-pill" data-action="download-more" data-q="${esc(a.name)}">${icon('download')}<span>Descarregar mais</span></button>
      </div>
      <div class="content">
        <div id="artist-bio"></div>
        ${a.top_tracks.length ? section(a.plays ? 'Mais tocadas' : 'Músicas', trackTable(a.top_tracks, ctx, { head: false })
          + (a.track_count > a.top_tracks.length ? `<button class="glass-pill more-btn" data-action="artist-all" data-id="${id}">Ver todas as ${a.track_count} músicas</button><div id="artist-all"></div>` : '')) : ''}
        ${a.latest ? `<section class="section latest-wrap">
          <a class="latest" href="#/album/${a.latest.id}">${art(a.latest.id, a.latest.has_cover)}
            <div><small>${isNew(a.latest.release_date) ? '<span class="new-tag">Novo</span>' : ''}Último lançamento</small><b>${esc(a.latest.title)}</b>
            <span>${esc(fmtRelease(a.latest.release_date || a.latest.year))} · ${plural(a.latest.track_count, 'música', 'músicas')}</span></div></a>
          <div class="latest-list"><h2>Mais recentes</h2>${trackTable(a.recent_tracks.slice(0, 4), ctx, { head: false, album: false })}</div></section>` : ''}
        <div id="artist-releases"></div>
        ${a.albums.length ? section('Discografia', `<div class="grid">${a.albums.map(albumCard).join('')}</div>`) : ''}
        ${a.appears_on.length ? section('Aparece em', `<div class="grid row">${a.appears_on.map(albumCard).join('')}</div>`) : ''}
      </div>`;
    heroColor(a.cover_album ? coverUrl(a.cover_album) : null);
    loadArtistReleases(id);
    // foto do artista e resumo da história
    api(`/artists/${id}/info`).then((inf) => {
      if (route.name !== 'artist' || route.arg !== String(id)) return;
      if (inf.photo) {
        $('#artist-hero .ah-photo').innerHTML = `<img class="hero-cover round" src="${esc(inf.photo)}" alt="">`;
        $('#artist-hero').style.setProperty('--ah-bg', `url("${inf.photo}")`); $('#artist-hero').classList.add('has-photo');
      }
      if (inf.fans) $('#ah-fans').textContent = `${inf.fans.toLocaleString('pt-PT')} fãs no Deezer`;
      if (inf.bio) $('#artist-bio').innerHTML = `<section class="bio-card glass-card"><div class="bio-head"><b>Sobre ${esc(a.name)}</b>${g0 ? `<a class="genre-mark" href="#/genre/${encodeURIComponent(g0)}" style="--gc:${genreColor(g0)}">${esc(g0)}</a>` : ''}</div>
        <p>${esc(inf.bio)}</p>${inf.bio_url ? `<a class="bio-src" href="${esc(inf.bio_url)}" target="_blank" rel="noopener">Ler mais na Wikipédia ↗</a>` : ''}</section>`;
    }).catch(() => {});
  },

  async playlist(id) {
    const p = await api(`/playlists/${id}`);
    const ctx = { key: `playlist:${id}`, label: p.name, href: `#/playlist/${id}` };
    view.innerHTML = `
      <div class="hero">${playlistArt(p, 'hero-cover')}<div style="min-width:0">
        <div class="kind">Playlist</div><h1 class="${p.name.length > 24 ? 'long' : ''}" data-action="pl-edit" style="cursor:pointer">${esc(p.name)}</h1>
        ${p.description ? `<p class="hero-desc">${esc(p.description)}</p>` : ''}
        <div class="sub"><b>Nano</b><span class="dot">${plural(p.track_count, 'música', 'músicas')}${p.duration ? `, ${fmtLong(p.duration)}` : ''}</span></div>
        ${p.source ? srcBadge(p.source) : ''}</div></div>
      <div class="action-bar">
        ${p.tracks.length ? `<button class="play-big" data-action="play-ctx" data-play-ctx="${ctx.key}">${icon('play')}</button>
        <button class="icon-btn ${P.shuffle ? 'on' : ''}" data-action="shuffle-ctx" data-key="${ctx.key}" title="Aleatório">${icon('shuffle')}</button>` : ''}
        ${p.tracks.length ? offBtn(p.tracks) + addBtn : ''}
        <button class="icon-btn" data-action="pl-menu" title="Mais opções">${icon('more')}</button>
      </div>
      <div class="content">
        ${trackTable(p.tracks, ctx, { removable: true })}
        <section class="section" style="margin-top:32px"><div class="section-head"><h2>${p.tracks.length ? 'Adicionar mais músicas' : 'Vamos encontrar algo para a tua playlist'}</h2></div>
          <div class="search-box" style="width:min(420px,100%);margin-bottom:12px">${icon('search')}<input id="pl-search" type="search" placeholder="Procurar músicas na biblioteca"></div>
          <div id="pl-results"></div></section>
      </div>`;
    view.dataset.pid = id; view._playlist = p;
    const busy = p.source && (p.source.syncing || p.source.pending || p.source.last_status === 'syncing');
    if (busy) plTimer = setTimeout(() => { if (route.name === 'playlist' && route.arg == id) { refreshView(); loadLibrary(); } }, 4000);
    $('#pl-search').addEventListener('input', debounce(async (e) => {
      const q = e.target.value.trim();
      if (!q) { $('#pl-results').innerHTML = ''; return; }
      const r = await api(`/search?q=${encodeURIComponent(q)}`);
      $('#pl-results').innerHTML = r.tracks.slice(0, 10).map((t) => `<div class="tr no-album" data-id="${t.id}">
        <div class="n"></div><div class="main-cell">${art(t.album_id, t.has_cover)}<div style="min-width:0"><div class="tt">${esc(t.title)}</div><div class="ta">${esc(t.artist)}</div></div></div>
        <div></div><button class="ghost-btn" data-action="pl-quick-add" data-tid="${t.id}" style="grid-column:span 1">Adicionar</button></div>`).join('') || '<p class="dl-hint">Sem resultados na biblioteca.</p>';
    }, 250));
    heroColor(p.covers[0] ? coverUrl(p.covers[0]) : null);
  },

  async liked() {
    const tracks = await api('/liked');
    const ctx = { key: 'liked', label: 'Músicas de que gostas', href: '#/liked' };
    view.innerHTML = `
      <div class="hero" style="--hero:#5038a0">${likedArt('hero-cover')}<div><div class="kind">Playlist</div><h1>Músicas de que gostas</h1>
        <div class="sub"><b>Nano</b><span class="dot">${plural(tracks.length, 'música', 'músicas')}</span></div></div></div>
      <div class="action-bar" style="--hero:#5038a0">
        ${tracks.length ? `<button class="play-big" data-action="play-ctx" data-play-ctx="liked">${icon('play')}</button>
        <button class="icon-btn ${P.shuffle ? 'on' : ''}" data-action="shuffle-ctx" data-key="liked">${icon('shuffle')}</button>${offBtn(tracks)}${addBtn}` : ''}</div>
      <div class="content">${tracks.length ? trackTable(tracks, ctx) : `<div class="empty">${icon('heart')}<h3>As músicas de que gostas aparecem aqui</h3><p>Guarda músicas tocando no ícone de coração.</p></div>`}</div>`;
    view.style.setProperty('--hero', '#5038a0'); $('#topbar').style.setProperty('--topbar-bg', '#2d2160');
  },

  async songs() {
    const sort = route.params.get('sort') || 'recent';
    const tracks = await api(`/tracks?limit=2000&sort=${sort}`);
    const chip = (k, l) => `<a class="chip ${sort === k ? 'active' : ''}" href="#/songs?sort=${k}">${l}</a>`;
    view.innerHTML = `<div class="view-inner"><h1 class="page-title">Todas as músicas</h1>
      <div class="filters">${chip('recent', 'Adicionadas recentemente')}${chip('title', 'Título')}${chip('artist', 'Artista')}
      <button class="primary-btn" style="margin-left:auto;padding:6px 18px;font-size:14px" data-action="play-ctx" data-play-ctx="all">Reproduzir tudo</button></div>
      ${trackTable(tracks, { key: 'all', label: 'Todas as músicas', href: '#/songs' })}</div>`;
  },

  async albums() {
    const sort = route.params.get('sort') || 'recent';
    const al = await api(`/albums?sort=${sort}`);
    const chip = (k, l) => `<a class="chip ${sort === k ? 'active' : ''}" href="#/albums?sort=${k}">${l}</a>`;
    view.innerHTML = `<div class="view-inner"><h1 class="page-title">Álbuns</h1>
      <div class="filters">${chip('release', 'Lançamento')}${chip('recent', 'Adicionados')}${chip('title', 'A–Z')}${chip('artist', 'Artista')}</div>
      <div class="grid">${al.map(albumCard).join('')}</div></div>`;
  },

  async artists() {
    const ar = await api('/artists');
    view.innerHTML = `<div class="view-inner"><h1 class="page-title">Artistas</h1><div class="grid">${ar.map(artistCard).join('')}</div></div>`;
  },

  async downloads() {
    view.innerHTML = `<div class="view-inner">
      <h1 class="page-title">Downloads</h1>
      <div id="dl-warn"></div>
      <div id="mon"></div>
      <div class="dl-search">
        <div class="search-box dl-sbox">${icon('search')}<input id="dl-q" type="search" placeholder="Pesquisar música, álbum ou artista…" autocomplete="off" value="${esc(dl.q)}"></div>
        <div class="seg" id="dl-type">${[['track', 'Músicas'], ['album', 'Álbuns'], ['artist', 'Artistas'], ['playlist', 'Playlists']].map(([k, l]) => `<button class="${dl.type === k ? 'active' : ''}" data-action="dl-type" data-type="${k}">${l}</button>`).join('')}</div>
      </div>
      <div id="dl-results"></div>
      <details class="dl-paste" id="dl-paste"><summary>Colar links do Spotify ou uma lista de músicas</summary>
        <form class="dl-box" id="dl-form">
          <p>Cola links do Spotify (faixa, álbum, playlist ou artista) ou escreve "artista - música". Um por linha.</p>
          <textarea id="dl-input" placeholder="https://open.spotify.com/album/…&#10;https://open.spotify.com/playlist/…&#10;Rosalía - Despechá"></textarea>
          <div class="dl-actions"><button class="primary-btn" type="submit">Descarregar</button>
          <span class="dl-hint">Os downloads correm um de cada vez no servidor. Podes fechar esta página.</span></div>
        </form></details>
      <div class="section-head" style="margin-top:32px"><h2>Atividade</h2><a href="javascript:void 0" data-action="dl-clear">Limpar concluídos</a></div>
      <div id="jobs"></div></div>`;
    const pre = route.params.get('q');
    if (pre) {
      if (looksLikeLink(pre)) { $('#dl-input').value = pre; $('#dl-paste').open = true; }
      else { dl.q = pre; dl.view = null; dl.stack = []; $('#dl-q').value = pre; }
    }
    const qEl = $('#dl-q');
    qEl.addEventListener('input', debounce(dlSearch, 350));
    qEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') dlSearch(); });
    $('#dl-form').onsubmit = async (e) => {
      e.preventDefault();
      const lines = $('#dl-input').value.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!lines.length) return;
      const pls = lines.filter(isPlaylistLink), rest = lines.filter((x) => !isPlaylistLink(x));
      $('#dl-input').value = '';
      for (const u of pls) await importPlaylist(u, pls.length === 1 && !rest.length);   // playlists: criadas e sincronizadas
      if (rest.length) {
        const r = await api('/downloads', { json: { query: rest.join('\n') } });
        toast(r.ids.length > 1 ? `${r.ids.length} downloads na fila` : 'Download na fila');
      }
      refreshJobs();
    };
    if (dl.q.length >= 2 && (pre || !dl.items.length) && !dl.view) dlSearch(); else renderDl();
    renderMonitor();
    await refreshJobs();
    dlTimer = setInterval(refreshJobs, 2000);
  },

  async duplicates() {
    view.innerHTML = `<div class="view-inner"><div class="set-wrap"><h1 class="page-title">Músicas repetidas</h1><div class="label">A analisar a biblioteca…</div></div></div>`;
    const [d, trash] = await Promise.all([api('/library/duplicates'), api('/library/trash')]);
    if (route.name !== 'duplicates') return;
    DUP.groups = d.groups;
    const info = (t) => [t.ext ? t.ext.toUpperCase() : '', t.lossless ? 'sem perdas' : t.bitrate ? `${t.bitrate} kbps` : '', t.size ? fmtBytes(t.size) : '', fmt(t.duration)].filter(Boolean).join(' · ');
    const use = (t) => [t.plays ? plural(t.plays, 'reprodução', 'reproduções') : '', t.playlists ? plural(t.playlists, 'playlist', 'playlists') : '', t.liked ? '♥' : ''].filter(Boolean).join(' · ');
    const cards = d.groups.map((g, gi) => `<section class="set-card dup-card" data-g="${gi}">
        <div class="dup-head"><img src="${g.tracks[0].has_cover ? coverUrl(g.tracks[0].album_id) : '/static/icons/icon-192.png'}" alt="" loading="lazy">
          <div><b>${esc(g.title)}</b><small>${esc(g.artist)} · ${g.tracks.length} cópias</small></div></div>
        ${g.tracks.map((t) => `<label class="dup-row ${t.id === g.keep ? 'keep' : ''}">
          <input type="radio" name="dup-${gi}" value="${t.id}" ${t.id === g.keep ? 'checked' : ''}>
          <span class="dup-info"><b>${esc(info(t))}${t.id === g.keep ? ' <em class="dup-tag">sugerida</em>' : ''}${t.exists === false ? ' <em class="dup-tag bad">ficheiro em falta</em>' : ''}</b>
            <small class="mono">${esc(t.path)}</small>${use(t) ? `<small>${esc(use(t))}</small>` : ''}</span>
          <button class="icon-btn" data-action="dup-play" data-g="${gi}" data-tid="${t.id}" title="Ouvir esta cópia">${icon('play')}</button>
          <span class="dup-state">${t.id === g.keep ? 'Fica' : 'Sai'}</span></label>`).join('')}
      </section>`).join('');
    view.innerHTML = `<div class="view-inner"><div class="set-wrap">
      <h1 class="page-title">Músicas repetidas</h1>
      <section class="set-card"><div class="set-row"><div class="lbl">
        <b>${d.groups.length ? `${plural(d.groups.length, 'música aparece', 'músicas aparecem')} mais de uma vez` : 'Não há músicas repetidas'}</b>
        <small>${d.groups.length ? `${plural(d.copies, 'cópia a mais', 'cópias a mais')}, ${fmtBytes(d.bytes)}. Escolhe a cópia que fica em cada música (já vem sugerida a de melhor qualidade). As playlists, os gostos e o histórico passam para ela. As outras vão para a pasta <code>.pobrefy-lixo</code>, dentro da pasta da música, e podes recuperá-las de lá.` : 'Cada música (mesmo título e artista, com duração parecida) só existe uma vez na biblioteca. Versões ao vivo ou remisturas com duração diferente não contam como repetidas.'}</small></div>
        <div class="set-ctl">${d.groups.length ? `<button class="primary-btn sm" data-action="dup-remove" id="dup-go">Remover ${plural(d.copies, 'cópia', 'cópias')}</button>` : ''}<button class="ghost-btn" data-action="dup-rescan">Analisar de novo</button></div></div>
        ${trash.files ? `<div class="set-row"><div class="lbl"><b>Lixo</b><small>${plural(trash.files, 'ficheiro', 'ficheiros')}, ${fmtBytes(trash.bytes)} em <code class="mono">${esc(trash.path)}</code></small></div>
          <div class="set-ctl"><button class="ghost-btn" data-action="dup-empty">Esvaziar lixo</button></div></div>` : ''}
      </section>${cards}</div></div>`;
  },

  async settings() {
    const [{ values: v, options: o }, sys] = await Promise.all([api('/settings'), api('/system')]);
    S = { ...S, ...v };
    const opt = (list, val) => list.map(([k, l]) => `<option value="${k}" ${String(k) === String(val) ? 'selected' : ''}>${l}</option>`).join('');
    const row = (label, hint, ctl, cls = '') => `<div class="set-row ${cls}"><div class="lbl"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><div class="set-ctl">${ctl}</div></div>`;
    const keepQ = !['original', 'flac', 'wav'].includes(v.dl_format);
    const used = sys.disk ? Math.round((sys.disk.used / sys.disk.total) * 100) : 0;
    const gb = (n) => (n / 1024 ** 3 >= 100 ? Math.round(n / 1024 ** 3) : (n / 1024 ** 3).toFixed(1)) + ' GB';
    const structLabels = [['artist_album', 'Artista / Álbum / 01 - Título'], ['artist_flat', 'Artista / Artista - Título'], ['album', 'Álbum / 01 - Título'], ['flat', 'Artista - Título (sem pastas)'], ['custom', 'Personalizada…']];
    const tpl = v.dl_structure === 'custom' ? v.dl_template : o.structures[v.dl_structure];
    const example = tpl.replace('{album-artist}', 'Maré Alta').replace('{artist}', 'Maré Alta').replace('{album}', 'Atlântico')
      .replace('{track-number}', '01').replace('{title}', 'Ondas').replace('{output-ext}', v.dl_format === 'original' ? 'opus' : v.dl_format);
    const usersList = ME?.is_admin ? await api('/users').catch(() => []) : [];
    view.innerHTML = `<div class="view-inner"><div class="set-wrap ${ME && !ME.is_admin ? 'not-admin' : ''}">
      <h1 class="page-title">Configurações</h1>
      ${ME ? `<section class="set-card account-card"><h2>A tua conta</h2>
        <div class="acc-head"><span class="avatar lg" style="--uc:${ME.color || '#c8ff2e'}">${esc((ME.name || ME.username)[0].toUpperCase())}</span>
          <div><b>${esc(ME.name)}</b><small>@${esc(ME.username)}${ME.is_admin ? ' · <span class="badge-adm">Administrador</span>' : ''}</small></div>
          <button class="glass-pill" data-action="logout">Terminar sessão</button></div>
        ${row('Nome', '', `<input class="inp" id="acc-name" value="${esc(ME.name)}" maxlength="40"><button class="ghost-btn" data-action="acc-save-name">Guardar</button>`)}
        ${row('Palavra-passe', 'Pelo menos 6 caracteres. Ao mudar, as sessões abertas noutros dispositivos terminam.', `<button class="ghost-btn" data-action="acc-pass">Mudar palavra-passe</button>`)}
      </section>` : ''}
      ${ME?.is_admin ? `<section class="set-card users-card"><h2>Utilizadores</h2>
        <p class="set-note">Cada pessoa tem os seus gostos, playlists, histórico, estatísticas e dispositivos. A biblioteca de música e os downloads são partilhados.</p>
        <div class="user-list">${usersList.map((u) => `<div class="user-row">
          <span class="avatar" style="--uc:${u.color || '#c8ff2e'}">${esc((u.name || u.username)[0].toUpperCase())}</span>
          <div class="u-info"><b>${esc(u.name)}${u.id === ME.id ? ' <em>(tu)</em>' : ''}</b><small>@${esc(u.username)}${u.is_admin ? ' · Administrador' : ''} · ${plural(u.playlists, 'playlist', 'playlists')} · ${plural(u.likes, 'gosto', 'gostos')}${u.last_login ? ` · entrou ${ago(u.last_login)}` : ' · nunca entrou'}</small></div>
          ${u.id !== ME.id ? `<button class="glass-btn sm" data-action="user-edit" data-uid="${u.id}" title="Editar">${icon('more')}</button>` : ''}
        </div>`).join('')}</div>
        <button class="primary-btn sm" data-action="user-new">${icon('plus')} Criar utilizador</button>
      </section>` : ''}
      ${ME && !ME.is_admin ? '<p class="set-note ro-note">As definições abaixo são do servidor e só o administrador as pode mudar.</p>' : ''}

      <section class="set-card"><h2>Reprodução</h2>
        ${row('Crossfade', volumeSupported
          ? 'Mistura o fim de uma música com o início da seguinte. Com 0 fica desligado.'
          : 'O iPhone/iPad não deixa o browser controlar o volume, por isso aqui não há mistura. Mas a música seguinte já está carregada e o silêncio no fim e no início é saltado: passa de uma para a outra sem pausas.',
          `<input type="range" class="rng" min="0" max="12" step="1" value="${v.crossfade}" data-set="crossfade" ${volumeSupported ? '' : 'disabled'}><span class="rng-val" id="cf-val">${v.crossfade ? v.crossfade + ' s' : 'Desligado'}</span>`)}
        ${row('Retomar no carro', 'Quando ligas o telemóvel ao CarPlay ou a um Bluetooth e a música tinha parado sozinha (por teres desligado), volta a tocar exatamente onde estava. O botão play do carro também continua a mesma música no mesmo segundo.',
          `<input type="checkbox" class="chk" data-set="car_resume" ${v.car_resume ? 'checked' : ''}>`)}
        ${row('Reprodução contínua (rádio automática)', 'Quando a fila acaba, a música não para: o nPlay continua com músicas do mesmo género e do mesmo artista, e das playlists onde elas estão. As tuas mais tocadas aparecem mais vezes, em ordem aleatória e sem repetir o que acabou de tocar. Desliga-se com "repetir" ativo.',
          `<input type="checkbox" class="chk" data-set="autoplay" ${v.autoplay ? 'checked' : ''}>`)}
      </section>

      <section class="set-card"><h2>Novos lançamentos</h2>
        ${row('Avisar quando um artista teu lançar música', 'De 12 em 12 horas o nPlay vê no Deezer se os artistas da tua biblioteca lançaram algo novo nos últimos 45 dias. Os lançamentos aparecem no início com "Ouvir agora".',
          `<input type="checkbox" class="chk" data-set="rel_notify" ${v.rel_notify ? 'checked' : ''}>`)}
        ${row('Descarregar os lançamentos automaticamente', 'Assim que um lançamento novo é encontrado, entra logo na fila de downloads (fica pronto a ouvir sem fazeres nada).',
          `<input type="checkbox" class="chk" data-set="rel_auto" ${v.rel_auto ? 'checked' : ''}>`)}
        ${row('Procurar agora', 'Verifica já todos os artistas (demora 1–3 minutos; os resultados aparecem no início).', `<button class="ghost-btn" data-action="rel-check">Procurar</button>`)}
      </section>

      <section class="set-card"><h2>Vídeos curtos</h2>
        ${row('Gerar vídeos curtos automaticamente', `O Spotify não partilha os seus Canvas. O nPlay cria um parecido: 8 segundos do videoclipe oficial no YouTube, sem som, na vertical e em loop. Vídeos parados (lyric videos, capas fixas) são ignorados e aí a capa anima-se sozinha. Também podes pôr o teu: <code>canvas.mp4</code> na pasta do álbum ou <code>Título.canvas.mp4</code> ao lado da música.`,
          `<input type="checkbox" class="chk" data-set="canvas_auto" ${v.canvas_auto ? 'checked' : ''}>`)}
        ${row('Na biblioteca', `${sys.canvas.ok} músicas com vídeo · ${sys.canvas.none} sem videoclipe utilizável${sys.canvas.queued ? ` · ${sys.canvas.queued} na fila` : ''}. Os vídeos novos são criados quando tocas uma música e depois de cada download.`,
          `<button class="ghost-btn" data-action="canvas-all">Gerar para toda a biblioteca</button>`)}
      </section>

      <section class="set-card"><h2>Playlists sincronizadas</h2>
        ${row('Verificar as playlists originais', `Cola o link de uma playlist do Spotify ou do Deezer em Downloads (ou em + Importar). O nPlay cria a playlist, descarrega só o que falta e fica a vigiá-la: músicas novas entram, as removidas saem. ${sys.synced ? plural(sys.synced, 'playlist sincronizada', 'playlists sincronizadas') + '.' : ''}`,
          `<select class="sel" data-set="pl_sync_hours">${opt([[1, 'A cada hora'], [3, 'A cada 3 horas'], [6, 'A cada 6 horas'], [12, 'A cada 12 horas'], [24, 'Uma vez por dia']], v.pl_sync_hours)}</select>`)}
      </section>

      <section class="set-card"><h2>Biblioteca</h2>
        ${row('Pasta da música', 'Definida no <code>docker-compose.yml</code> (volume <code>:/music</code>). Para mudar de pasta, altera o volume e corre <code>docker compose up -d</code>.',
          `<code class="mono path">${esc(sys.music_dir)}</code>`, 'stack')}
        ${sys.disk ? row('Espaço no disco', `${gb(sys.disk.free)} livres de ${gb(sys.disk.total)}`, `<div class="disk"><div style="width:${used}%"></div></div><span class="rng-val">${used}%</span>`) : ''}
        ${row('Na biblioteca', `${plural(sys.library.tracks, 'música', 'músicas')} · ${plural(sys.library.albums, 'álbum', 'álbuns')} · ${plural(sys.library.artists, 'artista', 'artistas')}`,
          `<button class="ghost-btn" data-action="set-rescan">Atualizar agora</button><button class="ghost-btn" data-action="set-rescan-full" title="Volta a ler as etiquetas de todos os ficheiros">Leitura completa</button>`)}
        ${row('Verificar a pasta automaticamente', 'Apanha ficheiros que copies à mão para a pasta de música.',
          `<select class="sel" data-set="auto_scan_min">${opt([[0, 'Nunca'], [15, 'A cada 15 minutos'], [60, 'A cada hora'], [360, 'A cada 6 horas'], [1440, 'Uma vez por dia']], v.auto_scan_min)}</select>`)}
        ${row('Músicas repetidas', 'Procura músicas que existem mais de uma vez (mesmo título e artista, com duração parecida), mostra a qualidade de cada cópia e deixa-te escolher o que eliminar.',
          `<a class="ghost-btn" href="#/duplicates">Analisar</a>`)}
        ${row('Letras', `${sys.lyrics.with_lyrics} de ${sys.lyrics.tracks} músicas têm letra (${sys.lyrics.synced} sincronizadas). As letras são procuradas ao tocar e depois de cada download, no LRCLIB.`,
          `<button class="ghost-btn" data-action="set-lyrics">Procurar letras em falta</button>`)}
      </section>

      <section class="set-card"><h2>Downloads</h2>
        ${row('Subpasta de destino', `Dentro da pasta da música. Deixa vazio para guardar na raiz.<br>Os downloads vão para <code class="mono">${esc(sys.download_dir)}</code>`,
          `<input class="txt" data-set="dl_subfolder" value="${esc(v.dl_subfolder)}" placeholder="(raiz)" maxlength="120" spellcheck="false">`)}
        ${row('Estrutura das pastas', `Exemplo: <code class="mono">${esc(example)}</code>`,
          `<select class="sel" data-set="dl_structure">${opt(structLabels, v.dl_structure)}</select>`)}
        ${v.dl_structure === 'custom' ? row('Modelo personalizado', 'Variáveis do spotDL: <code>{artist}</code> <code>{album-artist}</code> <code>{album}</code> <code>{title}</code> <code>{track-number}</code> <code>{year}</code>. Tem de acabar em <code>{output-ext}</code>.',
          `<input class="txt wide" data-set="dl_template" value="${esc(v.dl_template)}" spellcheck="false">`, 'stack') : ''}
        ${row('Cookies do YouTube', `Alguns vídeos dão "Please sign in" porque o YouTube desconfia de servidores. Com os cookies de uma conta YouTube (pode ser uma conta secundária) esses downloads passam a funcionar. No computador: extensão <b>Get cookies.txt LOCALLY</b> → abre youtube.com com a sessão iniciada → exporta → envia aqui. ${sys.cookies ? `<b>Ativos</b> desde ${new Date(sys.cookies * 1000).toLocaleDateString('pt-PT')}.` : 'Ainda não enviados.'}`,
          `<label class="ghost-btn" style="cursor:pointer">Enviar cookies.txt<input type="file" accept=".txt,text/plain" id="cookies-file" hidden></label>${sys.cookies ? '<button class="ghost-btn" data-action="cookies-del">Remover</button>' : ''}`)}
        ${row('Formato', 'Original guarda o áudio exatamente como vem do YouTube (Opus), sem o converter outra vez: é a melhor qualidade que existe na fonte e ocupa pouco. A fonte já tem perdas, por isso FLAC e WAV só ficam 5 a 10 vezes maiores sem soar melhor. M4A, MP3 e OGG reconvertem.',
          `<select class="sel" data-set="dl_format">${opt([['original', 'Original (melhor qualidade)'], ['m4a', 'M4A (AAC)'], ['mp3', 'MP3'], ['ogg', 'OGG'], ['flac', 'FLAC (sem ganho real)'], ['wav', 'WAV']], v.dl_format)}</select>`)}
        ${keepQ ? row('Qualidade', 'Só conta para os formatos que reconvertem. "Original" não reconverte; acima de 256k quase não há ganho porque a fonte é do YouTube.',
          `<select class="sel" data-set="dl_bitrate">${opt([['disable', 'Original (sem reconverter)'], ['auto', 'Automática'], ['128k', '128 kbps'], ['192k', '192 kbps'], ['256k', '256 kbps'], ['320k', '320 kbps']], v.dl_bitrate)}</select>`) : ''}
        ${row('Capa e letras nos ficheiros', 'A capa do álbum vai sempre embutida. Com isto ligado, o spotDL procura também a letra (sincronizada, quando existir) e grava-a na música e num ficheiro .lrc ao lado.',
          `<input type="checkbox" class="chk" data-set="dl_lyrics" ${v.dl_lyrics ? 'checked' : ''}>`)}
        ${row('Evitar downloads repetidos', `Sempre ligado. Antes de descarregar, o servidor ignora o que já está na biblioteca (mesmo título e artista, com duração parecida), o que já está na fila e o que repetires no mesmo pedido. Links do Spotify passam ainda pelo histórico do spotDL${sys.archive ? ` (${sys.archive} faixas)` : ''}.`,
          `<button class="ghost-btn" data-action="set-archive">Limpar histórico</button>`)}
        ${row('Downloads em simultâneo', 'Faixas descarregadas ao mesmo tempo dentro de cada pedido. Num servidor com 2 GB de RAM, 1 ou 2 é o mais seguro.',
          `<select class="sel" data-set="dl_threads">${opt([[1, '1'], [2, '2'], [3, '3'], [4, '4']], v.dl_threads)}</select>`)}
      </section>

      <section class="set-card"><h2>Offline neste dispositivo</h2>
        ${row('Músicas guardadas', `${plural(Object.keys(OFF.meta).length, 'música', 'músicas')} · ${fmtBytes(offSize())}. Guardam-se no browser deste dispositivo (e não no servidor) para tocares sem internet. No iPhone, instala a app no ecrã principal para o sistema não apagar a cache.`,
          `<a class="ghost-btn" href="#/offline">Ver</a><button class="ghost-btn" data-action="off-clear">Apagar tudo</button>`)}
      </section>

      <section class="set-card"><h2>Dispositivos</h2>
        ${row('Nome deste dispositivo', 'É o nome que os outros dispositivos veem quando escolhes onde tocar.', `<span class="mono" style="font-size:13px">${esc(devName())}</span><button class="ghost-btn" data-action="dev-rename">Mudar</button>`)}
        ${row('Ligados agora', R.ok ? (others().length ? others().map((d) => esc(d.name)).join(' · ') : 'Nenhum outro dispositivo. Abre o nPlay noutro ecrã para o controlares daqui (e vice-versa).') : 'Sem ligação ao servidor de dispositivos.', `<span class="rng-val">${others().length}</span>`)}
      </section>

      <section class="set-card"><h2>Sistema</h2>
        ${row('Versões', 'O spotDL e o yt-dlp são o que descarrega a música.', `<span class="dl-hint" id="ver-box">A verificar…</span>`)}
        ${row('Atualizar o yt-dlp', 'Resolve a maioria das falhas de download (o YouTube muda muitas vezes). Também corre sempre que o container arranca.',
          `<button class="ghost-btn" data-action="set-ytdlp" id="btn-ytdlp">Atualizar agora</button>`)}
        ${sys.auth_enabled ? row('Sessão', 'Termina a sessão neste dispositivo.', `<button class="ghost-btn" data-action="logout">Terminar sessão</button>`) : ''}
      </section>
    </div></div>`;
    api('/system/versions').then((vv) => {
      const b = $('#ver-box'); if (b) b.textContent = `spotDL ${vv.spotdl || '—'} · yt-dlp ${vv.ytdlp || '—'}`;
    }).catch(() => { const b = $('#ver-box'); if (b) b.textContent = 'indisponível'; });
  },

  async offline() {
    const tracks = Object.values(OFF.meta).sort((a, b) => b.at - a.at);
    view.innerHTML = `<div class="view-inner">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap"><h1 class="page-title" style="margin:0">Offline</h1>
      ${tracks.length ? `<button class="primary-btn" data-action="play-offline" style="padding:8px 24px;font-size:15px">Reproduzir tudo</button>` : ''}</div>
      <p class="dl-hint" style="margin:8px 0 20px">${plural(tracks.length, 'música', 'músicas')} guardadas neste dispositivo · ${fmtBytes(offSize())}${navigator.onLine ? '' : ' · <b style="color:var(--green)">sem ligação à internet</b>'}</p>
      ${tracks.length ? trackTable(tracks, { key: 'offline', label: 'Offline', href: '#/offline' }) :
        `<div class="empty">${icon('offline')}<h3>Ainda não guardaste nada offline</h3><p>Abre o menu ••• de uma música, ou o botão de transferência de um álbum ou playlist, e escolhe "Disponibilizar offline". Depois toca mesmo sem internet.</p></div>`}
    </div>`;
  },
};
const addBtn = `<button class="icon-btn" data-action="add-ctx" title="Adicionar tudo a uma playlist">${icon('addpl')}</button>`;
const offBtn = (ts) => `<button class="icon-btn ${ts.length && ts.every((t) => isOff(t.id)) ? 'on' : ''}" data-action="offline-ctx" title="Disponível offline">${icon('offline')}</button>`;
function playlistCardLiked(n) {
  return card({ href: '#/liked', artHtml: likedArt(), title: 'Músicas de que gostas', sub: `Playlist • ${plural(n, 'música', 'músicas')}`, playCtx: 'liked' });
}

// ------------------------------------------------------------------ Downloads: pesquisa + prévia
const dl = { q: '', type: 'track', items: [], view: null, stack: [], seq: 0, error: '', loading: false, tracks: [], albums: [], queued: new Set() };
const looksLikeLink = (q) => /^(https?:\/\/|spotify:)/i.test(String(q).trim());
const dlImg = (src, cls = '') => (src ? `<img src="${esc(src)}" class="${cls}" loading="lazy" alt="" referrerpolicy="no-referrer">` : `<div class="ph ${cls}">${icon('note')}</div>`);
const dlSkeleton = (n = 6) => `<div class="dl-list">${Array.from({ length: n }, () => '<div class="dl-row"><div class="skel" style="width:48px;height:48px"></div><div class="meta"><div class="skel" style="height:14px;width:40%;margin-bottom:8px"></div><div class="skel" style="height:12px;width:25%"></div></div></div>').join('')}</div>`;

const pv = new Audio(); pv.preload = 'none';
const PV = { key: null, resume: false };
function markPreview() {
  $$('.dl-row').forEach((r) => {
    const on = !!PV.key && r.dataset.key === PV.key;
    r.classList.toggle('pv-on', on);
    const ico = $('.pv-ico', r); if (ico) ico.innerHTML = icon(on ? 'pause' : 'play');
    if (!on) { const b = $('.pv-bar div', r); if (b) b.style.width = '0'; }
  });
}
function stopPreview() {
  if (!PV.key) return;
  PV.key = null;
  pv.pause(); pv.removeAttribute('src'); pv.load();
  markPreview();
  if (PV.resume) { PV.resume = false; audio.play().catch(() => {}); }
}
function togglePreview(t) {
  if (!t || !t.preview) return toast('Esta faixa não tem pré-visualização');
  const key = 't' + (t.id ?? t.preview);
  if (PV.key === key) return stopPreview();
  const keep = PV.resume;
  PV.resume = false; stopPreview();                // para a anterior sem retomar a música principal
  PV.resume = keep || !audio.paused;               // se a música principal tocava, retoma no fim
  if (!audio.paused) { killFade(); audio.pause(); }
  PV.key = key;
  // os links do Deezer expiram 15 min depois de obtidos: o servidor pede sempre um novo
  pv.src = t.id && /dzcdn\.net/.test(t.preview) ? `/api/preview/${t.id}` : t.preview; pv.volume = muted ? 0 : master;
  pv.play().catch(() => { toast('Não foi possível reproduzir a pré-visualização'); stopPreview(); });
  markPreview();
}
pv.addEventListener('ended', stopPreview);
pv.addEventListener('timeupdate', () => {
  const f = pv.duration ? pv.currentTime / pv.duration : 0;
  $$('.dl-row.pv-on .pv-bar div').forEach((d) => { d.style.width = f * 100 + '%'; });
});

async function dlSearch() {
  const input = $('#dl-q'); if (!input) return;
  const q = input.value.trim();
  if (isPlaylistLink(q)) { input.value = ''; return importPlaylist(q); }
  if (looksLikeLink(q)) {   // um link é para a caixa "Colar links"
    $('#dl-input').value = q; $('#dl-paste').open = true; input.value = ''; dl.q = ''; dl.items = []; dl.view = null; dl.stack = [];
    return renderDl();
  }
  stopPreview();
  dl.q = q; dl.view = null; dl.stack = []; dl.error = '';
  if (q.length < 2) { dl.items = []; dl.loading = false; dl.seq++; return renderDl(); }
  const my = ++dl.seq;
  dl.loading = true; renderDl();
  try {
    const r = await api(`/discover/search?q=${encodeURIComponent(q)}&type=${dl.type}`);
    if (my !== dl.seq) return;
    dl.items = r.items;
  } catch (e) {
    if (my !== dl.seq) return;
    dl.items = []; dl.error = e.message;
  }
  dl.loading = false;
  renderDl();
}

function dlRow(t, i) {
  const key = 't' + t.id;
  const state = t.in_library
    ? `<span class="dl-state ok" title="Já está na biblioteca">${icon('check')}<span>Na biblioteca</span></span>`
    : t.pending || dl.queued.has(key)
      ? `<span class="dl-state">${icon('check')}<span>Na fila</span></span>`
      : `<button class="dl-btn" data-action="dl-track" data-i="${i}">${icon('download')}<span>Descarregar</span></button>`;
  return `<div class="dl-row" data-key="${key}">
    <button class="pv-btn" data-action="pv" data-i="${i}" ${t.preview ? '' : 'disabled'} aria-label="Pré-ouvir ${esc(t.title)}">${dlImg(t.cover)}<span class="pv-ico">${icon('play')}</span></button>
    <div class="meta"><div class="t">${esc(t.title)}${t.explicit ? ' <span class="tag-e" title="Conteúdo explícito">E</span>' : ''}</div>
      <div class="s"><span class="ar-link" role="link" tabindex="0" data-dz-artist="${esc(t.artist)}" data-dz-id="${t.artist_id || ''}">${esc(t.artist)}</span>${t.album ? ' · ' + esc(t.album) : ''}</div></div>
    <span class="dur">${fmt(t.duration)}</span>${state}<div class="pv-bar"><div></div></div></div>`;
}
const dlAlbumCard = (a, i) => `<div class="card dl-card" data-action="dl-open" data-kind="album" data-id="${a.id}">
  <div class="art">${dlImg(a.cover)}</div><div class="t">${esc(a.title)}</div>
  <div class="s">${esc(a.artist)}${a.year ? ' · ' + esc(a.year) : ''}${a.kind === 'single' ? ' · Single' : a.kind === 'ep' ? ' · EP' : ''}</div>
  <button class="dl-btn sm" data-action="dl-album-card" data-i="${i}">${icon('download')}<span>Descarregar</span></button></div>`;
const dlPlaylistCard = (p, i) => `<div class="card dl-card" data-action="dl-open" data-kind="playlist" data-id="${p.id}">
  <div class="art">${dlImg(p.cover)}</div><div class="t">${esc(p.title)}</div>
  <div class="s">${p.owner ? esc(p.owner) + ' · ' : ''}${plural(p.tracks || 0, 'música', 'músicas')}</div>
  <button class="dl-btn sm" data-action="dl-pl-import" data-i="${i}">${icon('refresh')}<span>Importar</span></button></div>`;
const dlArtistCard = (a) => `<div class="card dl-card" data-action="dl-open" data-kind="artist" data-id="${a.id}">
  <div class="art">${dlImg(a.picture, 'round')}</div><div class="t">${esc(a.name)}</div><div class="s">Artista${a.fans ? ' · ' + a.fans.toLocaleString('pt-PT') + ' fãs' : ''}</div></div>`;

function renderDl() {
  const box = $('#dl-results'); if (!box) return;
  if (dl.view) return renderDlDetail(box);
  if (dl.loading) box.innerHTML = dl.type === 'track' ? dlSkeleton() : '<div class="grid dl-grid">' + Array.from({ length: 8 }, () => '<div class="card"><div class="skel" style="aspect-ratio:1"></div></div>').join('') + '</div>';
  else if (dl.error) box.innerHTML = `<div class="warn">${esc(dl.error)}</div>`;
  else if (dl.q.length < 2) box.innerHTML = '<p class="dl-intro">Escreve o nome de uma música, álbum ou artista. Cada resultado tem uma pré-visualização de 30 segundos antes de descarregares.</p>';
  else if (!dl.items.length) box.innerHTML = `<div class="empty"><h3>Nada encontrado para "${esc(dl.q)}"</h3><p>Tenta só o nome do artista, ou cola um link do Spotify mais abaixo.</p></div>`;
  else if (dl.type === 'track') { dl.tracks = dl.items; box.innerHTML = `<div class="dl-list">${dl.items.map(dlRow).join('')}</div>`; }
  else if (dl.type === 'album') { dl.albums = dl.items; box.innerHTML = `<div class="grid dl-grid">${dl.items.map(dlAlbumCard).join('')}</div>`; }
  else if (dl.type === 'playlist') { dl.playlists = dl.items; box.innerHTML = `<div class="grid dl-grid">${dl.items.map(dlPlaylistCard).join('')}</div>`; }
  else box.innerHTML = `<div class="grid dl-grid">${dl.items.map(dlArtistCard).join('')}</div>`;
  markPreview();
}
function renderDlDetail(box) {
  const v = dl.view;
  const back = '<button class="ghost-btn dl-back" data-action="dl-back">← Voltar</button>';
  if (v.loading) { box.innerHTML = back + dlSkeleton(5); return; }
  const d = v.data;
  if (v.kind === 'playlist') {
    dl.tracks = d.tracks_list;
    const have = d.tracks_list.filter((t) => t.in_library).length;
    box.innerHTML = `${back}<div class="dl-head">${dlImg(d.cover, 'dl-cover')}<div class="info">
      <div class="kind">Playlist</div><h2>${esc(d.title)}</h2>
      <div class="s">${d.owner ? esc(d.owner) + ' · ' : ''}${plural(d.tracks || d.tracks_list.length, 'música', 'músicas')}${have ? ` · ${have} já na biblioteca` : ''}</div>
      <button class="primary-btn" data-action="dl-pl-import-open">${icon('refresh')} Importar playlist</button>
      <p class="dl-hint" style="margin-top:10px">Cria a playlist no nPlay, descarrega as músicas que faltam (arrumadas por artista) e fica a acompanhar as novidades.</p></div></div>
      <div class="dl-list">${d.tracks_list.map(dlRow).join('')}</div>`;
    markPreview(); return;
  }
  if (v.kind === 'album') {
    dl.tracks = d.tracks_list;
    const missing = d.tracks_list.filter((t) => !t.in_library && !t.pending && !dl.queued.has('t' + t.id)).length;
    box.innerHTML = `${back}<div class="dl-head">${dlImg(d.cover, 'dl-cover')}<div class="info">
      <div class="kind">${d.kind === 'single' ? 'Single' : d.kind === 'ep' ? 'EP' : 'Álbum'}</div><h2>${esc(d.title)}</h2>
      <div class="s">${esc(d.artist)}${d.year ? ' · ' + esc(d.year) : ''} · ${plural(d.tracks_list.length, 'faixa', 'faixas')}</div>
      ${missing ? `<button class="primary-btn" data-action="dl-all">${icon('download')} Descarregar ${missing === d.tracks_list.length ? 'o álbum' : plural(missing, 'faixa em falta', 'faixas em falta')}</button>`
        : '<span class="dl-state ok">' + icon('check') + '<span>Já tens tudo</span></span>'}</div></div>
      <div class="dl-list">${d.tracks_list.map(dlRow).join('')}</div>`;
  } else {
    dl.tracks = d.top; dl.albums = d.albums;
    const missing = d.top.filter((t) => !t.in_library && !t.pending && !dl.queued.has('t' + t.id)).length;
    box.innerHTML = `${back}<div class="dl-head">${dlImg(d.picture, 'dl-cover round')}<div class="info"><div class="kind">Artista</div><h2>${esc(d.name)}</h2>
      ${d.fans ? `<div class="s">${d.fans.toLocaleString('pt-PT')} fãs</div>` : ''}</div></div>
      <div class="section-head"><h2>Populares</h2>${missing ? `<button class="ghost-btn" data-action="dl-all">${icon('download')} Descarregar ${missing === 1 ? 'a faixa em falta' : `as ${missing} em falta`}</button>` : ''}</div>
      <div class="dl-list">${d.top.map(dlRow).join('')}</div>
      ${d.albums.length ? `<div class="section-head" style="margin-top:32px"><h2>Álbuns e singles</h2></div><div class="grid dl-grid">${d.albums.map(dlAlbumCard).join('')}</div>` : ''}`;
  }
  markPreview();
}
async function dlOpen(kind, id) {
  stopPreview();
  if (dl.view && !dl.view.loading) dl.stack.push(dl.view);
  dl.view = { kind, id, loading: true }; renderDl();
  $('#view').scrollTop = 0;
  try { dl.view = { kind, id, data: await api(`/discover/${kind}/${id}`) }; }
  catch (e) { dl.view = dl.stack.pop() || null; dl.error = e.message; toast(e.message); }
  renderDl();
}
async function dlQueue(tracks, label) {
  const todo = tracks.filter((t) => !t.in_library && !t.pending && !dl.queued.has('t' + t.id));
  if (!todo.length) return toast('Já tens estas músicas (ou já estão na fila)');
  // o servidor volta a verificar tudo (biblioteca, fila, repetidas) e devolve o que ignorou
  const r = await api('/downloads', { json: { items: todo.map((t) => ({ artist: t.artist, title: t.title, duration: t.duration, id: t.id })), label } });
  const skip = new Map(r.skipped.map((x) => [x.title + '|' + x.artist, x.why]));
  todo.forEach((t) => {
    const why = skip.get(t.title + '|' + t.artist);
    if (why === 'library') t.in_library = true; else if (why === 'pending') t.pending = true; else dl.queued.add('t' + t.id);
  });
  const extra = r.skipped.length ? ` · ${r.skipped.length} ignorada${r.skipped.length > 1 ? 's' : ''} (já existiam)` : '';
  toast(r.queued ? `${r.queued} ${r.queued === 1 ? 'música' : 'músicas'} na fila${extra}` : `Nada a descarregar: ${r.skipped.length === 1 ? 'já existia' : 'já existiam'}`);
  renderDl(); refreshJobs();
}

// ------------------------------------------------------------------ Configurações
async function saveSetting(key, val) {
  try {
    const r = await api('/settings', { method: 'PUT', json: { [key]: val } });
    S = { ...S, ...r.values }; toast('Guardado');
  } catch (err) { if (err.message !== 'auth') toast(err.message); }
  if (route.name === 'settings') { const y = view.scrollTop; view.classList.add('quiet'); await VIEWS.settings(); view.scrollTop = y; }
}
view.addEventListener('input', (e) => {
  const el = e.target.closest('input[data-set="crossfade"]');
  if (el) $('#cf-val').textContent = +el.value ? el.value + ' s' : 'Desligado';
});
view.addEventListener('change', async (e) => {
  if (e.target.id === 'cookies-file') {
    const f = e.target.files?.[0]; if (!f) return;
    try { await api('/settings/cookies', { body: await f.text() }); toast('Cookies do YouTube guardados'); refreshView(); } catch (err) { toast(err.message); }
    return;
  }
  if (e.target.name?.startsWith('dup-')) {               // escolher a cópia que fica
    const card = e.target.closest('.dup-card');
    card.querySelectorAll('.dup-row').forEach((r) => { const k = r.querySelector('input').checked; r.classList.toggle('keep', k); r.querySelector('.dup-state').textContent = k ? 'Fica' : 'Sai'; });
    return;
  }
  const el = e.target.closest('[data-set]'); if (!el) return;
  const key = el.dataset.set;
  const val = el.type === 'checkbox' ? el.checked : el.type === 'range' || ['dl_threads', 'auto_scan_min', 'pl_sync_hours'].includes(key) ? +el.value : el.value;
  saveSetting(key, val);
});

// pesquisa
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
async function searchResults(q) {
  const box = $('#search-results'); if (!box) return;
  if (!q) {
    const tiles = [['#/songs', 'Músicas', '#ff4632'], ['#/albums', 'Álbuns', '#4100f5'], ['#/artists', 'Artistas', '#7f3aef'],
      ['#/liked', 'Gostos', '#f037a5'], ['#/library?f=playlists', 'Playlists', '#0aa88f'], ['#/downloads', 'Downloads', '#2d46b9']];
    box.innerHTML = `<h1 class="page-title">Navegar</h1><div class="browse">${tiles.map(([h, l, c]) => `<a href="${h}" style="background:${c}">${l}</a>`).join('')}</div>`;
    const gs = await api('/genres').catch(() => []);
    if (gs.length && $('#search-results') === box && !$('#search-input').value.trim())
      box.insertAdjacentHTML('beforeend', `<h2 class="page-title sm">Géneros</h2><div class="genre-grid">${gs.map(genreTile).join('')}</div>`);
    return;
  }
  const r = await api(`/search?q=${encodeURIComponent(q)}`);
  if ($('#search-input').value.trim() !== q) return; // resposta antiga
  const nothing = !r.tracks.length && !r.albums.length && !r.artists.length && !r.playlists.length;
  const dlBtn = `<div class="dl-box" style="margin-top:8px"><h2>Não está na biblioteca?</h2><p>Procura "${esc(q)}" no Spotify/YouTube e descarrega para o servidor.</p>
     <button class="primary-btn" data-action="download-more" data-q="${esc(q)}">Descarregar "${esc(q.length > 40 ? q.slice(0, 40) + '…' : q)}"</button></div>`;
  if (/^https?:\/\/(open\.)?spotify\.com\//.test(q) || /^spotify:/.test(q) || isPlaylistLink(q)) {
    box.innerHTML = isPlaylistLink(q)
      ? `<div class="dl-box"><h2>Playlist detetada</h2><p>O nPlay cria esta playlist, descarrega as músicas que faltam e mantém-na sincronizada com a original.</p>
        <button class="primary-btn" data-action="import-pl" data-q="${esc(q)}">Importar e sincronizar</button></div>`
      : `<div class="dl-box"><h2>Link do Spotify detetado</h2><p>Queres descarregar isto para a tua biblioteca?</p>
      <button class="primary-btn" data-action="download-more" data-q="${esc(q)}">Descarregar</button></div>`;
    return;
  }
  if (nothing) { box.innerHTML = `<div class="empty"><h3>Nenhum resultado para "${esc(q)}"</h3><p>Verifica a ortografia ou descarrega-a.</p></div>${dlBtn}`; return; }
  const exactArtist = r.artists.find((a) => a.name.toLowerCase() === q.toLowerCase());
  let top = '';
  if (exactArtist || (r.artists.length && !r.tracks.length)) {
    const a = exactArtist || r.artists[0];
    top = `<div class="top-result" data-href="#/artist/${a.id}">${artistArt(a)}<div class="t">${esc(a.name)}</div><div class="s"><span class="tag" style="margin:0">Artista</span></div>
      <button class="fab" data-action="play-ctx" data-play-ctx="artist:${a.id}">${icon('play')}</button></div>`;
  } else if (r.tracks.length) {
    const t = r.tracks[0], k = registerList(r.tracks, { key: 'search', label: `Pesquisa "${q}"` });
    top = `<div class="top-result" data-action="play-from" data-list="${k}" data-i="0">${art(t.album_id, t.has_cover)}<div class="t">${esc(t.title)}</div>
      <div class="s"><span>${esc(t.artist)}</span><span class="tag">Música</span></div><button class="fab" data-action="play-from" data-list="${k}" data-i="0">${icon('play')}</button></div>`;
  } else if (r.albums.length) {
    const a = r.albums[0];
    top = `<div class="top-result" data-href="#/album/${a.id}">${art(a.id, a.has_cover)}<div class="t">${esc(a.title)}</div><div class="s">${esc(a.artist)}<span class="tag">Álbum</span></div>
      <button class="fab" data-action="play-ctx" data-play-ctx="album:${a.id}">${icon('play')}</button></div>`;
  }
  box.innerHTML = `
    <div class="search-top"><section><div class="section-head"><h2>Melhor resultado</h2></div>${top}</section>
      ${r.tracks.length ? `<section><div class="section-head"><h2>Músicas</h2></div>${trackTable(r.tracks.slice(0, 4), { key: 'search', label: `Pesquisa "${q}"` }, { head: false, album: false })}</section>` : '<div></div>'}</div>
    ${r.tracks.length > 4 ? section('Mais músicas', trackTable(r.tracks.slice(4), { key: 'search2', label: `Pesquisa "${q}"` }, { head: false })) : ''}
    ${r.artists.length ? section('Artistas', `<div class="grid row">${r.artists.map(artistCard).join('')}</div>`) : ''}
    ${r.albums.length ? section('Álbuns', `<div class="grid row">${r.albums.map(albumCard).join('')}</div>`) : ''}
    ${r.playlists.length ? section('Playlists', `<div class="grid row">${r.playlists.map(playlistCard).join('')}</div>`) : ''}
    ${dlBtn}`;
  markPlaying();
}
$('#search-input').addEventListener('input', debounce((e) => {
  const q = e.target.value.trim();
  history.replaceState(null, '', q ? `#/search?q=${encodeURIComponent(q)}` : '#/search');
  route.params = new URLSearchParams(q ? `q=${q}` : '');
  searchResults(q);
}, 220));

// downloads
let dlTimer = null, knownJobs = {};
const ST = { queued: 'Na fila', running: 'A descarregar', done: 'Concluído', partial: 'Parcial', failed: 'Falhou', cancelled: 'Cancelado' };
// ------------------------------------------------------------------ playlists monitorizadas (painel + menu flutuante)
const MON = { data: null, t: 0 };
const fmtIn = (sec) => { if (sec <= 60) return 'agora'; const m = Math.round(sec / 60); if (m < 60) return `${m} min`; const h = Math.floor(m / 60), r = m % 60; return h >= 24 ? `${Math.round(h / 24)} d` : `${h} h${r && h < 6 ? ` ${r}` : ''}`; };
const fmtHours = (h) => (h >= 168 ? '7 dias' : h >= 48 ? `${h / 24} dias` : h === 24 ? '1 dia' : `${h} h`);
function monDial(src, paused) {
  // mostrador: 48 traços à volta, acesos até ao tempo que falta para a próxima atualização
  const now = Date.now() / 1000, total = src.interval * 3600;
  const left = src.next_sync ? Math.max(0, src.next_sync - now) : 0;
  const frac = src.syncing ? 1 : src.next_sync ? 1 - left / total : 1;
  const n = 48, on = Math.round(frac * n);
  let ticks = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2, r1 = 40, r2 = i % 6 === 0 ? 47 : 45;
    const lit = i < on;
    ticks += `<line x1="${50 + r1 * Math.cos(a)}" y1="${50 + r1 * Math.sin(a)}" x2="${50 + r2 * Math.cos(a)}" y2="${50 + r2 * Math.sin(a)}" stroke="${lit ? (i === on - 1 ? '#c8ff2e' : '#fff') : '#ffffff40'}" stroke-width="${i === on - 1 ? 2.4 : 1.6}" stroke-linecap="round"/>`;
  }
  const label = src.syncing ? '<tspan class="spin">↻</tspan>' : !src.enabled || paused ? '❚❚' : src.next_sync ? fmtIn(left) : 'agora';
  return `<svg class="mon-dial ${src.syncing ? 'busy' : ''}" viewBox="0 0 100 100">${ticks}
    <circle cx="50" cy="50" r="31" fill="url(#monDisc)"/><circle cx="50" cy="50" r="27" fill="none" stroke="#c7ccd6" stroke-width="1"/>
    <text x="50" y="${src.syncing ? 57 : 54}" text-anchor="middle" class="mon-dial-t">${label}</text></svg>`;
}
async function renderMonitor() {
  const box = $('#mon'); if (!box) return;
  let d; try { d = await api('/sources'); } catch { return; }
  MON.data = d; MON.t = Date.now();
  if (!$('#mon')) return;
  if (!d.sources.length) { box.innerHTML = ''; return; }
  const active = d.sources.filter((x) => x.enabled).length;
  const busy = d.sources.some((x) => x.syncing);
  box.innerHTML = `<section class="mon glass-card">
    <svg width="0" height="0" style="position:absolute"><defs><radialGradient id="monDisc" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset=".75" stop-color="#e7e9ef"/><stop offset="1" stop-color="#c9ced8"/></radialGradient></defs></svg>
    <header class="mon-head">
      <button class="mon-master ${d.paused ? 'paused' : ''}" data-action="mon-pause-all" title="${d.paused ? 'Retomar a atualização automática' : 'Pausar a atualização automática'}">${icon(d.paused ? 'play' : 'pause')}</button>
      <div class="mon-title"><b>Playlists monitorizadas</b>
        <small>${d.paused ? '<span class="mon-state off">Pausado</span> · nenhuma playlist é atualizada sozinha' : `<span class="mon-state ${busy ? 'busy' : 'on'}">${busy ? 'A atualizar' : 'Ativo'}</span> · ${active} de ${d.sources.length} · a cada ${fmtHours(d.hours)}`}</small></div>
      <button class="glass-pill" data-action="mon-sync-all" title="Atualizar todas agora">${icon('refresh')}<span>Atualizar todas</span></button>
      <button class="glass-btn sm" data-action="mon-menu" data-sid="" title="Parâmetros de atualização">${icon('gear')}</button>
    </header>
    <div class="mon-grid">${d.sources.map((x) => `
      <div class="mon-card ${x.enabled && !d.paused ? '' : 'off'} ${x.last_status === 'error' ? 'err' : ''}" style="--mc:${x.kind === 'spotify' ? '#1ed760' : '#a238ff'}">
        ${monDial(x, d.paused)}
        <div class="mon-info">
          <a class="mon-name" href="#/playlist/${x.playlist_id}">${esc(x.pl_name || x.name || 'Playlist')}</a>
          <div class="mon-src"><span class="mon-kind">${x.kind === 'spotify' ? 'Spotify' : 'Deezer'}</span>${x.custom_interval ? ` · a cada ${fmtHours(x.interval)}` : ''}${x.auto_download ? '' : ' · só lista'}</div>
          <div class="mon-stats"><span><b>${x.matched}</b>/${x.total} na biblioteca</span>${x.pending ? `<span class="pend">${x.pending} a descarregar</span>` : ''}${x.last_added ? `<span class="new">+${x.last_added} novas</span>` : ''}</div>
          <small class="mon-when">${x.syncing ? 'A atualizar agora…' : x.last_status === 'error' ? `Erro: ${esc((x.last_error || '').slice(0, 80))}` : x.last_sync ? `Atualizada ${ago(x.last_sync)}` : 'Ainda não atualizada'}</small>
        </div>
        <div class="mon-acts">
          <button class="glass-btn sm" data-action="mon-toggle" data-sid="${x.id}" data-on="${x.enabled ? 1 : 0}" title="${x.enabled ? 'Pausar esta playlist' : 'Retomar esta playlist'}">${icon(x.enabled ? 'pause' : 'play')}</button>
          <button class="glass-btn sm" data-action="mon-sync" data-sid="${x.id}" title="Atualizar agora" ${x.syncing ? 'disabled' : ''}>${icon('refresh')}</button>
          <button class="glass-btn sm" data-action="mon-menu" data-sid="${x.id}" title="Parâmetros">${icon('more')}</button>
        </div>
      </div>`).join('')}</div></section>`;
}
// menu flutuante (pop-up de vidro) com os parâmetros de atualização
function closeMonPop() { $('#mon-pop')?.remove(); document.removeEventListener('pointerdown', monPopOutside, true); }
function monPopOutside(e) { if (!e.target.closest('#mon-pop') && !e.target.closest('[data-action="mon-menu"]')) closeMonPop(); }
function openMonPop(btn, sid) {
  closeMonPop();
  const d = MON.data; if (!d) return;
  const src = sid ? d.sources.find((x) => x.id === +sid) : null;
  const chips = (cur, attr) => d.options.map((h) => `<button class="pchip ${cur === h ? 'on' : ''}" data-action="mon-set" ${attr} data-h="${h}">${fmtHours(h)}</button>`).join('');
  let html;
  if (!src) {
    html = `<h4>Atualização automática</h4>
      <div class="prow"><span>Estado</span><button class="switch ${d.paused ? '' : 'on'}" data-action="mon-pause-all"><i></i></button></div>
      <label>Verificar todas as playlists a cada</label><div class="pchips">${chips(d.hours, 'data-scope="all"')}</div>
      <p class="phint">Cada playlist pode ter o seu próprio intervalo (botão ⋯ no cartão).</p>
      <button class="primary-btn sm" data-action="mon-sync-all">${icon('refresh')} Atualizar todas agora</button>`;
  } else {
    html = `<h4>${esc(src.pl_name || src.name)}</h4>
      <div class="prow"><span>Monitorizar</span><button class="switch ${src.enabled ? 'on' : ''}" data-action="mon-toggle" data-sid="${src.id}" data-on="${src.enabled ? 1 : 0}"><i></i></button></div>
      <label>Intervalo</label>
      <div class="pchips"><button class="pchip ${src.custom_interval ? '' : 'on'}" data-action="mon-set" data-sid="${src.id}" data-h="0">Igual ao geral (${fmtHours(d.hours)})</button>${chips(src.custom_interval ? src.interval : -1, `data-sid="${src.id}"`)}</div>
      ${src.kind === 'spotify' ? `<label>Fonte da lista</label><div class="pseg">${[['embed', 'Rápida', 'Página pública, até 100'], ['auto', 'Automática', 'Rápida e completa se passar de 100'], ['full', 'Completa', 'spotDL, mais lenta']].map(([k, l, t]) => `<button class="${(src.spotify_mode || 'auto') === k ? 'on' : ''}" data-action="mon-mode" data-sid="${src.id}" data-mode="${k}" title="${t}">${l}</button>`).join('')}</div>` : '<label>Fonte da lista</label><p class="phint">Deezer: API pública (lista completa).</p>'}
      <div class="prow"><span>Descarregar músicas novas</span><button class="switch ${src.auto_download ? 'on' : ''}" data-action="mon-dl" data-sid="${src.id}" data-on="${src.auto_download ? 1 : 0}"><i></i></button></div>
      <div class="plinks"><a href="#/playlist/${src.playlist_id}">Abrir playlist</a><a href="${esc(src.url)}" target="_blank" rel="noopener">Abrir no ${src.kind === 'spotify' ? 'Spotify' : 'Deezer'} ↗</a>
      <button data-action="mon-unlink" data-pid="${src.playlist_id}">Deixar de monitorizar</button></div>`;
  }
  const pop = document.createElement('div');
  pop.id = 'mon-pop'; pop.className = 'mon-pop glass'; pop.innerHTML = html;
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect(), W = Math.min(340, innerWidth - 24);
  pop.style.width = W + 'px';
  const left = Math.min(Math.max(12, r.right - W), innerWidth - W - 12);
  const below = r.bottom + 10 + pop.offsetHeight < innerHeight - 12;
  pop.style.left = left + 'px'; pop.style.top = (below ? r.bottom + 10 : Math.max(12, r.top - pop.offsetHeight - 10)) + 'px';
  pop.style.transformOrigin = `${r.left + r.width / 2 - left}px ${below ? 0 : '100%'}`;
  setTimeout(() => document.addEventListener('pointerdown', monPopOutside, true), 0);
  pop.dataset.sid = sid || '';
}
async function monAfter(sid) { await renderMonitor(); const b = $(`[data-action="mon-menu"][data-sid="${sid || ''}"]`); if ($('#mon-pop') && b) openMonPop(b, sid); }

async function refreshJobs() {
  if (document.hidden) return;                     // separador em segundo plano: não gasta rede nem bateria
  if (Date.now() - MON.t > 15000) renderMonitor();
  let d;
  try { d = await api('/downloads'); } catch { return; }
  checkJobChanges(d.jobs);
  const box = $('#jobs'); if (!box) return;
  $('#dl-warn').innerHTML = (d.spotdl ? '' : '<div class="warn">O spotDL não foi encontrado no servidor. Usa a imagem Docker incluída (já traz spotDL + ffmpeg).</div>')
    + (d.busy ? '<p class="dl-prio"><b>Prioridade às músicas e capas.</b> Letras, vídeos curtos e a organização da biblioteca continuam quando a fila esvaziar. Os teus pedidos passam à frente das playlists monitorizadas.</p>' : '');
  if (!d.jobs.length) { box.innerHTML = '<p class="dl-hint">Sem downloads ainda.</p>'; return; }
  box.innerHTML = d.jobs.map((j) => {
    const pct = j.total ? Math.round(((j.done + j.failed) / j.total) * 100) : 0;
    const active = j.status === 'running' || j.status === 'queued';
    const nq = j.query.split('\n').length;
    const label = j.label || (nq > 1 ? `${nq} músicas` : j.query.replace(/^https?:\/\/open\.spotify\.com\/(intl-\w+\/)?/, 'spotify/').replace(/\?.*$/, ''));
    return `<div class="job"><div class="job-top"><div class="job-q" title="${esc(j.query)}">${esc(label)}</div>
      <span class="job-st ${j.status}">${ST[j.status] || j.status}${j.priority && j.status === 'queued' ? ' · auto' : ''}</span>
      <button class="icon-btn" data-action="dl-cancel" data-id="${j.id}" title="${active ? 'Cancelar' : 'Remover'}">${icon(active ? 'close' : 'trash')}</button></div>
      ${j.status === 'running' || j.status === 'queued' ? `<div class="job-bar ${!j.total ? 'indet' : ''}"><div style="width:${pct}%"></div></div>` : ''}
      <div class="job-meta"><span>${j.total ? `${j.done}/${j.total} faixas` : (j.status === 'queued' ? 'à espera' : j.done ? `${j.done} faixas` : '')}${j.failed ? ` · ${j.failed} com erro` : ''}</span><span>${ago(j.finished_at || j.created_at)}</span></div>
      ${j.log_tail ? `<details><summary>Registo</summary><pre>${esc(j.log_tail)}</pre></details>` : ''}</div>`;
  }).join('');
  // mantém os <details> abertos entre atualizações
  box.querySelectorAll('details').forEach((det, i) => { if (openDetails.has(d.jobs[i]?.id)) det.open = true; det.ontoggle = () => (det.open ? openDetails.add(d.jobs[i].id) : openDetails.delete(d.jobs[i].id)); });
}
const openDetails = new Set();
function checkJobChanges(jobs) {
  let active = 0;
  for (const j of jobs) {
    const prevSt = knownJobs[j.id];
    if (prevSt && (prevSt === 'running' || prevSt === 'queued') && ['done', 'partial'].includes(j.status)) {
      toast(`Download concluído: ${j.done} ${j.done === 1 ? 'faixa' : 'faixas'}`);
      setTimeout(() => { loadLibrary(); if (['home', 'library', 'albums', 'songs'].includes(route.name)) render(); }, 2500);
    }
    knownJobs[j.id] = j.status;
    if (j.status === 'running' || j.status === 'queued') active++;
  }
  const b = $('#dl-badge'); b.hidden = !active; b.textContent = active;
  return active;
}
setInterval(async () => {
  if (document.hidden || route.name === 'downloads' || !Object.values(knownJobs).some((s) => s === 'running' || s === 'queued')) return;
  try { checkJobChanges((await api('/downloads')).jobs); } catch { /* */ }
}, 5000);

// ------------------------------------------------------------------ eventos
document.addEventListener('click', async (e) => {
  const lyLine = e.target.closest('.ly-line');
  if (lyLine) { seekTo(+lyLine.dataset.t); return; }
  const goto = e.target.closest('[data-goto]');
  if (goto) { e.preventDefault(); e.stopPropagation(); if (!$('#now-full').hidden) closeNow(); location.hash = goto.dataset.goto; return; }
  const dza = e.target.closest('[data-dz-artist]');
  if (dza) { e.preventDefault(); e.stopPropagation(); openArtistByName(dza.dataset.dzArtist, dza.dataset.dzId); return; }
  const vb = e.target.closest('[data-vol]');
  if (vb) { e.preventDefault(); e.stopPropagation(); stepVolume(+vb.dataset.vol); return; }
  const mItem = e.target.closest('#menu [data-m], #modal [data-m]');
  if (mItem) { e.preventDefault(); handleMenu(mItem.dataset.m, mItem); return; }
  if (!menu.hidden && !e.target.closest('#menu')) closeMenu();
  if (e.target.id === 'modal') { closeModal(); return; }

  const a = e.target.closest('[data-action]');
  const row = e.target.closest('.tr[data-id]');
  const listEl = e.target.closest('[data-list]');
  const getTrack = () => { const l = lists[listEl?.dataset.list]; return l?.tracks[+row.dataset.i]; };

  if (a) {
    const act = a.dataset.action;
    e.preventDefault(); e.stopPropagation();
    switch (act) {
      case 'toggle': togglePlay(); break;
      case 'next': next(); break;
      case 'prev': prev(); break;
      case 'shuffle': toggleShuffle(); $$('[data-action="shuffle-ctx"]').forEach((b) => b.classList.toggle('on', P.shuffle)); break;
      case 'repeat': cycleRepeat(); break;
      case 'mute': if (R.target) { rc('volume', { v: remoteDev()?.state?.vol ? 0 : 0.8 }); break; } muted = !muted; applyVolume(); updateVolume(); pushState(); break;
      case 'like-current': { const t = uiTrack(); if (t) setLike(t, !t.liked); break; }
      case 'toggle-queue': {
        if (isMobile()) { openQueueSheet(); break; }
        const qp = $('#queue-panel'); qp.hidden = !qp.hidden; $('#btn-queue').classList.toggle('on', !qp.hidden); renderQueue(); break;
      }
      case 'nf-queue': openQueueSheet(); break;
      case 'queue-jump': { const i = +a.dataset.qi; if (i !== P.idx) { if (i > P.idx) P.manual = Math.max(0, P.manual - (i - P.idx)); P.idx = i; load(true); } break; }
      case 'queue-remove': { const i = +a.dataset.qi; P.queue.splice(i, 1); if (i <= P.idx + P.manual && P.manual) P.manual--; renderQueue(); saveState(); break; }
      case 'open-now': {
        const lk = e.target.closest('a.np-title, a.np-artist');
        if (lk && !isMobile()) { location.hash = lk.getAttribute('href'); break; }
        openNow(); break;
      }
      case 'close-now': closeNow(); break;
      case 'nf-lyrics': nowEl.classList.toggle('lyrics-on'); $('#nf-lyr-btn').classList.toggle('on', nowEl.classList.contains('lyrics-on')); break;
      case 'devices': openDevices(e); break;
      case 'offline-ctx': {
        const k = $('#view [data-list]')?.dataset.list; const ts = k && lists[k]?.tracks; if (!ts?.length) break;
        if (ts.every((t) => isOff(t.id))) { if (await confirmModal('Remover do offline?', 'As músicas deixam de estar guardadas neste dispositivo. Continuam no servidor.')) removeOffline(ts.map((t) => t.id)); }
        else saveOffline(ts);
        break;
      }
      case 'play-offline': { const ts = Object.values(OFF.meta).sort((x, y) => y.at - x.at); playList(ts, 0, { key: 'offline', label: 'Offline', href: '#/offline' }); break; }
      case 'off-clear':
        if (await confirmModal('Apagar tudo do offline?', 'Remove as músicas guardadas neste dispositivo. Continuam no servidor.')) { await removeOffline(Object.keys(OFF.meta)); if (route.name === 'settings') render(); }
        break;
      case 'dev-rename': renameDevice(); break;
      case 'add-pl': {
        const t = getTrack(); if (!t) break;
        const multi = SEL.key === listEl?.dataset.list && SEL.set.has(+row.dataset.i) && SEL.set.size > 1;
        pickPlaylist(multi ? selTracks() : [t]); break;
      }
      case 'add-current': { const t = uiTrack(); if (t) pickPlaylist([t]); break; }
      case 'add-ctx': { const k = $('#view .tracks[data-list]')?.dataset.list; if (k && lists[k]) pickPlaylist(lists[k].tracks); break; }
      case 'artist-radio': {   // rádio do artista: todas as músicas dele, aleatórias, misturando os álbuns, em loop
        const all = await api(`/artists/${a.dataset.id}/tracks`);
        playList(all, 0, { key: `artist:${a.dataset.id}`, label: `Rádio de ${a.dataset.name}`, href: `#/artist/${a.dataset.id}`, full: true }, true);
        toast(`Rádio de ${a.dataset.name}: ${all.length} músicas, aleatórias e em loop`); break;
      }
      case 'artist-all': {
        const box = $('#artist-all'); if (!box) break;
        if (box.innerHTML) { box.innerHTML = ''; a.textContent = a.dataset.label; break; }
        const all = await api(`/artists/${a.dataset.id}/tracks`);
        a.dataset.label = a.textContent; a.textContent = 'Mostrar menos';
        box.innerHTML = trackTable(all, { key: `artist:${a.dataset.id}`, label: '', href: `#/artist/${a.dataset.id}`, full: true }, { head: false });
        break;
      }
      case 'save-queue': {
        const ts = P.queue.slice(Math.max(0, P.idx)); if (!ts.length) { toast('A fila está vazia'); break; }
        closeModal(); createPlaylistWith(ts, `Fila de ${new Date().toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' })}`); break;
      }
      case 'sel-play': { const ts = selTracks(); clearSel(); playList(ts, 0, { key: 'sel', label: 'Seleção' }); break; }
      case 'sel-queue': { const ts = selTracks(); clearSel(); addToQueue(ts); break; }
      case 'sel-add': { const ts = selTracks(); clearSel(); pickPlaylist(ts); break; }
      case 'sel-offline': { const ts = selTracks(); clearSel(); saveOffline(ts); break; }
      case 'sel-clear': clearSel(); break;
      case 'canvas-all': { const r = await api('/canvas/generate-all', { json: {} }); toast(r.queued ? `${r.queued} vídeos na fila: vão sendo criados em segundo plano` : 'Não há músicas novas para gerar'); break; }
      case 'dup-play': { const g = DUP.groups[+a.dataset.g]; const t = g?.tracks.find((x) => x.id === +a.dataset.tid); if (t) playList([t], 0); break; }
      case 'dup-rescan': render(); break;
      case 'dup-remove': {
        const plan = DUP.groups.map((g, gi) => { const keep = +($(`input[name="dup-${gi}"]:checked`)?.value || g.keep);
          return { keep, remove: g.tracks.map((t) => t.id).filter((id) => id !== keep) }; });
        const n = plan.reduce((k, g) => k + g.remove.length, 0);
        if (!n || !(await confirmModal(`Remover ${plural(n, 'cópia', 'cópias')}?`, 'As playlists, os gostos e o histórico passam para a cópia que fica. Os ficheiros vão para a pasta .pobrefy-lixo e só são apagados de vez quando esvaziares o lixo.'))) break;
        if (P.queue.length && plan.some((g) => g.remove.includes(current()?.id))) { killFade(); audio.pause(); }
        const r = await api('/library/duplicates/remove', { json: { groups: plan } });
        toast(`${plural(r.removed, 'cópia removida', 'cópias removidas')}${r.skipped ? ` · ${r.skipped} ignorada${r.skipped > 1 ? 's' : ''}` : ''}`);
        loadLibrary(); render(); break;
      }
      case 'dup-empty': {
        const t = await api('/library/trash');
        if (!(await confirmModal('Esvaziar o lixo?', `${plural(t.files, 'ficheiro é apagado', 'ficheiros são apagados')} para sempre (${fmtBytes(t.bytes)}). Não dá para desfazer.`))) break;
        await api('/library/trash/empty', { json: {} }); toast('Lixo esvaziado'); render(); break;
      }
      case 'set-lyrics': await api('/lyrics/prefetch', { json: {} }); toast('A procurar letras em segundo plano…'); break;
      case 'set-archive': if (await confirmModal('Limpar o histórico de downloads?', 'O spotDL esquece o que já descarregou. A pasta e a biblioteca não são afetadas, mas músicas que apagaste podem voltar a ser descarregadas.')) { await api('/downloads/archive/clear', { json: {} }); toast('Histórico limpo'); render(); } break;
      case 'nf-menu': { const t = uiTrack(); if (t) trackMenu(e, [t]); break; }
      case 'like': { const t = getTrack(); if (t) setLike(t, !t.liked); break; }
      case 'track-menu': {
        const t = getTrack(); if (!t) break;
        const opts = row.dataset.entry ? { entry: row.dataset.entry, pid: view.dataset.pid } : {};
        trackMenu(e, [t], opts); break;
      }
      case 'play-from': { const l = lists[a.dataset.list]; if (l) playList(l.tracks, +a.dataset.i, l.ctx); break; }
      case 'play-ctx': playCtx(a.dataset.playCtx).catch((err) => toast(err.message)); break;
      case 'shuffle-ctx': playCtx(a.dataset.key, true).then(() => $$('[data-action="shuffle-ctx"]').forEach((b) => b.classList.add('on'))); break;
      case 'list-menu': {
        const k = $('#view [data-list]')?.dataset.list; if (!k) break;
        trackMenu(e, lists[k].tracks); break;
      }
      case 'pl-menu': {
        const p = view._playlist;
        menuCtx = { tracks: p.tracks, playlist: p };
        const html = `${p.source ? `<button data-m="pl-sync">${icon('refresh')}Sincronizar agora</button>
          <button data-m="pl-src-toggle">${icon(p.source.enabled ? 'pause' : 'play')}${p.source.enabled ? 'Pausar sincronização' : 'Retomar sincronização'}</button>
          <button data-m="pl-unlink">${icon('close')}Deixar de sincronizar</button><hr>` : ''}
          <button data-m="pl-edit">${icon('edit')}Editar detalhes</button>
          ${p.tracks.length ? `<button data-m="queue">${icon('queue')}Adicionar à fila</button>` : ''}
          <hr><button data-m="pl-delete">${icon('trash')}Apagar playlist</button>`;
        isMobile() ? openSheet(html) : openMenu(e.clientX, e.clientY, html);
        menuCtx = { tracks: p.tracks, playlist: p };
        break;
      }
      case 'pl-edit': editPlaylist(view._playlist); break;
      case 'pl-quick-add': {
        await api(`/playlists/${view.dataset.pid}/tracks`, { json: { track_ids: [+a.dataset.tid] } });
        toast('Adicionada à playlist'); const y = view.scrollTop; await render(); view.scrollTop = y; loadLibrary(); break;
      }
      case 'new-playlist': {
        menuCtx = { tracks: [] };
        const html = `<button data-m="pl-create">${icon('plus')}Criar playlist</button><button data-m="pl-import">${icon('refresh')}Importar do Spotify ou Deezer</button>`;
        const r = a.getBoundingClientRect();
        isMobile() ? openSheet(html) : openMenu(r.left, r.bottom + 6, html); break;
      }
      case 'import-pl': importPlaylist(a.dataset.q); break;
      case 'rescan': await api('/scan', { json: {} }); toast('A atualizar a biblioteca…'); pollScan(); break;
      case 'download-more': location.hash = `#/downloads?q=${encodeURIComponent(a.dataset.q)}`; break;
      case 'dl-cancel': await api(`/downloads/${a.dataset.id}`, { method: 'DELETE' }); refreshJobs(); break;
      case 'dl-clear': await api('/downloads/clear', { json: {} }); refreshJobs(); break;
      case 'dl-type': dl.type = a.dataset.type; $$('#dl-type button').forEach((b) => b.classList.toggle('active', b === a)); dlSearch(); break;
      case 'dl-open': dlOpen(a.dataset.kind, a.dataset.id); break;
      case 'dl-pl-import': { e.stopPropagation(); const p = dl.playlists?.[+a.dataset.i]; if (p) importPlaylist(p.url); break; }
      case 'dl-pl-import-open': if (dl.view?.data?.url) importPlaylist(dl.view.data.url); break;
      case 'dl-back': stopPreview(); dl.view = dl.stack.pop() || null; renderDl(); break;
      case 'pv': togglePreview(dl.tracks[+a.dataset.i]); break;
      case 'dl-track': { const t = dl.tracks[+a.dataset.i]; dlQueue([t], `${t.title} — ${t.artist}`).catch((err) => toast(err.message)); break; }
      case 'shazam': e.preventDefault(); openShazam(); break;
      case 'shz-close': closeShazam(); break;
      case 'shz-go': shzListen(); break;
      case 'shz-preview': if (SHZ.result?.track) togglePreview(SHZ.result.track); break;
      case 'shz-play': { const q = await api('/tracks/by-ids', { json: { ids: [SHZ.result.library_id] } }); closeShazam(); playList(q, 0, { key: 'shazam', label: 'Identificada pelo nPlay' }); break; }
      case 'shz-dl': if (SHZ.result?.track) dlQueue([SHZ.result.track], `Identificada: ${SHZ.result.title}`).then(() => { a.innerHTML = `${icon('check')} Na fila`; a.disabled = true; }).catch((err) => toast(err.message)); break;
      case 'shz-hist': {
        const x = SHZ.hist?.[+a.dataset.i]; if (!x) break;
        let t = null; try { t = (await api(`/discover/search?type=track&q=${encodeURIComponent(x.artist + ' ' + x.title)}`)).items?.[0] || null; } catch { /* */ }
        shzShow({ found: true, title: x.title, artist: x.artist, cover: x.cover, track: t, library_id: null });
        break;
      }
      case 'logout': logout(); break;
      case 'user-menu': {
        const r = a.getBoundingClientRect(); menuCtx = { tracks: [] };
        openMenu(r.right - 220, r.bottom + 8, `<div class="menu-head"><b>${esc(ME.name)}</b><small>@${esc(ME.username)}${ME.is_admin ? ' · admin' : ''}</small></div>
          <button data-m="go-account">${icon('gear')}A minha conta</button>${ME.is_admin ? `<button data-m="go-users">${icon('plus')}Criar utilizador</button>` : ''}
          <hr><button data-m="logout">${icon('close')}Terminar sessão</button>`);
        break;
      }
      case 'acc-save-name': { const n = $('#acc-name').value.trim(); if (!n) break; ME = await api(`/users/${ME.id}`, { method: 'PATCH', json: { name: n } }); renderUserChip(); toast('Nome guardado'); refreshView(); break; }
      case 'acc-pass': userForm({ self: true }); break;
      case 'modal-close': closeModal(); break;
      case 'user-del': {
        const uid = +a.dataset.uid; closeModal();
        if (!(await confirmModal('Apagar esta conta?', 'Os gostos, playlists e histórico desta pessoa são apagados. As músicas da biblioteca ficam.'))) break;
        await api(`/users/${uid}`, { method: 'DELETE' }); toast('Conta apagada'); refreshView(); break;
      }
      case 'user-new': userForm({}); break;
      case 'user-edit': { const list = await api('/users'); const u = list.find((x) => x.id === +a.dataset.uid); if (u) userForm({ user: u }); break; }
      case 'mon-pause-all': { const p = !MON.data?.paused; await api('/settings', { method: 'PUT', json: { pl_sync_paused: p } }); S.pl_sync_paused = p; toast(p ? 'Atualização automática pausada' : 'Atualização automática retomada'); monAfter($('#mon-pop')?.dataset.sid); break; }
      case 'mon-sync-all': { const r = await api('/sources/sync-all', { json: {} }); toast(`A atualizar ${plural(r.count, 'playlist', 'playlists')}`); closeMonPop(); setTimeout(renderMonitor, 800); break; }
      case 'mon-sync': await api(`/sources/${a.dataset.sid}/sync`, { json: {} }); toast('A atualizar a playlist…'); setTimeout(renderMonitor, 600); break;
      case 'mon-toggle': await api(`/sources/${a.dataset.sid}`, { method: 'PATCH', json: { enabled: a.dataset.on !== '1' } }); monAfter($('#mon-pop')?.dataset.sid); break;
      case 'mon-dl': await api(`/sources/${a.dataset.sid}`, { method: 'PATCH', json: { auto_download: a.dataset.on !== '1' } }); monAfter(a.dataset.sid); break;
      case 'mon-mode': await api(`/sources/${a.dataset.sid}`, { method: 'PATCH', json: { spotify_mode: a.dataset.mode } }); monAfter(a.dataset.sid); break;
      case 'mon-set':
        if (a.dataset.scope === 'all') await api('/settings', { method: 'PUT', json: { pl_sync_hours: +a.dataset.h } });
        else await api(`/sources/${a.dataset.sid}`, { method: 'PATCH', json: { interval_hours: +a.dataset.h || null } });
        monAfter(a.dataset.sid || ''); break;
      case 'mon-menu': e.stopPropagation(); if ($('#mon-pop') && $('#mon-pop').dataset.sid === (a.dataset.sid || '')) closeMonPop(); else openMonPop(a, a.dataset.sid); break;
      case 'mon-unlink': if (!(await confirmModal('Deixar de monitorizar?', 'A playlist fica na biblioteca como uma playlist normal, mas deixa de receber as músicas novas da original.'))) break;
        await api(`/playlists/${a.dataset.pid}/source`, { method: 'DELETE' }); closeMonPop(); renderMonitor(); break;
      case 'top-play': case 'top-one': {
        const libT = TOP.data.tracks.filter((t) => t.in_library);
        const ids = libT.map((t) => t.library_id);
        const q = await api('/tracks/by-ids', { json: { ids } });
        const start = a.dataset.action === 'top-one' ? Math.max(0, q.findIndex((t) => t.id === dl.tracks[+a.dataset.i].library_id)) : 0;
        playList(q, start, { key: 'top', label: 'Top 100 Global', href: '#/top' }); break;
      }
      case 'top-dl': { const miss = TOP.data.tracks.filter((t) => !t.in_library && !t.pending && t.id); dlQueue(miss, 'Top 100 Global').then(() => refreshView()).catch((err) => toast(err.message)); break; }
      case 'top-refresh': TOP.refresh = true; refreshView(); break;
      case 'rel-play': { const x = NR.items[+a.dataset.i]; if (x) relPlay(x); break; }
      case 'rel-preview': { const x = NR.items[+a.dataset.i]; if (x) relPreview(x); break; }
      case 'rel-dismiss': { const x = NR.items[+a.dataset.i]; if (!x) break; api(`/releases/${x.id}/dismiss`, { json: {} }).then(loadReleases); break; }
      case 'cookies-del': api('/settings/cookies', { method: 'DELETE' }).then(() => { toast('Cookies removidos'); refreshView(); }); break;
      case 'rel-check': api('/releases/check', { json: {} }).then(() => toast('A procurar lançamentos novos… aparecem no início daqui a 1–3 minutos')); break;
      case 'go-home': closeNow(); location.hash = '#/'; break;
      case 'rel-dl': {
        const al = REL.list[+a.dataset.i]; if (!al) break; toast('A obter as faixas…');
        api(`/discover/album/${al.id}`).then((d) => dlQueue(d.tracks_list, `${al.title} — ${al.artist}`)).catch((err) => toast(err.message)); break;
      }
      case 'dl-album-card': {
        const al = dl.albums[+a.dataset.i]; toast('A obter as faixas…');
        api(`/discover/album/${al.id}`).then((d) => dlQueue(d.tracks_list, `${al.title} — ${al.artist}`)).catch((err) => toast(err.message)); break;
      }
      case 'dl-all': {
        const v = dl.view; if (!v || !v.data) break;
        dlQueue(dl.tracks, v.kind === 'album' ? `${v.data.title} — ${v.data.artist}` : `Populares — ${v.data.name}`).catch((err) => toast(err.message)); break;
      }
      case 'set-rescan': case 'set-rescan-full':
        await api(`/scan${act === 'set-rescan-full' ? '?full=true' : ''}`, { json: {} }); toast('A atualizar a biblioteca…'); pollScan(); break;
      case 'set-ytdlp': {
        a.disabled = true; a.textContent = 'A atualizar…';
        try {
          const r = await api('/system/update-ytdlp', { json: {} });
          toast(r.ok ? `yt-dlp atualizado (${r.ytdlp || 'ok'})` : 'A atualização falhou — vê os registos do container');
          const b = $('#ver-box'); if (b) b.textContent = `spotDL ${r.spotdl || '—'} · yt-dlp ${r.ytdlp || '—'}`;
        } catch (err) { toast(err.message); }
        a.disabled = false; a.textContent = 'Atualizar agora'; break;
      }
      case 'logout': await api('/logout', { json: {} }); location.reload(); break;
    }
    return;
  }
  if (row && !e.target.closest('a')) {
    if (isMobile()) { const l = lists[listEl?.dataset.list]; if (l) playList(l.tracks, +row.dataset.i, l.ctx); }
    else selectRow(row, listEl, e);
    return;
  }
  if (SEL.set.size && !e.target.closest('#selbar, #modal, #menu')) clearSel();
  const href = e.target.closest('[data-href]');
  if (href && !e.target.closest('a')) location.hash = href.dataset.href;
});
document.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.tr[data-id]'), listEl = e.target.closest('[data-list]');
  if (!row || !listEl || e.target.closest('button,a')) return;
  const l = lists[listEl.dataset.list]; if (l) playList(l.tracks, +row.dataset.i, l.ctx);
});
document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.tr[data-id]'), listEl = e.target.closest('[data-list]');
  if (!row || !listEl) return;
  const t = lists[listEl.dataset.list]?.tracks[+row.dataset.i]; if (!t) return;
  e.preventDefault();
  if (SEL.key === listEl.dataset.list && SEL.set.has(+row.dataset.i) && SEL.set.size > 1) return trackMenu(e, selTracks());
  trackMenu(e, [t], row.dataset.entry ? { entry: row.dataset.entry, pid: view.dataset.pid } : {});
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeMenu(); closeModal(); closeNow(); clearSel(); return; }   // também dentro de caixas de texto
  if (e.target.matches('input, textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.altKey && e.key === 'ArrowRight') next();
  if (e.altKey && e.key === 'ArrowLeft') prev();
});
$('#lib-chips').addEventListener('click', (e) => {
  const c = e.target.closest('.chip'); if (!c) return;
  libFilter = c.dataset.filter; store.set('libFilter', libFilter); loadLibrary();
});
view.addEventListener('scroll', () => $('#topbar').classList.toggle('solid', view.scrollTop > 64), { passive: true });

function openQueueSheet() {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-card queue-sheet" style="max-height:calc(100dvh - var(--sat) - 40px);overflow:auto;align-self:end;padding-bottom:calc(16px + var(--sab))"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0;flex:1">Fila</h3>
    <button class="ghost-btn" data-action="save-queue">Guardar como playlist</button><button class="icon-btn" onclick="document.getElementById('modal').hidden=true">${icon('close')}</button></div><div class="q-body"></div></div>`;
  m.hidden = false; renderQueue();
}
async function pollScan() {
  for (let i = 0; i < 600; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const s = await api('/scan');
    if (!s.running) { toast(`Biblioteca atualizada: +${s.added} / −${s.removed}`); loadLibrary(); render(); return; }
  }
}


// ------------------------------------------------------------------ Agora a tocar: letra + vídeo curto
const nowEl = $('#now-full');
const nowOpen = () => !nowEl.hidden;
const LY = { id: null, lines: [], plain: null, active: -1, holdUntil: 0, source: null, loaded: false };
const slim = (t) => ({ id: t.id, title: t.title, artist: t.artist, artist_id: t.artist_id, album_id: t.album_id, album: t.album,
  has_cover: t.has_cover, duration: t.duration, track_no: t.track_no, disc_no: t.disc_no, liked: t.liked });

function openNow() { if (!uiTrack()) return; nowEl.hidden = false; markPlaying(); loadExtras(); }
function closeNow() { nowEl.hidden = true; const v = $('#nf-canvas'); v.pause(); }
function setCanvas(url) {
  const v = $('#nf-canvas'), media = $('#nf-media');
  if (url) {
    if (v.getAttribute('src') !== url) v.src = url;
    v.hidden = false; media.classList.add('has-canvas'); nowEl.classList.add('canvas-full');
    if (isPlayingNow() && nowOpen()) v.play().catch(() => {});
  } else { v.pause(); v.removeAttribute('src'); v.load(); v.hidden = true; media.classList.remove('has-canvas'); nowEl.classList.remove('canvas-full'); }
}
async function loadExtras() {
  const t = uiTrack(); if (!t) return;
  if (LY.id === t.id && LY.loaded) return;
  if (LY.id === t.id && !LY.loaded && LY.busy) return;
  LY.id = t.id; LY.lines = []; LY.plain = null; LY.active = -1; LY.loaded = false; LY.busy = true; LY.source = null;
  setCanvas(null); renderLyrics('loading');
  try {
    const r = await api(`/extras/${t.id}`);
    if (LY.id !== t.id) return;
    LY.lines = r.lyrics.synced || []; LY.plain = r.lyrics.plain; LY.source = r.lyrics.source; LY.loaded = true;
    if (isOff(t.id)) store.set('ly.' + t.id, r.lyrics);
    setCanvas(r.canvas && navigator.onLine ? `/api/canvas/${t.id}` : null);
    if (r.canvas_pending) waitCanvas(t.id);
    renderLyrics(); syncLyrics(uiPos(), true);
  } catch (e) {
    const c = store.get('ly.' + t.id, null);        // letra guardada com a música offline
    if (c && LY.id === t.id) { LY.lines = c.synced || []; LY.plain = c.plain; LY.source = c.source; LY.loaded = true; renderLyrics(); syncLyrics(uiPos(), true); }
    else if (LY.id === t.id) renderLyrics(navigator.onLine ? 'error' : 'offline');
  }
  if (LY.id === t.id) LY.busy = false;
}
function renderLyrics(msg) {
  const box = $('#ly-inner'), src = LY.source ? `<div class="ly-src">Letra: ${esc(LY.source)}</div>` : '';
  if (msg === 'loading') box.innerHTML = '<div class="ly-msg">A procurar a letra…</div>';
  else if (msg === 'error') box.innerHTML = '<div class="ly-msg">Não foi possível obter a letra.</div>';
  else if (msg === 'offline') box.innerHTML = '<div class="ly-msg">A letra precisa de ligação à internet.</div>';
  else if (LY.lines.length) box.innerHTML = LY.lines.map((l, i) => `<div class="ly-line" data-i="${i}" data-t="${l.t}">${esc(l.text) || '♪'}</div>`).join('') + src;
  else if (LY.plain) box.innerHTML = `<div class="ly-plain">${esc(LY.plain)}</div>${src}`;
  else box.innerHTML = '<div class="ly-msg">Sem letra para esta música.</div>';
  $('#nf-lyrics').scrollTop = 0;
}
function syncLyrics(pos, jump) {
  if (!LY.lines.length || !nowOpen()) return;
  let lo = 0, hi = LY.lines.length - 1, idx = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (LY.lines[mid].t <= pos + 0.2) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
  if (idx === LY.active && !jump) return;
  LY.active = idx;
  const nodes = $$('.ly-line');
  nodes.forEach((n, i) => { n.classList.toggle('active', i === idx); n.classList.toggle('past', i < idx); });
  const el = nodes[idx], box = $('#nf-lyrics');
  if (el && Date.now() > LY.holdUntil && box.clientHeight) box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: jump ? 'auto' : 'smooth' });
}
for (const ev of ['wheel', 'touchmove']) $('#nf-lyrics').addEventListener(ev, () => { LY.holdUntil = Date.now() + 4000; }, { passive: true });

const RE_PL = /(open\.spotify\.com\/(intl-[\w-]+\/)?playlist\/|spotify:playlist:|deezer\.com\/([a-z]{2}\/)?playlist\/|link\.deezer\.com\/|deezer\.page\.link\/)/i;
const isPlaylistLink = (u) => RE_PL.test(String(u || ''));
let plTimer = 0;
async function importPlaylist(url, go = true) {
  try {
    const r = await api('/playlists/import', { json: { url } });
    toast(r.created ? 'Playlist importada: a ler as músicas e a descarregar o que falta…' : 'Esta playlist já estava sincronizada: a verificar novidades…');
    loadLibrary();
    if (go) location.hash = `#/playlist/${r.playlist_id}`;
  } catch (e) { toast(e.message); }
}
function srcBadge(s) {
  const busy = s.syncing || s.last_status === 'syncing';
  const st = busy ? 'a ler a playlist original…' : s.pending ? `a descarregar ${s.pending}…` : s.last_status === 'error' ? `erro: ${esc(s.last_error || 'falhou')}` : `verificada ${s.last_sync ? ago(s.last_sync) : '—'}`;
  return `<div class="sync-badge ${s.last_status === 'error' ? 'err' : ''} ${busy || s.pending ? 'busy' : ''}">${icon('refresh')}<span>Sincronizada com ${s.kind === 'spotify' ? 'o Spotify' : 'o Deezer'}${s.enabled ? '' : ' (em pausa)'} · ${s.matched} de ${s.total} músicas · ${st}</span></div>`;
}
// o vídeo curto está a ser gerado no servidor: volta a perguntar durante ~2 minutos
function waitCanvas(id, tries = 0) {
  setTimeout(async () => {
    if (LY.id !== id || tries > 30) return;
    try { const r = await api(`/extras/${id}`); if (LY.id !== id) return; if (r.canvas) return setCanvas(`/api/canvas/${id}`); if (!r.canvas_pending) return; } catch { return; }
    waitCanvas(id, tries + 1);
  }, tries ? 4000 : 3000);
}

// ------------------------------------------------------------------ Rádio automática (a música nunca para)
let radioBusy = false;
const canRadio = () => S.autoplay !== false && P.repeat === 'off' && navigator.onLine && !R.target && P.queue.length > 0;
async function extendRadio() {
  if (radioBusy) return false;
  radioBusy = true;
  try {
    const seeds = P.queue.slice(Math.max(0, P.idx - 2), P.idx + 1).map((t) => t.id);
    const exclude = P.queue.slice(-400).map((t) => t.id);
    const r = await api('/radio', { json: { seeds, exclude, n: 20 } });
    if (!r.tracks.length) return false;
    r.tracks.forEach((t) => { t.radio = true; });
    P.queue.push(...r.tracks);
    if (P.original) P.original.push(...r.tracks);
    renderQueue(); saveState(); pushState();
    return true;
  } catch { return false; } finally { radioBusy = false; }
}
async function startRadio(seedTracks, label) {
  const seeds = seedTracks.filter(Boolean).slice(0, 5); if (!seeds.length) return;
  try {
    const r = await api('/radio', { json: { seeds: seeds.map((t) => t.id), exclude: seeds.map((t) => t.id), n: 30 } });
    r.tracks.forEach((t) => { t.radio = true; });
    playList([seeds[0], ...r.tracks], 0, { key: `radio:${seeds[0].id}`, label: label || `Rádio: ${seeds[0].title}` });
    toast(label ? `${label}` : `Rádio a partir de «${seeds[0].title}»`);
  } catch (e) { toast(e.message); }
}

// ------------------------------------------------------------------ Atalhos de playlists
const SEL = { key: null, set: new Set(), last: -1 };
function selectRow(row, listEl, e) {
  const key = listEl?.dataset.list, i = +row.dataset.i;
  const mod = e.ctrlKey || e.metaKey || e.shiftKey;
  if (SEL.key !== key || !mod) { SEL.key = key; SEL.set = new Set([i]); }
  else if (e.shiftKey && SEL.last >= 0) { for (let k = Math.min(SEL.last, i); k <= Math.max(SEL.last, i); k++) SEL.set.add(k); }
  else if (SEL.set.has(i)) SEL.set.delete(i); else SEL.set.add(i);
  SEL.last = i; paintSel();
}
function selTracks() { const l = lists[SEL.key]; return l ? [...SEL.set].sort((a, b) => a - b).map((i) => l.tracks[i]).filter(Boolean) : []; }
function paintSel() {
  $$('.tr.sel').forEach((r) => r.classList.remove('sel'));
  const box = SEL.key && document.querySelector(`.tracks[data-list="${SEL.key}"]`);
  if (box) SEL.set.forEach((i) => box.querySelector(`.tr[data-i="${i}"]`)?.classList.add('sel'));
  const n = SEL.set.size;
  $('#selbar').hidden = n < 2;
  if (n >= 2) $('#sel-n').textContent = `${n} selecionadas`;
}
function clearSel() { if (!SEL.set.size) return; SEL.key = null; SEL.set = new Set(); SEL.last = -1; paintSel(); }

async function addToPlaylist(pid, tracks, name) {
  const r = await api(`/playlists/${pid}/tracks`, { json: { track_ids: tracks.map((t) => t.id) } });
  toast(r.added ? `${r.added === 1 ? 'Adicionada' : r.added + ' adicionadas'} a ${name}${r.skipped ? ` · ${r.skipped} já lá ${r.skipped > 1 ? 'estavam' : 'estava'}` : ''}`
    : `Já ${tracks.length > 1 ? 'estavam todas' : 'estava'} em ${name}`);
  loadLibrary();
  if (route.name === 'playlist' && +route.arg === +pid) refreshView();
}
async function createPlaylistWith(tracks, suggested) {
  const name = await promptModal('Nova playlist', suggested || (tracks.length === 1 ? tracks[0].title : 'Nova playlist'));
  if (!name) return null;
  const p = await api('/playlists', { json: { name } });
  if (tracks.length) await api(`/playlists/${p.id}/tracks`, { json: { track_ids: tracks.map((t) => t.id) } });
  toast(tracks.length ? `Playlist «${name}» criada com ${plural(tracks.length, 'música', 'músicas')}` : `Playlist «${name}» criada`);
  loadLibrary();
  return p;
}
async function pickPlaylist(tracks) {
  if (!tracks.length) return;
  let pls;
  try { pls = await api('/playlists'); } catch (e) { return toast(e.message); }
  const m = $('#modal');
  const label = tracks.length === 1 ? esc(tracks[0].title) : plural(tracks.length, 'música', 'músicas');
  m.innerHTML = `<div class="modal-card picker"><h3>Adicionar a uma playlist</h3><p class="dl-hint">${label}</p>
    <div class="search-box pk-search">${icon('search')}<input id="pk-q" placeholder="Procurar ou dar nome a uma nova" autocomplete="off"></div>
    <div class="pk-list" id="pk-list"></div>
    <div class="row"><button class="ghost-btn" data-x>Fechar</button></div></div>`;
  m.hidden = false;
  const draw = (q = '') => {
    const f = pls.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
    $('#pk-list').innerHTML = `<button class="pk-item pk-new" data-pk="new"><span class="pk-ic">${icon('plus')}</span><span><b>${q ? `Criar «${esc(q)}»` : 'Nova playlist'}</b><small>com ${label}</small></span></button>`
      + f.map((p) => `<button class="pk-item" data-pk="${p.id}" data-name="${esc(p.name)}">${playlistArt(p, 'pk-art')}<span><b>${esc(p.name)}</b><small>${plural(p.track_count, 'música', 'músicas')}</small></span></button>`).join('')
      + (pls.length && !f.length ? '<p class="dl-hint" style="padding:8px 4px">Nenhuma playlist com esse nome.</p>' : '');
  };
  draw();
  const qEl = $('#pk-q');
  qEl.oninput = () => draw(qEl.value.trim());
  qEl.onkeydown = (e) => { if (e.key === 'Enter') ($('#pk-list [data-pk]:not([data-pk="new"])') || $('#pk-list [data-pk="new"]')).click(); };
  if (!isMobile()) qEl.focus();
  $('[data-x]', m).onclick = closeModal;
  $('#pk-list').onclick = async (e) => {
    const b = e.target.closest('[data-pk]'); if (!b) return;
    const q = qEl.value.trim();
    closeModal();
    if (b.dataset.pk !== 'new') return addToPlaylist(b.dataset.pk, tracks, b.dataset.name);
    if (q) {   // nome já escrito na pesquisa: cria logo, sem perguntar outra vez
      const p = await api('/playlists', { json: { name: q } });
      await api(`/playlists/${p.id}/tracks`, { json: { track_ids: tracks.map((t) => t.id) } });
      toast(`Playlist «${q}» criada com ${plural(tracks.length, 'música', 'músicas')}`); loadLibrary();
    } else createPlaylistWith(tracks);
  };
}

// arrastar músicas para as playlists da barra lateral (ou para o + para criar uma nova)
let DRAG = null;
const dropTarget = (e) => e.target.closest?.('.lib-item[href^="#/playlist/"], .lib-item[href="#/liked"], .lib-head [data-action="new-playlist"]');
document.addEventListener('dragstart', (e) => {
  const row = e.target.closest?.('.tr[data-id]'), listEl = row?.closest('.tracks[data-list]');
  if (!row || !listEl) return;
  const key = listEl.dataset.list, i = +row.dataset.i;
  if (!(SEL.key === key && SEL.set.has(i))) { SEL.key = key; SEL.set = new Set([i]); SEL.last = i; paintSel(); }
  DRAG = selTracks();
  e.dataTransfer.effectAllowed = 'copy';
  e.dataTransfer.setData('text/plain', DRAG.map((t) => `${t.artist} - ${t.title}`).join('\n'));
  const g = document.createElement('div'); g.className = 'drag-ghost';
  g.textContent = DRAG.length > 1 ? `${DRAG.length} músicas` : DRAG[0].title;
  document.body.appendChild(g); e.dataTransfer.setDragImage(g, 12, 12); setTimeout(() => g.remove(), 0);
  document.body.classList.add('dragging');
});
document.addEventListener('dragend', () => { DRAG = null; document.body.classList.remove('dragging'); $$('.drop-on').forEach((x) => x.classList.remove('drop-on')); });
document.addEventListener('dragover', (e) => {
  const t = DRAG && dropTarget(e); if (!t) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
  $$('.drop-on').forEach((x) => { if (x !== t) x.classList.remove('drop-on'); }); t.classList.add('drop-on');
});
document.addEventListener('dragleave', (e) => { const t = dropTarget(e); if (t && !t.contains(e.relatedTarget)) t.classList.remove('drop-on'); });
document.addEventListener('drop', async (e) => {
  const t = DRAG && dropTarget(e); if (!t) return;
  e.preventDefault(); t.classList.remove('drop-on');
  const tracks = DRAG; DRAG = null; clearSel();
  if (t.matches('[data-action="new-playlist"]')) return createPlaylistWith(tracks);
  if (t.getAttribute('href') === '#/liked') { for (const tr of tracks) if (!tr.liked) await setLike(tr, true); return; }
  addToPlaylist(t.getAttribute('href').split('/').pop(), tracks, t.querySelector('.t').textContent);
});

// ------------------------------------------------------------------ Modo offline (Cache API + service worker)
const OFF = { cache: 'pobrefy-audio-v2', meta: store.get('offline', {}), busy: false };
const isOff = (id) => !!OFF.meta[id];
const fmtBytes = (n) => (n >= 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + ' GB' : n >= 1024 ** 2 ? Math.round(n / 1024 ** 2) + ' MB' : Math.round(n / 1024) + ' KB');
const offSize = () => Object.values(OFF.meta).reduce((n, t) => n + (t.size || 0), 0);
let quietRender = false;   // atualizações em segundo plano: sem repetir as animações de entrada
async function refreshView() { const y = view.scrollTop; quietRender = true; try { await render(); } finally { quietRender = false; } view.scrollTop = y; }

async function saveOffline(tracks) {
  if (!('caches' in window)) return toast('Este browser não suporta o modo offline');
  if (OFF.busy) return toast('Já estou a guardar músicas offline…');
  const todo = tracks.filter((t) => !isOff(t.id));
  if (!todo.length) return toast('Já está tudo disponível offline');
  OFF.busy = true;
  navigator.storage?.persist?.().catch(() => {});
  const c = await caches.open(OFF.cache);
  let n = 0, failed = 0;
  for (const t of todo) {
    toast(`A guardar offline… ${n}/${todo.length}`);
    try {
      const r = await fetch(streamUrl(t.id), { cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      const size = +r.headers.get('content-length') || 0;
      await c.put(`/api/stream/${t.id}`, r);
      if (t.has_cover) fetch(coverUrl(t.album_id)).catch(() => {});
      api(`/extras/${t.id}`).then((x) => store.set('ly.' + t.id, x.lyrics)).catch(() => {});   // guarda a letra para tocar offline
      OFF.meta[t.id] = { ...slim(t), size, at: Date.now() };
      store.set('offline', OFF.meta); n++;
    } catch (e) {
      failed++;
      if (e && e.name === 'QuotaExceededError') { toast('Sem espaço neste dispositivo para guardar mais músicas'); break; }
    }
  }
  OFF.busy = false;
  toast(failed ? `${n} guardadas offline, ${failed} falharam` : `${plural(n, 'música disponível', 'músicas disponíveis')} offline`);
  refreshView();
}
async function removeOffline(ids) {
  const c = await caches.open(OFF.cache);
  for (const id of ids) { await c.delete(`/api/stream/${id}`); delete OFF.meta[id]; try { localStorage.removeItem('npeh.ly.' + id); } catch { /* */ } }
  store.set('offline', OFF.meta);
  toast('Removido do offline'); refreshView();
}

// ------------------------------------------------------------------ Dispositivos e controlo remoto
const devId = (() => {
  try {
    let v = sessionStorage.getItem('npeh.dev');
    if (!v) { v = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(); sessionStorage.setItem('npeh.dev', v); }
    return v;
  } catch { return String(Math.random()).slice(2); }
})();
function guessKind() {
  const ua = navigator.userAgent;
  if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
  return /iPhone|Android|Mobile/.test(ua) ? 'phone' : 'desktop';
}
function guessName() {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Dispositivo';
  if (os === 'iPhone' || os === 'iPad') return os;
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  return `${br} · ${os}`;
}
const devName = () => store.get('devname', '') || guessName();
const kindIcon = (k) => (k === 'desktop' ? 'monitor' : 'phone');
const R = { ws: null, ok: false, devices: [], target: null, retry: 0, hb: null, tick: null };
const wsSend = (o) => { if (R.ws && R.ws.readyState === 1) R.ws.send(JSON.stringify(o)); };
const others = () => R.devices.filter((d) => d.id !== devId);
const remoteDev = () => (R.target ? R.devices.find((d) => d.id === R.target) : null);
const remotePos = (d) => {
  const s = d?.state; if (!s) return 0;
  const p = s.playing ? d.base + (performance.now() - d.at) / 1000 : d.base;
  return Math.max(0, Math.min(p, s.dur || p));
};
const uiTrack = () => (R.target ? remoteDev()?.state?.track || null : current());
const isPlayingNow = () => (R.target ? !!remoteDev()?.state?.playing : !audio.paused);
const uiPos = () => (R.target ? remotePos(remoteDev()) : audio.currentTime);
const uiDur = () => (R.target ? remoteDev()?.state?.dur || 0 : audio.duration || current()?.duration || 0);
const rc = (cmd, args = {}) => { if (R.target) wsSend({ t: 'cmd', to: R.target, cmd, args }); };

function localState() {
  const t = current();
  return { track: t ? slim(t) : null, playing: !audio.paused && !audio.ended, pos: audio.currentTime || 0,
    dur: audio.duration || t?.duration || 0, vol: muted ? 0 : master, shuffle: P.shuffle, repeat: P.repeat, idx: P.idx, qlen: P.queue.length };
}
let pushTimer = 0;
function pushState() { clearTimeout(pushTimer); pushTimer = setTimeout(() => { if (R.ok) wsSend({ t: 'state', state: localState() }); }, 120); }

function connectWs() {
  if ((R.ws && R.ws.readyState <= 1) || !navigator.onLine || R.kicked) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
  R.ws = ws;
  ws.onopen = () => {
    R.ok = true; R.retry = 0;
    wsSend({ t: 'hello', id: devId, name: devName(), kind: guessKind() });
    pushState();
    clearInterval(R.hb);
    R.hb = setInterval(() => { wsSend({ t: 'ping' }); if (!audio.paused) pushState(); }, 4000);
  };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'devices') onDevices(m.list); else if (m.t === 'cmd') onCmd(m);
  };
  ws.onclose = () => {
    R.ok = false; clearInterval(R.hb); R.devices = [];
    if (R.target) { R.target = null; remoteChanged(); }
    updateDevUi();
    if (R.retry === 1) fetch('/api/me').then((r) => r.json()).then((m) => { if (m.auth_enabled && !m.authed) showLogin(); }).catch(() => {});
    if (R.kicked) return;                                 // foi desligado: só volta quando o utilizador mexer
    setTimeout(connectWs, Math.min(15000, 1000 * 2 ** R.retry++));
  };
  ws.onerror = () => {};
}
function onDevices(list) {
  const now = performance.now();
  list.forEach((d) => { d.at = now; if (d.state) d.base = (d.state.pos || 0) + (d.state.playing ? d.age || 0 : 0); });
  R.devices = list;
  if (R.target && !list.find((d) => d.id === R.target)) { R.target = null; toast('O dispositivo remoto desligou-se'); remoteChanged(); }
  updateDevUi();
  if (R.target) renderRemote();
}
function updateDevUi() {
  const n = others().length, c = $('#dev-count');
  c.hidden = !n; c.textContent = n;
  $('#btn-devices').classList.toggle('on', !!R.target);
}
function remoteChanged() {
  $('#player').classList.toggle('remote', !!R.target);
  $('#np-remote').hidden = !R.target;
  clearInterval(R.tick);
  if (R.target) { R.tick = setInterval(renderRemote, 500); renderRemote(); }
  else { updateNow(); updateVolume(); updateModes(); LY.id = null; if (nowOpen()) loadExtras(); onTime(); }
  updateDevUi(); markPlaying(); updateVolLabels();
}
// a barra do player passa a mostrar (e a controlar) o dispositivo remoto
function renderRemote() {
  const d = remoteDev(); if (!d) return;
  const s = d.state || {}, t = s.track;
  $('#player').classList.remove('idle');
  $('#np-remote').textContent = `A tocar em ${d.name}`;
  if (t) {
    const src = t.has_cover ? coverUrl(t.album_id) : '/static/icons/icon-192.png';
    if ($('#np-cover').getAttribute('src') !== src) {
      $('#np-cover').src = src; $('#nf-cover').src = src; $('#nf-bg').style.backgroundImage = `url(${src})`;
      dominantColor(src).then((c) => c && document.documentElement.style.setProperty('--np-bg', c));
    }
    $('#np-title').textContent = t.title; $('#np-title').href = `#/album/${t.album_id}`;
    $('#np-artist').textContent = t.artist; $('#np-artist').href = `#/artist/${t.artist_id}`;
    $('#nf-title').textContent = t.title; $('#nf-artist').textContent = t.artist; $('#nf-artist').dataset.goto = `#/artist/${t.artist_id}`;
  } else { $('#np-title').textContent = 'Nada a tocar'; $('#np-artist').textContent = ''; $('#nf-title').textContent = 'Nada a tocar'; $('#nf-artist').textContent = d.name; }
  $('#nf-context').textContent = `A controlar: ${d.name}`;
  const pos = remotePos(d), dur = s.dur || t?.duration || 0;
  if (!seekDrag) { setSlider($('#seek'), dur ? pos / dur : 0); setSlider($('#nf-seek'), dur ? pos / dur : 0); }
  $('#t-cur').textContent = $('#nf-cur').textContent = fmt(pos);
  $('#t-dur').textContent = $('#nf-dur').textContent = fmt(dur);
  $('#mini-fill').style.width = (dur ? (pos / dur) * 100 : 0) + '%';
  setSlider($('#vol'), s.vol ?? 0); $('#btn-vol').innerHTML = icon(!s.vol ? 'mute' : 'volume'); updateVolLabels();
  updateModes(); updateLikeButtons(); markPlaying();
  if (nowOpen()) { loadExtras(); syncLyrics(pos); }
}
function transferTo(toId, forcePlay = false) {
  const t = current(); if (!t) return toast('Não há nada para transferir');
  const i = P.idx, from = Math.max(0, i - 20), to = Math.min(P.queue.length, i + 300);
  wsSend({ t: 'cmd', to: toId, cmd: 'load', args: { queue: P.queue.slice(from, to).map(slim), idx: i - from, time: audio.currentTime,
    play: forcePlay || !audio.paused, ctx: P.ctx, shuffle: P.shuffle, repeat: P.repeat } });
  killFade(); audio.pause();
}
function applyLoad(a, from) {
  if (!Array.isArray(a.queue) || !a.queue.length) return;
  if (R.target) { R.target = null; remoteChanged(); }
  P.queue = a.queue; P.idx = Math.max(0, Math.min(+a.idx || 0, a.queue.length - 1)); P.original = null; P.manual = 0; P.ctx = a.ctx || null;
  if (typeof a.shuffle === 'boolean') { P.shuffle = a.shuffle; store.set('shuffle', P.shuffle); }
  if (['off', 'all', 'one'].includes(a.repeat)) { P.repeat = a.repeat; store.set('repeat', P.repeat); }
  updateModes();
  load(!!a.play, +a.time || 0);
  const who = R.devices.find((d) => d.id === from)?.name;
  if (a.play && who) toast(`A tocar aqui, a pedido de ${who}`);
}
function onCmd(m) {
  const a = m.args || {};
  if (m.cmd === 'disconnect') { onKicked(m); return; }
  if (R.target && !['load', 'transfer'].includes(m.cmd)) return;   // a controlar outro dispositivo: ignora o resto
  switch (m.cmd) {
    case 'toggle': togglePlay(); break;
    case 'play': audio.play().catch(playBlocked); break;
    case 'pause': case 'stop': userPause(); break;
    case 'next': next(); break;
    case 'prev': prev(); break;
    case 'seek': if (current()) audio.currentTime = Math.max(0, +a.t || 0); break;
    case 'volume': master = Math.max(0, Math.min(1, +a.v || 0)); muted = false; applyVolume(); updateVolume(); updateVolLabels(); store.set('volume', master); pushState(); break;
    case 'shuffle': if (!!a.on !== P.shuffle) toggleShuffle(); break;
    case 'repeat': if (['off', 'all', 'one'].includes(a.mode)) { P.repeat = a.mode; store.set('repeat', P.repeat); updateModes(); pushState(); } break;
    case 'enqueue': if (Array.isArray(a.tracks)) addToQueue(a.tracks.slice(0, 200), !!a.next); break;
    case 'load': applyLoad(a, m.from); break;
    case 'transfer': if (a.to && a.to !== devId) transferTo(a.to); break;
  }
}
// volume por passos (botões − / +): no remoto manda o comando, aqui ajusta o volume deste dispositivo
const volNow = () => (R.target ? +(remoteDev()?.state?.vol ?? 0) : muted ? 0 : master);
function stepVolume(dir) {
  const v = Math.round(Math.max(0, Math.min(1, volNow() + dir * 0.1)) * 10) / 10;
  if (R.target) {
    const d = remoteDev(); rc('volume', { v });
    if (d?.state) d.state.vol = v;                       // mostra já; o estado real chega a seguir
    renderRemote();
  } else { master = v; muted = false; applyVolume(); updateVolume(); store.set('volume', master); pushState(); }
  updateVolLabels();
}
function updateVolLabels() {
  const pct = Math.round(volNow() * 100) + '%';
  $$('.vol-pct').forEach((e) => { e.textContent = pct; });
  const nv = $('.nf-vol'); if (nv) nv.hidden = !R.target && !volumeSupported;   // iPhone: só no modo remoto
  if (!nfVolDrag) setSlider($('#nf-vol'), volNow());
}
// volume no ecrã "Agora a tocar" (telemóvel): barra larga, fácil de arrastar com o polegar
let nfVolDrag = false, volSendT = 0, volPending = null;
function setVolumeTo(v, commit = false) {
  v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  if (R.target) {
    const d = remoteDev(); if (d?.state) d.state.vol = v;
    volPending = v;                                     // envia no máximo ~12 vezes por segundo
    if (commit || Date.now() - volSendT > 80) { rc('volume', { v }); volSendT = Date.now(); volPending = null; }
    else setTimeout(() => { if (volPending !== null) { rc('volume', { v: volPending }); volSendT = Date.now(); volPending = null; } }, 90);
    setSlider($('#vol'), v);
  } else { master = v; muted = false; applyVolume(); updateVolume(); if (commit) { store.set('volume', master); pushState(); } }
  $$('.vol-pct').forEach((e) => { e.textContent = Math.round(v * 100) + '%'; });
}
makeSlider($('#nf-vol'), {
  onInput: (f) => { nfVolDrag = true; setVolumeTo(f); },
  onCommit: (f) => { nfVolDrag = false; setVolumeTo(f ?? volNow(), true); },
});
// botões físicos de volume / teclas multimédia: no modo remoto mudam o volume do outro dispositivo
document.addEventListener('keydown', (e) => {
  const up = ['AudioVolumeUp', 'VolumeUp'].includes(e.key) || e.keyCode === 175;
  const down = ['AudioVolumeDown', 'VolumeDown'].includes(e.key) || e.keyCode === 174;
  if (!(up || down) || !R.target) return;
  e.preventDefault(); stepVolume(up ? 1 : -1);
});
function kickDevice(id) {
  const d = R.devices.find((x) => x.id === id); if (!d || id === devId) return;
  wsSend({ t: 'cmd', to: id, cmd: 'disconnect', args: { by: devName() } });
  if (R.target === id) { R.target = null; remoteChanged(); }
  R.devices = R.devices.filter((x) => x.id !== id); updateDevUi();
  toast(`${d.name} foi desligado`);
}
// desligado por outro dispositivo: para de tocar e sai da rede até o utilizador voltar a mexer aqui
function onKicked(m) {
  const who = R.devices.find((d) => d.id === m.from)?.name || m.args?.by || 'outro dispositivo';
  killFade(); audio.pause();
  if (R.target) { R.target = null; remoteChanged(); }
  R.kicked = true; try { R.ws?.close(); } catch { /* */ }
  toast(`Desligado por ${who}. Toca no ecrã para voltar a ligar.`);
  const back = () => { if (!R.kicked) return; R.kicked = false; R.retry = 0; connectWs(); };
  setTimeout(() => document.addEventListener('pointerdown', back, { once: true }), 800);
}
function playBlocked(e) { if (e && e.name === 'NotAllowedError') toast('Toca uma vez neste ecrã para permitir o áudio'); }

function selectDevice(id) {
  if (id === devId) {                                   // voltar a tocar neste dispositivo
    if (!R.target) return;
    wsSend({ t: 'cmd', to: R.target, cmd: 'transfer', args: { to: devId } });
    R.target = null; remoteChanged(); toast('A tocar neste dispositivo'); return;
  }
  const d = R.devices.find((x) => x.id === id); if (!d) return;
  if (R.target === id) return;
  if (R.target) {                                       // passa a reprodução do remoto atual para outro
    wsSend({ t: 'cmd', to: R.target, cmd: 'transfer', args: { to: id } });
    R.target = id; remoteChanged(); toast(`A tocar em ${d.name}`); return;
  }
  if (current() && (!audio.paused || !d.state?.track)) { transferTo(id, true); R.target = id; remoteChanged(); toast(`A tocar em ${d.name}`); }
  else if (d.state?.track) { R.target = id; remoteChanged(); toast(`A controlar ${d.name}`); }
  else toast('Começa a tocar uma música primeiro');
}
function openDevices(ev) {
  const me = `<button class="dev-item ${!R.target ? 'on' : ''}" data-m="dev-select" data-did="${devId}">${icon(kindIcon(guessKind()), 'i k')}
    <span><b>Este dispositivo</b><small>${esc(devName())}${!R.target && !audio.paused ? ' · a tocar' : ''}</small></span></button>`;
  const rows = others().map((d) => `<div class="dev-row"><button class="dev-item ${R.target === d.id ? 'on' : ''}" data-m="dev-select" data-did="${d.id}">${icon(kindIcon(d.kind), 'i k')}
    <span><b>${esc(d.name)}</b><small>${d.state?.track ? (d.state.playing ? 'A tocar: ' : 'Em pausa: ') + esc(d.state.track.title) : 'Disponível'}</small></span></button>
    <button class="dev-kick" data-m="dev-kick" data-did="${d.id}" title="Desligar ${esc(d.name)}" aria-label="Desligar ${esc(d.name)}">${icon('close')}</button></div>`).join('');
  const rd = remoteDev();
  const vol = `<div class="dev-vol"><span>${R.target ? `Volume em ${esc(rd?.name || '')}` : 'Volume deste dispositivo'}</span>
    <button class="vol-step" data-vol="-1" aria-label="Baixar o volume">−</button><b class="vol-pct">${Math.round(volNow() * 100)}%</b><button class="vol-step" data-vol="1" aria-label="Subir o volume">+</button></div>`;
  const stop = R.target ? `<button data-m="dev-release">${icon('devices')}Deixar de controlar ${esc(rd?.name || '')}</button>` : '';
  const empty = R.ok ? '<div class="label">Abre o nPlay noutro dispositivo (telemóvel, computador…) e ele aparece aqui para o controlares.</div>' : '<div class="label">Sem ligação ao servidor de dispositivos. A tentar de novo…</div>';
  const html = `<div class="dev-head">Ligar a um dispositivo</div>${me}${rows || empty}${vol}<hr>${stop}<button data-m="dev-rename">${icon('edit')}Mudar o nome deste dispositivo</button>`;
  menuCtx = { tracks: [] };
  if (isMobile()) openSheet(html);
  else { const r = ev.target.closest('button')?.getBoundingClientRect(); openMenu(Math.max(8, (r?.right || innerWidth) - 280), innerHeight, html); }
}
async function renameDevice() {
  const n = await promptModal('Nome deste dispositivo', devName());
  if (!n) return;
  store.set('devname', n); wsSend({ t: 'rename', name: n }); toast('Nome guardado');
  if (route.name === 'settings') render();
}

// ------------------------------------------------------------------ login + arranque
// ------------------------------------------------------------------ contas
function renderUserChip() {
  const c = $('#user-chip'); if (!c || !ME) return;
  c.hidden = false; c.style.setProperty('--uc', ME.color || '#c8ff2e');
  c.innerHTML = `<span class="avatar">${esc((ME.name || ME.username)[0].toUpperCase())}</span><span class="uc-name">${esc(ME.name)}</span>`;
}
function userForm({ user = null, self = false }) {
  const isNew = !user && !self;
  const html = `<form class="uform" id="uform">
    <h3>${self ? 'Mudar a palavra-passe' : isNew ? 'Criar utilizador' : `Editar ${esc(user.name)}`}</h3>
    ${isNew ? `<label>Nome<input class="inp" name="name" maxlength="40" placeholder="Ex.: Ana" required></label>
      <label>Utilizador (para entrar)<input class="inp" name="username" maxlength="32" placeholder="ex.: ana" autocapitalize="none" spellcheck="false" required pattern="[a-zA-Z0-9._-]{2,32}"></label>` : ''}
    ${!isNew && !self ? `<label>Nome<input class="inp" name="name" maxlength="40" value="${esc(user.name)}"></label>` : ''}
    ${self && ME.has_password ? '<label>Palavra-passe atual<input class="inp" type="password" name="current_password" autocomplete="current-password" required></label>' : ''}
    <label>${isNew ? 'Palavra-passe' : 'Nova palavra-passe'}${!isNew && !self ? ' <small>(deixa vazio para manter)</small>' : ''}<input class="inp" type="password" name="password" minlength="6" autocomplete="new-password" ${isNew || self ? 'required' : ''}></label>
    ${!self ? `<label class="chk-row"><input type="checkbox" class="chk" name="is_admin" ${user?.is_admin ? 'checked' : ''} ${user?.id === 1 ? 'disabled' : ''}> Administrador <small>(pode criar contas e mudar as definições)</small></label>` : ''}
    <p class="login-err" id="uform-err"></p>
    <div class="uform-acts">
      ${user && user.id !== 1 ? `<button type="button" class="danger-link" data-action="user-del" data-uid="${user.id}">Apagar conta</button>` : '<span></span>'}
      <button type="button" class="ghost-btn" data-action="modal-close">Cancelar</button>
      <button class="primary-btn sm" type="submit">${isNew ? 'Criar' : 'Guardar'}</button>
    </div></form>`;
  openModalHtml(html);
  $('#uform input')?.focus();
  $('#uform').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), data = Object.fromEntries(f.entries());
    data.is_admin = !!f.get('is_admin');
    if (!data.password) delete data.password;
    try {
      if (isNew) { const u = await api('/users', { json: data }); toast(`Conta criada: ${u.username}`); }
      else if (self) { await api(`/users/${ME.id}`, { method: 'PATCH', json: data }); toast('Palavra-passe mudada'); }
      else { await api(`/users/${user.id}`, { method: 'PATCH', json: data }); toast('Conta atualizada'); }
      closeModal(); if (route.name === 'settings') refreshView();
      if (self) setTimeout(() => location.reload(), 900);
    } catch (err) { $('#uform-err').textContent = err.message; }
  };
}

// sem zoom: o iOS ignora "user-scalable=no", por isso o gesto de pinça é bloqueado aqui
// (o duplo toque já não faz zoom graças a "touch-action: manipulation" no CSS)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });

// animação de arranque: fica pelo menos 1,7 s (para se ver a animação) e sai quando a app está pronta
const SPLASH_T0 = performance.now();
function hideSplash() {
  const sp = $('#splash'); if (!sp || sp.classList.contains('out')) return;
  setTimeout(() => { sp.classList.add('out'); setTimeout(() => sp.remove(), 700); }, Math.max(0, 1700 - (performance.now() - SPLASH_T0)));
}
setTimeout(hideSplash, 8000);   // nunca fica preso

let ME = null;
function showLogin() { hideSplash(); $('#login').hidden = false; ($('#login-user').value ? $('#login-pass') : $('#login-user')).focus(); }
$('#login-user').value = store.get('last_user', '');
$('#login-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const user = $('#login-user').value.trim().toLowerCase();
    const r = await api('/login', { json: { username: user, password: $('#login-pass').value } });
    store.set('last_user', r.user.username);
    $('#login-pass').value = ''; $('#login-err').textContent = '';
    $('#login').hidden = true; boot();
  } catch (err) { $('#login-err').textContent = err.message; }
};
async function logout() {
  try { await api('/logout', { json: {} }); } catch { /* */ }
  location.reload();
}

async function boot() {
  let me;
  try { me = await fetch('/api/me').then((r) => r.json()); }
  catch { restoreState(); render(); hideSplash(); return; }     // sem servidor/ligação: abre o modo offline
  if (me.auth_enabled && !me.authed) { showLogin(); return; }
  ME = me.user;
  if (ME) {
    document.body.classList.toggle('is-admin', !!ME.is_admin);
    // outra conta neste browser: não mostra a fila de quem estava antes
    if (store.get('uid', ME.id) !== ME.id) { store.set('player', null); }
    // a biblioteca foi refeita no servidor (números das músicas mudaram): esquece a fila, letras e capas guardadas
    if (me.lib_epoch && store.get('lib_epoch') !== me.lib_epoch) {
      store.set('player', null); store.set('offline', {}); OFF.meta = {};
      Object.keys(localStorage).filter((k) => k.startsWith('npeh.ly.')).forEach((k) => localStorage.removeItem(k));
      try { for (const k of await caches.keys()) if (/covers|audio/.test(k)) await caches.delete(k); } catch { /* */ }
      store.set('lib_epoch', me.lib_epoch);
    }
    store.set('uid', ME.id);
    renderUserChip();
  }
  try { S = { ...S, ...(await api('/settings')).values }; } catch { /* */ }
  restoreState();
  loadLibrary();
  render();
  hideSplash();
  connectWs();
  try { checkJobChanges((await api('/downloads')).jobs); } catch { /* */ }
}
window.addEventListener('offline', () => { toast('Sem ligação: só estão disponíveis as músicas offline'); render(); });
window.addEventListener('online', () => { toast('Ligação reposta'); connectWs(); loadLibrary(); render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { connectWs(); pushState(); } });
window.addEventListener('hashchange', () => { render(); view.scrollTop = 0; closeNow(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
$('#player').classList.add('idle');
updateVolLabels();
boot();
