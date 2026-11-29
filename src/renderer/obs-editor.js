// Onglet « Overlay OBS » des réglages : liste des modules, formulaire généré depuis le schéma (src/obs/modules.js),
// aperçu en direct. Chaque changement est envoyé tout de suite (les sources OBS se mettent à jour sans recharger).
// Utilise $, esc, toast : voir app.js / detail.js
const ob = { obs: null, schema: null, media: {}, status: null, fonts: null, module: 'alerts' };

const getPath = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setPath(o, p, v) {
  const keys = p.split('.');
  let x = o;
  for (const k of keys.slice(0, -1)) x = x[k] = x[k] && typeof x[k] === 'object' ? x[k] : {};
  x[keys[keys.length - 1]] = v;
}

async function openObsEditor() {
  const res = await window.api.obsGet();
  if (!res.ok) return;
  Object.assign(ob, { obs: res.data.obs, schema: res.data.schema, media: res.data.media, status: res.data.status });
  $('obsOn').checked = ob.obs.enabled;
  $('obsPort').value = ob.obs.port;
  $('obsSource').value = ob.obs.sourceMode;
  $('obsAutoSet').checked = !!ob.obs.autoSwitchSet;
  $('obsTxt').checked = ob.obs.textFiles.enabled;
  $('obsTxtDir').value = ob.obs.textFiles.dir || '';
  $('obsShortcut').value = ob.obs.focusShortcut || '';
  renderObsStatus(ob.status);
  if (!ob.fonts) {
    const f = await window.api.obsFonts();
    ob.fonts = f.ok ? f.data : ['Segoe UI'];
  }
  renderModule();
}

function renderObsStatus(s) {
  if (!s) return;
  ob.status = s;
  const el = $('obsStatus');
  if (s.error) el.textContent = 'Serveur arrêté : ' + s.error + '. Change de port.';
  else if (!s.running) el.textContent = 'Serveur désactivé.';
  else {
    const n = Object.values(s.clients || {}).reduce((a, b) => a + b, 0);
    el.textContent = n ? `✓ ${n} source(s) connectée(s) (aperçu compris) : détection toutes les 20 s.` : `Serveur prêt sur ${s.base}. Aucune source connectée pour l'instant.`;
  }
  el.classList.toggle('error', !!s.error);
  if (ob.schema) renderModuleList();
}

function renderModuleList() {
  const counts = (ob.status && ob.status.clients) || {};
  $('obsModules').innerHTML = Object.entries(ob.schema)
    .map(([k, m]) => `<button class="${k === ob.module ? 'on' : ''}" data-mod="${k}">${esc(m.label)}${counts[k] ? ` <span class="dot" title="${counts[k]} source(s) connectée(s)">●</span>` : ''}<small>/obs/${k}</small></button>`)
    .join('');
}

const obsUrl = (m) => `${(ob.status && ob.status.base) || 'http://127.0.0.1:' + ob.obs.port}/obs/${m}`;

// ---------- Formulaire ----------

function fieldHtml(f, cfg) {
  const p = f.key;
  const v = f.key ? getPath(cfg, f.key) : null;
  switch (f.type) {
    case 'section':
      return `<h4>${esc(f.label)}</h4>`;
    case 'bool':
      return `<label class="check"><input type="checkbox" data-p="${p}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    case 'number':
      return `<label>${esc(f.label)} <input type="number" data-p="${p}" data-num value="${v}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} step="${f.step || 1}"></label>`;
    case 'text':
      return `<label>${esc(f.label)} <input type="text" data-p="${p}" value="${esc(v)}"></label>`;
    case 'color':
      return `<label>${esc(f.label)} <input type="color" data-p="${p}" value="${esc(v)}"></label>`;
    case 'select':
      return `<label>${esc(f.label)} <select data-p="${p}">${f.options.map(([o, l]) => `<option value="${o}" ${o === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    case 'rows':
      return `<div class="obs-rows"><div class="lbl">${esc(f.label)} (case = afficher, texte = libellé)</div>${f.rows
        .map(([k]) => `<div class="row"><input type="checkbox" data-p="${p}.${k}.on" ${v[k].on ? 'checked' : ''}><input type="text" data-p="${p}.${k}.label" value="${esc(v[k].label)}"></div>`)
        .join('')}</div>`;
    case 'media': {
      const m = ob.media[f.slot];
      return `<div class="obs-media"><span>${esc(f.label)} : <b>${m ? esc(m.name) : 'aucun'}</b></span>
        <button class="btn small" type="button" data-media="${f.slot}">Choisir…</button>${m ? `<button class="btn small" type="button" data-media-clear="${f.slot}">Retirer</button>` : ''}</div>`;
    }
  }
  return '';
}

function fontSelect(p, v) {
  // Liste des polices pas encore chargée (module choisi tout de suite) : au moins la police actuelle
  const all = ob.fonts || [];
  const fonts = all.includes(v) ? all : [v, ...all];
  return `<select data-p="${p}">${fonts.map((f) => `<option ${f === v ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>`;
}

function styleHtml(cfg, elements) {
  const st = cfg.style;
  let html = `<h4>Fond et bordure</h4><div class="grid2">
    <label class="check"><input type="checkbox" data-p="style.transparent" ${st.transparent ? 'checked' : ''}> Fond transparent</label>
    <label>Couleur du fond <input type="color" data-p="style.background" value="${st.background}"></label>
    <label>Opacité du fond (%) <input type="number" data-p="style.opacity" data-num min="0" max="100" value="${st.opacity}"></label>
    <label>Coins arrondis (px) <input type="number" data-p="style.radius" data-num min="0" max="60" value="${st.radius}"></label>
    <label class="check"><input type="checkbox" data-p="style.border" ${st.border ? 'checked' : ''}> Bordure</label>
    <label>Couleur de la bordure <input type="color" data-p="style.borderColor" value="${st.borderColor}"></label>
    <label>Épaisseur de la bordure (px) <input type="number" data-p="style.borderWidth" data-num min="1" max="20" value="${st.borderWidth}"></label>
    <label>Marge intérieure (px) <input type="number" data-p="style.padding" data-num min="0" max="80" value="${st.padding}"></label></div>`;
  for (const [k, label] of Object.entries(elements)) {
    const e = st.el[k];
    const p = `style.el.${k}`;
    if (k === 'line') {
      html += `<h4>${esc(label)}</h4><div class="grid2"><label>Couleur <input type="color" data-p="${p}.color" value="${e.color}"></label>
        <label>Épaisseur (px) <input type="number" data-p="${p}.width" data-num min="0" max="40" value="${e.width}"></label></div>`;
      continue;
    }
    html += `<h4>${esc(label)}</h4><div class="grid2">
      <label>Police ${fontSelect(p + '.font', e.font)}</label>
      <label>Taille (px) <input type="number" data-p="${p}.size" data-num min="6" max="200" value="${e.size}"></label>
      <label>Couleur <input type="color" data-p="${p}.color" value="${e.color}"></label>
      <label class="check"><input type="checkbox" data-p="${p}.bold" ${e.bold ? 'checked' : ''}> Gras</label>
      <label class="check"><input type="checkbox" data-p="${p}.outline" ${e.outline ? 'checked' : ''}> Contour</label>
      <label>Couleur du contour <input type="color" data-p="${p}.outlineColor" value="${e.outlineColor}"></label>
      <label>Épaisseur du contour (px) <input type="number" data-p="${p}.outlineWidth" data-num min="0" max="12" step="0.5" value="${e.outlineWidth}"></label></div>`;
  }
  return html;
}

function renderModule() {
  const m = ob.module;
  const sch = ob.schema[m];
  const cfg = ob.obs.modules[m];
  $('obsForm').innerHTML = `<h3>${esc(sch.label)}</h3><p class="hint">${esc(sch.hint)}</p>
    ${sch.fields.map((f) => fieldHtml(f, cfg)).join('')}${styleHtml(cfg, sch.elements)}`;
  renderModuleList();
  $('obsUrl').value = obsUrl(m);
  $('obsTests').innerHTML =
    m === 'alerts'
      ? '<button class="btn" type="button" data-test="achievement">Tester un succès</button><button class="btn" type="button" data-test="mastery">Tester une maîtrise</button>'
      : '<button class="btn" type="button" data-test="sample">Tester (données d\'exemple, 30 s)</button>';
  $('obsSize').textContent = `Taille conseillée de la source dans OBS : ${sch.size[0]} × ${sch.size[1]}.`;
  const frame = $('obsFrame');
  if (frame.dataset.src !== obsUrl(m)) {
    frame.dataset.src = obsUrl(m);
    frame.src = obsUrl(m);
  }
  sizePreview();
}

// L'aperçu garde les proportions de la source OBS conseillée
function sizePreview() {
  const [w, h] = ob.schema[ob.module].size;
  const box = $('obsPreview');
  const scale = Math.min(1, (box.clientWidth || 420) / w);
  const frame = $('obsFrame');
  frame.style.width = w + 'px';
  frame.style.height = h + 'px';
  frame.style.transform = `scale(${scale})`;
  box.style.height = Math.round(h * scale) + 'px';
}

// ---------- Enregistrement immédiat ----------

function mergeDeep(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? mergeDeep(a[k], v) : v;
  return out;
}

let obsTimer = null;
let obsPending = {};
function queueUpdate(patch) {
  obsPending = mergeDeep(obsPending, patch);
  clearTimeout(obsTimer);
  obsTimer = setTimeout(async () => {
    const p = obsPending;
    obsPending = {};
    const res = await window.api.obsUpdate(p);
    if (!res.ok) return toast('OBS : ' + res.error, true);
    ob.obs = res.data.obs;
    renderObsStatus(res.data.status);
    if (res.data.warning) toast(res.data.warning, true);
    if (p.port || p.enabled != null) renderModule();
  }, 200);
}

$('obsForm').addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset.p) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.num != null) {
    v = Number(v);
    if (el.value === '' || Number.isNaN(v)) return;
  }
  setPath(ob.obs.modules[ob.module], el.dataset.p, v);
  const patch = {};
  setPath(patch, el.dataset.p, v);
  queueUpdate({ modules: { [ob.module]: patch } });
});

$('obsForm').addEventListener('click', async (e) => {
  const pick = e.target.closest('[data-media]');
  const clear = e.target.closest('[data-media-clear]');
  if (!pick && !clear) return;
  const res = pick ? await window.api.obsMedia(pick.dataset.media, false) : await window.api.obsMedia(clear.dataset.mediaClear, true);
  if (!res.ok) return toast(res.error, true);
  ob.media = res.data;
  renderModule();
});

$('obsModules').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mod]');
  if (!b) return;
  ob.module = b.dataset.mod;
  renderModule();
});

$('obsTests').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-test]');
  if (!b) return;
  const kind = b.dataset.test;
  const res = await window.api.obsTest(ob.module, kind);
  if (!res.ok) return toast('Test impossible : ' + res.error, true);
  toast(kind === 'sample' ? 'Données d\'exemple affichées pendant 30 s' : `Alerte de test envoyée à ${res.data} source(s) « Alertes » (aperçu compris)`);
});

$('obsCopy').addEventListener('click', async () => {
  await window.api.copy($('obsUrl').value);
  toast('URL copiée : colle-la dans une « Source navigateur » OBS');
});
$('obsOpen').addEventListener('click', () => window.api.open($('obsUrl').value));

// Réglages généraux
$('obsOn').addEventListener('change', (e) => queueUpdate({ enabled: e.target.checked }));
$('obsPort').addEventListener('change', (e) => queueUpdate({ port: Number(e.target.value) }));
$('obsSource').addEventListener('change', (e) => queueUpdate({ sourceMode: e.target.value }));
$('obsAutoSet').addEventListener('change', (e) => queueUpdate({ autoSwitchSet: e.target.checked }));
$('obsTxt').addEventListener('change', (e) => queueUpdate({ textFiles: { enabled: e.target.checked } }));
$('obsShortcut').addEventListener('change', (e) => queueUpdate({ focusShortcut: e.target.value.trim() }));
$('obsTxtPick').addEventListener('click', async () => {
  const res = await window.api.obsPickDir();
  if (!res.ok || !res.data) return;
  $('obsTxtDir').value = res.data;
  queueUpdate({ textFiles: { dir: res.data } });
});
$('obsExport').addEventListener('click', async () => {
  const res = await window.api.obsExport();
  if (res.ok && res.data) toast('Réglages OBS exportés');
});
$('obsImport').addEventListener('click', async () => {
  const res = await window.api.obsImport();
  if (!res.ok) return toast('Import impossible : ' + res.error, true);
  if (!res.data) return;
  ob.obs = res.data.obs;
  ob.media = res.data.media;
  renderModule();
  toast('Réglages OBS importés');
});

window.api.onObsStatus(renderObsStatus);
window.addEventListener('resize', () => ob.schema && sizePreview());
