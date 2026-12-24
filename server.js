// Eat & Bury online server.
// - Serves the game page (public/index.html).
// - Connects players in rooms over WebSockets and relays their messages.
// The server runs every online game itself (game.js), so no player's phone is in charge.
// No extra packages needed: uses only what comes with Node.js.
const STATS = require('./stats'); // first: it also counts server errors
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Game, MCSTAT } = require('./game');
const ACC = require('./accounts');
const DW = require('./diwan');
const CUP = require('./cup'); // (15 Dec) «كأس الأسبوع»
const SO = require('./social');
let GIFT_PRICE = {}; try { GIFT_PRICE = require('./gift_prices.json') } catch (e) {} // (19 Dec) the table's gift prices, the same as the phones'
const CLEAN = (() => { try { return require('./clean') } catch (e) { return { mask: x => x } } })();

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };   // (24 Dec, sounds) the recorded sounds and the music

const GZ = new Map(), RATE = new Map();
const TAGS = new Map(); // file -> { k: size:date, t: mark made from the content }
setInterval(() => RATE.clear(), 10 * 60e3).unref();
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/health') { res.end('ok'); return; }
  if (url.startsWith('/api/dw/')) { let b = ''; req.on('data', d => { b += d; if (b.length > 20000) req.destroy() }); req.on('end', () => { let body = {}; try { body = b ? JSON.parse(b) : {} } catch (e) {} DW.http(req, res, url, body, live) }); return; }
  if (url === '/api/cup' || url.startsWith('/api/cup/')) { let b = ''; req.on('data', d => { b += d; if (b.length > 4000) req.destroy() }); req.on('end', () => { let body = {}; try { body = b ? JSON.parse(b) : {} } catch (e) {} CUP.http(req, res, url, body) }); return; }
  if (url.startsWith('/api/so/')) { let b = ''; req.on('data', d => { b += d; if (b.length > 20000) req.destroy() }); req.on('end', () => { let body = {}; try { body = b ? JSON.parse(b) : {} } catch (e) {} SO.http(req, res, url, body, live) }); return; }
  // statistics: phones send a ping, game start/end and errors; the owner reads the report
  if (url === '/api/stat' || url === '/api/err') { if (req.method !== 'POST') { res.writeHead(405); return res.end() }
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), now = Date.now();
    let q = RATE.get(ip); if (!q || now - q.t > 60e3) { q = { t: now, n: 0 }; RATE.set(ip, q) } if (++q.n > 40) { res.writeHead(429); return res.end() }
    let b = ''; req.on('data', d => { b += d; if (b.length > 4000) req.destroy() }); req.on('end', () => { let o = {}; try { o = JSON.parse(b || '{}') } catch (e) {}
      const id = /^[a-z0-9]{6,40}$/i.test(String(o.id || '')) ? 'd:' + o.id : null;
      if (url === '/api/err') STATS.err('phone', { msg: o.msg, where: o.where, ver: o.ver, dev: o.dev });
      else if (o.ev === 'ping') STATS.ping(id); else if (o.ev === 'start') { STATS.gameStart('offline'); STATS.player(id); const gi = STATS.addGame({ kind: 'ضد الكمبيوتر', mode: String(o.mode || '').slice(0, 5), names: [String(o.name || '')], bots: 0 }); if (id) { OFFG.set(id, { day: STATS.DAY(), idx: gi }); if (OFFG.size > 2000) OFFG.delete(OFFG.keys().next().value) } } else if (o.ev === 'end') { STATS.gameEnd('offline', +o.ms || 0); const g = id && OFFG.get(id); if (g) { OFFG.delete(id); const ms = +o.ms || 0; STATS.endGameRec(g.day, g.idx, { end: Date.now(), min: Math.round(ms / 6000) / 10, won: o.won === 1 ? (String(o.name || '').slice(0, 20) || '✓') : o.won === 0 ? '🤖' : '' }) } } else if (o.ev === 'kit') STATS.used(o.items); else if (o.ev === 'fire') STATS.fired(o.item, o.n);
      res.writeHead(204); res.end() }); return }
  if (url === '/api/admin/stats') { if (!STATS.okKey(req)) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end('{"err":"no"}') }
    const started = [...rooms.values()].filter(r => r.started), inRooms = started.reduce((n, r) => n + r.members.filter(m => !m.watch && !m.away).length, 0);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(STATS.report({ connected: clients.size, rooms: started.length, waiting: rooms.size - started.length, playingOnline: inRooms, watching: [...rooms.values()].reduce((n, r) => n + r.members.filter(m => m.watch).length, 0), mcAsk: MCSTAT.ask, mcUsed: MCSTAT.used, mcLate: MCSTAT.late, mcErr: MCSTAT.err, lagMax: LAG.max, lagSlow: LAG.slow, lagN: LAG.n, social: (() => { try { return SO.counts() } catch (e) { return null } })() }))) }
  // voice relay (TURN) for players on mobile data: set TURN_URLS (comma separated), TURN_USER, TURN_PASS in the hosting settings
  if (url.split('?')[0] === '/api/ice') { const urls = String(process.env.TURN_URLS || '').split(',').map(x => x.trim()).filter(Boolean);
    const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]; if (urls.length) ice.push({ urls, username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ice, relay: urls.length > 0 })) }
  // round 196: what the «watch» page shows for a game being played: the teams with their names and score, the pile, the mode
  const liveOf = r => { try { if (!r.started || !r.game || r.over) return null; const S = r.game.S, E = r.game.ctx.__ctx(); if (!S || !S.teams) return null;
    return { mode: S.cfg && S.cfg.mode || '2v2', decks: S.cfg && S.cfg.decks || 4, pile: S.draw ? S.draw.length : 0, war: !!(S.war && !S.war.done) /* (16 Dec, design 22) «⚔ حرب الحين» */, teams: S.teams.map((t, k) => ({ names: S.players.filter(p => p.team === k).map(p => String(p.name || '').slice(0, 16)), score: E.teamScore(k) })) } } catch (e) { return null } };
  // (14 Dec, owner) the admin page: every room open now, who is in it, who watches, the score (ADMIN_KEY or STATS_KEY; read only)
  if (url === '/api/admin/rooms') { if (!STATS.okKey(req)) { res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end('{"err":"no"}') }
    const kind = r => r.dw ? 'diwan' : r.quick ? 'quick' : r.priv ? 'private' : 'room';
    const list = [...rooms.values()].map(r => ({ code: r.code, kind: kind(r), qmode: r.quick ? (r.qmode || '2v2') : '', started: !!r.started, over: !!r.over, size: r.size || 0,
      host: (r.members.find(m => m.sid === r.host) || {}).name || '',
      players: r.members.filter(m => !m.watch).map(m => ({ name: String(m.name || '').slice(0, 20), seat: m.seat, away: !!m.away, acc: !!(m.prof && m.prof.id) })),
      watchers: r.members.filter(m => m.watch).map(m => String(m.name || '').slice(0, 20)), live: liveOf(r) }))
      .sort((a, b) => (b.started - a.started) || (b.players.length - a.players.length));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ at: Date.now(), connected: clients.size, rooms: list })) }
  if (url.startsWith('/api/')) return ACC.http(req, res, url.split('?')[0]);
  if (url === '/rooms') { // live rooms list for the "rooms now" screen
    const list = [...rooms.values()].filter(r => !r.priv && !r.dw && !r.over).map(r => {
      const players = r.members.filter(m => !m.watch), host = r.members.find(m => m.sid === r.host);
      return { code: r.code, host: host ? host.name : '', players: players.map(m => m.name), watchers: r.members.filter(m => m.watch).length, started: !!r.started, free: r.started && r.n ? Math.max(0, r.n - players.length) : 0, size: r.quick ? (QMODES[r.qmode] || 4) : (r.size === 6 ? 6 : r.size === 2 ? 2 : 4), away: players.filter(m => m.away).length, quick: !!r.quick, qmode: r.quick ? (r.qmode || '2v2') : '', live: liveOf(r) };
    }).sort((a, b) => (b.started - a.started) || (b.players.length - a.players.length)).slice(0, 50);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(list)); return;
  }
  let file = path.normalize(path.join(PUBLIC, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  // The game page can also sit next to server.js (easier to upload from a phone or iPad)
  if ((url === '/' || url === '/index.html') && !fs.existsSync(file)) file = path.join(__dirname, 'index.html');
  // a file that did not change is not sent again: the phone asks "still the same?" and gets a short yes (the game page is big, so this is most of the wait on a second visit)
  // The mark of a file is made from its CONTENT (it used to be its size and date). A new upload gives every file a new date, so every phone downloaded the sounds and
  // the theme pictures again after each update although they had not changed; now only a file that really changed is sent again.
  let tag = ''; try { const st0 = fs.statSync(file), k0 = st0.size + ':' + st0.mtimeMs; let h0 = TAGS.get(file); if (!h0 || h0.k !== k0) { h0 = { k: k0, t: '"' + require('crypto').createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 20) + '"' }; TAGS.set(file, h0) } tag = h0.t; if (String(req.headers['if-none-match'] || '') === tag) { res.writeHead(304, { 'ETag': tag, 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding' }); res.end(); return } } catch (e) {}
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const type = TYPES[path.extname(file)] || 'application/octet-stream', head = { 'Content-Type': type, 'Cache-Control': 'no-cache' }; if (tag) head['ETag'] = tag;
    // brotli is about a sixth smaller than gzip on this page; made once per file and kept
    if (/html|javascript|json|css|svg/.test(type) && data.length > 2048 && /\bbr\b/.test(String(req.headers['accept-encoding'] || ''))) {
      try { const st = fs.statSync(file), key = 'br:' + file + ':' + st.mtimeMs + ':' + st.size; let z = GZ.get('br:' + file); const zl = require('zlib');
        if (!z || z.key !== key) { z = { key, buf: zl.brotliCompressSync(data, { params: { [zl.constants.BROTLI_PARAM_QUALITY]: 9, [zl.constants.BROTLI_PARAM_SIZE_HINT]: data.length } }) }; GZ.set('br:' + file, z) }
        head['Content-Encoding'] = 'br'; head['Vary'] = 'Accept-Encoding'; res.writeHead(200, head); res.end(z.buf); return } catch (e) {}
    }
    // text files go out compressed (about half the size); each file is compressed once and kept until it changes
    if (/html|javascript|json|css|svg/.test(type) && data.length > 2048 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      try { const st = fs.statSync(file), key = file + ':' + st.mtimeMs + ':' + st.size; let z = GZ.get(file);
        if (!z || z.key !== key) { z = { key, buf: require('zlib').gzipSync(data, { level: 6 }) }; GZ.set(file, z) }
        head['Content-Encoding'] = 'gzip'; head['Vary'] = 'Accept-Encoding'; res.writeHead(200, head); res.end(z.buf); return } catch (e) {}
    }
    // (24 Dec, sounds) a part of a sound file when the browser asks for one (Safari plays music only from a server that answers so)
    if (/^audio\//.test(type)) {
      head['Accept-Ranges'] = 'bytes';
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
      if (m && (m[1] || m[2])) {
        const a = m[1] ? +m[1] : Math.max(0, data.length - (+m[2])), b = m[1] && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
        if (a <= b && a < data.length) { head['Content-Range'] = `bytes ${a}-${b}/${data.length}`; res.writeHead(206, head); res.end(data.subarray(a, b + 1)); return }
        res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }); res.end(); return
      }
    }
    res.writeHead(200, head);
    res.end(data);
  });
});

// ---------- Minimal WebSocket support ----------
let nextId = 1;
const clients = new Map();

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const c = { id: 'c' + (nextId++), socket, buf: Buffer.alloc(0), parts: [], room: null, alive: true, miss: 0 };
  clients.set(c.id, c);
  socket.on('data', d => { c.alive = true; c.buf = Buffer.concat([c.buf, d]); readFrames(c); });
  socket.on('close', () => drop(c));
  socket.on('error', () => drop(c));
});

function readFrames(c) {
  while (c.buf.length >= 2) {
    const b0 = c.buf[0], b1 = c.buf[1], fin = b0 & 0x80, op = b0 & 0x0f, masked = b1 & 0x80;
    let len = b1 & 0x7f, off = 2;
    if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (c.buf.length < 10) return; len = Number(c.buf.readBigUInt64BE(2)); off = 10; }
    if (len > 8e6) { c.socket.destroy(); return; }
    const need = off + (masked ? 4 : 0) + len;
    if (c.buf.length < need) return;
    let payload = c.buf.subarray(off + (masked ? 4 : 0), need);
    if (masked) { const m = c.buf.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
    c.buf = c.buf.subarray(need);
    if (op === 8) { c.socket.end(); drop(c); return; }
    if (op === 9) { sendFrame(c, payload, 10); continue; }
    if (op === 10) { c.alive = true; continue; }
    if (op === 1 || op === 2 || op === 0) {
      c.parts.push(Buffer.from(payload));
      if (fin) { const text = Buffer.concat(c.parts).toString('utf8'); c.parts = []; let msg; try { msg = JSON.parse(text); } catch (e) { continue; } onMessage(c, msg); }
    }
  }
}
function sendFrame(c, data, op = 1) {
  if (c.socket.destroyed) return;
  const p = Buffer.isBuffer(data) ? data : Buffer.from(data);
  let head;
  if (p.length < 126) { head = Buffer.from([0x80 | op, p.length]); }
  else if (p.length < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(p.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
  c.socket.write(Buffer.concat([head, p]));
}
const send = (c, type, data) => c && sendFrame(c, JSON.stringify({ type, data }));
setInterval(() => { try { STATS.peak(STATS.seen.size, [...rooms.values()].filter(r => r.started).length) } catch (e) {} }, 60e3).unref();
// Keep connections alive behind hosting proxies
setInterval(() => { for (const c of clients.values()) { if (c.alive) c.miss = 0; else if (++c.miss >= 3) { c.socket.destroy(); continue; } c.alive = false; sendFrame(c, Buffer.alloc(0), 9); } }, 25000); // a phone on a weak network gets three chances (about a minute) before it counts as gone

// ---------- Who is online (for diwaniyas) ----------
const online = new Map(); // account id -> set of connections
function goOnline(c, aid) { try { SO.seenNow(aid) } catch (e) {} if (c.aid === aid) return; goOffline(c); c.aid = aid; if (!online.has(aid)) online.set(aid, new Set()); online.get(aid).add(c.id) }
function goOffline(c) { if (!c.aid) return; const s = online.get(c.aid); if (s) { s.delete(c.id); if (!s.size) online.delete(c.aid) } c.aid = null }
const live = {
  isFriend(a, b) { try { return SO.isFriend(a, b) } catch (e) { return false } },
  push(aid, type, data) { const s = online.get(aid); if (s) for (const id of s) send(clients.get(id), type, data) },
  room(aid) { for (const r of rooms.values()) { if (r.dw || r.over) continue; const m = r.members.find(x => x.aid === aid && !x.away); if (!m) continue; const pl = r.members.filter(x => !x.watch), host = r.members.find(x => x.sid === r.host);
      return { code: r.code, host: host ? host.name : '', started: !!r.started, priv: !!r.priv, n: r.n || 4, players: pl.length, free: r.started && r.n ? Math.max(0, r.n - pl.length) : Math.max(0, 4 - pl.length) } } return null },
  status(aid) { for (const r of rooms.values()) if (r.started && r.members.some(m => m.aid === aid && !m.watch && !m.away)) return 'play'; return online.has(aid) || DW.recent(aid) ? 'on' : 'off' },
  tables(dw) { return [...rooms.values()].filter(r => r.dw === dw && !r.over).map(r => { const pl = r.members.filter(m => !m.watch); const hm = r.members.find(m => m.sid === r.host); return { code: r.code, host: hm ? hm.name : '', players: pl.map(m => ({ id: m.aid || '', name: m.name, av: m.prof && /^p:/.test(m.prof.av || '') ? m.prof.av : 'p:0' })), started: !!r.started, n: r.n || (r.size === 6 || pl.length > 4 ? 6 : 4), free: r.started && r.n ? Math.max(0, r.n - pl.length) : Math.max(0, 4 - pl.length), watchers: r.members.length - pl.length } }) }
};

// ---------- Rooms ----------
const rooms = new Map();
const clean = s => String(s || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'لاعب';
function newCode() { let c; do { c = Math.random().toString(36).slice(2, 7).toUpperCase(); } while (rooms.has(c)); return c; }
const autoOf = a => { if (!a || typeof a !== 'object') return null; const k = v => { v = Math.floor(+v); return Number.isFinite(v) ? Math.max(-1, Math.min(300, v)) : -1; };
  const o = {}; for (const e of ['def', 'save', 'took', 'win', 'lost', 'winbig', 'tauf']) { o[e] = k(a[e]); o[e + '2'] = k(a[e + '2']); o[e + '3'] = k(a[e + '3']) }
  return { ...o, snd: String(a.snd || '').replace(/[^a-z]/g, '').slice(0, 12) }; };
const pub = r => ({ code: r.code, host: r.host, started: r.started, over: !!r.over, again: r.over && r.again ? Object.keys(r.again) : [], priv: !!r.priv, chat: (r.lchat || []).slice(-30), gcfg: r.gcfg || {}, size: r.quick ? (QMODES[r.qmode] || 4) : (r.size === 6 ? 6 : r.size === 2 ? 2 : 4), theme: r.theme || '', mic: r.mic !== false, quick: !!r.quick, qmode: r.quick ? (r.qmode || '2v2') : '', qIn: r.qAt && !r.started ? Math.max(0, r.qAt - Date.now()) : 0, dw: r.dw ? DW.name(r.dw) : '', members: r.members.map(m => ({ sid: m.sid, name: m.name, seat: m.seat, mic: m.mic, away: !!m.away, watch: !!m.watch, prof: m.prof || null })) });
// round 188: is the server itself ever late? a timer that should fire every half second says how late it fired (max, and how many times more than 150 ms late, over the last 6 hours)
const LAG = { max: 0, slow: 0, n: 0 }; { let t = Date.now(); setInterval(() => { const n = Date.now(), d = n - t - 500; t = n; LAG.n++; if (d > LAG.max) LAG.max = d; if (d > 150) LAG.slow++ }, 500).unref(); setInterval(() => { LAG.max = 0; LAG.slow = 0; LAG.n = 0 }, 6 * 3600e3).unref() }
const OFFG = new Map(); // round 191: games against the computer: which list entry is whose, so the end of the game is written into it (the list used to show every such game as unfinished)
const GCHAT = []; // round 360: the public chat's last lines
const GRACE = 3 * 60 * 1000; // keep a player's seat this long after they lose connection
const token = () => crypto.randomBytes(12).toString('hex');
const toRoom = (r, type, data) => r.members.forEach(m => send(clients.get(m.sid), type, data));

function onMessage(c, msg) { try { return onMessage2(c, msg) } catch (e) { console.error('message', msg && msg.type, e) } }
function onMessage2(c, { type, data = {}, rid }, past) {
  const reply = res => sendFrame(c, JSON.stringify({ type: 'reply', rid, data: res }));
  const r = rooms.get(c.room);
  // round 348: a player the owner removed for abuse cannot open or enter rooms, write or speak
  // (the account is read a moment after the phone connects, so these messages wait for it)
  if (!past && ['create', 'join', 'quick', 'lchat', 'chat', 'emote', 'mic', 'rtc', 'gsay', 'wsay'].includes(type)) { const go = () => { try { if (c.ban && c.ban > Date.now()) return rid ? reply({ ok: false, err: 'banned' }) : undefined; return onMessage2(c, { type, data, rid }, true) } catch (e) { console.error('message', type, e) } }; return c.authP ? c.authP.then(go, go) : go() }
  switch (type) {
    case 'create': {
      return whenAuthed(c, () => {
        const dw = data.dw && c.aid && DW.isMember(String(data.dw), c.aid) ? String(data.dw) : null;
        if (data.dw && !dw) return reply({ ok: false, err: 'dw' });
        const tk = token();
        const room = { code: newCode(), host: c.id, started: false, members: [member(c, data.name, 0, tk)] };
        if (dw) { room.dw = dw; room.priv = true; }
        rooms.set(room.code, room); c.room = room.code; STATS.roomMade();
        if (dw) { try { const nm = room.members[0].name, dn = DW.name(dw); for (const id of DW.opened(dw, nm)) { if (id === c.aid || live.status(id) === 'off') continue; SO.notify(id, { from: c.aid, name: nm, code: room.code, dwn: dn }) } } catch (e) { console.error('dw opened', e) } }
        reply({ ok: true, room: pub(room), me: c.id, token: tk });
      });
    }
    case 'join': {
      const room = rooms.get(String(data.code || '').toUpperCase().trim());
      if (!room) return reply({ ok: false, err: 'notfound' });
      return whenAuthed(c, () => { if (room.dw && !DW.isMember(room.dw, c.aid)) return reply({ ok: false, err: 'dw' }); if (room.cup) return cupJoin(c, room, data, reply); joinRoom(c, room, data, reply) });
    }
    case 'quick': { // quick game: sit at a table that is waiting for players, or open one that starts by itself
      if (c.room) return reply({ ok: false, err: 'inroom' });
      return whenAuthed(c, () => {
        const avg = r => { const p = r.members.filter(m => !m.watch); return p.reduce((s, m) => s + ((m.prof && m.prof.rp) || 0), 0) / Math.max(1, p.length) }, my = c.rp || 0;
        const qm = QMODES[data && data.mode] ? data.mode : '2v2', cap = QMODES[qm]; // round 146: the quick game has three kinds, each with its own waiting tables
        const wait = [...rooms.values()].filter(r => r.quick && (r.qmode || '2v2') === qm && !r.started && r.members.filter(m => !m.watch).length < cap).sort((a, b) => (Math.abs(avg(a) - my) > 1500) - (Math.abs(avg(b) - my) > 1500) || a.qAt - b.qAt)[0];
        if (wait) { joinRoom(c, wait, data, reply); if (wait.members.filter(m => !m.watch).length >= cap) setTimeout(() => quickGo(wait), 1500); return; }
        // round 181: the quick game starts at once. A table that has just started and still has a computer on a chair takes the next player (he takes that chair and its cards);
        // otherwise a new table opens and deals immediately, computers on the other chairs, and people who press the button after him take those chairs.
        const fresh = [...rooms.values()].filter(r => { try { if (!r.quick || !r.started || (r.qmode || '2v2') !== qm || !r.game || !r.n || !r.d0) return false; const S = r.game.S; if (!S || S.over) return false;
          return r.members.filter(m => !m.watch).length < r.n && (1 - S.draw.length / r.d0) <= QUICK_LATE && Date.now() - (r.t0 || 0) < 120000 } catch (e) { return false } })
          .sort((a, b) => b.members.filter(m => !m.watch).length - a.members.filter(m => !m.watch).length || (Math.abs(avg(a) - my) - Math.abs(avg(b) - my)))[0];
        if (fresh) return joinRoom(c, fresh, data, reply);
        const tk = token();
        const room = { code: newCode(), host: c.id, started: false, quick: true, qmode: qm, qAt: Date.now(), members: [member(c, data.name, 0, tk)] };
        rooms.set(room.code, room); c.room = room.code; STATS.roomMade();
        reply({ ok: true, room: pub(room), me: c.id, token: tk });
        room.qt = setTimeout(() => quickGo(room), 150);
      });
    }
    case 'swap': { // host moves players between seats in the lobby
      if (!r || r.host !== c.id || r.started) return;
      const a = r.members.find(m => m.seat === data.a), b = r.members.find(m => m.seat === data.b);
      if (a) a.seat = data.b; if (b) b.seat = data.a;
      return toRoom(r, 'room', pub(r));
    }
    case 'rsize': { if (!r || r.host !== c.id || r.started || r.quick) return; const n = +data.n === 6 ? 6 : +data.n === 2 ? 2 : 4; if (n < 6 && r.members.filter(m => !m.watch).length > n) return; if (n < 6) for (const m of r.members) { if (m.watch || m.seat < n) continue; let f = 1; while (r.members.some(x => !x.watch && x.seat === f)) f++; m.seat = f; } r.size = n; return toRoom(r, 'room', pub(r)); } // the host picks a table of 4 or 6
    case 'start': { if (!r || r.host !== c.id || r.cup) return; r.lastCfg = data.cfg || {}; r.again = null; return startGame(r, data.cfg || {}); }
    case 'testover': { if (process.env.TEST_OVER === '1' && r && r.game) { r.over = Date.now(); toRoom(r, 'room', pub(r)) } return } // local tests only (never set on the real server)
    case 'again': { // (13 Dec, owner 38) «ثأر!» at a room's end: each player agrees; when every person at the table has, the same game starts again in the same room
      if (!r || r.quick || !r.over || !r.game) return; const m = r.members.find(x => x.sid === c.id && !x.watch && !x.away); if (!m) return;
      r.again = r.again || {}; r.again[m.sid] = 1; toRoom(r, 'room', pub(r));
      const people = r.members.filter(x => !x.watch && !x.away);
      if (people.length && people.every(x => r.again[x.sid])) { r.again = null;
        // (23 Dec, game channel, team batch 72) the watchers see each move 30 seconds late: the frames of the finished game they have not seen yet go on to the new game's queue, so they watch its end and then the new game, instead of losing the last 30 seconds
        const og = r.game, carry = og && og.wq ? og.wq.slice() : [], last = og && og.wLast;
        if (r.game) { r.game.stop(); r.game = null; } r.started = false; r.over = 0; r.members.forEach(x => { if (!(x.watch && carry.length)) send(clients.get(x.sid), 'room', pub(r)) }); startGame(r, r.lastCfg || {});
        if (r.game) { if (carry.length) r.game.wq = carry.concat(r.game.wq || []); if (last && !r.game.wLast) r.game.wLast = last } }
      return; }
    case 'reopen': if (!r || r.host !== c.id) return; if (r.game) { r.game.stop(); r.game = null; } r.started = false; r.over = 0; r.again = null; return toRoom(r, 'room', pub(r));
    case 'ping': return reply({ ok: 1 }); // round 188: the game measures how long a message takes to go and come back
    case 'up': return; // (old app versions) the server sends the table now
    case 'act': { // a player's move: the server checks it against the rules and plays it
      if (!r || !r.game) return; const m = r.members.find(x => x.sid === c.id); if (!m || m.watch) return;
      if (data && data.a === 'slam') { // the fire button: take the rupees first
        if (!m.atoken || Date.now() - (m.lastSlam || 0) < 1500) return; m.lastSlam = Date.now();
        // round 183: the fire is shown at once, with this player's own hit. It used to wait for the account to be read and charged first (two trips to the database), so on a slow moment it landed on the NEXT hit: it looked as if the computer, or a player who pressed nothing, had fired.
        if (m.broke && Date.now() - m.broke < 60000) return; // he could not pay a moment ago: no free fire
        r.game.act(m.seat, { a: 'slam' });
        ACC.withToken(m.atoken, a => a && ACC.spend(a, ACC.SLAM_COST)).then(me => { if (!me) { m.broke = Date.now(); return } STATS.bump('fire'); STATS.bump('spent', ACC.SLAM_COST); send(clients.get(m.sid), 'me', me); }).catch(e => console.error('slam', e));
        return;
      }
      // (19 Dec, owner: «السيرفر يخصم») a new phone (srv:1) leaves the price to the server: it is taken first, and a gift he cannot pay is not shown. An old phone still pays on itself
      // (20 Dec, team review 3) every table gift is paid on the server now, an old phone's too (it used to pay only on itself): no price, no gift
      if (data && data.a === 'gift') { const price = GIFT_PRICE[String(data.id || '')]; if (!m.atoken) { send(clients.get(m.sid), 'gfail', { id: String(data.id), why: 'acct' }); return } /* (20 Dec) no account: told so */ if (!(price > 0) || Date.now() - (m.lastGift || 0) < 100) return; m.lastGift = Date.now();
        return ACC.withToken(m.atoken, a => a && ACC.spend(a, price)).then(me => { const cc = clients.get(m.sid); if (!me) { send(cc, 'gfail', { id: String(data.id), why: 'money' }); return }
          STATS.bump('gifts'); STATS.bump('spent', price); send(cc, 'me', me); ACC.kiramGift(m.atoken, String(data.id || '')).catch(e => console.error('kiram', e.message)); /* (16 Dec) «الكرام»: the giver's week */ if (r.game) r.game.act(m.seat, { a: 'gift', to: data.to, id: data.id }) }).catch(e => console.error('gift', e)) }
      return r.game.act(m.seat, data || {});
    }
    // round 360 (app, 10 Dec): the public chat on the home page — everyone who has it open hears everyone; the last 50 lines are kept
    case 'gjoin': { c.gchat = true; return reply({ ok: true, list: GCHAT.slice(-50), n: clients.size }) } // r449 (owner 14 Dec: «المتصلين واحد») everyone connected to the game now, not only those with the chat open
    case 'gleave': { c.gchat = false; return }
    // (17 Dec, design 22) the watchers' own chat: only people watching this table write and read it (the players never see it,
    // so nobody can pass them what the watchers see); the last 40 lines are kept, the same word filter as the public chat
    case 'wsay': { if (!r) return; const m = r.members.find(x => x.sid === c.id); if (!m || !m.watch) return; const now = Date.now(); if (now - (m.wT || 0) < 1200) return; m.wT = now;
      const text = CLEAN.mask(String(data && data.text || '').replace(/\s+/g, ' ').trim().slice(0, 120)); if (!text) return;
      const msg = { from: m.name, aid: m.aid || null, text, t: now, id: crypto.randomBytes(5).toString('hex') };
      (r.wchat = r.wchat || []).push(msg); if (r.wchat.length > 40) r.wchat.shift();
      for (const x of r.members) if (x.watch) send(clients.get(x.sid), 'wsay', msg); return reply({ ok: true }) }
    case 'wlist': { if (!r) return reply({ ok: false }); const m = r.members.find(x => x.sid === c.id); if (!m || !m.watch) return reply({ ok: false }); return reply({ ok: true, list: (r.wchat || []).slice(-30) }) }
    case 'gsay': { const now = Date.now(); if (now - (c.gT || 0) < 1500) return; c.gT = now;
      const text = CLEAN.mask(String(data && data.text || '').replace(/\s+/g, ' ').trim().slice(0, 120)); if (!text) return;
      if (c.gLast === text && now - (c.gLastT || 0) < 60000) return; c.gLast = text; c.gLastT = now; // r449: the same words twice in a row are not sent again
      const msg = { from: clean(data && data.name || (c.pubProf && c.pubProf.name) || ''), aid: c.aid || null, text, t: now, n: clients.size, id: crypto.randomBytes(5).toString('hex') };
      GCHAT.push(msg); if (GCHAT.length > 50) GCHAT.shift();
      for (const x of clients.values()) if (x.gchat) send(x, 'gchat', msg); return }
    case 'lchat': { // chat in the room page before the game starts
      if (!r || r.started) return; const m = r.members.find(x => x.sid === c.id); if (!m || m.watch) return; const now = Date.now(); if (now - (m.lcT || 0) < 250) return; m.lcT = now;
      const text = CLEAN.mask(String(data && data.text || '').replace(/\s+/g, ' ').trim().slice(0, 100)); if (!text) return;
      const msg = { from: m.name, seat: m.seat, text, t: now }; (r.lchat = r.lchat || []).push(msg); if (r.lchat.length > 40) r.lchat.shift(); return toRoom(r, 'lchat', msg);
    }
    case 'bg': { if (!r) return; const m = r.members.find(x => x.sid === c.id && !x.watch); if (m) m.bg = !!(data && data.on); return; } // (18 Dec, owner) the page went out of sight (a call, another app): the legend plays his turns until it is back
    case 'mic': { if (!r) return; const m = r.members.find(x => x.sid === c.id); if (m) { m.mic = !!data.on && !!r.priv && r.mic !== false; toRoom(r, 'room', pub(r)); } return; }
    case 'rtc': // voice chat signalling
      if (!r || !r.priv || r.mic === false || !r.members.some(m => m.sid === data.to)) return; // voice only in private rooms that kept the mic on
      return send(clients.get(data.to), 'rtc', { from: c.id, data: data.data });
    case 'resume': { // come back after leaving the page (sharing on WhatsApp, a call, the screen locking)
      const room = rooms.get(String(data.code || '').toUpperCase().trim());
      const m = room && room.members.find(x => x.token && x.token === data.token);
      if (!m) return reply({ ok: false, err: 'gone' });
      const old = m.sid;
      if (m.timer) { clearTimeout(m.timer); m.timer = null; }
      const oc = clients.get(old); if (oc && oc !== c) { oc.room = null; try { oc.socket.destroy(); } catch (e) {} clients.delete(old); }
      if (room.started && m.away) STATS.bump('back'); m.sid = c.id; m.away = false; m.bg = false; m.mic = false; c.room = room.code; if (m.atoken && !c.atoken) c.atoken = m.atoken; if (m.aid && !c.aid) goOnline(c, m.aid);
      if (room.host === old) room.host = c.id;
      reply({ ok: true, room: pub(room), me: c.id, watch: !!m.watch, ...(m.watch ? { wchat: (room.wchat || []).slice(-30) } : {}) });
      toRoom(room, 'room', pub(room));
      if (room.game && !m.watch && m.wasAway) { try { room.game.push({ t: 'say', s: m.seat, text: 'رجعت 👋' }) } catch (e) {} } m.wasAway = false;
      if (room.game) { room.game.changed(); room.game.flush(c.id); }
      return;
    }
    case 'prof': { // player profile: name, picture, flag, frame, level and a few stats
      if (!r) return; const m = r.members.find(x => x.sid === c.id); if (!m) return;
      if (m.atoken || c.atoken) { const tok = m.atoken || c.atoken; m.atoken = tok; ACC.load(tok).then(a => { if (!a) return; m.prof = ACC.pub(a); if (a.prof.name) m.name = clean(a.prof.name); if (r.game) r.game.syncSeats(); toRoom(r, 'room', pub(r)) }).catch(() => {}); return; }
      const p = data || {}, av = String(p.av || '');
      if (av.length > 40000 || !(/^p:\d{1,2}$/.test(av) || av.startsWith('data:image/jpeg;base64,'))) return;
      const short = (v, n) => String(v || '').replace(/[<>"]/g, '').slice(0, n);
      const num = v => Math.max(0, Math.min(1e7, Math.floor(+v || 0)));
      m.prof = { av, flag: short(p.flag, 8), frame: short(p.frame, 16), level: num(p.level), games: num(p.games), wins: num(p.wins), wars: num(p.wars), rp: num(p.rp), streak: num(p.streak), bestStreak: num(p.bestStreak), last: (Array.isArray(p.last) ? p.last : []).slice(0, 5).map(x => ({ w: x && x.w ? 1 : 0, a: Math.round(+(x && x.a) || 0) % 1e5, b: Math.round(+(x && x.b) || 0) % 1e5 })), auto: autoOf(p.auto), efx: String(p.efx || '').replace(/[^a-z]/g, '').slice(0, 12), sfx: String(p.sfx || '').replace(/[^a-z]/g, '').slice(0, 12), bub: String(p.bub || '').replace(/[^a-z]/g, '').slice(0, 12) };
      if (p.name) m.name = clean(p.name);
      if (r.game) r.game.syncSeats();
      return toRoom(r, 'room', pub(r));
    }
    case 'auth': { // link this player to their account (rank, rupees and rewards come from the server)
      const tok = String(data.token || '').slice(0, 80); c.atoken = tok;
      c.authP = ACC.load(tok).then(a => { if (!a) { c.atoken = null; return } goOnline(c, a.id); c.ban = a.ban && a.ban > Date.now() ? a.ban : 0; c.rp = a.st.rp || 0; c.pubProf = ACC.pub(a); const rr = rooms.get(c.room); const m = rr && rr.members.find(x => x.sid === c.id);
        if (m) { m.atoken = tok; m.aid = a.id; m.prof = ACC.pub(a); if (a.prof.name) m.name = clean(a.prof.name); if (rr.game) rr.game.syncSeats(); toRoom(rr, 'room', pub(rr)) } }).catch(() => {});
      return reply && rid ? reply({ ok: true }) : undefined; }
    case 'rset': { // round 161: the host sets the room's theme (everyone plays on it) and whether the room has voice chat
      if (!r || r.host !== c.id || r.started) return;
      if (typeof data.theme === 'string') r.theme = /^[a-z0-9_-]{1,24}$/i.test(data.theme) ? data.theme : '';
      if (typeof data.mic === 'boolean') { r.mic = data.mic; if (!r.mic) r.members.forEach(m => { m.mic = false; }); }
      return toRoom(r, 'room', pub(r)); }
    case 'priv': { if (!r || r.host !== c.id) return; r.priv = !!data.on; return toRoom(r, 'room', pub(r)); }
    case 'rcfg': { if (!r || r.host !== c.id || r.started || r.quick) return; const k = String(data && data.k), v = String(data && data.v); // the host sets the game from inside the room
      const OK = { decks: ['2', '4', '8', '10', '12'], timer: ['2', '3', '5', '8'], hints: ['on', 'off'], fx: ['on', 'off'], solo: ['on', 'off'], lock: ['on', 'off'] }; if (!OK[k] || !OK[k].includes(v)) return; (r.gcfg = r.gcfg || {})[k] = v; return toRoom(r, 'room', pub(r)); }
    case 'sit': { if (!r || r.started || r.quick) return; const m = r.members.find(x => x.sid === c.id); if (!m || m.watch || m.seat === 0) return; // a player moves to an empty chair, and his old chair becomes empty
      const n = data && +data.n, top = r.size === 2 ? 2 : r.size === 6 || r.members.some(x => !x.watch && x.seat >= 4) ? 6 : 4; if (!Number.isInteger(n) || n < 1 || n >= top || r.members.some(x => !x.watch && x.seat === n)) return; m.seat = n; return toRoom(r, 'room', pub(r)); }
    case 'rkick': { if (!r || r.host !== c.id || r.started || r.quick) return; const m = r.members.find(x => x.sid === String(data && data.sid)); if (!m || m.sid === c.id) return; // the host removes a player before the game starts
      const kc = clients.get(m.sid); if (kc && kc.room === r.code) { send(kc, 'ended', { why: 'kick' }); return drop(kc, true, true); } remove(r, m); return; }
    case 'leave': return drop(c, true, true);
  }
}

// a player who does not allow (some) watchers sat down: the watchers he does not allow leave the room
function sweepWatch(room, aid) { if (!aid) return; try { for (const w of room.members.filter(m => m.watch)) { if (SO.canWatch(w.aid || null, aid) === 'ok') continue; const wc = clients.get(w.sid); if (wc) { send(wc, 'ended', { why: 'nowatch' }); drop(wc, true, true) } } } catch (e) { console.error('sweepWatch', e) } }
function member(c, name, seat, tk, watch) { return { sid: c.id, name: clean(name), seat, mic: false, token: tk, atoken: c.atoken || null, aid: c.aid || null, prof: c.pubProf || null, ...(watch ? { watch: true } : {}) } }
function whenAuthed(c, fn) { const p = c.authP || Promise.resolve(); p.catch(() => {}).then(() => { try { fn() } catch (e) { console.error('room', e) } }) }
function joinRoom(c, room, data, reply) {
  if (c.room === room.code) return reply({ ok: true, room: pub(room), me: c.id });
  if (room.over) return reply({ ok: false, err: 'over' }); // the game at this table has ended
  if (!room.quick && room.gcfg && room.gcfg.lock === 'on') return reply({ ok: false, err: 'locked' }); // round 199: the host closed the room
  const players = room.members.filter(m => !m.watch).length;
  if (room.started && !data.watch && room.n) { // take a computer's seat in a game that already started
    const used = new Set(room.members.filter(m => !m.watch).map(m => m.seat)); let seat = 1; while (used.has(seat)) seat++;
    if (seat < room.n) { const tk = token();
      const mm = member(c, data.name, seat, tk); try { const S = room.game && room.game.S; if (S && room.d0) mm.lateFrac = Math.max(0, 1 - S.draw.length / room.d0) } catch (e) {} room.members.push(mm); c.room = room.code;
      reply({ ok: true, room: pub(room), me: c.id, token: tk, late: true }); sweepWatch(room, c.aid);
      toRoom(room, 'room', pub(room)); if (room.game) { room.game.syncSeats(); room.game.flush(c.id); } return; }
  }
  if (room.started || players >= (room.quick ? (QMODES[room.qmode] || 4) : room.size === 2 ? 2 : 6) || data.watch) { // watch the game instead of playing
    if (room.members.filter(m => m.watch).length >= 30) return reply({ ok: false, err: 'full' });
    // every player at the table decides who may watch him (everyone / friends only / nobody), and a blocked player never can
    try { for (const m of room.members) { if (m.watch || !m.aid) continue; const why = SO.canWatch(c.aid || null, m.aid); if (why !== 'ok') return reply({ ok: false, err: 'nowatch', why }) } } catch (e) { console.error('canWatch', e) }
    const tw = token();
    room.members.push(member(c, data.name, 99, tw, true)); c.room = room.code;
    reply({ ok: true, room: pub(room), me: c.id, token: tw, watch: true, wchat: (room.wchat || []).slice(-30) });
    toRoom(room, 'room', pub(room)); if (room.game) room.game.flush(c.id); return;
  }
  const used = new Set(room.members.map(m => m.seat)); let seat = 1; while (used.has(seat)) seat++;
  const tk = token();
  room.members.push(member(c, data.name, seat, tk)); c.room = room.code; if (!room.quick && seat >= 4) room.size = 6;
  reply({ ok: true, room: pub(room), me: c.id, token: tk }); sweepWatch(room, c.aid);
  toRoom(room, 'room', pub(room));
}
// by the best rank in the room: newcomers meet normal computers, sergeants and up meet hard ones, majors and up the strongest
function botLevel(r) { return 'legend' /* the computers in a room always play legendary, new players included */ }
function startGame(r, cfg, ranked) {
  r.ranked = !!ranked; r.over = 0;
  const safe = { mode: ['solo', '2v2', '3v3', '1v1'].includes(cfg.mode) ? cfg.mode : '2v2', decks: Math.min(12, Math.max(1, +cfg.decks || 4)), timer: Math.min(15, Math.max(2, +cfg.timer || 3)), level: botLevel(r) /* the computers that fill the seats play at the level of the people in the room */, hints: !!cfg.hints, lang: cfg.lang === 'en' ? 'en' : 'ar', fx: cfg.fx !== false };
  if (!r.quick && r.members.filter(m => !m.watch).length > 4) safe.mode = '3v3'; // more than four people at the table: it has to be 3 against 3
  if (r.qt) { clearTimeout(r.qt); r.qt = null; }
  if (r.game) r.game.stop();
  try { r.game = new Game(r, safe, { send: (sid, type, d) => send(clients.get(sid), type, d), idle: m => { /* (11 Dec, owner) put out after three turns played by the computer; (19 Dec, owner) the cup too: the legend plays his seat on */ if (r.cup && m.aid) (r.cupOut = r.cupOut || new Set()).add(m.aid); /* (23 Dec, owner «موافق ومتأكد», batch 19) put out of a cup game: he does not come back to it, the computer plays his seat to the end */ const kc = clients.get(m.sid); if (kc && kc.room === r.code) { send(kc, 'ended', { why: 'idle' }); drop(kc, true, true) } else remove(r, m) }, war: (seat, gain) => reward(r, seat, a => ACC.warWon(a, gain)), over: g => { r.over = Date.now(); /* round 186: a finished table is not shown in any list and takes no newcomers; it comes back when the host opens a new game, and closes by itself after ten minutes */ setTimeout(() => { try { if (rooms.get(r.code) === r && r.over && Date.now() - r.over >= 599000) { for (const m of [...r.members]) { const wc = clients.get(m.sid); if (wc) { send(wc, 'ended', { why: 'over' }); drop(wc, true, true) } } if (rooms.get(r.code) === r) { try { r.game && r.game.stop() } catch (e) {} rooms.delete(r.code) } } } catch (e) { console.error('over close', e) } }, 600000).unref(); STATS.gameEnd('online', Date.now() - (r.t0 || Date.now())); try { const S = g.S, E = g.ctx.__ctx(), sc = S.teams.map((t, k) => E.teamScore(k)), best = Math.max(...sc), wk = sc.indexOf(best), tie = sc.filter(x => x === best).length > 1; STATS.endGameRec(r.gDay, r.gIdx, { end: Date.now(), min: Math.round((Date.now() - r.t0) / 6000) / 10, won: tie ? 'تعادل' : S.players.filter(p => p.team === wk).map(p => p.name + (p.human ? '' : ' 🤖')).join(' + '), score: sc.join('-') }) } catch (e) {} const ranked = !!r.ranked, res = g.results(); if (r.cup) { try { /* a draw in the cup: the team with more wars won goes on, and if that is equal too, a coin */ let w = res.find(x => x.won); if (!w) { const wa = t => res.filter(x => x.team === t).reduce((n, x) => n + (x.wars || 0), 0), t0 = res[0] ? res[0].team : 0, t1 = (res.find(x => x.team !== t0) || {}).team, pick = wa(t0) > wa(t1) ? t0 : wa(t1) > wa(t0) ? t1 : (crypto.randomInt(2) ? t0 : t1); w = res.find(x => x.team === pick) } if (w) CUP.over(r.cup, w.seat) } catch (e) { console.error('cup over', e) } } if (r.dw) { try { DW.played(r.dw, res.map(x => { const m = r.members.find(y => !y.watch && y.seat === x.seat); return m && m.aid ? { id: m.aid, won: !!x.won, wars: x.wars || 0, team: x.team } : null })) } catch (e) { console.error('dw played', e) } } const keyOf = seat => { const m = r.members.find(y => !y.watch && y.seat === seat); return m && m.atoken ? crypto.createHash('sha256').update(String(m.atoken)).digest('hex').slice(0, 12) : null };
      for (const x of res) { const partners = res.filter(y => y.team === x.team && y.seat !== x.seat).map(y => keyOf(y.seat)).filter(Boolean), mates = res.filter(y => y.team === x.team && y.seat !== x.seat).map(y => r.members.find(m => !m.watch && m.seat === y.seat && m.aid)).filter(Boolean).map(m => ({ n: m.name, av: m.prof && m.prof.av })); const mm = r.members.find(m => !m.watch && m.seat === x.seat), late = !!(mm && mm.lateFrac >= .5); /* joined after half the deck was drawn: rupees and XP, but rank points neither go up nor down */ const ppl = res.map(y => { const pm = r.members.find(m => !m.watch && m.seat === y.seat && m.aid); return pm ? { id: pm.aid, n: pm.name, av: pm.prof && pm.prof.av, mate: y.team === x.team } : null }).filter(Boolean); /* (15 Dec) who was at the table: «سجل قيومي» and gold notes */ const tn = g.turns ? g.turns(x.seat) : { own: 1, bot: 0 }; if (x.won && tn.bot > 0 && tn.own <= tn.bot) continue; /* (19 Dec, owner) he left and the computer played more of his turns than he did: a win gives him nothing (a loss still counts) */ reward(r, x.seat, a => ACC.gameOver(a, { ...x, ranked: ranked && !late, cup: !!r.cup, partners, mates, ppl, solo: safe.mode === 'solo' })) } } }); } catch (e) { console.error('game start', e); r.game = null; return; }
  r.started = true; r.n = r.game.S.players.length; r.d0 = r.game.S.draw.length || 1; r.t0 = Date.now(); STATS.gameStart(r.ranked ? 'quick' : 'online'); { const hum = r.members.filter(m => !m.watch); r.gDay = STATS.DAY(); r.gIdx = STATS.addGame({ kind: r.ranked ? 'سريع' : (r.priv ? 'غرفة خاصة' : 'غرفة'), mode: safe.mode, names: hum.map(m => m.name), bots: Math.max(0, r.n - hum.length) }) } toRoom(r, 'room', pub(r)); toRoom(r, 'started', {}); r.game.flush();
}
const QUICK_WAIT = 15000;
const QUICK_LATE = .2; // a quick table takes new players until a fifth of the draw pile is gone
const QMODES = { '2v2': 4, '3v3': 6, solo: 4 }; // kind of quick game -> seats at the table
function quickGo(r) { if (!rooms.has(r.code) || r.started || !r.members.some(m => !m.watch)) return; startGame(r, { mode: QMODES[r.qmode] ? r.qmode : '2v2', decks: 4, timer: 3, level: 'legend' }, true); }

function reward(r, seat, fn) { const m = r.members.find(x => !x.watch && x.seat === seat); if (!m || !m.atoken) return;
  ACC.withToken(m.atoken, a => a && fn(a)).then(me => { /* (15 Dec) one change at a time per account */ if (!me) return; send(clients.get(m.sid), 'me', me); m.prof = { ...(m.prof || {}), level: me.st.level, rp: me.st.rp, streak: me.st.streak, wins: me.st.wins, games: me.st.games, wars: me.st.wars, bestStreak: me.st.bestStreak || 0, last: me.st.last || [] } }).catch(e => console.error('reward', e)); }
function drop(c, keepSocket, now) {
  const r = rooms.get(c.room); c.room = null;
  if (!keepSocket) { clients.delete(c.id); goOffline(c); }
  if (!r) return;
  const m = r.members.find(x => x.sid === c.id); if (!m) return;
  if (!now) { // lost connection: hold the seat for a while so they can come back
    if (r.started && !m.watch) STATS.bump('drops'); m.away = true; m.mic = false; m.wasAway = true; if (r.game && !m.watch) { try { r.game.push({ t: 'say', s: m.seat, text: 'طلع 🚪' }) } catch (e) {} }
    { const wait = () => { m.timer = setTimeout(() => { /* (18 Dec, owner) a game in progress keeps his seat to the end while another person is still at the table; the computer plays it */ if (rooms.get(r.code) === r && r.started && !r.cup && !r.over && m.away && r.members.some(x => x !== m && !x.watch && !x.away)) return wait(); remove(r, m) }, r.started && !r.cup ? 15 * 60 * 1000 : GRACE) }; wait() } /* (15 Dec, owner) a cup game: 3 minutes, then the computer plays on */ // a game in progress keeps the seat 15 minutes
    if (r.game) r.game.changed();
    return toRoom(r, 'room', pub(r));
  }
  remove(r, m);
}
function remove(r, m) {
  if (m.timer) { clearTimeout(m.timer); m.timer = null; }
  if (!rooms.has(r.code)) return;
  r.members = r.members.filter(x => x !== m);
  if (r.host === m.sid) { // the room carries on with someone else in charge; it closes only when nobody is left
    const next = r.members.find(x => !x.watch && !x.away) || r.members.find(x => !x.watch) || r.members[0];
    if (!next) { if (r.game) r.game.stop(); if (r.qt) clearTimeout(r.qt); rooms.delete(r.code); return; }
    r.host = next.sid;
  }
  if (!r.members.length) { if (r.game) r.game.stop(); if (r.qt) clearTimeout(r.qt); rooms.delete(r.code); return; }
  if (r.game) r.game.syncSeats();
  toRoom(r, 'room', pub(r));
}

// ---------- (15 Dec) «كأس الأسبوع»: its tables are opened by the cup's clock with their seats already given ----------
function cupJoin(c, room, data, reply) {
  const seat = c.aid ? room.cupSeats[c.aid] : undefined;
  if (seat == null || data.watch) return room.started ? joinRoom(c, room, { ...data, watch: true }, reply) : reply({ ok: false, err: 'cup' });
  if (room.cupOut && room.cupOut.has(c.aid)) return room.started && !room.over ? joinRoom(c, room, { ...data, watch: true }, reply) : reply({ ok: false, err: 'cupout' }); // (batch 19) he was put out of this game: he may watch it, not sit again
  if (c.room === room.code) return reply({ ok: true, room: pub(room), me: c.id });
  const old = room.members.find(m => !m.watch && m.seat === seat); if (old) remove(room, old); // the same player again (a new phone, or back after the connection fell)
  const tk = token(), mm = member(c, data.name, seat, tk); room.members.push(mm); c.room = room.code; if (!room.host || !room.members.some(m => m.sid === room.host)) room.host = c.id;
  reply({ ok: true, room: pub(room), me: c.id, token: tk, cup: room.cup }); toRoom(room, 'room', pub(room)); if (room.game) { room.game.syncSeats(); room.game.flush(c.id) }
}
const CUP_HOOKS = {
  open(tag, seats) { const room = { code: newCode(), host: null, started: false, priv: true, size: 4, cup: tag, cupSeats: Object.fromEntries(seats.filter(s => s.aid !== 'cpu').map(s => [s.aid, s.seat])), members: [] }; rooms.set(room.code, room); STATS.roomMade(); return room.code },
  started(code) { const r = rooms.get(code); return !!(r && r.started) },
  exists(code) { return rooms.has(code) }, // (19 Dec, team review) after a deploy or a crash the cup's tables are gone from memory
  present(code) { const r = rooms.get(code); return new Set(r ? r.members.filter(m => !m.watch && !m.away && m.aid).map(m => m.aid) : []) },
  start(code) { const r = rooms.get(code); if (r && !r.started) startGame(r, { mode: '2v2', decks: 4, timer: 3 }, true) },
  forfeit(code) { const r = rooms.get(code); if (!r) return; for (const m of [...r.members]) { const wc = clients.get(m.sid); if (wc) { send(wc, 'ended', { why: 'cup' }); drop(wc, true, true) } } rooms.delete(code) } };
CUP.ready.then(() => { setInterval(() => { try { CUP.tick(CUP_HOOKS) } catch (e) { console.error('cup tick', e) } }, 5000).unref() });

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Eat & Bury server running on port ' + PORT));
// keep the game server running even if one room hits an unexpected error
process.on('uncaughtException', e => console.error('uncaught', e));
process.on('unhandledRejection', e => console.error('unhandled', e));
// keep "last seen" fresh for everyone connected
setInterval(() => { for (const aid of online.keys()) try { SO.seenNow(aid) } catch (e) {} }, 60000);
// (24 Dec, team batch 47) the daily clean-up (4 in the morning, Kuwait): it runs only when PURGE47 is set on the server (count / on)
setInterval(() => { ACC.purge47Tick().catch(e => console.error('purge47', e)) }, 60e3).unref();
// (16 Dec, owner design 8) «كريم الأسبوع»: when a new week starts, the first three of the week before get the badge for a week
ACC.ready.then(() => { const go = () => ACC.kiramClose().then(r => { if (r) console.log('kiram week', r.week, r.ids) }).catch(e => console.error('kiram close', e)); go(); setInterval(go, 10 * 60e3).unref() });
