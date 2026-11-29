// Commandes dans le chat Twitch (!succes, !palmares, !dernier, !rare) et annonces de jeux terminés.
//
// Connexion : « Device Code Flow » OAuth (appli Twitch de type « Public », aucun serveur de redirection).
// Chat : IRC Twitch en TLS (irc.chat.twitch.tv:6697), sans dépendance externe.
// Tokens : uniquement dans config.json (twitchMain / twitchBot), jamais dans les logs ni envoyés à l'interface.
const tls = require('tls');
const { fmt, fmtPct, fmtPts, fmtProgress } = require('./renderer/format');

const ID = 'https://id.twitch.tv/oauth2';
const SCOPES = 'chat:read chat:edit';
const IRC_HOST = 'irc.chat.twitch.tv';
const AWARDS = { perfect: '100 %', mastered: 'maîtrisé', completed: 'complété', 'beaten-hardcore': 'battu en hardcore', 'beaten-softcore': 'battu' };

const DEFAULT_COMMANDS = {
  succes: { name: '!succes', on: true, tpl: '{jeu} : {debloques}/{total} succès ({pourcent})[ · {points}]' },
  palmares: { name: '!palmares', on: true, tpl: '{succes_steam} succès Steam[ · {succes_ra} succès RA] · {jeux_termines} jeux terminés[ · {points_ra} RA]' },
  dernier: { name: '!dernier', on: true, tpl: 'Dernier succès : {succes} ({jeu})[ · {rarete} des joueurs] · {date}' },
  rare: { name: '!rare', on: true, tpl: 'Succès le plus rare : {succes} ({jeu}) · {rarete} des joueurs' },
};
const DEFAULT_ANNOUNCE = '🏆 {jeu} terminé ({badge}) ! {debloques}/{total} succès[ · {points}]';

// {variable} remplacée ; [ … ] affiché seulement si toutes ses variables ont une valeur
function render(tpl, vars) {
  const val = (k) => (vars[k] == null ? '' : String(vars[k]));
  return String(tpl || '')
    .replace(/\[([^[\]]*)\]/g, (_m, inner) => ([...inner.matchAll(/\{(\w+)\}/g)].every((x) => val(x[1]) !== '') ? inner : ''))
    .replace(/\{(\w+)\}/g, (m, k) => (k in vars ? val(k) : m))
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 450);
}

function gameVars(g) {
  return {
    jeu: g.title,
    plateforme: g.platform,
    debloques: fmt(g.unlocked),
    total: fmt(g.total),
    pourcent: fmtProgress(g.unlocked, g.total),
    points: g.source === 'ra' && g.pointsTotal ? `${fmt(g.points)}/${fmtPts(g.pointsTotal)}` : '',
    hc: g.source === 'ra' && g.unlockedHc ? fmt(g.unlockedHc) : '',
    badge: AWARDS[g.award] || '',
  };
}
function statVars(s) {
  return {
    succes_steam: fmt(s.steamUnlocked),
    succes_ra: s.raUnlocked ? fmt(s.raUnlocked) : '',
    succes_total: fmt(s.unlocked),
    jeux_termines: fmt(s.finished),
    jeux_100_steam: fmt(s.steamPerfect),
    jeux_maitrises: fmt(s.raMastered),
    points_ra: s.raPoints ? fmtPts(s.raPoints) : '',
    points_ra_soft: s.raSoftPoints ? fmtPts(s.raSoftPoints) : '',
  };
}
function achVars(x) {
  return {
    succes: x.name,
    description: x.desc,
    jeu: x.game,
    plateforme: x.plat,
    rarete: x.pct != null ? fmtPct(x.pct) : '',
    date: new Date(x.t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
    points: x.pts != null ? fmtPts(x.pts) : '',
    hc: x.hc ? 'HC' : '',
  };
}

function parseIrc(line) {
  const tags = {};
  if (line[0] === '@') {
    const sp = line.indexOf(' ');
    for (const kv of line.slice(1, sp).split(';')) {
      const i = kv.indexOf('=');
      tags[i < 0 ? kv : kv.slice(0, i)] = i < 0 ? '' : kv.slice(i + 1);
    }
    line = line.slice(sp + 1);
  }
  let prefix = '';
  if (line[0] === ':') {
    const sp = line.indexOf(' ');
    prefix = line.slice(1, sp);
    line = line.slice(sp + 1);
  }
  const ti = line.indexOf(' :');
  const trailing = ti >= 0 ? line.slice(ti + 2) : '';
  const head = (ti >= 0 ? line.slice(0, ti) : line).split(' ');
  return { tags, nick: prefix.split('!')[0], command: head[0], params: head.slice(1), trailing };
}

async function postForm(url, body) {
  const res = await fetch(url, { method: 'POST', body: new URLSearchParams(body), signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// ctx : { config(), updateConfig(patch), onStatus(status),
//         data: { current(), stats(), last(), rarest() } }
function createTwitch(ctx) {
  const cfg = () => ctx.config();
  let sock = null;
  let buffer = '';
  let state = 'off';
  let error = null;
  let joined = false;
  let stopped = true;
  let retries = 0;
  let reconnectTimer = null;
  let lastData = 0;
  let login = null; // connexion par code en cours { slot, code, url }
  let loginAbort = null;
  const cooldowns = new Map();

  const channel = () => (cfg().twitchMain && cfg().twitchMain.login) || '';
  const senderSlot = () => (cfg().twitchUseBot && cfg().twitchBot ? 'twitchBot' : 'twitchMain');
  const commands = () => {
    const c = cfg().twitchCommands || {};
    return Object.fromEntries(Object.entries(DEFAULT_COMMANDS).map(([k, d]) => [k, { ...d, ...(c[k] || {}) }]));
  };

  function status() {
    const c = cfg();
    return {
      enabled: !!c.twitchEnabled,
      state,
      error,
      channel: channel(),
      main: c.twitchMain ? c.twitchMain.login : null,
      bot: c.twitchBot ? c.twitchBot.login : null,
      sender: c[senderSlot()] ? c[senderSlot()].login : null,
      login,
    };
  }
  function setState(s, err = null) {
    state = s;
    error = err;
    ctx.onStatus(status());
  }

  // ---------- Jetons ----------

  async function refresh(slot) {
    const t = cfg()[slot];
    if (!t || !t.refresh) throw new Error('reconnecte le compte Twitch');
    const r = await postForm(`${ID}/token`, { client_id: cfg().twitchClientId, grant_type: 'refresh_token', refresh_token: t.refresh });
    if (r.status !== 200 || !r.data.access_token) throw new Error('session Twitch expirée : reconnecte le compte dans les réglages');
    ctx.updateConfig({
      [slot]: { ...t, access: r.data.access_token, refresh: r.data.refresh_token || t.refresh, expiresAt: Date.now() + (r.data.expires_in || 3600) * 1000 },
    });
    return cfg()[slot].access;
  }

  async function accessToken(slot, force) {
    const t = cfg()[slot];
    if (!t) throw new Error('compte Twitch non connecté');
    if (force || !t.expiresAt || t.expiresAt - Date.now() < 5 * 60 * 1000) return refresh(slot);
    return t.access;
  }

  async function validate(token) {
    const res = await fetch(`${ID}/validate`, { headers: { Authorization: 'OAuth ' + token }, signal: AbortSignal.timeout(20000) });
    if (res.status !== 200) return null;
    return res.json();
  }

  // Twitch demande de valider les jetons toutes les heures
  setInterval(async () => {
    for (const slot of ['twitchMain', 'twitchBot']) {
      const t = cfg()[slot];
      if (!t) continue;
      try {
        if (!(await validate(t.access))) await refresh(slot);
      } catch {}
    }
  }, 60 * 60 * 1000);

  // ---------- Connexion d'un compte (Device Code Flow) ----------

  async function startLogin(slot, openUrl) {
    const clientId = (cfg().twitchClientId || '').trim();
    if (!clientId) throw new Error('colle d\'abord le Client ID de ton appli Twitch');
    if (loginAbort) loginAbort();
    const r = await postForm(`${ID}/device`, { client_id: clientId, scopes: SCOPES });
    if (r.status !== 200) throw new Error(`Twitch refuse la connexion (${r.data.message || 'HTTP ' + r.status}) : vérifie le Client ID et que l'appli est de type « Public »`);
    const d = r.data;
    login = { slot: slot === 'twitchBot' ? 'bot' : 'main', code: d.user_code, url: d.verification_uri };
    ctx.onStatus(status());
    openUrl(d.verification_uri);

    let aborted = false;
    loginAbort = () => (aborted = true);
    let interval = (d.interval || 5) * 1000;
    const deadline = Date.now() + (d.expires_in || 1800) * 1000;
    (async () => {
      while (!aborted && Date.now() < deadline) {
        await new Promise((res) => setTimeout(res, interval));
        if (aborted) return;
        let t;
        try {
          t = await postForm(`${ID}/token`, {
            client_id: clientId,
            scopes: SCOPES,
            device_code: d.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          });
        } catch {
          continue;
        }
        if (t.status === 200 && t.data.access_token) {
          const v = await validate(t.data.access_token).catch(() => null);
          ctx.updateConfig({
            [slot]: {
              login: v ? v.login : '',
              userId: v ? v.user_id : '',
              access: t.data.access_token,
              refresh: t.data.refresh_token,
              expiresAt: Date.now() + (t.data.expires_in || 3600) * 1000,
            },
          });
          login = null;
          loginAbort = null;
          restart(true);
          return;
        }
        const msg = t.data.message || '';
        if (msg === 'authorization_pending') continue;
        if (msg === 'slow_down') {
          interval += 5000;
          continue;
        }
        break; // code expiré ou refusé
      }
      if (!aborted) {
        login = null;
        loginAbort = null;
        setState(state, 'connexion Twitch annulée ou expirée : recommence');
      }
    })();
    return login;
  }

  function logout(slot) {
    ctx.updateConfig({ [slot]: null });
    restart(true);
  }

  // ---------- Chat (IRC) ----------

  const send = (line) => sock && !sock.destroyed && sock.write(line + '\r\n');

  function say(text, replyId) {
    if (!joined || !text) return false;
    send(`${replyId ? `@reply-parent-msg-id=${replyId} ` : ''}PRIVMSG #${channel()} :${text}`);
    return true;
  }

  function onCommand(tags, nick, text) {
    const word = text.trim().split(/\s+/)[0].toLowerCase();
    const entry = Object.entries(commands()).find(([, c]) => c.on && c.name.trim().toLowerCase() === word);
    if (!entry) return;
    const [key, cmd] = entry;
    const c = cfg();
    const isOwner = (tags.badges || '').includes('broadcaster/');
    const t = Date.now();
    const user = (tags['user-id'] || nick).toLowerCase();
    if (!isOwner) {
      if (t - (cooldowns.get(key) || 0) < (c.twitchCooldown ?? 15) * 1000) return;
      if (t - (cooldowns.get(key + ':' + user) || 0) < (c.twitchUserCooldown ?? 60) * 1000) return;
    }
    let reply = '';
    const stats = ctx.data.stats();
    if (key === 'succes') {
      const g = ctx.data.current();
      reply = g ? render(cmd.tpl, gameVars(g)) : render(commands().palmares.tpl, statVars(stats));
    } else if (key === 'palmares') {
      reply = render(cmd.tpl, statVars(stats));
    } else {
      const x = key === 'dernier' ? ctx.data.last() : ctx.data.rarest();
      reply = x ? render(cmd.tpl, achVars(x)) : 'Aucun succès pour l\'instant.';
    }
    if (say(reply, tags.id)) {
      cooldowns.set(key, t);
      cooldowns.set(key + ':' + user, t);
    }
  }

  function onLine(line) {
    lastData = Date.now();
    const m = parseIrc(line);
    switch (m.command) {
      case 'PING':
        send('PONG :' + (m.trailing || 'tmi.twitch.tv'));
        break;
      case 'RECONNECT':
        sock && sock.destroy();
        break;
      case 'NOTICE':
        if (/authentication failed|improperly formatted auth/i.test(m.trailing)) authFailed();
        break;
      case 'ROOMSTATE':
        joined = true;
        retries = 0;
        setState('connected');
        break;
      case 'PRIVMSG':
        if (m.trailing) onCommand(m.tags, m.nick, m.trailing);
        break;
    }
  }

  let authRetried = false;
  async function authFailed() {
    const slot = senderSlot();
    disconnect();
    if (authRetried) return setState('error', 'Twitch refuse la connexion : reconnecte le compte dans les réglages');
    authRetried = true;
    try {
      await accessToken(slot, true);
      connect();
    } catch (e) {
      setState('error', e.message);
    }
  }

  function disconnect() {
    clearTimeout(reconnectTimer);
    joined = false;
    if (sock) {
      sock.removeAllListeners();
      sock.on('error', () => {});
      sock.destroy();
    }
    sock = null;
  }

  function scheduleReconnect() {
    if (stopped) return;
    clearTimeout(reconnectTimer);
    const delay = Math.min(60, 2 ** Math.min(retries++, 6)) * 1000;
    setState('connecting', 'connexion perdue, nouvel essai…');
    reconnectTimer = setTimeout(connect, delay);
  }

  async function connect() {
    disconnect();
    const c = cfg();
    const slot = senderSlot();
    if (!c.twitchEnabled || !channel() || !c[slot]) {
      stopped = true;
      return setState('off', c.twitchEnabled && !channel() ? 'connecte ton compte Twitch (chaîne)' : null);
    }
    stopped = false;
    setState('connecting');
    let token;
    try {
      token = await accessToken(slot);
    } catch (e) {
      stopped = true;
      return setState('error', e.message);
    }
    buffer = '';
    lastData = Date.now();
    const s = tls.connect(6697, IRC_HOST, { servername: IRC_HOST });
    sock = s;
    s.setEncoding('utf8');
    s.on('secureConnect', () => {
      send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      send('PASS oauth:' + token);
      send('NICK ' + c[slot].login);
      send('JOIN #' + channel());
    });
    s.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\r\n');
      buffer = lines.pop();
      for (const l of lines) if (l) onLine(l);
    });
    s.on('error', () => {});
    s.on('close', () => {
      if (sock === s) {
        sock = null;
        joined = false;
        scheduleReconnect();
      }
    });
  }

  // Connexion silencieuse (pas de PING de Twitch depuis 6 min) : on se reconnecte
  setInterval(() => {
    if (sock && Date.now() - lastData > 6 * 60 * 1000) sock.destroy();
  }, 60 * 1000);

  let lastKey = '';
  function restart(force) {
    const c = cfg();
    const slot = senderSlot();
    const key = [c.twitchEnabled, channel(), slot, c[slot] && c[slot].login].join('|');
    if (!force && key === lastKey && (state === 'connected' || state === 'connecting')) return ctx.onStatus(status());
    lastKey = key;
    authRetried = false;
    retries = 0;
    connect();
  }

  // Annonce d'un jeu terminé (g : jeu au format bibliothèque, avec points RA si connus)
  function announce(g) {
    if (!cfg().twitchAnnounce || !g) return;
    say(render(cfg().twitchAnnounceTpl || DEFAULT_ANNOUNCE, gameVars(g)));
  }

  return {
    restart,
    startLogin,
    logout,
    announce,
    status,
    connected: () => joined,
    stop: () => {
      stopped = true;
      disconnect();
    },
  };
}

module.exports = { createTwitch, render, DEFAULT_COMMANDS, DEFAULT_ANNOUNCE };
