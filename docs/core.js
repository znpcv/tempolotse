// Reine Rechenlogik ohne Browser-Abhängigkeiten, damit sie sich testen lässt.
(function (root) {
  const R = 6371000, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  function dist(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
      Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  // Bei hohem Tempo früher warnen: mindestens 20 Sekunden Vorlauf.
  const warnRadius = (base, kmh) => Math.max(base, kmh / 3.6 * 20);
  function nextAhead(pos, items, base) {
    if (pos.heading == null || pos.kmh < 5) return null;
    const max = warnRadius(base, pos.kmh);
    let best = null;
    for (const it of items) {
      const d = dist(pos, it);
      if (d > max || angle(bearing(pos, it), pos.heading) > 45) continue;
      if (!best || d < best.d) best = { it, d };
    }
    return best;
  }
  function limitOf(v) {
    const m = /^(\d{1,3})( ?mph)?$/.exec(String(v || '').trim());
    return m ? Math.round(+m[1] * (m[2] ? 1.609 : 1)) : null;
  }
  // Antwort der Overpass-API in einheitliche Einträge umwandeln.
  function parseOsm(json) {
    const out = new Map();
    const put = (id, lat, lon, type, limit) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const old = out.get(id);
      out.set(id, { id: 'osm' + id, lat, lon, type: old && old.type === 'ampel' ? 'ampel' : type, limit: limit || (old && old.limit) || null });
    };
    for (const e of json.elements || []) {
      const t = e.tags || {};
      if (e.type === 'node') put(e.id, e.lat, e.lon, t.enforcement === 'traffic_signals' ? 'ampel' : 'fest', limitOf(t.maxspeed));
      if (e.type === 'relation') for (const m of e.members || [])
        if (m.type === 'node' && m.role === 'device')
          put(m.ref, m.lat, m.lon, t.enforcement === 'traffic_signals' ? 'ampel' : 'fest', limitOf(t.maxspeed));
    }
    return [...out.values()];
  }
  const fmt = m => m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.max(0, Math.round(m / 10) * 10) + ' m';
  const api = { dist, bearing, angle, warnRadius, nextAhead, limitOf, parseOsm, fmt };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
