// Envoi des preuves de complétion sur un webhook Discord.
// L'URL du webhook est un secret : elle n'apparaît jamais dans les messages d'erreur ni dans les logs.

const WEBHOOK_RE = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;
const MAX_UPLOAD = 9.5 * 1024 * 1024; // limite Discord (10 Mo) avec une marge
const COLORS = { steam: 0x66c0f4, ra: 0xf5c542 };
const LABELS = {
  perfect: '100 %',
  mastered: 'Maîtrisé',
  completed: 'Complété',
  'beaten-hardcore': 'Battu (hardcore)',
  'beaten-softcore': 'Battu',
};

const { fmt, fmtPts, fmtDuration } = require('./renderer/format');

// Niveau RA annoncé -> clé de cache.raTimes (voir ratimes.js) et libellé
const TIME_KEY = { 'beaten-softcore': 'beaten', 'beaten-hardcore': 'beaten', completed: 'completed', mastered: 'mastered' };
const TIME_LABELS = { beaten: 'battu', completed: 'complété', mastered: 'maîtrisé' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isWebhookUrl = (url) => WEBHOOK_RE.test(String(url || '').trim());

// p = charge utile de la preuve (voir proofPayload dans main.js)
function buildMessage(p, { name, test }) {
  const g = p.game;
  const done = p.data.achievements.filter((a) => a.done);
  const parts = [`${g.unlocked} / ${g.total} succès`];
  if (g.source === 'ra') {
    if (g.unlockedHc) parts[0] += ` (${g.unlockedHc} en hardcore)`;
    const got = done.reduce((s, a) => s + (a.points || 0), 0);
    const all = p.data.achievements.reduce((s, a) => s + (a.points || 0), 0);
    parts.push(`${fmt(got)} / ${fmtPts(all)}`);
    // Temps figé pour le niveau annoncé, sinon temps de jeu total RA
    const key = TIME_KEY[g.award];
    const spent = key && g.raTimes ? g.raTimes[key] : 0;
    if (spent > 0) parts.push(`${TIME_LABELS[key]} en ${fmtDuration(spent)}`);
    else if (p.data.playtime > 0) parts.push(`${fmtDuration(p.data.playtime)} de jeu`);
  } else if (g.playtime) {
    parts.push(`${fmt(Math.round(g.playtime / 60))} h de jeu`);
  }
  const embed = {
    title: `🏆 ${name || 'Blanche'} a terminé ${g.title} !`.slice(0, 256),
    url: p.data.url,
    color: COLORS[g.source],
    description: `**${g.platform}** · ${LABELS[g.award] || 'Terminé'}\n${parts.join(' · ')}`,
    image: { url: 'attachment://preuve.png' },
    footer: { text: test ? 'Palmarès · message de test' : 'Palmarès' },
  };
  if (p.last) embed.timestamp = new Date(p.last).toISOString();
  return {
    content: test ? '*(Test de Palmarès)*' : undefined,
    embeds: [embed],
    allowed_mentions: { parse: [] },
  };
}

// images : tableau de NativeImage (la première va dans l'embed, les suivantes en pièces jointes)
function toFiles(images) {
  let files = images.map((img, i) => ({ name: i ? `preuve-${i + 1}.png` : 'preuve.png', type: 'image/png', data: img.toPNG() }));
  if (files.reduce((s, f) => s + f.data.length, 0) > MAX_UPLOAD) {
    files = images.map((img, i) => ({ name: i ? `preuve-${i + 1}.jpg` : 'preuve.jpg', type: 'image/jpeg', data: img.toJPEG(85) }));
  }
  return files;
}

function discordError(status, body) {
  let msg = '';
  try {
    msg = JSON.parse(body).message || '';
  } catch {}
  if (status === 401 || status === 404) return new Error(`webhook Discord invalide ou supprimé (HTTP ${status})`);
  return new Error(`Discord a refusé le message (HTTP ${status}${msg ? ' : ' + msg : ''})`);
}

async function send(url, message, images, tries = 4) {
  if (!isWebhookUrl(url)) throw new Error('URL de webhook Discord invalide');
  const files = toFiles(images);
  message.embeds[0].image.url = 'attachment://' + files[0].name;
  const payload = { ...message, attachments: files.map((f, id) => ({ id, filename: f.name })) };

  let lastErr;
  for (let attempt = 1; attempt <= tries; attempt++) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.data], { type: f.type }), f.name));
    let res;
    try {
      res = await fetch(url.trim() + '?wait=true', { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
    } catch {
      lastErr = new Error('réseau indisponible');
      if (attempt < tries) await sleep(2000 * attempt);
      continue;
    }
    if (res.ok) return;
    const body = await res.text().catch(() => '');
    if (res.status === 429) {
      let wait = Number(res.headers.get('retry-after')) || 5;
      try {
        wait = Number(JSON.parse(body).retry_after) || wait;
      } catch {}
      lastErr = new Error('Discord limite les envois (429)');
      if (attempt < tries) await sleep(Math.min(wait, 60) * 1000 + 250);
      continue;
    }
    if (res.status >= 500) {
      lastErr = discordError(res.status, body);
      if (attempt < tries) await sleep(3000 * attempt);
      continue;
    }
    throw discordError(res.status, body);
  }
  throw lastErr;
}

module.exports = { isWebhookUrl, buildMessage, send };
