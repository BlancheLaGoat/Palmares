// Onglet « Temps » : tous les jeux terminés, ton temps et la médiane des joueurs RA.
// Utilise $, esc, openDetail (app.js) et youCell, medianCell, APPROX_NOTE (detail.js)
const TIME_AWARDS = {
  perfect: '100 %',
  mastered: 'Maîtrisé',
  completed: 'Complété',
  'beaten-hardcore': 'Battu (HC)',
  'beaten-softcore': 'Battu',
};

let timesLoading = false;

async function showTimes() {
  if (timesLoading) return;
  timesLoading = true;
  const el = $('timesList');
  if (!el.querySelector('table')) {
    el.innerHTML = '<div class="loading">Chargement des temps… La première fois, Palmarès lit chaque jeu RA terminé (environ 30 s).</div>';
  }
  const res = await window.api.timesList();
  timesLoading = false;
  if (!res.ok) return (el.innerHTML = `<div class="loading">Erreur : ${esc(res.error)}</div>`);
  renderTimes(res.data);
}

function renderTimes(list) {
  const el = $('timesList');
  if (!list.length) return (el.innerHTML = '<div class="loading">Aucun jeu terminé pour l\'instant.</div>');
  const compared = list.filter((g) => g.you && g.median);
  const faster = compared.filter((g) => g.you <= g.median).length;
  const summary = compared.length
    ? `<p class="times-summary">Plus rapide que la médiane sur <b>${faster}</b> jeu${faster > 1 ? 'x' : ''} sur ${compared.length}</p>`
    : '';
  const rows = list
    .map(
      (g) => `<tr data-gid="${esc(g.id)}">
        <th>${esc(g.title)}</th>
        <td><span class="tag ${g.source}">${esc(g.platform)}</span></td>
        <td><span class="badge ${g.award}">${TIME_AWARDS[g.award] || ''}</span></td>
        ${youCell(g.you, g.approx, g.median)}${medianCell(g.median)}
      </tr>`
    )
    .join('');
  el.innerHTML = `${summary}<table class="times big"><thead><tr>
      <th>Jeu</th><th>Plateforme</th><th>Niveau</th><th class="num">Toi</th><th class="num">Médiane</th>
    </tr></thead><tbody>${rows}</tbody></table>${list.some((g) => g.approx) ? APPROX_NOTE : ''}`;
}

$('timesList').addEventListener('click', (e) => {
  const row = e.target.closest('[data-gid]');
  if (row) openDetail(row.dataset.gid);
});
