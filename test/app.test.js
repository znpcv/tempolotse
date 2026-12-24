const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../docs/core.js'), { create, clientIp } = require('../server.js');
test('Entfernung und Richtung', () => {
  assert.ok(Math.abs(C.dist({ lat: 51, lon: 10 }, { lat: 52, lon: 10 }) - 111195) < 5);
  assert.ok(Math.abs(C.bearing({ lat: 51, lon: 10 }, { lat: 51, lon: 10.01 }) - 90) < .1);
  assert.equal(C.angle(350, 10), 20);
});
test('warnt nur nach vorn und im Radius', () => {
  const cam = { id: 1, lat: 51.004, lon: 10 }, p = { lat: 51, lon: 10, kmh: 50 };
  assert.equal(C.nextAhead({ ...p, heading: 0 }, [cam], 600).it, cam);
  assert.equal(C.nextAhead({ ...p, heading: 180 }, [cam], 600), null);
  assert.equal(C.nextAhead({ ...p, heading: 0 }, [cam], 300), null);
  assert.ok(C.nextAhead({ ...p, heading: 0, kmh: 130 }, [cam], 300));
});
test('OSM-Daten: Knoten und Relationen ohne Dopplung', () => {
  const r = C.parseOsm({ elements: [{ type: 'node', id: 7, lat: 51, lon: 10, tags: { highway: 'speed_camera' } },
    { type: 'relation', id: 1, tags: { enforcement: 'maxspeed', maxspeed: '70' }, members: [{ type: 'node', role: 'device', ref: 7, lat: 51, lon: 10 }, { type: 'node', role: 'from', ref: 8, lat: 51, lon: 10 }] }] });
  assert.deepEqual(r, [{ id: 'osm7', lat: 51, lon: 10, type: 'fest', limit: 70 }]);
});
test('Server: melden, zusammenfassen, abstimmen, ablehnen', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tl-')), 'r.json'), s = create(f); await new Promise(r => s.listen(0, r));
  const b = `http://localhost:${s.address().port}`, u = c => c.repeat(24), post = (p, o) => fetch(b + p, { method: 'POST', body: JSON.stringify(o) });
  const list = async () => (await fetch(b + '/api/reports?lat=51&lon=10')).json();
  try {
    const a = await (await post('/api/reports', { type: 'mobil', lat: 51, lon: 10, uid: u('a') })).json();
    const d = await (await post('/api/reports', { type: 'mobil', lat: 51.0005, lon: 10, uid: u('b') })).json();
    assert.equal(a.id, d.id); assert.equal((await list())[0].yes, 2);
    assert.ok(!JSON.stringify(await list()).includes(u('a')));
    for (const c of 'cde') await post('/api/vote', { id: a.id, there: false, uid: u(c) });
    assert.equal((await list()).length, 0);
    assert.equal((await post('/api/reports', { type: 'constructor', lat: 51, lon: 10, uid: u('a') })).status, 400);
    assert.equal((await fetch(b + '/..%2fserver.js')).status, 403);
    assert.equal((await fetch(b + '/')).status, 200);
    let last; for (let i = 0; i < 8; i++) last = await post('/api/vote', { id: 'x', there: true, uid: u('f') }); assert.equal(last.status, 429);
  } finally { s.close(); }
});
test('Begrenzung pro IP-Adresse, auch bei wechselnden Geräten', async () => {
  process.env.TRUST_PROXY = '1';
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tl-')), 'r.json'), s = create(f); await new Promise(r => s.listen(0, r));
  const hit = (i, ip) => fetch(`http://localhost:${s.address().port}/api/vote`, { method: 'POST', headers: { 'x-forwarded-for': 'gefaelscht, ' + ip }, body: JSON.stringify({ id: 'x', uid: i.toString(16).padStart(24, '0') }) }).then(r => r.status);
  try {
    for (let i = 0; i < 30; i++) assert.equal(await hit(i, '1.2.3.4'), 404);
    assert.equal(await hit(31, '1.2.3.4'), 429); assert.equal(await hit(32, '5.6.7.8'), 404);
    const ip = v => clientIp({ headers: { 'x-forwarded-for': v }, socket: {} });
    assert.equal(ip('2001:db8:1:2:3:4:5:6'), ip('2001:db8:1:2::9')); assert.notEqual(ip('2001:db8:1:2::9'), ip('2001:db8:1:3::9'));
  } finally { s.close(); delete process.env.TRUST_PROXY; }
});
