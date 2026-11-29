// Rendu partagé : page de détail d'un jeu (fenêtre principale) et capture de preuve (proof.html)
// fmt, fmtPct, fmtPts, fmtDuration, timeRows : voir format.js
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const fmtDateTime = (ms) =>
  ms ? new Date(ms).toLocaleString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const pct = (g) => (g.total ? g.unlocked / g.total : 0);

const AWARDS = {
  perfect: 'PARFAIT',
  mastered: 'MAÎTRISÉ',
  completed: 'COMPLÉTÉ',
  'beaten-hardcore': 'BATTU (HC)',
  'beaten-softcore': 'BATTU',
};
const PROOF_AWARDS = { ...AWARDS, perfect: '100 %' };

// Les styles inline sont bloqués par la CSP : on les applique après coup
function applyInlineStyles(root) {
  root.querySelectorAll('[style]').forEach((el) => {
    const s = el.getAttribute('style');
    el.removeAttribute('style');
    s.split(';').forEach((rule) => {
      const i = rule.indexOf(':');
      if (i > 0) el.style.setProperty(rule.slice(0, i).trim(), rule.slice(i + 1).trim());
    });
  });
}

// Débloqués d'abord (les plus récents en haut), puis verrouillés du plus courant au plus rare.
// missingFirst : verrouillés d'abord (toujours du plus obtenu au moins obtenu), puis débloqués
function sortAchievements(list, missingFirst = false) {
  return list.slice().sort((a, b) => {
    if (a.done !== b.done) return (a.done ? -1 : 1) * (missingFirst ? -1 : 1);
    if (a.done) return b.time - a.time;
    return (b.pct ?? -1) - (a.pct ?? -1);
  });
}

function achHtml(a, lazy, extra = '') {
  const icon = a.done ? a.icon : a.iconLocked;
  const rare = a.pct != null && a.pct < 10;
  const right = [];
  if (a.points != null) right.push(`<div class="pts">${fmtPts(a.points)}</div>`);
  if (a.done) right.push(`<div>${a.hardcore ? '<span class="hc">HC</span> ' : ''}${fmtDate(a.time)}</div>`);
  if (a.pct != null) right.push(`<div class="${rare ? 'rare' : ''}">${fmtPct(a.pct)} des joueurs</div>`);
  return `<div class="ach ${a.done ? '' : 'locked'}">
    ${icon ? `<img ${lazy ? 'loading="lazy" ' : ''}src="${esc(icon)}">` : '<img>'}
    <div><div class="t">${esc(a.name)}</div><div class="d">${esc(a.desc)}</div></div>
    <div class="r">${right.join('')}${extra}</div></div>`;
}

// opts.links : liens HTML sous l'en-tête ; opts.labels : libellés des badges ; opts.who / opts.last : ligne joueur (capture)
function dheadHtml(g, data, opts = {}) {
  const labels = opts.labels || AWARDS;
  const img = g.source === 'ra' ? (data && data.boxArt) || g.image : g.image;
  const p = pct(g) * 100;
  let extra = '';
  if (data && g.source === 'ra') {
    const pts = data.achievements.reduce((s, a) => s + (a.points || 0), 0);
    const got = data.achievements.filter((a) => a.done).reduce((s, a) => s + (a.points || 0), 0);
    extra = ` · ${fmt(got)} / ${fmtPts(pts)}`;
  }
  // Les temps sont dans l'onglet « Temps » de la fiche (timesTableHtml), pas dans l'en-tête
  const badge = g.award && labels[g.award] ? `<span class="badge ${g.award}">${labels[g.award]}</span>` : '';
  let who = '';
  if (opts.who) {
    who = `<div class="who">${opts.who.avatar ? `<img src="${esc(opts.who.avatar)}">` : ''}<b>${esc(opts.who.name)}</b>${
      opts.last ? `<span>· Dernier succès le ${fmtDateTime(opts.last)}</span>` : ''
    }</div>`;
  }
  const links = opts.links && opts.links.length ? `<div class="links">${opts.links.join('')}</div>` : '';
  return `<div class="dhead ${g.source}">
    ${img ? `<img class="cover" src="${esc(img)}"${g.fallback ? ` data-fallback="${esc(g.fallback)}"` : ''}>` : ''}
    <div><h2>${esc(g.title)}</h2>
      <div><span class="tag ${g.source}">${esc(g.platform)}</span> ${badge}</div>
      <div class="pnum"><span><b>${g.unlocked}</b> / ${g.total} succès${g.source === 'ra' && g.unlockedHc ? ` (${g.unlockedHc} hardcore)` : ''}${extra}</span><span>${fmtPct(p)}</span></div>
      <div class="pbar"><i class="${p >= 100 ? 'full' : ''}" style="width:${p}%"></i></div>
      ${who}${links}
    </div></div>`;
}

// ---------- Temps : toi / médiane RA ----------

// Ton temps, en vert si plus rapide que la médiane, en orange si plus lent ; * = temps de jeu total
function youCell(you, approx, median) {
  if (!you) return '<td class="num muted">—</td>';
  const cls = median ? (you <= median ? 'faster' : 'slower') : '';
  return `<td class="num ${cls}">${fmtDuration(you)}${approx ? '<sup>*</sup>' : ''}</td>`;
}
const medianCell = (m) => `<td class="num">${m ? fmtDuration(m) : '<span class="muted">—</span>'}</td>`;
const APPROX_NOTE = '<p class="times-note"><sup>*</sup> temps de jeu total : jeu terminé avant que Palmarès note les temps</p>';

// Onglet « Temps » d'une fiche ; data : données de la fiche (playtime, medians) ou null pendant le chargement
function timesTableHtml(g, data) {
  if (g.sets) return '<div class="loading">Choisis un set pour voir ses temps.</div>';
  const rows = timeRows(g, data);
  const ra = g.source === 'ra';
  const body = rows
    .map((r) => `<tr><th>${esc(r.label)}</th>${youCell(r.you, r.approx, r.median)}${ra ? medianCell(r.median) : ''}</tr>`)
    .join('');
  return `<table class="times"><thead><tr><th></th><th class="num">Toi</th>${ra ? '<th class="num">Médiane</th>' : ''}</tr></thead>
    <tbody>${body}</tbody></table>${rows.some((r) => r.approx) ? APPROX_NOTE : ''}`;
}
