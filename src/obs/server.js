// Serveur local des sources navigateur OBS : http://127.0.0.1:<port>/obs/<module>
// N'écoute que sur 127.0.0.1 et refuse les autres noms d'hôte. Aucun secret n'est transmis :
// réglages d'affichage, jeu en cours, succès, stats. Les fichiers perso (fonds, sons) sont servis par
// identifiant (/obs/media/<emplacement>), jamais par leur chemin.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { MODULES } = require('./modules');

const PAGE = path.join(__dirname, '..', 'obs-page');
const ASSETS = {
  '/obs/assets/obs.js': [path.join(PAGE, 'obs.js'), 'text/javascript; charset=utf-8'],
  '/obs/assets/obs.css': [path.join(PAGE, 'obs.css'), 'text/css; charset=utf-8'],
  '/obs/assets/format.js': [path.join(__dirname, '..', 'renderer', 'format.js'), 'text/javascript; charset=utf-8'],
};
const MIME = {
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
};

// ctx : { snapshot(), moduleSettings(m), mediaPath(slot), onClients(), onTest(module, kind) → nombre de sources }
function createObsServer(ctx) {
  const clients = new Map(); // res -> module
  let server = null;
  let port = 0;
  let error = null;
  let heartbeat = null;

  const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

  // module = null : toutes les sources
  function broadcast(type, data, module = null) {
    const msg = event(type, data);
    for (const [res, m] of clients) if (!module || m === module) res.write(msg);
  }

  const counts = () => {
    const out = {};
    for (const m of clients.values()) out[m] = (out[m] || 0) + 1;
    return out;
  };

  function sendFile(res, file, type) {
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(data);
    });
  }

  // Fichier perso, avec requêtes partielles (lecture vidéo)
  function sendMedia(req, res, slot) {
    const file = ctx.mediaPath(slot);
    if (!file) return res.writeHead(404).end();
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return res.writeHead(404).end();
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (range) {
        const start = range[1] ? Number(range[1]) : 0;
        const end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
        if (start > end || start >= st.size) return res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end();
        res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes' });
        fs.createReadStream(file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
        fs.createReadStream(file).pipe(res);
      }
    });
  }

  function indexPage() {
    const rows = Object.entries(MODULES)
      .map(([k, m]) => `<li><a href="/obs/${k}">/obs/${k}</a> · ${m.label} (${m.size[0]} × ${m.size[1]})</li>`)
      .join('');
    return `<!DOCTYPE html><meta charset="utf-8"><title>Palmarès · OBS</title>
<body style="font:16px system-ui;background:#0e1016;color:#e7e9ee;padding:30px"><h1>Palmarès · sources OBS</h1><ul style="line-height:1.9">${rows}</ul>
<p>Tests : <a style="color:#a78bfa" href="/obs/test/alerts?kind=achievement">alerte succès</a> · <a style="color:#a78bfa" href="/obs/test/alerts?kind=mastery">alerte maîtrise</a> · <a style="color:#a78bfa" href="/obs/test/sample">données d'exemple (30 s)</a></p></body>`;
  }

  function handle(req, res) {
    const host = String(req.headers.host || '').toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return res.writeHead(403).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname.replace(/\/+$/, '') || '/';

    if (p === '/' || p === '/obs') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(indexPage());
    }
    if (p === '/obs/events') {
      const m = url.searchParams.get('m');
      if (!MODULES[m]) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n' + event('init', { settings: ctx.moduleSettings(m), state: ctx.snapshot() }));
      clients.set(res, m);
      ctx.onClients(counts());
      req.on('close', () => {
        clients.delete(res);
        ctx.onClients(counts());
      });
      return;
    }
    const test = /^\/obs\/test\/([\w-]+)$/.exec(p);
    if (test) {
      const n = ctx.onTest(test[1], url.searchParams.get('kind') || 'achievement');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(`<!DOCTYPE html><meta charset="utf-8"><body style="font:16px system-ui;background:#0e1016;color:#e7e9ee;padding:30px">Test envoyé à <b>${n}</b> source(s) OBS. <a style="color:#a78bfa" href="/obs">Retour</a></body>`);
    }
    const media = /^\/obs\/media\/(\w+)$/.exec(p);
    if (media) return sendMedia(req, res, media[1]);
    if (ASSETS[p]) return sendFile(res, ...ASSETS[p]);
    const mod = /^\/obs\/([\w-]+)$/.exec(p);
    if (mod && MODULES[mod[1]]) return sendFile(res, path.join(PAGE, 'index.html'), 'text/html; charset=utf-8');
    res.writeHead(404).end();
  }

  function stop() {
    clearInterval(heartbeat);
    for (const res of clients.keys()) res.end();
    clients.clear();
    ctx.onClients({});
    if (server) server.close();
    server = null;
  }

  function start(newPort) {
    stop();
    port = newPort;
    error = null;
    return new Promise((resolve) => {
      server = http.createServer(handle);
      server.on('error', (e) => {
        error = e.code === 'EADDRINUSE' ? `le port ${port} est déjà utilisé` : e.message;
        server = null;
        resolve(false);
      });
      server.listen(port, '127.0.0.1', () => {
        heartbeat = setInterval(() => {
          for (const res of clients.keys()) res.write(': ping\n\n');
        }, 25000);
        resolve(true);
      });
    });
  }

  return {
    start,
    stop,
    broadcast,
    clients: () => clients.size,
    status: () => ({ running: !!server, port, error, clients: counts() }),
  };
}

module.exports = { createObsServer };
