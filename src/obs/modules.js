// Modules OBS de Palmarès : description, options (schéma qui génère le formulaire des réglages) et valeurs par défaut.
// Inspiré des modules de « Retro Achievement Tracker », pour Steam et RetroAchievements.

// Style d'un élément de texte (police, taille, couleur, contour)
const text = (size, color = '#ffffff', bold = false) => ({
  font: 'Segoe UI',
  size,
  color,
  bold,
  outline: true,
  outlineColor: '#000000',
  outlineWidth: 2,
});

const ANIMS = [
  ['slide-left', 'Glisse depuis la gauche'],
  ['slide-right', 'Glisse depuis la droite'],
  ['slide-up', 'Glisse depuis le bas'],
  ['slide-down', 'Glisse depuis le haut'],
  ['fade', 'Fondu'],
  ['zoom', 'Zoom'],
  ['none', 'Aucune'],
];

// Champs : bool | number | select | text | color | rows | media | section
const MODULES = {
  alerts: {
    label: 'Alertes',
    size: [900, 300],
    hint: 'Popup à chaque succès débloqué, alerte spéciale « Maîtrise » (RA) / « 100 % » (Steam).',
    elements: { title: 'Titre', description: 'Description', points: 'Points / rareté', label: 'Bandeau « Succès débloqué »', line: 'Ligne de séparation' },
    fields: [
      { type: 'section', label: 'Succès' },
      { key: 'achievementEnabled', type: 'bool', label: 'Alertes de succès' },
      { key: 'achievementDuration', type: 'number', label: 'Durée d\'affichage (s)', min: 1, max: 60, step: 0.5 },
      { key: 'achievementBg', type: 'bool', label: 'Fond personnalisé (vidéo ou image)' },
      { key: 'achievementBgFile', type: 'media', slot: 'achievementBg', kind: 'visual', label: 'Fichier du fond' },
      { key: 'achievementBgX', type: 'number', label: 'Fond : position X (px)', step: 1 },
      { key: 'achievementBgY', type: 'number', label: 'Fond : position Y (px)', step: 1 },
      { key: 'achievementBgScale', type: 'number', label: 'Fond : échelle', min: 0.1, max: 5, step: 0.05 },
      { key: 'achievementBgFadeIn', type: 'number', label: 'Fond : fondu d\'entrée (ms)', min: 0, max: 5000, step: 50 },
      { key: 'achievementBgFadeOut', type: 'number', label: 'Fond : fondu de sortie (ms)', min: 0, max: 5000, step: 50 },
      { key: 'achievementSound', type: 'bool', label: 'Son' },
      { key: 'achievementSoundFile', type: 'media', slot: 'achievementSound', kind: 'audio', label: 'Fichier du son' },
      { key: 'achievementVolume', type: 'number', label: 'Volume (%)', min: 0, max: 100, step: 5 },
      { type: 'section', label: 'Maîtrise / 100 %' },
      { key: 'masteryEnabled', type: 'bool', label: 'Alertes de maîtrise / 100 %' },
      { key: 'masteryDuration', type: 'number', label: 'Durée d\'affichage (s)', min: 1, max: 60, step: 0.5 },
      { key: 'masteryBg', type: 'bool', label: 'Fond personnalisé (vidéo ou image)' },
      { key: 'masteryBgFile', type: 'media', slot: 'masteryBg', kind: 'visual', label: 'Fichier du fond' },
      { key: 'masteryBgX', type: 'number', label: 'Fond : position X (px)', step: 1 },
      { key: 'masteryBgY', type: 'number', label: 'Fond : position Y (px)', step: 1 },
      { key: 'masteryBgScale', type: 'number', label: 'Fond : échelle', min: 0.1, max: 5, step: 0.05 },
      { key: 'masteryBgFadeIn', type: 'number', label: 'Fond : fondu d\'entrée (ms)', min: 0, max: 5000, step: 50 },
      { key: 'masteryBgFadeOut', type: 'number', label: 'Fond : fondu de sortie (ms)', min: 0, max: 5000, step: 50 },
      { key: 'masterySound', type: 'bool', label: 'Son' },
      { key: 'masterySoundFile', type: 'media', slot: 'masterySound', kind: 'audio', label: 'Fichier du son' },
      { key: 'masteryVolume', type: 'number', label: 'Volume (%)', min: 0, max: 100, step: 5 },
      { type: 'section', label: 'Animations' },
      { key: 'inAnim', type: 'select', label: 'Entrée', options: ANIMS },
      { key: 'outAnim', type: 'select', label: 'Sortie', options: ANIMS },
      { key: 'speed', type: 'number', label: 'Vitesse des animations (ms)', min: 0, max: 3000, step: 50 },
      { key: 'frame', type: 'bool', label: 'Cadre doré par défaut (quand il n\'y a pas de fond personnalisé)' },
    ],
    defaults: {
      achievementEnabled: true,
      achievementDuration: 6,
      achievementBg: false,
      achievementBgX: 0,
      achievementBgY: 0,
      achievementBgScale: 1,
      achievementBgFadeIn: 300,
      achievementBgFadeOut: 300,
      achievementSound: false,
      achievementVolume: 60,
      masteryEnabled: true,
      masteryDuration: 10,
      masteryBg: false,
      masteryBgX: 0,
      masteryBgY: 0,
      masteryBgScale: 1,
      masteryBgFadeIn: 300,
      masteryBgFadeOut: 300,
      masterySound: false,
      masteryVolume: 70,
      inAnim: 'slide-left',
      outAnim: 'fade',
      speed: 500,
      frame: true,
    },
    style: { title: text(30, '#ffffff', true), description: text(20, '#d8dbe4'), points: text(20, '#f5c542', true), label: text(16, '#f5c542', true), line: { color: '#f5c542', width: 2 } },
  },

  focus: {
    label: 'Focus',
    size: [800, 160],
    hint: 'Le succès que tu chasses. Choisis-le dans la fiche du jeu (« Mettre en focus ») ou avec le raccourci.',
    elements: { title: 'Titre', description: 'Description', points: 'Points / rareté', line: 'Ligne de séparation' },
    fields: [
      { key: 'autoFocus', type: 'select', label: "Quand aucun succès n'est en focus", options: [['none', 'Ne rien afficher'], ['next', 'Premier succès verrouillé du jeu en cours'], ['easiest', 'Succès verrouillé le plus obtenu du jeu en cours']] },
      { key: 'refocus', type: 'select', label: 'Quand le succès en focus est débloqué', options: [['next', 'Passer au suivant dans l\'ordre'], ['easiest', 'Passer au plus facile restant (le plus obtenu)'], ['none', 'Ne plus rien afficher']] },
      { key: 'showIcon', type: 'bool', label: 'Afficher l\'icône' },
      { key: 'showPoints', type: 'bool', label: 'Afficher les points / la rareté' },
      { key: 'showSet', type: 'bool', label: 'Afficher le nom du subset' },
      { key: 'iconSize', type: 'number', label: 'Taille de l\'icône (px)', min: 24, max: 256, step: 4 },
    ],
    defaults: { autoFocus: 'none', refocus: 'next', showIcon: true, showPoints: true, showSet: true, iconSize: 96 },
    style: { title: text(28, '#ffffff', true), description: text(20, '#d8dbe4'), points: text(20, '#f5c542', true), line: { color: '#ffffff', width: 2 } },
  },

  'game-info': {
    label: 'Infos du jeu',
    size: [700, 400],
    hint: 'Jaquette et fiche du jeu en cours (RA : API RetroAchievements ; Steam : magasin Steam).',
    elements: { name: 'Libellés', value: 'Valeurs' },
    fields: [
      { key: 'showCover', type: 'bool', label: 'Afficher la jaquette' },
      { key: 'coverSize', type: 'number', label: 'Largeur de la jaquette (px)', min: 40, max: 600, step: 10 },
      { key: 'separator', type: 'text', label: 'Séparateur entre libellé et valeur' },
      { key: 'rows', type: 'rows', label: 'Lignes affichées', rows: [['title', 'Jeu'], ['set', 'Set (jeux RA à plusieurs sets)'], ['console', 'Plateforme'], ['developer', 'Développeur'], ['publisher', 'Éditeur'], ['genre', 'Genre'], ['released', 'Sortie']] },
    ],
    defaults: {
      showCover: true,
      coverSize: 220,
      separator: ' : ',
      rows: { title: { on: true, label: 'Jeu' }, set: { on: true, label: 'Set' }, console: { on: true, label: 'Plateforme' }, developer: { on: true, label: 'Développeur' }, publisher: { on: true, label: 'Éditeur' }, genre: { on: true, label: 'Genre' }, released: { on: true, label: 'Sortie' } },
    },
    style: { name: text(22, '#a7b0c4', true), value: text(22, '#ffffff') },
  },

  'user-stats': {
    label: 'Stats joueur',
    size: [600, 300],
    hint: 'Tes stats globales RetroAchievements et/ou Steam.',
    elements: { name: 'Libellés', value: 'Valeurs' },
    fields: [
      { key: 'source', type: 'select', label: 'Stats affichées', options: [['auto', 'Celles de la plateforme du jeu en cours'], ['ra', 'RetroAchievements'], ['steam', 'Steam'], ['both', 'Les deux']] },
      { key: 'layout', type: 'select', label: 'Disposition', options: [['column', 'Une stat par ligne'], ['row', 'Sur une seule ligne']] },
      { key: 'separator', type: 'text', label: 'Séparateur entre libellé et valeur' },
      { key: 'rows', type: 'rows', label: 'Stats RetroAchievements', rows: [['rank', 'Rang'], ['points', 'Points'], ['truePoints', 'True points'], ['ratio', 'Ratio'], ['awards', 'Récompenses'], ['mastered', 'Jeux maîtrisés']] },
      { key: 'steamRows', type: 'rows', label: 'Stats Steam', rows: [['total', 'Succès Steam'], ['perfect', 'Jeux à 100 %'], ['avg', 'Complétion moyenne']] },
    ],
    defaults: {
      source: 'auto',
      layout: 'column',
      separator: ' : ',
      rows: { rank: { on: true, label: 'Rang' }, points: { on: true, label: 'Points' }, truePoints: { on: true, label: 'True points' }, ratio: { on: true, label: 'Ratio' }, awards: { on: true, label: 'Récompenses' }, mastered: { on: true, label: 'Jeux maîtrisés' } },
      steamRows: { total: { on: true, label: 'Succès Steam' }, perfect: { on: true, label: 'Jeux à 100 %' }, avg: { on: true, label: 'Complétion moyenne' } },
    },
    style: { name: text(24, '#a7b0c4', true), value: text(24, '#ffffff', true) },
  },

  'game-stats': {
    label: 'Stats du jeu',
    size: [600, 260],
    hint: 'Progression dans le jeu en cours.',
    elements: { name: 'Libellés', value: 'Valeurs', line: 'Barre de progression' },
    fields: [
      { key: 'divider', type: 'text', label: 'Caractère entre débloqués et total (ex. « / »)' },
      { key: 'separator', type: 'text', label: 'Séparateur entre libellé et valeur' },
      { key: 'layout', type: 'select', label: 'Disposition', options: [['column', 'Une stat par ligne'], ['row', 'Sur une seule ligne']] },
      { key: 'showBar', type: 'bool', label: 'Barre de progression' },
      { key: 'rows', type: 'rows', label: 'Stats affichées', rows: [['achievements', 'Succès'], ['completion', 'Complétion'], ['points', 'Points'], ['truePoints', 'True points'], ['ratio', 'Ratio'], ['hardcore', 'Hardcore']] },
    ],
    defaults: {
      divider: ' / ',
      separator: ' : ',
      layout: 'column',
      showBar: true,
      rows: { achievements: { on: true, label: 'Succès' }, completion: { on: true, label: 'Complétion' }, points: { on: true, label: 'Points' }, truePoints: { on: true, label: 'True points' }, ratio: { on: true, label: 'Ratio' }, hardcore: { on: true, label: 'Hardcore' } },
    },
    style: { name: text(24, '#a7b0c4', true), value: text(24, '#ffffff', true), line: { color: '#a78bfa', width: 10 } },
  },

  'last-five': {
    label: 'Derniers succès',
    size: [700, 500],
    hint: 'Tes derniers succès débloqués.',
    elements: { title: 'Titre', description: 'Description', points: 'Points / date', line: 'Ligne de séparation' },
    fields: [
      { key: 'count', type: 'number', label: 'Nombre affiché', min: 1, max: 20, step: 1 },
      { key: 'scope', type: 'select', label: 'Succès pris en compte', options: [['all', 'Tous mes jeux'], ['game', 'Seulement le jeu en cours']] },
      { key: 'mode', type: 'select', label: 'Affichage', options: [['detailed', 'Détaillé (description et date)'], ['compact', 'Compact']] },
      { key: 'iconSize', type: 'number', label: 'Taille des icônes (px)', min: 24, max: 160, step: 4 },
      { key: 'autoscroll', type: 'bool', label: 'Défilement automatique si la liste dépasse' },
    ],
    defaults: { count: 5, scope: 'all', mode: 'detailed', iconSize: 64, autoscroll: true },
    style: { title: text(22, '#ffffff', true), description: text(17, '#d8dbe4'), points: text(16, '#f5c542'), line: { color: '#ffffff', width: 1 } },
  },

  'achievement-list': {
    label: 'Liste des succès',
    size: [900, 500],
    hint: 'Toutes les icônes du jeu en cours : verrouillées en gris, débloquées en couleur.',
    elements: { name: 'Titres des sets (mode « tous les sets combinés »)' },
    fields: [
      { key: 'columns', type: 'number', label: 'Colonnes', min: 1, max: 40, step: 1 },
      { key: 'iconSize', type: 'number', label: 'Taille des icônes (px)', min: 16, max: 160, step: 2 },
      { key: 'gap', type: 'number', label: 'Espacement (px)', min: 0, max: 40, step: 1 },
      { key: 'order', type: 'select', label: 'Ordre', options: [['game', 'Ordre du jeu'], ['unlocked', 'Manquants en bas (débloqués d\'abord)'], ['locked', 'Manquants en haut (verrouillés d\'abord)']] },
      { key: 'highlightLast', type: 'bool', label: 'Mettre en évidence le dernier débloqué' },
      { key: 'highlightColor', type: 'color', label: 'Couleur de mise en évidence' },
      { key: 'autoscroll', type: 'bool', label: 'Défilement automatique si ça dépasse' },
    ],
    defaults: { columns: 11, iconSize: 64, gap: 6, order: 'game', highlightLast: true, highlightColor: '#f5c542', autoscroll: true },
    style: { name: text(20, '#f5c542', true) },
  },
};

MODULES.timer = {
  label: 'Chrono',
  size: [600, 160],
  hint: 'Ton temps de jeu total sur le jeu en cours, qui défile en direct (façon LiveSplit). Il part du temps de jeu RA / Steam connu au lancement du jeu et s’arrête quand tous les succès sont faits (subsets : cases « Chrono » dans la fiche du jeu).',
  elements: { value: 'Chrono', name: 'Titre du jeu' },
  fields: [
    { key: 'showTitle', type: 'bool', label: 'Afficher le titre du jeu' },
    { key: 'idle', type: 'select', label: 'Quand tu ne joues pas', options: [['freeze', 'Garder le dernier temps'], ['hide', 'Ne rien afficher']] },
    { key: 'align', type: 'select', label: 'Alignement', options: [['left', 'À gauche'], ['center', 'Centré'], ['right', 'À droite']] },
  ],
  defaults: { showTitle: true, idle: 'freeze', align: 'center' },
  style: { value: text(64, '#ffffff', true), name: text(22, '#a7b0c4', true) },
};

const COMMON_STYLE = { background: '#161922', transparent: true, opacity: 85, border: false, borderColor: '#f5c542', borderWidth: 2, radius: 12, padding: 16 };

const OBS_DEFAULTS = {
  port: 4545,
  enabled: true,
  sourceMode: 'auto', // auto | steam | ra
  autoSwitchSet: false, // RA : afficher le set où l'on vient de débloquer un succès
  focusShortcut: '',
  textFiles: { enabled: false, dir: '' },
  media: { achievementBg: null, masteryBg: null, achievementSound: null, masterySound: null }, // { path, name, mtime }
  focus: null, // { gameId, key, ...succès }
  modules: Object.fromEntries(
    Object.entries(MODULES).map(([k, m]) => [k, { ...m.defaults, style: { ...COMMON_STYLE, el: m.style } }])
  ),
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Fusion profonde : les valeurs enregistrées l'emportent, les nouvelles options prennent leur valeur par défaut
function deepMerge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

// Schéma envoyé à l'interface (pas de fonctions)
const schema = () =>
  Object.fromEntries(Object.entries(MODULES).map(([k, m]) => [k, { label: m.label, size: m.size, hint: m.hint, elements: m.elements, fields: m.fields }]));

module.exports = { MODULES, OBS_DEFAULTS, deepMerge, schema };
