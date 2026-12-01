// Source navigateur OBS de Palmarès : le module affiché dépend de l'URL (/obs/alerts, /obs/focus, …).
// fmt, fmtPct, fmtPts, fmtProgress, fmtClock, clockSeconds : voir format.js
const MODULE = location.pathname.replace(/\/+$/, '').split('/').pop();
const $m = document.getElementById('m');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDay = (t) => (t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

let S = null; // réglages du module
let D = null; // données (jeu en cours, succès, stats…)

// ---------- Style ----------

// Contour du texte : ombres dans 16 directions (rendu fiable dans le navigateur d'OBS)
function outline(width, color) {
  if (!width) return 'none';
  const out = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    out.push(`${(Math.cos(a) * width).toFixed(2)}px ${(Math.sin(a) * width).toFixed(2)}px 0 ${color}`);
  }
  return out.join(',');
}

function hexToRgba(hex, opacity) {
  const h = String(hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16) || 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity / 100})`;
}

function applyStyle() {
  const st = S.style || {};
  const r = document.documentElement.style;
  r.setProperty('--bg', st.transparent ? 'transparent' : hexToRgba(st.background, st.opacity ?? 100));
  r.setProperty('--border', st.border ? `${st.borderWidth || 2}px solid ${st.borderColor}` : 'none');
  r.setProperty('--radius', (st.radius ?? 12) + 'px');
  r.setProperty('--pad', st.transparent && !st.border ? '0' : (st.padding ?? 16) + 'px');
  for (const [k, e] of Object.entries(st.el || {})) {
    if (k === 'line') {
      r.setProperty('--line-color', e.color);
      r.setProperty('--line-width', (e.width ?? 2) + 'px');
      continue;
    }
    r.setProperty(`--${k}-font`, `"${e.font}", "Segoe UI", sans-serif`);
    r.setProperty(`--${k}-size`, e.size + 'px');
    r.setProperty(`--${k}-color`, e.color);
    r.setProperty(`--${k}-weight`, e.bold ? '700' : '400');
    r.setProperty(`--${k}-shadow`, e.outline ? outline(e.outlineWidth, e.outlineColor) : 'none');
  }
  r.setProperty('--hl', S.highlightColor || '#f5c542');
}

const img = (src, cls, size, fallback) =>
  src ? `<img class="${cls}" src="${esc(src)}"${size ? ` width="${size}" height="${size}"` : ''}${fallback ? ` data-fb="${esc(fallback)}"` : ''}>` : '';

// Image introuvable : image de secours, sinon masquée
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG') return;
  if (t.dataset.fb && t.src !== t.dataset.fb) t.src = t.dataset.fb;
  else t.style.visibility = 'hidden';
}, true);

// « 10 pts · HC » (RA) ou « 2,9 % des joueurs » (Steam)
function scoreText(a) {
  const parts = [];
  if (a.points != null) parts.push(fmtPts(a.points));
  if (a.hc) parts.push('<span class="hc">HC</span>');
  if (a.points == null && a.pct != null) parts.push(`${fmtPct(a.pct)} des joueurs`);
  return parts.join(' · ');
}

// Défilement automatique d'un contenu plus haut que la source
let scrollAnim = null;
function autoscroll(el, on) {
  if (scrollAnim) scrollAnim.cancel();
  scrollAnim = null;
  if (!on || !el) return;
  requestAnimationFrame(() => {
    const over = el.scrollHeight - window.innerHeight;
    if (over <= 4) return;
    const ms = Math.max(4000, over * 40);
    scrollAnim = el.animate(
      [{ transform: 'translateY(0)', offset: 0 }, { transform: 'translateY(0)', offset: 0.15 }, { transform: `translateY(-${over}px)`, offset: 0.85 }, { transform: `translateY(-${over}px)`, offset: 1 }],
      { duration: ms * 1.4, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }
    );
  });
}

// ---------- Modules ----------

const render = {
  alerts() {
    if (!$m.querySelector('.alert-stage')) $m.innerHTML = '<div class="alert-stage"></div>';
  },

  focus() {
    const f = D.focus;
    if (!f) return ($m.innerHTML = '');
    // Points / rareté, puis le nom du subset (jamais pour le set principal ni Steam)
    const foot = [S.showPoints ? scoreText(f) : '', S.showSet && f.set && f.set !== 'Principal' ? esc(f.set) : ''].filter(Boolean).join(' · ');
    $m.innerHTML = `<div class="panel"><div class="focus">
      ${S.showIcon ? img(f.icon, 'icon', S.iconSize) : ''}
      <div class="txt"><div class="el-title">${esc(f.name)}</div><div class="line"></div>
        <div class="el-description">${esc(f.desc)}</div>
        ${foot ? `<div class="el-points">${foot}</div>` : ''}</div></div></div>`;
  },

  'game-info'() {
    const g = D.game;
    if (!g) return ($m.innerHTML = '');
    const info = g.info || {};
    const released = /^\d{4}-\d{2}-\d{2}/.test(info.released || '') ? new Date(info.released + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : info.released;
    const multi = g.sets && g.sets.length > 1;
    const values = { title: g.baseTitle || g.title, set: multi ? g.setLabel : '', console: g.platform, developer: info.developer, publisher: info.publisher, genre: info.genre, released };
    const rows = Object.entries(S.rows)
      .filter(([k, r]) => r.on && values[k])
      .map(([k, r]) => `<div><span class="el-name">${esc(r.label)}${esc(S.separator)}</span><span class="el-value">${esc(values[k])}</span></div>`)
      .join('');
    const src = info.header || g.image;
    const cover = S.showCover && src ? `<img class="cover" src="${esc(src)}" width="${S.coverSize}"${g.fallback ? ` data-fb="${esc(g.fallback)}"` : ''}>` : '';
    $m.innerHTML = `<div class="panel"><div class="info">${cover}<div class="rows">${rows}</div></div></div>`;
  },

  'user-stats'() {
    const u = D.user || {};
    let which = S.source;
    if (which === 'auto') which = D.game ? D.game.source : u.ra ? 'ra' : 'steam';
    const groups = [];
    const row = (r, v) => `<div><span class="el-name">${esc(r.label)}${esc(S.separator)}</span><span class="el-value">${v}</span></div>`;
    if ((which === 'ra' || which === 'both') && u.ra) {
      const v = {
        rank: u.ra.rank ? `${fmt(u.ra.rank)}${u.ra.ranked ? ' / ' + fmt(u.ra.ranked) : ''}` : '—',
        points: fmt(u.ra.points),
        truePoints: fmt(u.ra.truePoints),
        ratio: u.ra.ratio.toLocaleString('fr-FR', { maximumFractionDigits: 2 }),
        awards: fmt(u.ra.awards),
        mastered: fmt(u.ra.mastered),
      };
      groups.push(Object.entries(S.rows).filter(([, r]) => r.on).map(([k, r]) => row(r, esc(v[k]))).join(''));
    }
    if ((which === 'steam' || which === 'both') && u.steam) {
      const v = { total: fmt(u.steam.total), perfect: fmt(u.steam.perfect), avg: fmtPct(u.steam.avg) };
      groups.push(Object.entries(S.steamRows).filter(([, r]) => r.on).map(([k, r]) => row(r, esc(v[k]))).join(''));
    }
    const html = groups.filter(Boolean).map((g) => `<div class="group rows ${S.layout === 'row' ? 'row' : ''}">${g}</div>`).join('');
    $m.innerHTML = html ? `<div class="panel">${html}</div>` : '';
  },

  'game-stats'() {
    const g = D.game;
    if (!g) return ($m.innerHTML = '');
    const ra = g.source === 'ra';
    const v = {
      achievements: `${fmt(g.unlocked)}${S.divider}${fmt(g.total)}`,
      completion: fmtProgress(g.unlocked, g.total),
      points: ra && g.pointsTotal ? `${fmt(g.points)}${S.divider}${fmtPts(g.pointsTotal)}` : null,
      truePoints: ra && g.truePointsTotal ? `${fmt(g.truePoints)}${S.divider}${fmt(g.truePointsTotal)}` : null,
      ratio: ra && g.pointsTotal ? (g.truePointsTotal / g.pointsTotal).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : null,
      hardcore: ra ? `${fmt(g.unlockedHc || 0)}${S.divider}${fmt(g.total)}` : null,
    };
    const rows = Object.entries(S.rows)
      .filter(([k, r]) => r.on && v[k] != null)
      .map(([k, r]) => `<div><span class="el-name">${esc(r.label)}${esc(S.separator)}</span><span class="el-value">${esc(v[k])}</span></div>`)
      .join('');
    const p = g.total ? Math.min(100, (g.unlocked / g.total) * 100) : 0;
    $m.innerHTML = `<div class="panel"><div class="rows ${S.layout === 'row' ? 'row' : ''}">${rows}</div>${S.showBar ? `<div class="bar"><i style="width:${p}%"></i></div>` : ''}</div>`;
    const bar = $m.querySelector('.bar i');
    if (bar) bar.style.width = p + '%';
  },

  'last-five'() {
    const list = (S.scope === 'game' ? D.lastGame : D.last || []).slice(0, S.count);
    if (!list.length) return ($m.innerHTML = '');
    const items = list
      .map((x) => {
        const score = x.pts != null ? `${fmtPts(x.pts)}${x.hc ? ' · <span class="hc">HC</span>' : ''}` : x.pct != null ? `${fmtPct(x.pct)} des joueurs` : '';
        if (S.mode === 'compact') {
          return `<div class="item">${img(x.icon, 'icon', S.iconSize)}<div class="txt"><span class="el-title">${esc(x.name)}</span> <span class="el-points">${score}</span></div></div>`;
        }
        return `<div class="item">${img(x.icon, 'icon', S.iconSize)}<div class="txt"><div class="el-title">${esc(x.name)}</div>
          <div class="el-description">${esc(x.desc)}</div><div class="el-points">${fmtDay(x.t)} · ${esc(x.game)}${score ? ' · ' + score : ''}</div></div></div>`;
      })
      .join('<div class="sep"></div>');
    $m.innerHTML = `<div class="viewport"><div class="panel last" id="scroll">${items}</div></div>`;
    autoscroll(document.getElementById('scroll'), S.autoscroll);
  },

  // Chrono : le temps défile ici, chaque seconde (Palmarès n'envoie que le temps de départ)
  timer() {
    const c = D.clock;
    // run finie : toujours affichée, figée (même avec « Ne rien afficher »)
    if (!c || (!c.running && !c.done && S.idle === 'hide')) return ($m.innerHTML = '');
    $m.innerHTML = `<div class="timer-wrap ${esc(S.align)}"><div class="panel timer">
      ${S.showTitle && c.title ? `<div class="el-name">${esc(c.title)}</div>` : ''}
      <div class="el-value clock" id="clock">${fmtClock(clockSeconds(c))}</div></div></div>`;
  },

  'achievement-list'() {
    let list = (D.achievements || []).slice();
    if (!list.length) return ($m.innerHTML = '');
    // Débloqués / verrouillés d'abord, sans mélanger les sets (sinon leurs titres se répéteraient)
    if (S.order === 'unlocked' || S.order === 'locked') {
      const setIndex = new Map();
      for (const a of list) if (!setIndex.has(a.set || '')) setIndex.set(a.set || '', setIndex.size);
      const rank = (a) => (a.done ? 0 : 1) * (S.order === 'locked' ? -1 : 1);
      list = list
        .map((a, i) => [a, i])
        .sort(([a, i], [b, j]) => setIndex.get(a.set || '') - setIndex.get(b.set || '') || rank(a) - rank(b) || i - j)
        .map(([a]) => a);
    }
    const combined = new Set(list.map((a) => a.set || '')).size > 1;
    let lastSet = null;
    const cells = list
      .map((a) => {
        let head = '';
        if (combined && a.set !== lastSet) {
          lastSet = a.set;
          head = `<div class="set-head el-name" style="grid-column:1/-1">${esc(a.set)}</div>`;
        }
        const last = S.highlightLast && D.lastKey && a.key === D.lastKey;
        const src = a.done ? a.icon : a.iconLocked || a.icon;
        return `${head}<div class="cell ${a.done ? '' : 'locked'} ${last ? 'last' : ''}" style="width:${S.iconSize}px;height:${S.iconSize}px">${src ? `<img src="${esc(src)}">` : ''}</div>`;
      })
      .join('');
    $m.innerHTML = `<div class="viewport"><div class="panel" id="scroll"><div class="grid" id="grid">${cells}</div></div></div>`;
    const grid = document.getElementById('grid');
    grid.style.gridTemplateColumns = `repeat(${S.columns}, ${S.iconSize}px)`;
    grid.style.gap = S.gap + 'px';
    grid.querySelectorAll('.cell').forEach((c) => {
      c.style.width = c.style.height = S.iconSize + 'px';
    });
    autoscroll(document.getElementById('scroll'), S.autoscroll);
  },
};

// Les styles inline sont bloqués par la CSP : on les applique via le DOM
function fixInline(root) {
  root.querySelectorAll('[style]').forEach((el) => {
    const s = el.getAttribute('style');
    el.removeAttribute('style');
    s.split(';').forEach((rule) => {
      const i = rule.indexOf(':');
      if (i > 0) el.style.setProperty(rule.slice(0, i).trim(), rule.slice(i + 1).trim());
    });
  });
}

function draw() {
  if (!S || !D || !render[MODULE]) return;
  render[MODULE]();
  fixInline($m);
}

// ---------- Alertes (file d'attente, une à la fois) ----------

const queue = [];
let showing = false;

const KEYFRAMES = {
  'slide-left': [{ transform: 'translateX(-110%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  'slide-right': [{ transform: 'translateX(110%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  'slide-up': [{ transform: 'translateY(110%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  'slide-down': [{ transform: 'translateY(-110%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  fade: [{ opacity: 0 }, { opacity: 1 }],
  zoom: [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }],
  none: [{ opacity: 1 }, { opacity: 1 }],
};

const MASTERY = { perfect: 'Jeu terminé à 100 % !', mastered: 'Jeu maîtrisé !', completed: 'Jeu complété !', 'beaten-hardcore': 'Jeu battu !', 'beaten-softcore': 'Jeu battu !' };

function alertHtml(a) {
  if (a.kind === 'mastery') {
    const g = a.game || {};
    const desc = [g.total ? `${fmt(g.total)} / ${fmt(g.total)} succès` : '', g.pointsTotal ? fmtPts(g.pointsTotal) : '', g.platform || ''].filter(Boolean).join(' · ');
    const sub = a.set && a.set.subset ? ` · ${esc(a.set.label)}` : '';
    return `${img(g.image, 'icon', 128, g.fallback)}<div class="txt"><div class="el-label">🏆 ${a.set && a.set.subset ? 'Subset maîtrisé !' : MASTERY[a.award] || 'Jeu terminé !'}${sub}</div>
      <div class="el-title">${esc(g.title)}</div><div class="line"></div><div class="el-description">${esc(desc)}</div></div>`;
  }
  const x = a.achievement || {};
  const sub = a.set && a.set.subset ? `<span class="set-tag"> · ${esc(a.set.label)}</span>` : '';
  return `${img(x.icon, 'icon', 96)}<div class="txt"><div class="el-label">Succès débloqué !${sub}</div>
    <div class="el-title">${esc(x.name)}</div><div class="line"></div><div class="el-description">${esc(x.desc)}</div>
    <div class="el-points">${scoreText(x)}</div></div>`;
}

function mediaEl(m) {
  if (!m) return null;
  if (m.kind === 'video') {
    const v = document.createElement('video');
    v.src = m.url;
    v.playsInline = true;
    v.play().catch(() => {
      v.muted = true; // lecture automatique avec son refusée (navigateur) : sans le son
      v.play().catch(() => {});
    });
    return v;
  }
  const i = document.createElement('img');
  i.src = m.url;
  return i;
}

async function showAlert(a) {
  const mastery = a.kind === 'mastery';
  const p = mastery ? 'mastery' : 'achievement';
  const media = (S.media || {})[p + 'Bg'];
  const custom = S[p + 'Bg'] && media;
  const box = document.createElement('div');
  box.className = `alert ${mastery ? 'mastery' : ''} ${custom ? '' : S.frame ? 'framed' : 'panelled'}`;
  box.innerHTML = `<div class="content">${alertHtml(a)}<div class="shine"></div></div>`;
  let bg = null;
  if (custom) {
    bg = mediaEl(media);
    bg.className = 'bg';
    bg.style.left = S[p + 'BgX'] + 'px';
    bg.style.top = S[p + 'BgY'] + 'px';
    bg.style.transform = `scale(${S[p + 'BgScale']})`;
    box.prepend(bg);
    bg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: S[p + 'BgFadeIn'], fill: 'both' });
  }
  const sound = (S.media || {})[p + 'Sound'];
  if (S[p + 'Sound'] && sound) {
    const au = new Audio(sound.url);
    au.volume = Math.min(1, Math.max(0, S[p + 'Volume'] / 100));
    au.play().catch(() => {});
  }
  document.querySelector('.alert-stage').appendChild(box);
  const content = box.querySelector('.content');
  const speed = Number(S.speed) || 0;
  await content.animate(KEYFRAMES[S.inAnim] || KEYFRAMES.fade, { duration: speed, easing: 'cubic-bezier(.2,.9,.3,1.1)', fill: 'both' }).finished;
  await new Promise((r) => setTimeout(r, (S[p + 'Duration'] || 6) * 1000));
  const out = content.animate((KEYFRAMES[S.outAnim] || KEYFRAMES.fade).slice().reverse(), { duration: speed, easing: 'ease-in', fill: 'both' }).finished;
  if (bg) bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: S[p + 'BgFadeOut'], fill: 'both' });
  await Promise.all([out, new Promise((r) => setTimeout(r, bg ? S[p + 'BgFadeOut'] : 0))]);
  box.remove();
}

async function nextAlert() {
  if (showing) return;
  showing = true;
  while (queue.length) await showAlert(queue.shift()).catch(() => {});
  showing = false;
}

// Chrono : mise à jour du texte seulement (4 fois par seconde, pour rester calé sur l'horloge)
if (MODULE === 'timer') {
  setInterval(() => {
    const el = document.getElementById('clock');
    if (el && D && D.clock) el.textContent = fmtClock(clockSeconds(D.clock));
  }, 250);
}

// ---------- Connexion à Palmarès ----------

const es = new EventSource('/obs/events?m=' + encodeURIComponent(MODULE));
es.addEventListener('init', (e) => {
  const d = JSON.parse(e.data);
  S = d.settings;
  D = d.state;
  applyStyle();
  draw();
});
es.addEventListener('settings', (e) => {
  S = JSON.parse(e.data);
  applyStyle();
  draw();
});
es.addEventListener('state', (e) => {
  D = JSON.parse(e.data);
  draw();
});
es.addEventListener('alert', (e) => {
  if (MODULE !== 'alerts') return;
  queue.push(JSON.parse(e.data));
  nextAlert();
});
