{
const C = Core, $ = id => document.getElementById(id);
// ---------- Speicher ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('tl.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('tl.' + k, JSON.stringify(v)); } catch {} };
const preview = !!self.claude || /claude/.test(location.hostname);
const uid = load('uid') || Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
save('uid', uid);

// ---------- Arten und Symbole (alle eigens gezeichnet) ----------
const g = {
  fest: '<path d="M22 36V22M15 13h14v9H15z"/><circle cx="22" cy="17.500" r="2"/>',
  mobil: '<path d="M10 28v-6l4-7h12l5 7h3v6z"/><circle cx="16" cy="29" r="3"/><circle cx="29" cy="29" r="3"/><path d="M12 22h18"/>',
  ampel: '<rect x="16" y="9" width="12" height="26" rx="4"/><circle cx="22" cy="15" r="2"/><circle cx="22" cy="22" r="2"/><circle cx="22" cy="29" r="2"/>',
  unfall: '<path d="M8 28v-6l5-5h7l3 6-2 5zM36 28v-8l-6-3-4 5 2 6zM22 9v5M15 10l2 4M29 10l-2 4"/>',
  stau: '<path d="M10 14h10v7H10zM24 14h10v7H24zM17 26h10v7H17z"/>',
  baustelle: '<path d="M18 11h8l5 22H13zM16 20h12M14 27h16"/>',
  hindernis: '<path d="M22 11l12 21H10zM22 19v6M22 28v1"/>',
  glaette: '<path d="M22 9v26M11 15l22 14M33 15L11 29"/>'
};
const TYPES = {
  mobil: ['Mobiler Blitzer', '#c8102e'], fest: ['Fester Blitzer', '#7a1fa2'], ampel: ['Ampelblitzer', '#a8480a'],
  unfall: ['Unfall', '#1d2733'], stau: ['Stau', '#8a5a00'], baustelle: ['Baustelle', '#8a5a00'],
  hindernis: ['Hindernis', '#1d2733'], glaette: ['Glätte', '#0b6a8f']
};
const line = (s, extra = '') => `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" ${extra}>${s}</svg>`;
const badge = t => line(`<rect x="2" y="2" width="40" height="40" rx="11" fill="${TYPES[t][1]}" stroke="#fff"/><g stroke="#fff">${g[t]}</g>`);
$('bfollow').innerHTML = line('<circle cx="22" cy="22" r="11"/><path d="M22 4v8M22 32v8M4 22h8M32 22h8"/>', 'stroke-width="3.500"');
$('bset').innerHTML = line('<path d="M6 13h32M6 31h32"/><circle cx="16" cy="13" r="5" fill="var(--bg)"/><circle cx="28" cy="31" r="5" fill="var(--bg)"/>');
const IDLE = line('<path d="M15 38L20 6M29 38L24 6M22 10v4M22 20v5M22 31v6"/>');

// ---------- Zustand ----------
const cfg = Object.assign({ sound: false, voice: true, radius: 600, off: [], agreed: false }, load('cfg', {}));
let mode = 'demo', pos = { lat: 51, lon: 10, heading: null, kmh: 0 }, trip = 0, follow = true, limit = null;
let osm = [], reports = [], mine = load('mine', []), server = false, active = null, timer = 0, watch = null, lock = null;
let lastFetch = null, osmBusy = false, osmRetry = 0, asked = null;
const told = new Map();
const items = () => (mode === 'demo' ? demoItems : [...osm, ...reports, ...(server ? [] : mine)]).filter(i => !cfg.off.includes(i.type));

// ---------- Karte ----------
const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([51, 10], 16);
map.attributionControl.setPrefix(false);
const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' });
const roads = L.layerGroup().addTo(map), pins = L.layerGroup().addTo(map), pinOf = new Map();
const car = L.marker([51, 10], { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'car', iconSize: [46, 46],
  html: '<svg viewBox="0 0 46 46"><circle cx="23" cy="23" r="21" fill="#0b4ea2" stroke="#fff" stroke-width="3"/><path d="M23 9l10 25-10-6-10 6z" fill="#fff"/></svg>' }) }).addTo(map);
map.on('dragstart', () => setFollow(false));
function setFollow(v) { follow = v; $('bfollow').setAttribute('aria-pressed', v); if (v) map.panTo([pos.lat, pos.lon]); }
function drawPins() {
  const list = items(), ids = new Set(list.map(i => i.id));
  for (const [id, m] of pinOf) if (!ids.has(id)) { pins.removeLayer(m); pinOf.delete(id); }
  for (const i of list) if (!pinOf.has(i.id)) {
    const m = L.marker([i.lat, i.lon], { title: TYPES[i.type][0], icon: L.divIcon({ className: 'pin', iconSize: [38, 38], html: badge(i.type) }) });
    m.on('click', () => detail(i)); pins.addLayer(m); pinOf.set(i.id, m);
  }
}

// ---------- Demostrecke: frei erfundene Schleife, keine echte Straße ----------
const M = 1 / 111195, at = (x, y) => ({ lat: 51 + y * M, lon: 10 + x * M / Math.cos(51 * Math.PI / 180) });
const ctrl = [[0, 0], [700, 120], [1500, 60], [2300, 420], [2500, 1150], [1950, 1700], [1100, 1620], [500, 1900], [-350, 1650], [-700, 950], [-520, 260]];
const route = [];
ctrl.forEach((_, i) => { const p = k => ctrl[(i + k + ctrl.length) % ctrl.length];
  for (let s = 0; s < 40; s++) { const t = s / 40, f = a => .5 * (2 * p(0)[a] + (p(1)[a] - p(-1)[a]) * t + (2 * p(-1)[a] - 5 * p(0)[a] + 4 * p(1)[a] - p(2)[a]) * t * t + (3 * p(0)[a] - p(-1)[a] - 3 * p(1)[a] + p(2)[a]) * t ** 3); route.push(at(f(0), f(1))); } });
const zone = i => [50, 50, 70, 100, 100, 70, 50, 30, 50, 70, 70][Math.floor(i / 40) % 11];
const demoItem = (id, i, type, lim) => ({ id: 'd' + id, ...route[i], type, limit: lim || null, demo: true });
const demoItems = [demoItem(1, 58, 'fest', 50), demoItem(2, 122, 'mobil', 100), demoItem(3, 190, 'baustelle'), demoItem(4, 250, 'ampel', 50), demoItem(5, 300, 'mobil', 30), demoItem(6, 385, 'unfall')];
let di = 18, df = 0;
function demoRoads() {
  const css = n => getComputedStyle(probe).getPropertyValue(n) && (probe.style.color = `var(${n})`, getComputedStyle(probe).color);
  const probe = document.body.appendChild(document.createElement('i'));
  const road = css('--road'), edge = css('--edge'); probe.remove(); roads.clearLayers();
  const main = [...route, route[0]].map(p => [p.lat, p.lon]);
  const side = [[[700, 120], [620, 900], [1100, 1620]], [[-700, 950], [620, 900], [2500, 1150]], [[1500, 60], [1600, -900]], [[-700, 950], [-1900, 1100]], [[2500, 1150], [3700, 1300]], [[500, 1900], [420, 2900]]]
    .map(l => l.map(([x, y]) => { const p = at(x, y); return [p.lat, p.lon]; }));
  for (const [col, a, b] of [[edge, 20, 13], [road, 15, 9]]) { side.forEach(l => L.polyline(l, { color: col, weight: b, interactive: false }).addTo(roads)); L.polyline(main, { color: col, weight: a, interactive: false }).addTo(roads); }
}
function demoStep(dt) {
  limit = zone(di);
  const want = limit + (di % 90 < 25 ? 6 : -2), kmh = pos.kmh + Math.max(-14 * dt, Math.min(9 * dt, want - pos.kmh));
  let go = kmh / 3.6 * dt, a = route[di], b = route[(di + 1) % route.length], len = C.dist(a, b);
  const moved = go; go += df;
  while (go >= len) { go -= len; di = (di + 1) % route.length; a = route[di]; b = route[(di + 1) % route.length]; len = C.dist(a, b); }
  df = go; const t = go / len;
  trip += moved;
  setPos({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, heading: C.bearing(a, b), kmh });
}

// ---------- Position, Warnung ----------
function setPos(p) {
  pos = p; car.setLatLng([p.lat, p.lon]);
  const svg = car.getElement()?.firstChild; if (svg && p.heading != null) svg.style.transform = `rotate(${p.heading}deg)`;
  if (follow) map.setView([p.lat, p.lon], map.getZoom(), { animate: false });
  $('kmh').textContent = Math.round(p.kmh); $('trip').textContent = (trip / 1000).toFixed(1).replace('.', ',') + ' km';
  warn();
}
function warn() {
  const list = items(), hit = C.nextAhead(pos, list, cfg.radius);
  // Vorbeigefahren: der eben noch gewarnte Punkt war sehr nah und liegt nicht mehr vor uns.
  if (active && hit?.it.id !== active.it.id) { if (active.d < 80 && !TYPES_FIXED.has(active.it.type)) ask(active.it); active = null; }
  for (const id of told.keys()) { const i = list.find(x => x.id === id); if (!i || C.dist(pos, i) > 2 * C.warnRadius(cfg.radius, pos.kmh)) told.delete(id); }
  if (hit) {
    active = hit; const n = told.get(hit.it.id) || 0, name = TYPES[hit.it.type][0];
    if (n < 1) { told.set(hit.it.id, 1); beep(2); say(`${name} in ${Math.round(hit.d / 50) * 50} Metern${hit.it.limit ? `, erlaubt ${hit.it.limit}` : ''}`); }
    else if (n < 2 && hit.d < 200) { told.set(hit.it.id, 2); beep(3); }
  }
  sign(hit);
  const max = hit?.it.limit || limit; $('kmh').parentNode.classList.toggle('over', !!max && pos.kmh > max + 3);
}
const TYPES_FIXED = new Set(['fest', 'ampel']);
let signKey = '';
const put = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
function sign(hit) {
  const key = hit ? hit.it.id : 'frei';
  if (key !== signKey) { signKey = key; $('sign').classList.toggle('warn', !!hit); $('sicon').innerHTML = hit ? badge(hit.it.type) : IDLE; }
  const lim = hit ? hit.it.limit : limit; $('limit').hidden = !lim; put('limit', lim ? String(lim) : '');
  if (hit) { put('stitle', C.fmt(hit.d)); put('ssub', TYPES[hit.it.type][0] + ' voraus'); $('bar').firstChild.style.width = 100 * Math.min(1, hit.d / C.warnRadius(cfg.radius, pos.kmh)) + '%'; return; }
  $('bar').firstChild.style.width = 0;
  if (mode === 'gps' && !lastFetch) { put('stitle', 'Keine Daten'); put('ssub', osmBusy ? 'Blitzerdaten werden geladen' : 'Blitzerdaten nicht erreichbar, neuer Versuch folgt'); return; }
  put('stitle', 'Freie Fahrt'); put('ssub', mode === 'demo' ? 'Erfundene Demostrecke' : 'Nichts gemeldet in deiner Richtung');
}

// ---------- Ton ----------
let ac = null;
function beep(n) { if (!cfg.sound || !ac) return; for (let i = 0; i < n; i++) { const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * .19; o.frequency.value = 940; o.connect(v).connect(ac.destination); v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(.35, t + .02); v.gain.exponentialRampToValueAtTime(.0001, t + .14); o.start(t); o.stop(t + .15); } }
function say(t) { if (!cfg.sound || !cfg.voice || !self.speechSynthesis) return; const u = new SpeechSynthesisUtterance(t); u.lang = 'de-DE'; speechSynthesis.cancel(); speechSynthesis.speak(u); }
function unlock() { const A = self.AudioContext || self.webkitAudioContext; if (!A) return; ac ||= new A(); ac.resume().catch(() => {}); }
function drawSound() { $('bsound').setAttribute('aria-pressed', cfg.sound); $('bsound').innerHTML = line('<path d="M7 17h7l10-8v26l-10-8H7z"/>' + (cfg.sound ? '<path d="M30 16c3 4 3 8 0 12M35 11c6 7 6 15 0 22"/>' : '<path d="M30 17l9 10M39 17l-9 10"/>')); }
addEventListener('pointerdown', () => cfg.sound && unlock());

// ---------- Blitzerdaten aus OpenStreetMap ----------
async function fetchOsm() {
  if (osmBusy || Date.now() < osmRetry || (lastFetch && C.dist(lastFetch, pos) < 8000)) return;
  osmBusy = true;
  // Gerundet, damit der Kartendienst nur die ungefähre Gegend erfährt.
  const c = { lat: +pos.lat.toFixed(2), lon: +pos.lon.toFixed(2) }, a = `(around:20000,${c.lat},${c.lon})`;
  const q = `[out:json][timeout:25];node[highway=speed_camera]${a};out body;relation[type=enforcement][enforcement~"^(maxspeed|traffic_signals)$"]${a};out body geom;`;
  try {
    const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw Error(r.status);
    const j = await r.json(); if (j.remark) throw Error(j.remark);
    osm = C.parseOsm(j); lastFetch = c; save('osm', { c, osm, t: Date.now() });
  } catch (e) {
    osmRetry = Date.now() + 60000;
    const k = load('osm'); if (!lastFetch && k && C.dist(k.c, pos) < 15000) { osm = k.osm; lastFetch = k.c; toast('Offline: gespeicherte Blitzerdaten werden benutzt.'); }
  }
  osmBusy = false; drawPins(); warn();
}

// ---------- Meldungen ----------
async function call(path, body) {
  const r = await fetch('api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw Error(r.status); return r.json();
}
async function sync() {
  if (mode !== 'gps') return;
  mine = mine.filter(m => m.until > Date.now());
  try { reports = (await call(`reports?lat=${pos.lat.toFixed(2)}&lon=${pos.lon.toFixed(2)}`)).filter(r => TYPES[r.type]); server = true; } catch { server = false; reports = []; }
  drawPins();
}
async function report(type) {
  const p = { type, lat: pos.lat, lon: pos.lon }, name = TYPES[type][0]; $('dlg').close();
  if (mode === 'demo') { const id = 'dx' + Date.now(); demoItems.push({ id, ...p, demo: true, limit: null }); told.set(id, 2); drawPins(); return toast(`${name} in der Demo eingetragen.`); }
  try { const r = await call('reports', { ...p, uid }); told.set(r.id, 2); await sync(); toast(`${name} gemeldet. Andere Fahrer sehen das jetzt.`); }
  catch (e) {
    if (e.message === '429') return toast('Zu viele Meldungen. Warte kurz.');
    if (server) return toast('Meldung nicht gesendet. Versuch es noch einmal.');
    const id = 'm' + Date.now(); mine.push({ id, ...p, limit: null, until: Date.now() + 4 * 36e5 }); told.set(id, 2); save('mine', mine); drawPins(); toast(`${name} nur auf diesem Gerät gespeichert, kein Server verbunden.`); }
}
let askT = 0, toastT = 0;
function ask(i) { asked = i; $('askq').textContent = `${TYPES[i.type][0]}: noch da?`; $('toast').hidden = true; $('ask').hidden = false; clearTimeout(askT); askT = setTimeout(() => $('ask').hidden = true, 12000); }
async function vote(there, i = asked) {
  $('ask').hidden = true; if ($('dlg').open) $('dlg').close(); if (!i) return;
  if (i.demo) { if (!there) { demoItems.splice(demoItems.findIndex(x => x.id === i.id), 1); drawPins(); } return toast(there ? 'Danke, bestätigt.' : 'Danke, aus der Demo entfernt.'); }
  if (mine.some(m => m.id === i.id)) { if (!there) { mine = mine.filter(m => m.id !== i.id); save('mine', mine); drawPins(); } return toast('Danke.'); }
  try { await call('vote', { id: i.id, there, uid }); await sync(); toast('Danke, deine Rückmeldung zählt.'); } catch { toast('Rückmeldung nicht gesendet.'); }
}
function toast(t) { $('ask').hidden = true; $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 4500); }

// ---------- Fenster ----------
function open(title, html) { $('dt').textContent = title; $('db').innerHTML = html; if (!$('dlg').open) $('dlg').showModal(); }
const each = (sel, fn) => $('db').querySelectorAll(sel).forEach(fn);
function detail(i) {
  open(TYPES[i.type][0], `<div class="row">${badge(i.type)}<span><b>${C.fmt(C.dist(pos, i))} entfernt</b><small>${i.limit ? `Erlaubt: ${+i.limit} km/h` : 'Tempolimit nicht bekannt'}</small></span></div>` +
    (TYPES_FIXED.has(i.type) && !i.demo && String(i.id).startsWith('osm') ? '<p class="note">Quelle: OpenStreetMap. Fehler lassen sich dort korrigieren.</p>' : '<button class="wide main" data-v="1">Noch da</button><button class="wide" data-v="">Nicht mehr da</button>'));
  each('[data-v]', b => b.onclick = () => vote(!!b.dataset.v, i));
}
$('brep').onclick = () => { open('Was siehst du?', '<div class="grid">' + Object.keys(TYPES).map(t => `<button data-t="${t}">${badge(t)}${TYPES[t][0]}</button>`).join('') + '</div><p class="note">Die Meldung wird an deiner aktuellen Position eingetragen. Am Steuer meldet der Beifahrer.</p>'); each('[data-t]', b => b.onclick = () => mode === 'gps' && !trackOk ? toast('Noch kein GPS-Signal.') : report(b.dataset.t)); };
$('blist').onclick = () => { const l = items().map(i => ({ i, d: C.dist(pos, i) })).sort((a, b) => a.d - b.d).slice(0, 30);
  open('In der Nähe', l.map(({ i, d }, n) => `<button class="row" data-n="${n}">${badge(i.type)}<span><b>${TYPES[i.type][0]}</b><small>${i.limit ? `Erlaubt: ${+i.limit} km/h` : 'Tempolimit nicht bekannt'}</small></span><b>${C.fmt(d)}</b></button>`).join('') || '<p>Hier ist gerade nichts eingetragen.</p>');
  each('[data-n]', b => b.onclick = () => { const i = l[b.dataset.n].i; $('dlg').close(); setFollow(false); map.setView([i.lat, i.lon], 16); }); };
$('bset').onclick = () => {
  const chk = (id, t, on) => `<label class="row"><span>${t}</span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}></label>`;
  open('Einstellungen', (preview ? '<p class="note">Diese Vorschau zeigt nur die Demofahrt. GPS ist auf dieser Seite nicht möglich.</p>' : `<button class="wide main" id="go">${mode === 'demo' ? 'Mit GPS starten' : 'Zurück zur Demofahrt'}</button>`) +
    (mode === 'demo' ? '<button class="wide" id="jump">Zum nächsten Punkt springen</button>' : '') +
    `<label class="row"><span>Warnen ab</span><select id="srad">${[300, 600, 1000, 1500].map(r => `<option value="${r}" ${r === cfg.radius ? 'selected' : ''}>${C.fmt(r)}</option>`)}</select></label>` + chk('svoice', 'Sprachansage', cfg.voice) + Object.keys(TYPES).map(t => chk('t-' + t, TYPES[t][0], !cfg.off.includes(t))).join('') +
    '<p class="note">Bei hohem Tempo kommt die Warnung früher, mindestens 20 Sekunden vorher.</p>');
  if ($('go')) $('go').onclick = () => mode === 'demo' ? consent() : startDemo();
  if ($('jump')) $('jump').onclick = demoJump;
  $('srad').onchange = e => { cfg.radius = +e.target.value; save('cfg', cfg); };
  $('svoice').onchange = e => { cfg.voice = e.target.checked; save('cfg', cfg); };
  for (const t in TYPES) $('t-' + t).onchange = e => { cfg.off = cfg.off.filter(x => x !== t); if (!e.target.checked) cfg.off.push(t); save('cfg', cfg); drawPins(); };
};
function consent() {
  if (cfg.agreed) return startGps();
  open('Bevor du startest', '<p>In Deutschland darf der Fahrer während der Fahrt keine Blitzerwarnung benutzen (§ 23 Abs. 1c StVO). Das gilt auch für Apps auf dem Handy. Nutze die App dort nur vor der Fahrt. In anderen Ländern gelten eigene Regeln.</p><p>Für die Karte und die Blitzerdaten gehen dein Kartenausschnitt und deine ungefähre Gegend an OpenStreetMap-Dienste.</p><button class="wide main" id="ok">Verstanden, GPS starten</button>');
  $('ok').onclick = () => { cfg.agreed = true; save('cfg', cfg); startGps(); };
}

// ---------- Betriebsarten ----------
let trackOk = false;
function reset() { clearInterval(timer); if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; lock?.release?.().catch(() => {}); lock = null; trip = 0; active = null; limit = null; told.clear(); $('ask').hidden = true; if ($('dlg').open) $('dlg').close(); }
function startDemo() {
  reset(); mode = 'demo'; $('mode').textContent = 'Demofahrt'; tiles.remove(); demoRoads(); drawPins(); setFollow(true); pos.kmh = 42;
  let last = performance.now(); timer = setInterval(() => { const n = performance.now(); demoStep(Math.min(.5, (n - last) / 1000)); last = n; }, 100); demoStep(.1);
}
// Springt in der Demo 350 m vor den nächsten Punkt, damit man nicht warten muss.
function demoJump() {
  const n = route.length, idx = i => route.reduce((b, p, k) => C.dist(p, i) < C.dist(route[b], i) ? k : b, 0);
  const next = items().filter(i => i.id !== active?.it.id).map(i => (idx(i) - di + n) % n).filter(k => k > 2).sort((a, b) => a - b)[0];
  $('dlg').close(); if (next === undefined) return toast('In der Demo ist kein weiterer Punkt eingetragen.');
  let k = (di + next) % n, d = 0;
  while (d < 350) { const q = (k - 1 + n) % n; d += C.dist(route[k], route[q]); k = q; }
  di = k; df = 0; active = null; told.clear(); $('ask').hidden = true; setFollow(true); demoStep(.1);
}
async function wake() { if (mode === 'gps' && document.visibilityState === 'visible') try { lock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', wake);
function startGps() {
  if (!navigator.geolocation || !isSecureContext) return toast('GPS braucht eine sichere Verbindung (https).');
  reset(); mode = 'gps'; trackOk = false; $('mode').textContent = 'GPS wird gesucht'; roads.clearLayers(); tiles.addTo(map); drawPins(); setFollow(true); wake();
  $('kmh').textContent = '0'; pos.kmh = 0; sign(null); put('stitle', 'GPS suchen'); put('ssub', 'Warte auf dein Signal');
  let ref = null;
  watch = navigator.geolocation.watchPosition(({ coords: c, timestamp: t }) => {
    const p = { lat: c.latitude, lon: c.longitude }; let kmh = c.speed != null ? c.speed * 3.6 : ref ? pos.kmh : 0, heading = c.heading != null && !isNaN(c.heading) ? c.heading : trackOk ? pos.heading : null;
    if (!ref) ref = { ...p, t };
    const d = C.dist(ref, p), dt = (t - ref.t) / 1000;
    if (d > Math.max(8, Math.min(30, c.accuracy / 2))) { if (c.heading == null || isNaN(c.heading)) heading = C.bearing(ref, p); if (c.speed == null && dt > 0) kmh = d / dt * 3.6; trip += d; ref = { ...p, t }; }
    else if (c.speed == null && dt > 6) kmh = 0;
    const first = !trackOk; trackOk = true; $('mode').textContent = `GPS ±${Math.round(c.accuracy)} m`;
    setPos({ ...p, heading, kmh }); fetchOsm(); if (first) sync();
  }, e => { if (e.code === 1) { startDemo(); toast('Standort nicht erlaubt. Gib ihn im Browser frei.'); } else $('mode').textContent = 'Kein GPS-Signal'; }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  timer = setInterval(() => { if (trackOk) { sync(); fetchOsm(); } }, 30000);
}

$('bfollow').onclick = () => setFollow(true);
$('bsound').onclick = () => { cfg.sound = !cfg.sound; save('cfg', cfg); unlock(); drawSound(); beep(1); toast(cfg.sound ? 'Warnton ist an.' : 'Warnton ist aus.'); };
$('yes').onclick = () => vote(true); $('no').onclick = () => vote(false); $('dx').onclick = () => $('dlg').close();
$('dlg').onclick = e => { if (e.target === $('dlg')) $('dlg').close(); };
const dark = matchMedia('(prefers-color-scheme:dark)');
function theme() { const t = document.documentElement.dataset.theme; $('map').classList.toggle('dark-tiles', t ? t === 'dark' : dark.matches); if (mode === 'demo') demoRoads(); }
dark.addEventListener('change', theme); const themeObs = new MutationObserver(theme); themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
const sizeObs = new ResizeObserver(() => map.invalidateSize({ animate: false })); sizeObs.observe($('map'));
drawSound(); theme(); startDemo();
if (!preview && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
