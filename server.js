// Liefert die App aus und teilt Meldungen zwischen Nutzern. Ohne Abhängigkeiten.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { dist } = require('./docs/core.js');
const H = 36e5, TTL = { mobil: 4 * H, fest: 720 * H, ampel: 720 * H, unfall: 2 * H, stau: H, baustelle: 72 * H, hindernis: 2 * H, glaette: 3 * H };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const PUB = path.join(__dirname, 'docs');

// Hinter Caddy steht die echte Adresse im letzten Eintrag von X-Forwarded-For.
// Nur mit TRUST_PROXY=1 auswerten, sonst könnte jeder sie fälschen.
function clientIp(req) {
  const f = process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for'];
  const ip = f ? f.split(',').pop().trim() : req.socket.remoteAddress || '';
  // Bei IPv6 gehört einem Anschluss ein ganzes /64-Netz.
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [a, b] = ip.split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : [];
  if (b !== undefined) while (h.length + t.length < 8) h.push('0');
  return [...h, ...t].slice(0, 4).join(':');
}
function create(file) {
  let db = []; try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const hits = new Map();
  const persist = () => { fs.writeFileSync(file + '.tmp', JSON.stringify(db)); fs.renameSync(file + '.tmp', file); };
  const clean = () => { const n = Date.now(); db = db.filter(r => r.until > n); };
  const view = r => ({ id: r.id, type: r.type, lat: r.lat, lon: r.lon, at: r.at, yes: r.yes.length, no: r.no.length });
  const send = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  // Höchstens max Anfragen pro Minute und Schlüssel (Gerät oder IP-Adresse).
  const limited = (key, max) => {
    const n = Date.now(), l = (hits.get(key) || []).filter(t => n - t < 6e4);
    if (l.length >= max) return true;
    l.push(n); hits.set(key, l);
    if (hits.size > 5000) for (const [k, v] of hits) if (n - v[v.length - 1] >= 6e4) hits.delete(k);
    return false;
  };
  const point = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180;

  function post(url, b, res, ip) {
    if (limited('ip ' + ip, 30)) return send(res, 429, { error: 'zu viele' });
    if (!b || typeof b.uid !== 'string' || !/^[0-9a-f]{24}$/.test(b.uid)) return send(res, 400, { error: 'uid' });
    if (limited('uid ' + b.uid, 6)) return send(res, 429, { error: 'zu viele' });
    clean();
    if (url === '/api/reports') {
      if (!Object.hasOwn(TTL, b.type) || !point(b.lat, b.lon)) return send(res, 400, { error: 'daten' });
      // Gleiche Meldung in der Nähe wird bestätigt statt verdoppelt.
      let r = db.find(x => x.type === b.type && dist(x, b) < 150);
      if (r) { if (!r.yes.includes(b.uid)) r.yes.push(b.uid); r.no = r.no.filter(u => u !== b.uid); r.until = Date.now() + TTL[r.type]; }
      else db.push(r = { id: crypto.randomUUID(), type: b.type, lat: b.lat, lon: b.lon, at: Date.now(), until: Date.now() + TTL[b.type], yes: [b.uid], no: [] });
      persist(); return send(res, 201, view(r));
    }
    if (url === '/api/vote') {
      const r = db.find(x => x.id === b.id); if (!r) return send(res, 404, { error: 'unbekannt' });
      r.yes = r.yes.filter(u => u !== b.uid); r.no = r.no.filter(u => u !== b.uid); (b.there === true ? r.yes : r.no).push(b.uid);
      if (b.there === true) r.until = Date.now() + TTL[r.type];
      if (r.no.length > r.yes.length) db = db.filter(x => x !== r);
      persist(); return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'pfad' });
  }
  return http.createServer((req, res) => {
    let u, p; try { u = new URL(req.url, 'http://x'); p = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
    if (req.method === 'POST') {
      let s = '', big = false;
      req.on('data', d => { if (big) return; s += d; if (s.length > 2000) { big = true; send(res, 413, { error: 'groß' }); } });
      req.on('end', () => { if (big) return; let b; try { b = JSON.parse(s); } catch { return send(res, 400, { error: 'json' }); } post(p, b, res, clientIp(req)); });
      return;
    }
    if (p === '/api/reports') {
      const c = { lat: parseFloat(u.searchParams.get('lat')), lon: parseFloat(u.searchParams.get('lon')) };
      if (!point(c.lat, c.lon)) return send(res, 400, { error: 'ort' });
      clean(); return send(res, 200, db.filter(r => dist(r, c) < 30000).map(view));
    }
    const f = path.join(PUB, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('Nicht gefunden'); } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(d); });
  });
}
module.exports = { create, clientIp };
if (require.main === module) { const port = process.env.PORT || 8080; create(process.env.DATA || path.join(__dirname, 'reports.json')).listen(port, () => console.log(`Tempolotse läuft auf http://localhost:${port}`)); }
