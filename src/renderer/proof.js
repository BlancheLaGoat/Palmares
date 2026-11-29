// Page de capture de preuve : appelée par src/capture.js via executeJavaScript(renderProof(...))

function waitImg(img) {
  return new Promise((resolve) => {
    if (!img.getAttribute('src')) return resolve(false);
    if (img.complete) return resolve(img.naturalWidth > 0);
    img.addEventListener('load', () => resolve(true), { once: true });
    img.addEventListener('error', () => resolve(false), { once: true });
  });
}

async function loadImage(img) {
  let ok = await waitImg(img);
  if (!ok && img.dataset.fallback) {
    img.src = img.dataset.fallback;
    ok = await waitImg(img);
  }
  if (!ok) img.classList.add('broken');
}

// p = { game, data, user, last, generatedAt } ; renvoie la hauteur totale de la page
window.renderProof = async function renderProof(p, maxHeight) {
  const root = document.getElementById('proof');
  const done = sortAchievements(p.data.achievements.filter((a) => a.done));
  root.innerHTML =
    dheadHtml(p.game, p.data, { labels: PROOF_AWARDS, who: p.user, last: p.last }) +
    `<div class="proof-title">Succès débloqués (${done.length})</div>` +
    `<div class="ach-list" id="list">${done.map((a) => achHtml(a, false)).join('')}</div>` +
    `<div class="proof-foot">Palmarès · capture du ${fmtDateTime(p.generatedAt)}</div>`;
  applyInlineStyles(root);

  // Attendre jaquette, avatar et icônes (20 s max)
  await Promise.race([
    Promise.all([...root.querySelectorAll('img')].map(loadImage)),
    new Promise((r) => setTimeout(r, 20000)),
  ]);
  await document.fonts.ready;

  // Hauteur réelle du contenu (indépendante de la taille actuelle de la fenêtre)
  const contentHeight = () => Math.ceil(root.getBoundingClientRect().height);

  // Liste trop longue pour 4 images : on coupe la fin
  if (contentHeight() > maxHeight) {
    const list = document.getElementById('list');
    const rows = [...list.querySelectorAll('.ach')];
    const note = document.createElement('div');
    note.className = 'loading';
    list.appendChild(note);
    let removed = 0;
    while (contentHeight() > maxHeight && rows.length > 1) {
      rows.pop().remove();
      removed++;
      note.textContent = `… et ${removed} autre${removed > 1 ? 's' : ''} succès`;
    }
  }
  return contentHeight();
};
