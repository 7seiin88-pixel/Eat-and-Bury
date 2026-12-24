// حفر ودفن: player accounts. The server keeps every player's rupees, items, rank and stats,
// so they survive a new phone and nobody can give themselves rupees by editing the page.
// Storage: PostgreSQL when DATABASE_URL is set (Render), otherwise a JSON file (for testing on a computer).
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const CAT = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
const TEST_MODE = process.env.TEST_MODE !== 'off'; // test phase: everyone starts with 50,000 rupees
const START_RUPEES = TEST_MODE ? 100000 : 1000; // (14 Dec, owner) a new player starts with 1,000 at launch (testing keeps 100,000)
const VIP_DAYS = 30, VIP_TEST_PRICE = 5000; // VIP: $4.99 a month in the App Store; while testing it is bought with rupees
const isVip = a => (a.vip || 0) > Date.now();
const OFFLINE_CAP = 60; // rupees a day from games against the computer
// (15 Dec, owner + marketing) the daily gift, the same in the app and on the web: seven days in a row, VIP double; a missed day starts again at day 1, and after day 7 a new week starts. The server counts the days (Kuwait midnight).
const DAILY7 = [25, 50, 50, 75, 75, 100, 200];
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);
const levelOf = xp => 1 + Math.floor(Math.sqrt((xp || 0) / 40));
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.floor(+v || 0)));
const short = (v, n) => String(v == null ? '' : v).replace(/[<>"]/g, '').slice(0, n);
// (15 Dec) every rupee the server adds goes through credit(): it also counts them in w.cr, so a phone that has not seen them yet cannot wipe them with an old balance (see sync)
function credit(a, n) { n = Math.max(0, Math.floor(+n || 0)); a.w.tokens += n; a.w.cr = (a.w.cr || 0) + n; return n }
// (15 Dec) one change at a time per account: load, change and save run in a queue, so two requests can never write over each other (a gift, a game's prize, a purchase)
const LOCKS = new Map();
// (15 Dec, owner) gold notes: gifting rupees to a friend, to someone from your last 3 games, or from a diwaniya's owner to its members
const GIFT = { min: 100, max: 5000, sendDay: 5000, getDay: 10000, ageMs: 3 * 864e5, games: 5, holdMs: 48 * 36e5, countDay: 5, keep: 1000, strCount: 2, strDay: 1000, dwMs: 7 * 864e5, dwDay: 1000 }; // (23 Dec, owner, team batch 95) a diwaniya member who is not a friend: only after 7 days together in one diwaniya, up to 1,000 a day to each, inside the day's 5 gifts // (20 Dec, owner) friends and diwaniya members: 5 a day up to 5,000; a stranger only after a game together (the last 3), 2 a day up to 1,000 // (19 Dec, owner) 5 gold-note gifts a day, to friends and strangers; the first 1000 rupees stay with the player
function lockId(id, fn) { const prev = LOCKS.get(id) || Promise.resolve(); let rel; const mine = new Promise(r => { rel = r }); const tail = prev.then(() => mine); LOCKS.set(id, tail);
  return prev.then(async () => { try { return await fn() } finally { rel(); if (LOCKS.get(id) === tail) LOCKS.delete(id) } }) }

// ---------- storage ----------
class FileStore {
  constructor(file) { this.file = file; this.map = new Map(); this.tok = new Map(); try { for (const a of JSON.parse(fs.readFileSync(file, 'utf8'))) { this.map.set(a.id, a); this.tok.set(a.token, a.id); (a.tk2 || []).forEach(t => this.tok.set(t, a.id)) } } catch (e) {} this.t = null }
  async byGid(g) { for (const a of this.map.values()) if (a.gid === g) return JSON.parse(JSON.stringify(a)); return null }
  async init() {}
  async byToken(h) { const id = this.tok.get(h); return id ? JSON.parse(JSON.stringify(this.map.get(id))) : null }
  async byId(id) { const a = this.map.get(id); return a ? JSON.parse(JSON.stringify(a)) : null }
  async del(id) { const a = this.map.get(id); if (!a) return; this.map.delete(id); for (const [t, v] of [...this.tok]) if (v === id) this.tok.delete(t); try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify([...this.map.values()])) } catch (e) {} }
  async top(n) { return [...this.map.values()].sort((x, y) => (y.st.rp || 0) - (x.st.rp || 0)).slice(0, n) }
  async kiramTop(n, w) { return [...this.map.values()].filter(a => a.st.kw && a.st.kw.w === w && a.st.kw.n > 0).sort((x, y) => y.st.kw.n - x.st.kw.n).slice(0, n) }
  async kiramAbove(v, w) { let k = 0; for (const a of this.map.values()) if (a.st.kw && a.st.kw.w === w && a.st.kw.n > v) k++; return k }
  async above(rp) { let k = 0; for (const a of this.map.values()) if ((a.st.rp || 0) > rp) k++; return k }
  // (15 Dec, gold notes) the gift ledger: every rupee gift between players, kept for support. A gift is taken from the sender and written here in one step, and added to the receiver only when he opens it.
  gfile() { return path.join(path.dirname(this.file), 'gifts.json') }
  gload() { if (this.gifts) return this.gifts; try { this.gifts = JSON.parse(fs.readFileSync(this.gfile(), 'utf8')) } catch (e) { this.gifts = [] } this.gseq = this.gifts.reduce((m, g) => Math.max(m, g.id), 0); return this.gifts }
  async giftAnon(id) { const L = this.gload(); let n = 0; for (const g of L) if (g.src === id && g.sname !== 'لاعب') { g.sname = 'لاعب'; n++ } if (n) this.gsave(); return n } // (20 Dec, team review 47) a deleted player's name leaves his gifts
  gsave() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.gfile(), JSON.stringify(this.gifts)) } catch (e) { console.error('gifts save', e) } }
  async giftSend(a, g) { const L = this.gload(); const row = { ...g, id: ++this.gseq, at: Date.now(), got: 0 }; L.push(row); this.gsave(); await this.put(a); return { ...row } }
  async giftClaim(a, id) { const g = this.gload().find(x => x.id === id && x.dst === a.id && !x.got); if (!g) return null; g.got = Date.now(); credit(a, g.n); this.gsave(); await this.put(a); return { ...g } }
  async giftsTo(dst, open) { return this.gload().filter(g => g.dst === dst && (!open || !g.got)).slice(-50).reverse().map(g => ({ ...g })) }
  async giftsOf(id) { return this.gload().filter(g => g.src === id || g.dst === id).slice(-200).reverse().map(g => ({ ...g })) }
  async giftSumTo(dst, since) { return this.gload().filter(g => g.dst === dst && g.at >= since).reduce((n, g) => n + g.n, 0) }
  // (17 Dec) Apple purchases: one row per App Store transaction, so the same purchase never gives twice (even to two players)
  ifile() { return path.join(path.dirname(this.file), 'iap.json') }
  iload() { if (this.iaps) return this.iaps; try { this.iaps = JSON.parse(fs.readFileSync(this.ifile(), 'utf8')) } catch (e) { this.iaps = {} } return this.iaps }
  async iapTake(row) { const L = this.iload(); if (L[row.tx]) return false; L[row.tx] = { ...row, at: Date.now() }; try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.ifile(), JSON.stringify(L)) } catch (e) { console.error('iap save', e) } return true }
  async iapGet(tx) { const r = this.iload()[tx]; return r ? { ...r } : null }
  async metaGet(k) { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(this.file), 'meta_' + k + '.json'), 'utf8')) } catch (e) { return null } }
  async metaSet(k, v) { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(path.join(path.dirname(this.file), 'meta_' + k + '.json'), JSON.stringify(v)) } catch (e) {} }
  // (19 Dec, team review) the purchase's row and what it gives are written together: never paid with nothing given
  async iapBuy(a, row, give) { const L = this.iload(); if (L[row.tx]) return { fresh: false }; const got = give(); L[row.tx] = { ...row, gave: got || 0, at: Date.now() }; try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.ifile(), JSON.stringify(L)) } catch (e) { console.error('iap save', e) } await this.put(a); return { fresh: true, got } }
  // (19 Dec, team review) a refunded purchase: the gifts its buyer sent since, still unopened, are called back (newest first, up to n)
  async giftVoidOpen(src, since, n) { let back = 0; const L = this.gload().filter(g => g.src === src && !g.got && g.at >= since).sort((x, y) => y.id - x.id); for (const g of L) { if (back >= n) break; g.got = Date.now(); g.kind = 'refund'; back += g.n } if (back) this.gsave(); return back }
  async giftsGotSince(src, since) { return this.gload().filter(g => g.src === src && g.got && g.kind !== 'refund' && g.at >= since).sort((x, y) => y.id - x.id).map(g => ({ ...g })) }
  async iapMark(tx, k, v) { const L = this.iload(); if (L[tx]) { L[tx][k] = k === 'revoked' ? Date.now() : v; try { fs.writeFileSync(this.ifile(), JSON.stringify(L)) } catch (e) {} } }
  // (24 Dec, team batch 47) the daily clean-up: the old rows it looks at, and their removal
  async iapOld(cut) { const L = this.iload(); return Object.keys(L).filter(tx => (L[tx].at || 0) < cut).map(tx => ({ tx, acct: L[tx].acct, at: L[tx].at || 0, revoked: L[tx].revoked ? (L[tx].revoked > 1 ? L[tx].revoked : L[tx].at || 0) : 0 })) }
  async iapDel(txs) { const L = this.iload(); let n = 0; for (const tx of txs) if (L[tx]) { delete L[tx]; n++ } if (n) try { fs.writeFileSync(this.ifile(), JSON.stringify(L)) } catch (e) { console.error('iap save', e) } return n }
  async giftsOld(cut) { return this.gload().filter(g => (g.got || g.at) < cut).map(g => ({ ...g })) }
  async giftDel(ids) { const S = new Set(ids), n0 = this.gload().length; this.gifts = this.gifts.filter(g => !S.has(g.id)); if (this.gifts.length !== n0) this.gsave(); return n0 - this.gifts.length }
  /** an unopened gift past its year: its rupees go back to the sender (a, already locked) and the row goes, in one step; null when it is no longer there or was opened meanwhile */
  async giftBack(a, id) { const g = this.gload().find(x => x.id === id && !x.got); if (!g) return null; credit(a, g.n); this.gifts = this.gifts.filter(x => x.id !== id); this.gsave(); await this.put(a); return g.n }
  async put(a) { this.map.set(a.id, JSON.parse(JSON.stringify(a))); this.tok.set(a.token, a.id); (a.tk2 || []).forEach(t => this.tok.set(t, a.id)); if (!this.t) this.t = setTimeout(() => { this.t = null; try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify([...this.map.values()])) } catch (e) { console.error('save', e) } }, 500) }
}
class PgStore {
  constructor(url) { const { Pool } = require('pg'); this.pool = new Pool({ connectionString: url, ssl: (process.env.PGSSL === 'on' || /\.render\.com/.test(url)) ? { rejectUnauthorized: false } : false, max: 5 }) }
  async init() { await this.pool.query(`CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, data JSONB NOT NULL, updated TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS gifts (id BIGSERIAL PRIMARY KEY, src TEXT NOT NULL, dst TEXT NOT NULL, n INT NOT NULL, kind TEXT NOT NULL DEFAULT 'gold', why TEXT NOT NULL DEFAULT '', sname TEXT NOT NULL DEFAULT '', at TIMESTAMPTZ NOT NULL DEFAULT now(), got TIMESTAMPTZ)`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS iap (tx TEXT PRIMARY KEY, acct TEXT NOT NULL, product TEXT NOT NULL, env TEXT NOT NULL DEFAULT '', gave INT NOT NULL DEFAULT 0, revoked TIMESTAMPTZ, at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await this.pool.query('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v JSONB NOT NULL)'); /* (19 Dec, team review) small server facts that must outlive a deploy (the karam week) */
    await this.pool.query('CREATE INDEX IF NOT EXISTS gifts_dst ON gifts (dst, at)'); await this.pool.query('CREATE INDEX IF NOT EXISTS gifts_src ON gifts (src, at)') }
  // (15 Dec, gold notes) the sender's new balance and the gift row are written in one transaction: either both happen or neither does
  async tx(fn) { const c = await this.pool.connect(); try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r } catch (e) { try { await c.query('ROLLBACK') } catch (x) {} throw e } finally { c.release() } }
  async giftSend(a, g) { return this.tx(async c => { await c.query('UPDATE accounts SET data=$2, updated=now() WHERE id=$1', [a.id, a]);
    const r = await c.query('INSERT INTO gifts (src, dst, n, kind, why, sname) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, extract(epoch from at)*1000 AS at', [g.src, g.dst, g.n, g.kind || 'gold', g.why || '', g.sname || '']);
    return { ...g, id: +r.rows[0].id, at: +r.rows[0].at, got: 0 } }) }
  async giftClaim(a, id) { return this.tx(async c => { const r = await c.query('UPDATE gifts SET got=now() WHERE id=$1 AND dst=$2 AND got IS NULL RETURNING id, src, dst, n, kind, why, sname, extract(epoch from at)*1000 AS at', [id, a.id]);
    if (!r.rows[0]) return null; const g = r.rows[0]; credit(a, g.n); await c.query('UPDATE accounts SET data=$2, updated=now() WHERE id=$1', [a.id, a]); return { ...g, id: +g.id, at: +g.at, got: Date.now() } }) }
  async giftsTo(dst, open) { const r = await this.pool.query(`SELECT id, src, dst, n, kind, why, sname, extract(epoch from at)*1000 AS at, extract(epoch from got)*1000 AS got FROM gifts WHERE dst=$1 ${open ? 'AND got IS NULL' : ''} ORDER BY id DESC LIMIT 50`, [dst]); return r.rows.map(g => ({ ...g, id: +g.id, at: +g.at, got: g.got ? +g.got : 0 })) }
  async giftsOf(id) { const r = await this.pool.query('SELECT id, src, dst, n, kind, why, sname, extract(epoch from at)*1000 AS at, extract(epoch from got)*1000 AS got FROM gifts WHERE src=$1 OR dst=$1 ORDER BY id DESC LIMIT 200', [id]); return r.rows.map(g => ({ ...g, id: +g.id, at: +g.at, got: g.got ? +g.got : 0 })) }
  async giftSumTo(dst, since) { const r = await this.pool.query('SELECT COALESCE(SUM(n),0)::int AS s FROM gifts WHERE dst=$1 AND at >= to_timestamp($2/1000.0)', [dst, since]); return r.rows[0].s }
  async byToken(h) { let r = await this.pool.query('SELECT data FROM accounts WHERE token=$1', [h]); if (!r.rows[0]) { try { r = await this.pool.query("SELECT data FROM accounts WHERE data->'tk2' @> $1::jsonb LIMIT 1", [JSON.stringify([h])]) } catch (e) { console.error('tk2 lookup', e.message); return null } } /* if this new lookup ever fails, the answer is the same as before it existed: key not found */ return r.rows[0] ? r.rows[0].data : null } // tk2: the keys of the other devices signed in to this account
  async byGid(g) { const r = await this.pool.query("SELECT data FROM accounts WHERE data->>'gid'=$1 LIMIT 1", [g]); return r.rows[0] ? r.rows[0].data : null } // only ever called by the Google sign-in
  async byId(id) { const r = await this.pool.query('SELECT data FROM accounts WHERE id=$1', [id]); return r.rows[0] ? r.rows[0].data : null }
  async del(id) { await this.pool.query('DELETE FROM accounts WHERE id=$1', [id]) }
  async giftAnon(id) { try { await this.pool.query("UPDATE gifts SET sname='لاعب' WHERE src=$1", [id]) } catch (e) { console.error('giftAnon', e.message) } }
  async top(n) { const r = await this.pool.query("SELECT data FROM accounts ORDER BY COALESCE((data->'st'->>'rp')::int,0) DESC LIMIT $1", [n]); return r.rows.map(x => x.data) }
  async kiramTop(n, w) { const r = await this.pool.query("SELECT data FROM accounts WHERE data->'st'->'kw'->>'w'=$1 AND COALESCE((data->'st'->'kw'->>'n')::int,0) > 0 ORDER BY (data->'st'->'kw'->>'n')::int DESC LIMIT $2", [w, n]); return r.rows.map(x => x.data) }
  async kiramAbove(v, w) { const r = await this.pool.query("SELECT count(*)::int AS n FROM accounts WHERE data->'st'->'kw'->>'w'=$1 AND COALESCE((data->'st'->'kw'->>'n')::int,0) > $2", [w, v]); return r.rows[0].n }
  async above(rp) { const r = await this.pool.query("SELECT count(*)::int AS n FROM accounts WHERE COALESCE((data->'st'->>'rp')::int,0) > $1", [rp]); return r.rows[0].n }
  async iapTake(row) { const r = await this.pool.query('INSERT INTO iap (tx, acct, product, env, gave) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tx) DO NOTHING RETURNING tx', [row.tx, row.acct, row.product, row.env || '', row.gave || 0]); return !!r.rows[0] }
  async iapGet(tx) { const r = await this.pool.query('SELECT tx, acct, product, env, gave, revoked FROM iap WHERE tx=$1', [tx]); return r.rows[0] || null }
  async metaGet(k) { const r = await this.pool.query('SELECT v FROM meta WHERE k=$1', [k]); return r.rows[0] ? r.rows[0].v : null }
  async metaSet(k, v) { await this.pool.query('INSERT INTO meta (k, v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=$2', [k, JSON.stringify(v)]) }
  async iapBuy(a, row, give) { return this.tx(async c => { const r = await c.query('INSERT INTO iap (tx, acct, product, env, gave) VALUES ($1,$2,$3,$4,0) ON CONFLICT (tx) DO NOTHING RETURNING tx', [row.tx, row.acct, row.product, row.env || '']);
    if (!r.rows[0]) return { fresh: false }; const got = give(); await c.query('UPDATE iap SET gave=$2 WHERE tx=$1', [row.tx, got || 0]); await c.query('UPDATE accounts SET data=$2, updated=now() WHERE id=$1', [a.id, a]); return { fresh: true, got } }) }
  async giftVoidOpen(src, since, n) { return this.tx(async c => { const r = await c.query("SELECT id, n FROM gifts WHERE src=$1 AND got IS NULL AND at >= to_timestamp($2/1000.0) ORDER BY id DESC FOR UPDATE", [src, since]); let back = 0; const ids = [];
    for (const g of r.rows) { if (back >= n) break; ids.push(+g.id); back += g.n } if (ids.length) await c.query("UPDATE gifts SET got=now(), kind='refund' WHERE id = ANY($1::bigint[])", [ids]); return back }) }
  async giftsGotSince(src, since) { const r = await this.pool.query("SELECT id, dst, n FROM gifts WHERE src=$1 AND got IS NOT NULL AND kind <> 'refund' AND at >= to_timestamp($2/1000.0) ORDER BY id DESC", [src, since]); return r.rows.map(g => ({ ...g, id: +g.id })) }
  async iapMark(tx, k, v) { if (k === 'revoked') await this.pool.query('UPDATE iap SET revoked=now() WHERE tx=$1', [tx]); else if (k === 'gave') await this.pool.query('UPDATE iap SET gave=$2 WHERE tx=$1', [tx, v]) }
  // (24 Dec, team batch 47) the daily clean-up: the old rows it looks at, and their removal
  async iapOld(cut) { const r = await this.pool.query('SELECT tx, acct, extract(epoch from at)*1000 AS at, extract(epoch from revoked)*1000 AS revoked FROM iap WHERE at < to_timestamp($1/1000.0)', [cut]); return r.rows.map(x => ({ tx: x.tx, acct: x.acct, at: +x.at, revoked: x.revoked ? +x.revoked : 0 })) }
  async iapDel(txs) { if (!txs.length) return 0; const r = await this.pool.query('DELETE FROM iap WHERE tx = ANY($1::text[])', [txs]); return r.rowCount }
  async giftsOld(cut) { const r = await this.pool.query('SELECT id, src, dst, n, kind, extract(epoch from at)*1000 AS at, extract(epoch from got)*1000 AS got FROM gifts WHERE COALESCE(got, at) < to_timestamp($1/1000.0) ORDER BY id', [cut]); return r.rows.map(g => ({ ...g, id: +g.id, at: +g.at, got: g.got ? +g.got : 0 })) }
  async giftDel(ids) { if (!ids.length) return 0; const r = await this.pool.query('DELETE FROM gifts WHERE id = ANY($1::bigint[])', [ids]); return r.rowCount }
  async giftBack(a, id) { return this.tx(async c => { const r = await c.query('DELETE FROM gifts WHERE id=$1 AND got IS NULL RETURNING n', [id]); if (!r.rows[0]) return null; credit(a, r.rows[0].n); await c.query('UPDATE accounts SET data=$2, updated=now() WHERE id=$1', [a.id, a]); return r.rows[0].n }) }
  async put(a) { await this.pool.query('INSERT INTO accounts (id, token, data, updated) VALUES ($1,$2,$3,now()) ON CONFLICT (id) DO UPDATE SET data=$3, token=$2, updated=now()', [a.id, a.token, a]) }
}
const store = process.env.DATABASE_URL ? new PgStore(process.env.DATABASE_URL) : new FileStore(path.join(__dirname, 'data', 'accounts.json'));
const ready = store.init().then(() => console.log('accounts:', process.env.DATABASE_URL ? 'PostgreSQL' : 'file store')).catch(e => console.error('accounts store', e));

// ---------- the account ----------
function cleanProf(p, own, wear) {
  p = p || {}; const o = {};
  const av = String(p.av || ''); o.av = (/^p:\d{1,2}$/.test(av) || (av.startsWith('data:image/jpeg;base64,') && av.length < 40000)) ? av : 'p:0';
  { const sc = p.soc && typeof p.soc === 'object' ? p.soc : {}; o.soc = {}; for (const k of ['tt', 'ig', 'sc', 'yt']) { const v = String(sc[k] || '').replace(/^@/, '').trim(); if (/^[A-Za-z0-9._-]{1,30}$/.test(v)) o.soc[k] = v } } // (10 Dec) «حساباتي»: the accounts a player chose to show on his card (TikTok, Instagram, Snapchat, YouTube): handles only, never links
  o.name = short(p.name, 16).trim(); o.flag = short(p.flag, 8) || ''; if (o.flag.startsWith('b:') && !own('bd-' + o.flag.slice(2))) o.flag = ''; /* (20 Dec, owner) no flag until the player picks one */ // a badge must be owned (round 196)
  const fr = String(p.frame || 'none'); o.frame = fr === 'none' || own('fr-' + fr) ? fr : 'none';
  const ef = String(p.efx || 'none'); o.efx = ef === 'none' || own('efx-' + ef) || (CAT.items['efx-' + ef] === 0) ? ef : 'none';
  const bb = String(p.bub || 'plain'); o.bub = bb === 'plain' || bb === 'royal' || own('bub-' + bb) ? bb : 'plain';
  const ht = String(p.hit || 'classic'); o.hit = /^[a-z0-9]{1,16}$/.test(ht) && (own('hit-' + ht) || CAT.items['hit-' + ht] === 0) ? ht : 'classic'; // the hit counter you chose
  const sf = String(p.sfx || 'plain'); o.sfx = own('sfx-' + sf) || CAT.items['sfx-' + sf] === 0 ? sf : 'plain';
  const ai = v => clamp(v, -1, CAT.emotes + 50);
  { const src = p.auto && typeof p.auto === 'object' ? p.auto : {}; o.auto = { snd: '' }; for (const e of ['def', 'save', 'took', 'win', 'lost', 'winbig', 'tauf']) { o.auto[e] = src[e] == null ? -1 : ai(src[e]); o.auto[e + '2'] = src[e + '2'] == null ? -1 : ai(src[e + '2']); o.auto[e + '3'] = src[e + '3'] == null ? -1 : ai(src[e + '3']) } }
  o.qp = Array.isArray(p.qp) ? p.qp.map(v => clamp(v, 0, CAT.emotes + 50)).slice(0, 300) : null; /* (23 Dec, batch 106) 224 phrases now: a player may tick more than 80 quick phrases */
  o.prefs = {}; if (p.prefs && typeof p.prefs === 'object') for (const k of ['theme', 'back', 'face', 'joker', 'lang']) if (p.prefs[k] != null) { const v = short(p.prefs[k], 24); if (k === 'lang' || !wear || wear(v)) o.prefs[k] = v } // (23 Dec, team batch 11) a table, back, face or joker that costs rupees is kept only when it is his (owned, rented, or a VIP table while he is VIP), like the frame; otherwise the default
  return o;
}
// what a player may wear: anything free or unknown to the price list (the defaults), what he owns, a table he is renting, a VIP table while he is VIP
const wearOf = a => id => (CAT.vipThemes || []).includes(id) ? isVip(a) : (!(CAT.items[id] > 0) || a.w.owned.includes(id) || !!(a.w.rent && a.w.rent[id] > Date.now()));
function fresh(local) {
  local = local || {}; const lw = local.wal || {}, lp = local.prof || {};
  const a = { id: crypto.randomBytes(6).toString('hex'), token: '', created: Date.now(),
    st: { xp: clamp(lp.xp, 0, 1e7), games: clamp(lp.games, 0, 1e6), wins: clamp(lp.wins, 0, 1e6), wars: clamp(lp.wars, 0, 1e7), best: clamp(lp.best, 0, 1e5), tauf: clamp(lp.tauf, 0, 1e6), rp: clamp(lp.rp, 0, 1e6), streak: clamp(lp.streak, 0, 1e4), bestStreak: clamp(lp.bestStreak, 0, 1e4), ach: {} },
    w: { tokens: TEST_MODE ? Math.max(START_RUPEES, clamp(lw.tokens, 0, 1e6)) : START_RUPEES, owned: [], slams: clamp(lw.slams, 0, TEST_MODE ? 500 : 0), day: '', offDay: '', offGot: 0 } };
  // bring over what was bought on this phone before accounts existed
  if (Array.isArray(lw.owned)) a.w.owned = [...new Set(lw.owned.filter(id => typeof id === 'string' && CAT.items[id] != null))];
  if (lp.ach && typeof lp.ach === 'object') for (const k of Object.keys(lp.ach)) if (ACH.some(x => x.id === k)) a.st.ach[k] = 1;
  const own = id => a.w.owned.includes(id) || CAT.items[id] === 0;
  // (23 Dec, team batch 68) at launch (TEST_MODE off) a new account takes only the name and the picture from the phone: a made-up guest could start with every item and the top rank. Accounts that already exist are not touched.
  if (!TEST_MODE) { a.st = { xp: 0, games: 0, wins: 0, wars: 0, best: 0, tauf: 0, rp: 0, streak: 0, bestStreak: 0, ach: {} }; a.w.owned = []; a.prof = cleanProf({ name: lp.name, av: lp.av }, own, wearOf(a)); return a }
  a.prof = cleanProf(lp, own, wearOf(a));
  return a;
}
// military ranks (rank points from ranked games: the quick game)
const RANK_MIN = [0, 150, 400, 800, 1300, 1900, 2600, 3400, 4300, 5300, 6500];
const rankIx = rp => { let i = 0; RANK_MIN.forEach((m, k) => { if ((rp || 0) >= m) i = k }); return i };
// a new season every month: rank points drop by half and everyone gets a prize for the best rank they reached
function season(a) { const m = PASS.id, st = a.st; // (19 Dec, owner) the rank season is the pass's season (Kuwait time), no longer the month
  if (/^\d{4}-\d{2}$/.test(st.season || '')) { st.season = m; return null } // a month-season from before: carried into this season, nothing halved
  if (!st.season) { st.season = m; st.peak = st.rp; return null }
  if (st.season === m) return null;
  const peak = rankIx(Math.max(st.peak || 0, st.rp)), prize = peak * 300;
  credit(a, prize); st.seasons = (st.seasons || []).concat({ m: st.season, r: peak }).slice(-24);
  st.rp = Math.floor(st.rp / 2); st.peak = st.rp; st.season = m; st.shield = 0; return { r: peak, prize, m: st.seasons[st.seasons.length - 1].m } }
// a title under your name, from your best badge

// Round 91: more achievement stats
const NEWST = ['fire', 'jk', 'pile', 'dig', 'gifts', 'lastw', 'comeback', 'tw', 'faz', 'ttw', 'fazb', 'jtw', 'jkg'];
function addStats(st, r, cap) { for (const k of NEWST) st[k] = (st[k] || 0) + clamp(r[k], 0, cap[k] || 60); st.bigwar = Math.max(st.bigwar || 0, clamp(r.bigwar, 0, 20)) }
const OFF_CAP = { fire: 40, jk: 30, pile: 30, dig: 5, gifts: 20, lastw: 15, comeback: 1, tw: 10, faz: 15, ttw: 5, fazb: 8, jtw: 5, jkg: 1 }, ON_CAP = { fire: 200, jk: 60, pile: 60, dig: 20, gifts: 60, lastw: 30, comeback: 1, tw: 30, faz: 30, ttw: 15, fazb: 20, jtw: 10, jkg: 1 };
function addPartners(st, r) { if (!r.won || !Array.isArray(r.partners)) return; st.pw = st.pw && typeof st.pw === 'object' ? st.pw : {};
  for (const k of r.partners.slice(0, 2)) { if (typeof k !== 'string' || !/^[0-9a-f]{12}$/.test(k)) continue; st.pw[k] = (st.pw[k] || 0) + 1 }
  const ks = Object.keys(st.pw); if (ks.length > 40) ks.sort((x, y) => st.pw[x] - st.pw[y]).slice(0, ks.length - 40).forEach(k => delete st.pw[k]) }
// round 197: the profile shows the last five games and the teammate played with most
// (14 Dec, owner) the day's tasks: counted per player for the day, and back to zero at midnight Kuwait time (UTC+3)
const kwDay = () => new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
function addDaily(st, r, pf, won) {
  const d = kwDay(); let t = st.daily && st.daily.d === d ? st.daily : { d };
  const part = k => ((pf && pf.parts) || []).filter(x => x[0] === k).reduce((n, x) => n + x[1], 0), add = (k, n) => { n = Math.max(0, Math.floor(+n || 0)); if (n) t[k] = (t[k] || 0) + n };
  add('tauf', clamp(r.tw, 0, 30) + clamp(r.ttw, 0, 15)); add('taufPts', part('tw') + part('ttw'));      // التطويف: how many, and its points
  add('hisn', clamp(r.fazb, 0, 20)); add('hisnPts', part('fazb'));                                       // الحصن: big piles saved, and its points
  add('digPts', part('loot')); add('dig', clamp(r.dig, 0, 20));                                          // الحفار: the loot's points (and digs)
  add('jkPts', part('jtw') + part('jkg'));                                                               // الجواكر: their points
  add('jkGold', clamp(r.jkg, 0, 1));                                                                     // الجوكر الذهبي: a war won with four jokers
  add('king', clamp(r.king, 0, 10));                                                                     // ملك الدفان: a big war won and buried (the game must send «king»)
  add('wars', clamp(r.wars, 0, 60));                                                                     // wars won
  if (won) add('wins', 1); add('games', 1);
  st.daily = t }
// (15 Dec, design 43 + marketing) the day's three tasks, an easy, a middling and a hard one, picked for each player out of 11;
// they pay 30, 60 and 100 rupees once done and taken. They start again at midnight Kuwait time, with the counters (addDaily).
const DTASKS = [
  { k: 'g2', t: 0, key: 'games', need: 2, ar: 'العب قيمين', en: 'Play 2 games' },
  { k: 't1', t: 0, key: 'tauf', need: 1, ar: 'طوّف مرة', en: 'Make a tauf once' },
  { k: 'd1', t: 0, key: 'dig', need: 1, ar: 'احفر مرة', en: 'Dig once' },
  { k: 'g3', t: 0, key: 'games', need: 3, ar: 'العب 3 قيوم', en: 'Play 3 games' },
  { k: 'w1', t: 1, key: 'wars', need: 1, ar: 'فوز بحرب', en: 'Win a war' },
  { k: 'win1', t: 1, key: 'wins', need: 1, ar: 'فوز بقيم', en: 'Win a game' },
  { k: 'h1', t: 1, key: 'hisn', need: 1, ar: 'احمِ كومة كبيرة (الحصن)', en: 'Save a big pile (the fort)' },
  { k: 't3', t: 1, key: 'tauf', need: 3, ar: 'طوّف 3 مرات', en: 'Make 3 taufs' },
  { k: 'king', t: 2, key: 'king', need: 1, ar: 'فوز بحرب 100+ وادفنها وما تنوخذ', en: 'Win a 100+ war and bury it safe' },
  { k: 'jkg', t: 2, key: 'jkGold', need: 1, ar: 'فوز بحرب بأربع جواكر', en: 'Win a war with four jokers' },
  { k: 'w5', t: 2, key: 'wars', need: 5, ar: 'فوز بـ5 حروب', en: 'Win 5 wars' }];
const DPAY = [30, 60, 100];
function dtasks(a) {
  const d = kwDay(), t = a.st.daily && a.st.daily.d === d ? a.st.daily : { d }, got = Array.isArray(t.got) ? t.got : [];
  const h = s => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; return x };
  return { d, list: [0, 1, 2].map(tier => { const pool = DTASKS.filter(x => x.t === tier), x = pool[h(a.id + '|' + d + '|' + tier) % pool.length], have = Math.min(x.need, t[x.key] || 0);
    return { k: x.k, tier, ar: x.ar, en: x.en, need: x.need, have, pay: DPAY[tier], done: have >= x.need, got: got.includes(x.k) } }) };
}
async function taskClaim(a, b) {
  const k = String(b && b.k || ''), x = dtasks(a).list.find(y => y.k === k); if (!x) return me(a, { task: { refused: 'none' } });
  if (!x.done) return me(a, { task: { refused: 'notyet' } }); if (x.got) return me(a, { task: { refused: 'got' } });
  const d = kwDay(); if (!a.st.daily || a.st.daily.d !== d) a.st.daily = { d }; a.st.daily.got = [...(a.st.daily.got || []), k]; credit(a, x.pay); passAdd(a, 50, false);
  await store.put(a); return me(a, { task: { k, pay: x.pay } });
}
// (15 Dec, owner «سوها لاتوقفها» + marketing) the season pass: 30 levels of 400 points; a game +10, a win +20, a day's task +50
// (against the computer at most 100 a day). The free track for everyone, the gold one bought once a season (Apple, $4.99, does not
// renew); bought mid-season it gives every gold level already passed. Rewards are taken one by one.
// (23 Dec, team batch 6/26-30/89) each season gives its own set: free 20 its card back, free 30 its frame; gold 10 its eat effect, 15 its joker, 20 its card face, 25 its fire button, 30 its table. The rest of the track is the same every season.
const sset = (n, key, tbl, efx, sfx) => ({ free: { 20: { item: 'bk' + key, kind: 'b' } }, gold: { 10: { item: 'efx-' + efx, kind: 'e' }, 15: { item: 'jk' + key, kind: 'j' }, 20: { item: 'pk' + key, kind: 'f' }, 25: { item: 'sfx-' + sfx, kind: 's' } }, top: { f: { item: 'fr-' + key, kind: 'fr' }, g: { item: tbl, kind: 't' } } });
const SEASONS = [{ id: 's1', ar: 'موسم الشتاء', en: 'Winter season', start: Date.parse('2026-12-15T00:00:00+03:00'), end: Date.parse('2027-02-26T00:00:00+03:00'), per: 400, levels: 30, cpuDay: 100, ...sset(1, 's1winter', 'frost30', 's1snow', 's1ember') },
  // (19 Dec, owner: «مافي فتره راحه» + «الكشته») the next season starts the moment the one before ends
  { id: 's2', ar: 'موسم الكشتة', en: 'Kashta season', start: Date.parse('2027-02-26T00:00:00+03:00'), end: Date.parse('2027-05-07T00:00:00+03:00'), per: 400, levels: 30, cpuDay: 100, ...sset(2, 's2kashta', 'kashta', 's2spark', 's2fire') },
  // (23 Dec, owner «موافق على الثمانية», batch 89) summer and autumn (Makkah time)
  { id: 's3', ar: 'موسم القيظ', en: 'Summer season', start: Date.parse('2027-05-07T00:00:00+03:00'), end: Date.parse('2027-08-06T00:00:00+03:00'), per: 400, levels: 30, cpuDay: 100, ...sset(3, 's3summer', 'summer', 's3mirage', 's3sun') },
  { id: 's4', ar: 'موسم الوسم', en: 'Autumn season', start: Date.parse('2027-08-06T00:00:00+03:00'), end: Date.parse('2027-11-05T00:00:00+03:00'), per: 400, levels: 30, cpuDay: 100, ...sset(4, 's4autumn', 'wasm', 's4rain', 's4storm') }];
// the season now: the last one that has started (after the last one ends it stays, closed, till a new one is added)
const seasonNow = () => { const t = Date.now(); let c = SEASONS[0]; for (const x of SEASONS) if (t >= x.start) c = x; return c };
const PASS = { ...seasonNow() };
// (19 Dec, owner) each season's own level 30: a frame of the season (free) and a table (gold) that are never sold
const passTof = (S, tr) => { const base = tr === 'g' ? { ...PASS_GOLD, ...(S.gold || {}) } : { ...PASS_FREE, ...(S.free || {}) }, o = S.top && S.top[tr]; return o ? { ...base, 30: o } : base };
const passT = tr => passTof(PASS, tr); setInterval(() => { const c = seasonNow(); if (c.id !== PASS.id) Object.assign(PASS, c) }, 30e3).unref();
// the items are from the shop's own (marketing to confirm which): kind f face, j joker, b back, h counter, t theme, fr frame
// (19 Dec, owner: «كل مستوى ياخذ شي على المستوى الي واصله») every level gives something, more the higher it is: free 50/75/100, gold 100/150/200
const PASS_FREE = (() => { const f = {}; for (let l = 1; l <= 30; l++) f[l] = { n: l < 10 ? 50 : l < 20 ? 75 : 100 }; Object.assign(f, { 10: { item: 'hit-coin', kind: 'h' }, 20: { item: 'bkpalm', kind: 'b' }, 30: { item: 'fr-fire', kind: 'fr' } }); return f })(); // 30: the season's own frame when it is drawn
const PASS_GOLD = (() => { const g = {}; for (let l = 1; l <= 30; l++) g[l] = { n: l < 10 ? 100 : l < 20 ? 150 : 200 }; Object.assign(g, { 1: { item: 'nblantern', kind: 'b' }, 5: { item: 'jmagic', kind: 'j' }, 10: { item: 'hit-neon', kind: 'h' }, 15: { item: 'jroyal', kind: 'j' }, 20: { item: 'pkroyal', kind: 'f' }, 25: { item: 'jharle', kind: 'j' }, 29: { n: 300 }, 30: { item: 'ramadan', kind: 't' } }); return g })(); // 30: the snowy theme when it is drawn
// (23 Dec, team batch 10) when the season changes, every reward he reached and did not take is given to him: the next season starts the moment this one ends, so there is no time to come back for them
function passSettle(a) { const o = a.pass; if (!o || o.s === PASS.id || o.settled) return null; const S = SEASONS.find(x => x.id === o.s); if (!S) return null;
  const lv = Math.min(S.levels, Math.floor((o.pts || 0) / S.per)), out = { s: S.id, n: 0, items: [] }; o.got = o.got || { f: [], g: [] };
  for (const tr of (o.gold ? ['f', 'g'] : ['f'])) { const T = passTof(S, tr); o.got[tr] = o.got[tr] || [];
    for (let l = 1; l <= lv; l++) { const R = T[l]; if (!R || o.got[tr].includes(l)) continue; o.got[tr].push(l);
      if (R.n) { credit(a, R.n); out.n += R.n }
      if (R.item) { if (!a.w.owned.includes(R.item)) { a.w.owned.push(R.item); out.items.push(R.item) } else { const d = Math.max(50, Math.round((CAT.items[R.item] || 100) / 2 / 10) * 10); credit(a, d); out.n += d } } } }
  o.settled = 1; if (!out.n && !out.items.length) return null; a.passLast = { ...out, at: Date.now() }; return out }
function passOf(a) { passSettle(a); const p = a.pass && a.pass.s === PASS.id ? a.pass : (a.pass = { s: PASS.id, pts: 0, gold: false, got: { f: [], g: [] }, cpu: { d: '', n: 0 } }); return p }
function passAdd(a, n, cpu) { const now = Date.now(); if (now < PASS.start || now >= PASS.end || !(n > 0)) return 0; const p = passOf(a);
  if (cpu) { const d = kwDay(); if (p.cpu.d !== d) p.cpu = { d, n: 0 }; n = Math.max(0, Math.min(n, PASS.cpuDay - p.cpu.n)); p.cpu.n += n }
  p.pts += n; return n }
function passView(a) { const p = passOf(a), lv = Math.min(PASS.levels, Math.floor(p.pts / PASS.per));
  return { id: PASS.id, ar: PASS.ar, en: PASS.en, end: PASS.end, per: PASS.per, levels: PASS.levels, pts: p.pts, lv, gold: !!p.gold, got: p.got, free: passT('f'), goldR: passT('g'), price: '4.99', test: TEST_MODE, gval: passVal(passT('g')), fval: passVal(passT('f')), top: passT('g')[PASS.levels] } }
const passVal = T => Object.values(T).reduce((s, r) => s + (r.n || (CAT.items[r.item] || 0)), 0) // what a track is worth in the shop's rupees
async function passClaim(a, b) { const p = passOf(a), lv = Math.floor(+b.lv), tr = b.track === 'g' ? 'g' : 'f', R = passT(tr)[lv];
  if (!R) return me(a, { pass: { refused: 'none' } }); if (tr === 'g' && !p.gold) return me(a, { pass: { refused: 'gold' } });
  if (Math.floor(p.pts / PASS.per) < lv) return me(a, { pass: { refused: 'notyet' } }); if (p.got[tr].includes(lv)) return me(a, { pass: { refused: 'got' } });
  p.got[tr].push(lv); if (R.n) credit(a, R.n);
  // (20 Dec, team review 15) an item he already owns gives half its price in rupees instead
  let dup = 0; if (R.item) { if (!a.w.owned.includes(R.item)) a.w.owned.push(R.item); else { dup = Math.max(50, Math.round((CAT.items[R.item] || 100) / 2 / 10) * 10); credit(a, dup) } }
  await store.put(a); return me(a, { pass: { lv, track: tr, n: (R.n || 0) + dup, item: R.item || null, kind: R.kind || null, dup: dup || undefined } }) }
function addHist(st, r, won) { if (r.my == null) return; st.last = [{ w: won ? 1 : 0, a: clamp(r.my, -99999, 99999), b: clamp(r.op, -99999, 99999) }, ...(Array.isArray(st.last) ? st.last : [])].slice(0, 5) }
// (15 Dec) the last 3 online games and who was at the table: for «سجل قيومي» and so you can gift someone you just played with
function addRecent(st, r, won, me) { if (!Array.isArray(r.ppl)) return; const ppl = r.ppl.filter(p => p && /^[0-9a-f]{12}$/.test(String(p.id)) && p.id !== me).slice(0, 5).map(p => ({ id: p.id, n: short(p.n, 16), av: /^p:\d{1,2}$/.test(String(p.av || '')) ? p.av : 'p:0', mate: !!p.mate }));
  st.recent = [{ at: Date.now(), w: won ? 1 : 0, a: clamp(r.my, -99999, 99999), b: clamp(r.op, -99999, 99999), ppl }, ...(Array.isArray(st.recent) ? st.recent : [])].slice(0, 3) }
function addPal(st, mates) { if (!Array.isArray(mates) || !mates.length) return; st.pal = st.pal && typeof st.pal === 'object' ? st.pal : {};
  for (const m of mates.slice(0, 2)) { const n = String((m && m.n) || '').trim().slice(0, 16); if (!n) continue; const o = st.pal[n] || { c: 0 }; o.c++; if (m.av && /^p:\d{1,3}$/.test(m.av)) o.av = m.av; st.pal[n] = o }
  const ks = Object.keys(st.pal); if (ks.length > 30) ks.sort((x, y) => st.pal[x].c - st.pal[y].c).slice(0, ks.length - 30).forEach(k => delete st.pal[k]) }
function favOf(st) { let f = null; for (const [n, o] of Object.entries(st.pal || {})) if (o && o.c >= 2 && (!f || o.c > f.c)) f = { n, c: o.c, av: o.av || '' }; return f }
const palBest = st => Math.max(0, ...Object.values(st.pw || {}))
const TITLES = ['lv50', 'lv40', 'legend', 'w50', 's5', 'war100', 'g100', 'gold', 'war5', 'big200', 'comeback', 'pal10', 'dig', 'big', 'w10', 's3', 'war25', 'jk25', 'fire20', 'faz50', 'pile20', 'last10', 'faz10', 'fg10', 'tw5', 'lv10', 'g10', 'w1'];
const titleOf = a => TITLES.find(k => a.st.ach && a.st.ach[k]) || '';
const ACH = [['w1', s => s.wins >= 1, 50], ['w10', s => s.wins >= 10, 150], ['w50', s => s.wins >= 50, 500], ['g10', s => s.games >= 10, 100], ['g100', s => s.games >= 100, 600],
  ['war25', s => s.wars >= 25, 150], ['war100', s => s.wars >= 100, 400], ['big', s => s.best >= 100, 150], ['s3', s => s.bestStreak >= 3, 150], ['s5', s => s.bestStreak >= 5, 400],
  ['fire20', s => (s.fire || 0) >= 20, 150], ['war5', s => (s.bigwar || 0) >= 5, 300], ['jk25', s => (s.jk || 0) >= 25, 200],
  ['pile20', s => (s.pile || 0) >= 20, 150], ['big200', s => s.best >= 200, 300], ['dig', s => (s.dig || 0) >= 1, 200],
  ['fg10', s => (s.fg || 0) >= 10, 200], ['gift20', s => (s.gifts || 0) >= 20, 100], ['pal10', s => palBest(s) >= 10, 300],
  ['faz10', s => (s.faz || 0) >= 10, 200], ['faz50', s => (s.faz || 0) >= 50, 500], ['last10', s => (s.lastw || 0) >= 10, 200], ['comeback', s => (s.comeback || 0) >= 1, 300], ['tw5', s => (s.tw || 0) >= 5, 150], ['ttw1', s => (s.ttw || 0) >= 1, 200], ['ttw5', s => (s.ttw || 0) >= 5, 500], ['fazb10', s => (s.fazb || 0) >= 10, 300],
  ['lv10', s => levelOf(s.xp) >= 10, 200], ['gold', s => s.rp >= 800, 300], ['legend', s => s.rp >= 4300, 2000]].map(([id, ok, r]) => ({ id, ok, r }));
// level rewards: 50 rupees every level, a cheap item at some levels, frames and titles nobody can buy at 30/40/50 (an item you already own pays half its price instead)
const LVREW = { 3: ['ebmint'], 5: ['modern'], 8: ['efx-blue'], 10: ['jhead'], 12: ['ebblack'], 15: ['camp'], 20: ['hit-dice'], 25: ['sfx-glow'], 30: ['sea', 'fr-lv30'], 40: ['fr-lv40', 'title:lv40'], 50: ['fr-lv50', 'title:lv50'] }, LV_RUPEES = 50;
function levelUp(a, xpBefore) { const out = [], now = levelOf(a.st.xp);
  for (let L = levelOf(xpBefore) + 1; L <= now; L++) { let r = LV_RUPEES; const items = [];
    for (const id of (LVREW[L] || [])) {
      if (id.startsWith('title:')) { const t = id.slice(6); a.st.ach = a.st.ach || {}; if (!a.st.ach[t]) { a.st.ach[t] = Date.now(); items.push(id) } continue }
      if (CAT.items[id] == null) continue;
      if (a.w.owned.includes(id)) { const c = CAT.items[id] || 0; if (c < 100000) r += Math.round(c / 2) } else { a.w.owned.push(id); items.push(id) } }
    credit(a, r); out.push({ lv: L, r, items }) }
  return out }
function checkAch(a) { const got = []; for (const x of ACH) if (!a.st.ach[x.id] && x.ok(a.st)) { a.st.ach[x.id] = Date.now(); credit(a, x.r); got.push({ id: x.id, r: x.r }) } return got }
// ---------- daily offers (round 337): three things the player does not own, 20% off, new ones every day ----------
// Picked by the server and remembered on the account for the day, so the price the phone shows is the price the server charges.
const OFFER_OFF = 0.2, OFFER_N = 3;
const offerPrice = id => Math.max(10, Math.round((CAT.items[id] || 0) * (1 - OFFER_OFF) / 10) * 10);
// (23 Dec, team batch 60/62) every table theme that is sold is in catalog.json «themes»; the match list alone left 21 themes without the VIP price and without rent
// (23 Dec, team batch 90) «noSale»: kept in the price list so who bought it still owns and wears it, but not sold now («ليالي رمضان» comes back in Ramadan)
const noSale = id => (CAT.noSale || []).includes(id);
const themeIds = () => Array.isArray(CAT.themes) ? CAT.themes : Object.keys(CAT.match || {});
const VIP_THEME_OFF = 0.2, vipThemePrice = c => Math.max(10, Math.round(c * (1 - VIP_THEME_OFF) / 10) * 10);
// (16 Dec, owner «اي ابنيهم» + marketing) «أجّره»: a table theme for 7 days at 20% of its price (VIP-only themes are not rented).
// A rented theme is not «owned»: it is in a.w.rent until its day, and the phone may wear it till then.
const RENT_DAYS = 7, RENT_PART = 0.2;
const rentPrice = c => Math.max(10, Math.round(c * RENT_PART / 10) * 10);
const rentsOf = a => { const r = a.w.rent && typeof a.w.rent === 'object' ? a.w.rent : {}; const now = Date.now(); for (const k of Object.keys(r)) if (!(r[k] > now)) { delete r[k]; if (a.w.rentPaid) delete a.w.rentPaid[k] } return r };
// (20 Dec, team review 12) buying a theme he is renting: the shop's price today (offer, VIP) less the rent he already paid for it
function rentBuyPrice(a, id) { const c0 = CAT.items[id] || 0, ofr = offersOf(a); let c = ofr.ids.includes(id) ? Math.min(c0, ofr.prices[id]) : c0; if (isVip(a) && themeIds().includes(id) && !(CAT.vipThemes || []).includes(id)) c = Math.min(c, vipThemePrice(c0));
  const paid = (a.w.rentPaid && a.w.rentPaid[id]) || 0; return Math.max(0, c - paid) }
const rentBuyAll = a => { const r = rentsOf(a), o = {}; for (const id of Object.keys(r)) if (CAT.items[id] > 0 && !a.w.owned.includes(id)) o[id] = rentBuyPrice(a, id); return o };
async function rent(a, b) { const id = String(b && b.id || ''), themes = themeIds();
  if (!themes.includes(id) || !(CAT.items[id] > 0) || (CAT.vipThemes || []).includes(id) || (CAT.passOnly || []).includes(id) || noSale(id)) return me(a, { rent: { refused: 'theme' } });
  if (a.w.owned.includes(id)) return me(a, { rent: { refused: 'owned' } });
  const c = rentPrice(isVip(a) ? vipThemePrice(CAT.items[id]) : CAT.items[id]); if (a.w.tokens < c) return me(a, { rent: { refused: 'money' } });
  const r = rentsOf(a); a.w.tokens -= c; r[id] = Math.max(r[id] || 0, Date.now()) + RENT_DAYS * 864e5; a.w.rent = r; a.w.rentPaid = { ...(a.w.rentPaid || {}), [id]: ((a.w.rentPaid || {})[id] || 0) + c }; try { require('./stats').bump('spent', c) } catch (e) {}
  await store.put(a); return me(a, { rent: { id, n: c, until: r[id] } }) }
// (19 Dec, team review) a theme he is renting can still be bought: the same price as the shop (today's offer, VIP 20%), and the rent ends
async function rentBuy(a, b) { const id = String(b && b.id || ''), r = rentsOf(a);
  if (!r[id] || !(CAT.items[id] > 0)) return me(a, { rentBuy: { refused: 'notrent' } }); if (noSale(id)) return me(a, { rentBuy: { refused: 'nosale' } }); if ((CAT.passOnly || []).includes(id)) return me(a, { rentBuy: { refused: 'nosale' } }); /* (23 Dec, team) a season's own item is never bought out of a rent */ if (a.w.owned.includes(id)) { delete r[id]; a.w.rent = r; await store.put(a); return me(a, { rentBuy: { id, n: 0 } }) }
  const c = rentBuyPrice(a, id);
  if (a.w.tokens < c) return me(a, { rentBuy: { refused: 'money', n: c } });
  a.w.tokens -= c; a.w.owned.push(id); delete r[id]; a.w.rent = r; if (a.w.rentPaid) delete a.w.rentPaid[id]; try { require('./stats').bought(id); require('./stats').bump('spent', c) } catch (e) {}
  await store.put(a); return me(a, { rentBuy: { id, n: c } }) }
// (16 Dec, owner + marketing) «مقترح لك»: four things a day the player does not own (not today's offers), at their price
function suggestOf(a) { try { const d = kwDay(); if (a.w.sgDay !== d || !Array.isArray(a.w.sg)) { offersOf(a); const ofr = (a.w.of || []), vip = CAT.vipThemes || [], themes = themeIds();
    const pool = Object.keys(CAT.items).filter(id => CAT.items[id] > 0 && !(CAT.passOnly || []).includes(id) && !noSale(id) && !a.w.owned.includes(id) && !ofr.includes(id) && !vip.includes(id) && (/^(efx|sfx|hit)-/.test(id) || themes.includes(id)));
    const key = id => crypto.createHash('sha1').update('sg|' + a.id + '|' + d + '|' + id).digest('hex'); a.w.sg = pool.map(id => [key(id), id]).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, 4).map(x => x[1]); a.w.sgDay = d }
  return { all: a.w.sg.slice(), ids: a.w.sg.filter(id => !a.w.owned.includes(id)), prices: Object.fromEntries(a.w.sg.map(id => [id, CAT.items[id]])), ends: Date.parse(d + 'T00:00:00+03:00') + 864e5 } } catch (e) { return null } }
function offersOf(a) {
  try {
    const d = kwDay(); // (16 Dec, marketing) new offers at midnight in Kuwait
    if (a.w.ofDay !== d || !Array.isArray(a.w.of)) {
      const vip = CAT.vipThemes || [], themes = themeIds();
      const pool = Object.keys(CAT.items).filter(id => CAT.items[id] > 0 && !(CAT.passOnly || []).includes(id) && !noSale(id) && !a.w.owned.includes(id) && !vip.includes(id) && (/^(efx|sfx|hit)-/.test(id) || themes.includes(id)));
      const key = id => crypto.createHash('sha1').update(a.id + '|' + d + '|' + id).digest('hex');
      a.w.of = pool.map(id => [key(id), id]).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, OFFER_N).map(x => x[1]); a.w.ofDay = d;
    }
    const ends = Date.parse(d + 'T00:00:00+03:00') + 864e5, prices = {}, was = {};
    a.w.of.forEach(id => { prices[id] = offerPrice(id); was[id] = CAT.items[id] });
    return { ids: a.w.of.slice(), prices, was, ends, off: OFFER_OFF };
  } catch (e) { return { ids: [], prices: {}, was: {}, ends: 0, off: OFFER_OFF } }
}
// ---------- money-exchange offers (round 340) ----------
// What well-run games do (sources in the project notes): sales are rare (at most twice a month), on weekends, short, shown with a countdown,
// and they give EXTRA currency rather than a lower price. So: on the first and the third weekend of each month (Friday + Saturday, Kuwait time)
// every pack gives +20% rupees; and the very first top-up of an account is doubled, once.
const CASH_BONUS = 0.2, CASH_PACKS = [500, 1200, 3000, 8000, 20000, 60000];
function cashSale(now) { // -> { bonus, ends } while a weekend sale runs, else null
  const k = new Date((now || Date.now()) + 3 * 36e5), dow = k.getUTCDay(); if (dow !== 5 && dow !== 6) return null;
  const fri = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - (dow === 6 ? 1 : 0))), nth = Math.floor((fri.getUTCDate() - 1) / 7);
  if (nth !== 0 && nth !== 2) return null;
  return { bonus: CASH_BONUS, ends: fri.getTime() + 2 * 864e5 - 3 * 36e5 };
}
// (16 Dec, marketing) the first top-up is doubled only on the packs up to $9.99 (500 … 8,000); bigger packs give their own bonus. The starter pack: 3,000 for $1.99, once, not doubled
const FIRST_MAX = 8000, STARTER = { n: 3000, usd: 1.99 };
function cashierOf(a) { const s = cashSale(); return { packs: CASH_PACKS, first: !a.w.topped, firstMax: FIRST_MAX, starter: a.w.starter ? null : STARTER, bonus: s ? s.bonus : 0, ends: s ? s.ends : 0 } }
const cashGives = (a, n) => { const c = cashierOf(a); return Math.round(n * (c.first && n <= FIRST_MAX ? 2 : 1 + c.bonus)) }; // the first top-up is doubled; the weekend bonus does not stack on it
function daily(a) { const d = kwDay(); if (a.w.day === d) return 0; const y = new Date(Date.parse(d + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  const step = a.w.day === y && (a.w.dstep || 0) < DAILY7.length ? (a.w.dstep || 0) + 1 : 1; a.w.day = d; a.w.dstep = step;
  try { require('./stats').cameBack(a.created) } catch (e) {} const g = DAILY7[step - 1] * (isVip(a) ? 2 : 1); credit(a, g); a.w.dlast = { n: g, step }; return g }
const daily7 = a => ({ days: DAILY7.map(n => n * (isVip(a) ? 2 : 1)), step: a.w.dstep || 0, today: a.w.day === kwDay() })
// what the phone gets
const maskMail = m => { m = String(m || ''); const k = m.indexOf('@'); return k < 1 ? '' : m[0] + '***' + m.slice(k) };
// (23 Dec, team batch 67) the last compensation he has not seen yet: shown in the game, since a player with notifications off got the rupees and never knew
const compNew = a => { const c = (a.comp || []).filter(x => !x.seen).slice(-1)[0]; return c ? { n: c.n, item: !!c.item, at: c.at } : null };
function me(a, note) { let blocked = []; try { blocked = require('./social').blockedOf(a.id).slice(0, 500) } catch (e) {} return { blocked /* (23 Dec, batch 52) */, comp: compNew(a), kiram1: (a.kiram1Until || 0) > Date.now(), google: a.gid ? (maskMail(a.gmail) || (String(a.gid).startsWith('apple:') ? 'apple' : 'google')) : '', apple: String(a.gid || '').startsWith('apple:'), verified: !!a.verified, title: titleOf(a), season: a.st.season || '', seasons: a.st.seasons || [], shield: !!a.st.shield, id: a.id, prof: a.prof, st: { ...a.st, level: levelOf(a.st.xp), daily: a.st.daily && a.st.daily.d === kwDay() ? a.st.daily : { d: kwDay() } }, wal: { tokens: a.w.tokens, owned: a.w.owned, slams: a.w.slams, boost: a.w.boost || 0, cr: a.w.cr || 0, rent: rentsOf(a), rentBuy: rentBuyAll(a) }, sugg: suggestOf(a), rentDays: RENT_DAYS, rentPart: RENT_PART, daily7: daily7(a), tasks: dtasks(a), pass: passView(a), offers: offersOf(a), cashier: cashierOf(a), terms: a.terms || 0, ban: a.ban && a.ban > Date.now() ? a.ban : 0, boostCost: BOOST_COST, boostGames: BOOST_GAMES, note: note || null, test: TEST_MODE, vip: isVip(a) ? a.vip : 0, vipPrice: '$4.99', vipTest: TEST_MODE ? VIP_TEST_PRICE : 0 } }
function pub(a) { return { cup: (a.cupUntil || 0) > Date.now() /* (15 Dec) «بطل الأسبوع» this week */, kiram: (a.kiramUntil || 0) > Date.now() /* (16 Dec) «كريم الأسبوع» */, id: a.id, soc: a.prof.soc || {}, name: a.prof.name, av: a.prof.av, flag: a.prof.flag, frame: (a.cupUntil || 0) > Date.now() ? 'cup' : (a.kiram1Until || 0) > Date.now() ? 'kiram1' : a.prof.frame /* (15 Dec) the champions of the week wear «بطل الأسبوع»; (20 Dec) the week's most generous «أول الكرام» */, kiram1: (a.kiram1Until || 0) > Date.now(), efx: a.prof.efx, sfx: a.prof.sfx || 'plain', bub: a.prof.bub || 'plain', hit: a.prof.hit || 'classic', kit: { theme: (a.prof.prefs || {}).theme || '', back: (a.prof.prefs || {}).back || '', face: (a.prof.prefs || {}).face || '', joker: (a.prof.prefs || {}).joker || '' }, auto: a.prof.auto, level: levelOf(a.st.xp), games: a.st.games, wins: a.st.wins, wars: a.st.wars, rp: a.st.rp, streak: a.st.streak, tauf: a.st.tauf, bestStreak: a.st.bestStreak || 0, last: a.st.last || [], fav: favOf(a.st), bd: (a.w.owned || []).filter(x => /^bd-/.test(x)).map(x => x.slice(3)).slice(0, 80), vip: isVip(a), verified: !!a.verified, title: titleOf(a) } }

// ---------- what a phone may ask ----------
async function load(token) { await ready; if (!token) return null; return store.byToken(hash(token)) }
async function create(local) { await ready; const a = fresh(local), token = crypto.randomBytes(24).toString('base64url'); a.token = hash(token); daily(a); await store.put(a); try { const S = require('./stats'); S.newAccDay(); S.bump('newAcc') } catch (e) {} return { token, a } }
// The phone sends what it thinks it has. Only buying (with rupees the server knows about) and spending are accepted;
// anything that would add rupees is ignored, because the server gives every reward itself.
async function sync(a, body) {
  const wal = body.wal || {}, notes = [];
  const rentNow = rentsOf(a), passOnly = CAT.passOnly || [], want = Array.isArray(wal.owned) ? [...new Set(wal.owned)].filter(id => typeof id === 'string' && CAT.items[id] != null && !a.w.owned.includes(id) && !rentNow[id] && !passOnly.includes(id) && !noSale(id)) : []; // (19 Dec) the season's own frame and table are never bought // (16 Dec) a rented theme is never bought by a sync
  let tokens = a.w.tokens;
  // cards and jokers that match a theme the player owns cost less (same rule as the shop)
  const ofr = offersOf(a);
  const priceOf = id => { const c0 = CAT.items[id]; /* today's offer: 20% off, and never dearer than the theme-match price */ let c = ofr.ids.includes(id) ? Math.min(c0, ofr.prices[id]) : c0; if (!c || !CAT.match) return c;
    /* (15 Dec, owner + marketing) VIP: 20% off every table theme that is not one of the VIP-only ones */ if (isVip(a) && themeIds().includes(id) && !(CAT.vipThemes || []).includes(id)) c = Math.min(c, vipThemePrice(c0));
    for (const [th, m] of Object.entries(CAT.match)) { if (!m.includes(id)) continue; const vipT = (CAT.vipThemes || []).includes(th);
      if (vipT ? isVip(a) : (CAT.items[th] > 0 && a.w.owned.includes(th))) return Math.round(c * (1 - (CAT.off || 0)) / 10) * 10 }
    return c };
  want.sort((x, y) => (CAT.match && CAT.match[x] ? -1 : 0) - (CAT.match && CAT.match[y] ? -1 : 0));
  for (const id of want) { const c = priceOf(id); if (tokens >= c) { tokens -= c; a.w.owned.push(id); try { require('./stats').bought(id) } catch (e) {} } else notes.push('cant:' + id) }
  // fire slams bought in packs, or used
  const sl = clamp(wal.slams, 0, 100000);
  if (sl > a.w.slams) { const add = sl - a.w.slams, pk = (CAT.slamPacks || []).find(([n]) => n === add), cost = pk ? pk[1] : Math.ceil(add * 8); if (tokens >= cost) { tokens -= cost; a.w.slams = sl } }
  else if (sl < a.w.slams) a.w.slams = sl;
  // other spending (gifts sent to the computer, etc.): accept only a decrease
  // the phone's balance can only lower the server's. A phone that sends cr (what it last saw of the server's credits) gets the credits it has not seen yet added back first, so a gift that arrived meanwhile is never wiped
  const claimed = clamp(wal.tokens, 0, 1e9), unseen = wal.cr != null ? Math.max(0, (a.w.cr || 0) - clamp(wal.cr, 0, a.w.cr || 0)) : 0;
  // (23 Dec, team batch 61) the phone takes the price off before it asks; when a buy in this sync was refused, its balance is short by a price nothing was given for, so the server's balance stands and goes back to the phone
  const refusedBuy = notes.some(n => n.startsWith('cant:'));
  if (wal.tokens != null && !refusedBuy && claimed + unseen < tokens) tokens = claimed + unseen;
  try { const sp = a.w.tokens - tokens; if (sp > 0) require('./stats').bump('spent', sp) } catch (e) {}
  a.w.tokens = tokens;
  if (body.prof) { const own = id => a.w.owned.includes(id) || CAT.items[id] === 0; const n = cleanProf({ ...a.prof, ...body.prof, prefs: { ...a.prof.prefs, ...(body.prof.prefs || {}) } }, own, wearOf(a)); a.prof = n }
  await store.put(a); return me(a, notes.length ? { refused: notes } : null);
}
// a game against the computer (results come from the phone, so the reward is small and capped each day)
// the monsters' challenge (round 152): five stages against the computer. Each stage pays once when first beaten, and a quarter more for every extra star earned later.
const CH_PAY = [300, 500, 800, 1200, 2000];
async function challenge(a, r) {
  const k = Math.floor(+r.stage), stars = Math.max(1, Math.min(3, Math.floor(+r.stars) || 1)); if (!(k >= 0 && k < CH_PAY.length)) return me(a, { challenge: { refused: 'stage' } });
  const ch = a.st.ch && typeof a.st.ch === 'object' ? a.st.ch : (a.st.ch = {}); if (k > 0 && !(ch[k - 1] >= 1)) return me(a, { challenge: { refused: 'locked' } });
  const now = Date.now(); if (now - (a.w.chT || 0) < 120000) return me(a, { challenge: { refused: 'soon' } }); a.w.chT = now; // a stage cannot be won faster than this
  const prev = ch[k] || 0; let pay = 0; if (stars > prev) { if (!prev) pay += CH_PAY[k]; pay += (stars - Math.max(prev, 1)) * Math.round(CH_PAY[k] * .25); ch[k] = stars; credit(a, pay) }
  await store.put(a); return me(a, { challenge: { stage: k, stars: ch[k], pay } });
}
async function offline(a, r) {
  const won = !!r.won, wars = clamp(r.wars, 0, 60), best = clamp(r.best, 0, 2000), tauf = clamp(r.tauf, 0, 60);
  if (!r.guide) a.st.cpu = Math.min(1e6, (a.st.cpu == null ? ((a.st.games || 0) >= 3 ? 3 : 0) : a.st.cpu) + 1); /* (23 Dec, batch 104) games finished against the computer: the beginner's 20-second turn lasts three of them */
  a.st.games++; if (won) a.st.wins++; a.st.wars += wars; a.st.best = Math.max(a.st.best, best); a.st.tauf += tauf; addStats(a.st, r, OFF_CAP); addHist(a.st, r, won); const pf = perf({ wars, best, bigwar: clamp(r.bigwar, 0, 20), tw: clamp(r.tw, 0, 10), faz: clamp(r.faz, 0, 15), ttw: clamp(r.ttw, 0, 5), fazb: clamp(r.fazb, 0, 8), jtw: clamp(r.jtw, 0, 5), jkn: clamp(r.jkn, 0, 24) }), bx = useBoost(a), xp = (10 + (won ? 25 : 0) + wars * 3 + Math.min(8, pf.total) * 2) * bx; const xp0 = a.st.xp; a.st.xp += xp; const lvup = levelUp(a, xp0);
  addDaily(a.st, r, pf, won); passAdd(a, 10 + (won ? 20 : 0), true);
  const d = today(); if (a.w.offDay !== d) { a.w.offDay = d; a.w.offGot = 0 } const give = Math.max(0, Math.min(won ? 15 : 5, OFFLINE_CAP - a.w.offGot)); a.w.offGot += give; credit(a, give);
  // rank points against the computer too (round 135): smaller than online and capped each day, but a win, a streak and this game's badges all multiply it
  season(a); const st = a.st, before = st.rp || 0; let mult = 1;
  if (won) { st.streak = (st.streak || 0) + 1; st.bestStreak = Math.max(st.bestStreak || 0, st.streak); mult = 1 + Math.min(st.streak - 1, 6) * .25 } else st.streak = 0;
  if (a.w.offRpDay !== d) { a.w.offRpDay = d; a.w.offRp = 0 }
  const base = won ? Math.round(10 * mult) : -4 + Math.min(4, Math.floor(pf.total / 3));
  let dRp = won ? Math.round((base + pf.total) * bx) : base;
  if (dRp > 0) { dRp = Math.max(0, Math.min(dRp, OFF_RP_CAP - (a.w.offRp || 0))); a.w.offRp = (a.w.offRp || 0) + dRp }
  let after = Math.max(0, before + dRp), shielded = false;
  if (dRp < 0 && st.shield && rankIx(after) < rankIx(before)) { after = RANK_MIN[rankIx(before)]; shielded = true }
  if (dRp < 0) st.shield = 0; if (rankIx(after) > rankIx(before)) st.shield = 1;
  st.rp = after; st.peak = Math.max(st.peak || 0, after);
  const got = checkAch(a); await store.put(a);
  return me(a, { offline: give, ach: got, xp, parts: pf.parts, boosted: bx > 1, won, lvup, game: { won, rp: after - before, mult, prize: give, ranked: true, vsBots: true, shielded, xp, parts: pf.parts, bonus: pf.total, base, boosted: bx > 1, streak: st.streak, capped: (a.w.offRp || 0) >= OFF_RP_CAP } });
}
const OFF_RP_CAP = 160; // most rank points a day from games against the computer
// online games: the server saw everything, so these are the real rewards and the real rank
async function warWon(a, gain) { const n = Math.max(1, Math.round(gain / 20)); credit(a, n); await store.put(a); return me(a, { war: n }) }
// (15 Dec, owner) the weekly cup's prizes: the champions 2,000 rupees, +300 rank points and the «بطل الأسبوع» frame for a week; second 750
async function cupPrize(a, place, until) {
  if (place === 1) { credit(a, 2000); const st = a.st, before = st.rp; st.rp = (st.rp || 0) + 300; st.peak = Math.max(st.peak || 0, st.rp); if (rankIx(st.rp) > rankIx(before)) st.shield = 1; a.cupUntil = until; st.cups = (st.cups || 0) + 1 }
  else if (place === 2) credit(a, 750);
  await store.put(a); return me(a, { cup: { place, n: place === 1 ? 2000 : 750, rp: place === 1 ? 300 : 0 } }) }
async function gameOver(a, r) {
  const sz = season(a); const won = !!r.won, st = a.st, before = st.rp; let mult = 1, d = 0; const bx = useBoost(a), pf = perf(r);
  st.games++; st.wars += r.wars || 0; st.best = Math.max(st.best, r.best || 0); st.tauf += r.tauf || 0; addStats(st, r, ON_CAP); if (!r.ranked) st.fg = (st.fg || 0) + 1; addPartners(st, { ...r, won }); addHist(st, r, won); addRecent(st, r, won, a.id); addDaily(st, r, pf, won); passAdd(a, 10 + (won ? 20 : 0), false); addPal(st, r.mates);
  if (won) { st.wins++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); mult = 1 + Math.min(st.streak - 1, 6) * .25 /* up to x2.5 on a 7-win streak */ } else st.streak = 0;
  let shielded = false;
  if (r.ranked) { // rank points move only in ranked games (the quick game), not in rooms with friends
    d = won ? (Math.round(20 * mult) + pf.total) * bx : (r.solo ? -6 : -12) + Math.min(r.solo ? 3 : 6, Math.floor(pf.total / 2)); /* round 146: in a quick game where everyone plays alone three of four lose, so a loss there costs half */ // a win: 20 x streak + how you played; a loss costs less if you fought well
    if (r.cup && d > 0) d *= 2; // (15 Dec, owner) the weekly cup: rank points double in every match
    let after = Math.max(0, before + d);
    if (!won && st.shield && rankIx(after) < rankIx(before)) { after = RANK_MIN[rankIx(before)]; shielded = true } // the first loss after a promotion never drops you
    if (!won) st.shield = 0; if (rankIx(after) > rankIx(before)) st.shield = 1;
    st.rp = after; st.peak = Math.max(st.peak || 0, after);
  }
  const xp = (Math.round((10 + (won ? 25 : 0) + (r.wars || 0) * 3) * mult) + pf.total * 3) * bx; const xp0 = st.xp; st.xp += xp; const lvup = levelUp(a, xp0);
  const prize = won ? 20 : 5; credit(a, prize);
  const got = checkAch(a); await store.put(a); return me(a, { game: { won, rp: st.rp - before, mult, prize, ranked: !!r.ranked, cup: !!r.cup, shielded, xp, parts: pf.parts, bonus: pf.total, base: won ? Math.round(20 * mult) : -12, boosted: bx > 1, streak: st.streak }, ach: got, season: sz, lvup });
}
// how you played, not only whether you won: every part is small and capped so nobody can farm one thing
function perf(r) { const parts = [], add = (k, n) => { if (n > 0) parts.push([k, n]) };
  add('wars', Math.min(5, Math.floor((r.wars || 0) / 2)));                                         // 1 for every two wars you won
  const b = r.best || 0; add('loot', b >= 200 ? 5 : b >= 150 ? 4 : b >= 100 ? 3 : b >= 50 ? 2 : 0); // your biggest loot in one war
  add('long', (r.bigwar || 0) >= 5 ? 2 : 0);                                                       // won a war with five cuts or more
  add('tw', Math.min(6, (r.tw || 0) * 2));                                                         // skipped players who were waiting to draw five (a tactic: counts double)
  add('ttw', Math.min(4, (r.ttw || 0) * 2));                                                       // ...together with your teammate, who answered in the same war: both get it
  add('faz', Math.min(3, r.faz || 0));                                                             // came to a teammate's rescue
  add('fazb', Math.min(4, (r.fazb || 0) * 2));                                                     // ...and the pile you saved was a big one
  add('jtw', Math.min(6, (r.jtw || 0) * 3));                                                       // opened with a joker so a teammate could answer and the next player was skipped
  { const n = Math.min(24, Math.floor(+r.jkn || 0)); add('jkg', n >= 7 ? 10 : n === 6 ? 8 : n === 5 ? 6 : n === 4 ? 4 : 0) } // the golden joker hat: 4 jokers in your pile at once = 4, 5 = 6, 6 = 8, 7 or more = 10
  const badges = [(r.tw || 0) > 0 || (r.ttw || 0) > 0, (r.faz || 0) > 0, (r.bigwar || 0) >= 5, (r.best || 0) >= 100].filter(Boolean).length;
  add('badges', Math.min(3, badges));                                                              // each of this game's badges adds a point
  let total = parts.reduce((n, x) => n + x[1], 0); if (total > 30) total = 30; return { parts, total } }
// points booster: bought with rupees, doubles the XP and the rank points you win for the next few games
const BOOST_COST = 400, BOOST_GAMES = 5;
function useBoost(a) { if ((a.w.boost || 0) > 0) { a.w.boost--; return 2 } return 1 }
async function buyBoost(a) { if (a.w.tokens < BOOST_COST) return me(a, { refused: ['boost'] }); a.w.tokens -= BOOST_COST; a.w.boost = Math.min(50, (a.w.boost || 0) + BOOST_GAMES); await store.put(a); return me(a, { boost: a.w.boost }) }
async function save(a) { await store.put(a) }
const SLAM_COST = 50; // the fire button costs rupees each time
async function spend(a, n) { if (a.w.tokens < n) return null; a.w.tokens -= n; await store.put(a); return me(a) }

// ---------- sign in with Google: the account is tied to the person, not to one phone ----------
// The phone gets a signed note from Google (an "ID token"); we check Google's signature on it ourselves, that it was made for THIS game (GOOGLE_CLIENT_ID on Render) and that it has not expired. No password ever reaches us.
const GOOGLE_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const GOOGLE_AUDS = [GOOGLE_ID, ...String(process.env.GOOGLE_IOS_ID || '').split(',')].map(x => x.trim()).filter(Boolean); // (11 Dec) the iPhone app has its own Google client: GOOGLE_IOS_ID on Render
let GCERT = { at: 0, keys: [] };
// the game's own address (a bought domain), e.g. eatandbury.com. When set on Render, a player who opens the old onrender address is moved to it with his account. Empty = nothing moves.
const MAIN_HOST = String(process.env.MAIN_HOST || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
function gCerts() { if (Date.now() - GCERT.at < 3600e3 && GCERT.keys.length) return Promise.resolve(GCERT.keys);
  return new Promise((res, rej) => { require('https').get('https://www.googleapis.com/oauth2/v3/certs', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { const k = JSON.parse(b).keys || []; if (k.length) GCERT = { at: Date.now(), keys: k }; res(GCERT.keys) } catch (e) { GCERT.keys.length ? res(GCERT.keys) : rej(e) } }) }).on('error', e => GCERT.keys.length ? res(GCERT.keys) : rej(e)) }) }
if (process.env.GOOGLE_FAKE === '1' && process.env.GOOGLE_TEST_JWK) { try { GCERT = { at: Date.now() + 1e12, keys: [JSON.parse(process.env.GOOGLE_TEST_JWK)] } } catch (e) {} } // tests only: never set on the real server
const b64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
async function gVerify(jwt, aud = GOOGLE_ID) { const p = String(jwt || '').split('.'); if (p.length !== 3 || !aud) return null;
  let h, c; try { h = JSON.parse(b64u(p[0])); c = JSON.parse(b64u(p[1])) } catch (e) { return null }
  if (h.alg !== 'RS256') return null; const jwk = (await gCerts()).find(k => k.kid === h.kid); if (!jwk) return null;
  let ok = false; try { ok = crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), b64u(p[2])) } catch (e) { ok = false }
  if (!ok || !(aud === GOOGLE_ID ? GOOGLE_AUDS.includes(c.aud) : c.aud === aud) || !['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || !(c.exp * 1000 > Date.now()) || !c.sub) return null;
  if (c.email && c.email_verified === false) return null; return { sub: String(c.sub), email: String(c.email || '').slice(0, 120), name: String(c.name || '').slice(0, 40) } }
// ---------- Sign in with Apple (round 349) ----------
// APPLE_CLIENT_ID on Render: the app's bundle id and/or the web Services ID, separated by commas. Empty = the Apple button does not show.
// An Apple identity is kept in the same field as a Google one, as "apple:<sub>", so everything else (bring my account back, move to this phone) works the same.
const APPLE_IDS = String(process.env.APPLE_CLIENT_ID || '').split(',').map(x => x.trim()).filter(Boolean);
let ACERT = { at: 0, keys: [] };
function aCerts() { if (Date.now() - ACERT.at < 3600e3 && ACERT.keys.length) return Promise.resolve(ACERT.keys);
  return new Promise((res, rej) => { require('https').get('https://appleid.apple.com/auth/keys', r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { const k = JSON.parse(b).keys || []; if (k.length) ACERT = { at: Date.now(), keys: k }; res(ACERT.keys) } catch (e) { ACERT.keys.length ? res(ACERT.keys) : rej(e) } }) }).on('error', e => ACERT.keys.length ? res(ACERT.keys) : rej(e)) }) }
if (process.env.APPLE_FAKE === '1' && process.env.APPLE_TEST_JWK) { try { ACERT = { at: Date.now() + 1e12, keys: [JSON.parse(process.env.APPLE_TEST_JWK)] } } catch (e) {} } // tests only: never set on the real server
async function aVerify(jwt) { const p = String(jwt || '').split('.'); if (p.length !== 3 || !APPLE_IDS.length) return null;
  let h, c; try { h = JSON.parse(b64u(p[0])); c = JSON.parse(b64u(p[1])) } catch (e) { return null }
  if (h.alg !== 'RS256') return null; const jwk = (await aCerts()).find(k => k.kid === h.kid); if (!jwk) return null;
  let ok = false; try { ok = crypto.verify('RSA-SHA256', Buffer.from(p[0] + '.' + p[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), b64u(p[2])) } catch (e) { ok = false }
  if (!ok || c.iss !== 'https://appleid.apple.com' || !APPLE_IDS.includes(String(c.aud)) || !(c.exp * 1000 > Date.now()) || !c.sub) return null;
  return { sub: 'apple:' + String(c.sub), email: String(c.email || '').slice(0, 120), name: '' } }
// what to do with a proven Google identity, given the account this phone is using now (cur may be null)
async function gSignIn(g, cur, force) { await ready; const has = await store.byGid(g.sub);
  if (has) { if (cur && cur.id === has.id) return { ok: true, linked: true, same: true, me: me(has) };
    const used = cur && ((cur.st && cur.st.games > 0) || (cur.w && (cur.w.owned || []).length > 8)) && !cur.gid;
    if (used && !force) return { exists: true, name: has.prof.name || '', level: levelOf(has.st.xp), games: has.st.games || 0 }; // this phone has its own progress: ask before leaving it
    const token = crypto.randomBytes(24).toString('base64url'); has.tk2 = [...(has.tk2 || []), hash(token)].slice(-8); await store.put(has); return { ok: true, token, switched: true, name: has.prof.name || '', me: me(has) } }
  if (cur && !cur.gid) { cur.gid = g.sub; cur.gmail = g.email; await store.put(cur); return { ok: true, linked: true, me: me(cur) } } // first time: this phone's account is now saved with Google
  const { token, a } = await create(null); a.gid = g.sub; a.gmail = g.email; if (g.name && !a.prof.name) a.prof.name = short(g.name, 16).trim(); await store.put(a); return { ok: true, token, switched: true, fresh: true, me: me(a) } }
const XFER = new Map(), XTRY = new Map();
// ---------- gold notes (rupee gifts) ----------
const kwStart = () => Date.parse(kwDay() + 'T00:00:00Z') - 3 * 36e5; // midnight in Kuwait
// (16 Dec, owner design 8 «الكرام») what each player gave this week (Kuwait, from Sunday): gold notes and the table's gifts at their price
let GIFT_PRICE = {}; try { GIFT_PRICE = require('./gift_prices.json') } catch (e) {}
const kwWeek = () => { const t = new Date(Date.now() + 3 * 36e5); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - t.getUTCDay())).toISOString().slice(0, 10) };
// (20 Dec, owner) the week's place = what he gave less what he took in the same week, never under 0 (g given, r received, n the place)
function kiramKw(a) { const w = kwWeek(); if (!a.st.kw || a.st.kw.w !== w) a.st.kw = { w, n: 0, g: 0, r: 0 }; const k = a.st.kw; if (k.g == null) { k.g = k.n || 0; k.r = 0 } return k }
function kiramAdd(a, n) { if (!(n > 0)) return; const k = kiramKw(a); k.g += n; k.n = Math.max(0, k.g - k.r) }
function kiramGot(a, n) { if (!(n > 0)) return; const k = kiramKw(a); k.r += n; k.n = Math.max(0, k.g - k.r) }
// at a new week the first three of the week before are «كريم الأسبوع» for a week (the week's last is kept in data/kiram.json)
async function kiramClose() { await ready; // (19 Dec, team review) the week is kept with the accounts (a file on Render's disk was lost at every deploy)
  let st = (await store.metaGet('kiram')) || null; if (!st) { try { st = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'kiram.json'), 'utf8')) } catch (e) { st = {} } }
  const w = kwWeek(); if (st.last === w) return null; const prev = st.last; st.last = w; await store.metaSet('kiram', st);
  if (!prev) return null; const top = await store.kiramTop(3, prev), out = [];
  for (const x of top) await lockId(x.id, async () => { const a = await store.byId(x.id); if (!a) return; a.kiramUntil = Date.now() + 7 * 864e5; if (x === top[0]) a.kiram1Until = a.kiramUntil; /* (20 Dec, owner) the first one wears «أول الكرام» for the week */ await store.put(a); out.push(a.id); try { require('./push').to(a.id, { kind: 'kiram', title: '🎁 كريم الأسبوع', body: 'كنت من أكرم ثلاثة هالأسبوع! شارتك تطلع للكل أسبوع كامل.' }) } catch (e) {} });
  return { week: prev, ids: out } }
async function kiramGift() {} // (19 Dec, owner: «الكرام بس ورق ذهبي») the table's gifts no longer count; only gold notes (giftSend) do
function giftable(a) { const now = Date.now(), held = (a.w.paid || []).filter(p => now - p.at < GIFT.holdMs).reduce((n, p) => n + p.n, 0); return Math.max(0, a.w.tokens - held - GIFT.keep) } // bought rupees wait 48 hours before they can be gifted; the first 1000 never go
const giftSent = a => a.w.gday === kwDay() ? (a.w.gsent || 0) : 0;
const giftCount = a => a.w.gday === kwDay() ? (a.w.gcnt || 0) : 0;
const strSent = a => a.w.gday === kwDay() ? (a.w.gssent || 0) : 0, strCount = a => a.w.gday === kwDay() ? (a.w.gscnt || 0) : 0;
const isClose = w => !!w && (w.why.includes('friend') || w.why.includes('diwan'));
const dwOnly = w => !!w && w.why.includes('diwan') && !w.why.includes('friend'); // a diwaniya member who is not a friend: his own cap a day
const dwSent = (a, id) => a.w.gday === kwDay() && a.w.gdw ? (a.w.gdw[id] || 0) : 0;
const okTo = (a, id) => { if (!/^[0-9a-f]{12}$/.test(String(id)) || id === a.id) return false; try { const S = require('./social'); if (S.blockedEither && S.blockedEither(a.id, id)) return false } catch (e) {} return true };
function giftCan(a) { const now = Date.now(); if (a.ban && a.ban > now) return 'ban'; if (now - (a.created || now) < GIFT.ageMs) return 'age'; if ((a.st.games || 0) < GIFT.games) return 'games'; return '' }
function giftWho(a) { let S = null, D = null; try { S = require('./social') } catch (e) {} try { D = require('./diwan') } catch (e) {} const out = new Map();
  const add = (id, why, extra) => { if (!/^[0-9a-f]{12}$/.test(String(id)) || id === a.id || (S && S.blockedEither && S.blockedEither(a.id, id))) return; const o = out.get(id) || { id, why: [] }; if (!o.why.includes(why)) o.why.push(why); Object.assign(o, extra || {}); out.set(id, o) };
  if (S && S.friendsOf) for (const id of S.friendsOf(a.id)) add(id, 'friend');
  for (const g of (a.st.recent || [])) for (const p of (g.ppl || [])) add(p.id, 'played', { n: p.n, av: p.av });
  if (D && D.matesSince) for (const id of D.matesSince(a.id, GIFT.dwMs)) add(id, 'diwan'); /* (20 Dec, owner) everyone in a diwaniya of mine, the owner like any member; (23 Dec) after 7 days together */
  return out }
async function giftHttp(a, url, body, send) {
  if (url === '/api/gift/who') { const who = giftWho(a), list = []; const to0 = body && String(body.to || ''); let noPlay = false; if (to0 && !who.has(to0) && okTo(a, to0)) noPlay = true; // (20 Dec, owner) a stranger he has not played with: not yet
    if (to0 && who.has(to0)) { const o = who.get(to0); who.delete(to0); const m = new Map([[to0, o]]); for (const [k, v] of who) m.set(k, v); who.clear(); for (const [k, v] of m) who.set(k, v) } // the one asked for comes first
    for (const o of [...who.values()].slice(0, 80)) { const t = await store.byId(o.id); if (!t) continue; list.push({ id: t.id, name: t.prof.name || o.n || 'لاعب', av: /^p:/.test(t.prof.av || '') ? t.prof.av : (t.prof.av && t.prof.av.length < 40000 ? t.prof.av : 'p:0'), frame: t.prof.frame || '', why: o.why, close: isClose(o), cap: dwOnly(o) ? Math.max(0, GIFT.dwDay - dwSent(a, t.id)) : undefined }) }
    return send(200, { noPlay, str: { leftN: Math.max(0, GIFT.strCount - strCount(a)), left: Math.max(0, GIFT.strDay - strSent(a)), n: GIFT.strCount, day: GIFT.strDay }, can: giftCan(a), left: Math.max(0, GIFT.sendDay - giftSent(a)), leftN: Math.max(0, GIFT.countDay - giftCount(a)), keep: GIFT.keep, giftable: giftable(a), min: GIFT.min, max: GIFT.max, list, recent: a.st.recent || [] }) }
  if (url === '/api/gift/send' && body) { const to = String(body.to || ''), n = Math.floor(+body.n || 0);
    const why = giftCan(a); if (why) return send(200, { err: why });
    if (!/^[0-9a-f]{12}$/.test(to) || to === a.id) return send(200, { err: 'who' });
    if (!(n >= GIFT.min && n <= GIFT.max)) return send(200, { err: 'n' });
    const w = giftWho(a).get(to); if (!w) return send(200, { err: okTo(a, to) ? 'played' : 'who' });
    const str = !isClose(w); // played together, not a friend nor in my diwaniya
    if (str && strCount(a) >= GIFT.strCount) return send(200, { err: 'scount' });
    if (str && strSent(a) + n > GIFT.strDay) return send(200, { err: 'sday', left: Math.max(0, GIFT.strDay - strSent(a)) });
    if (dwOnly(w) && dwSent(a, to) + n > GIFT.dwDay) return send(200, { err: 'dday', left: Math.max(0, GIFT.dwDay - dwSent(a, to)) });
    if (giftCount(a) >= GIFT.countDay) return send(200, { err: 'count' });
    if (giftSent(a) + n > GIFT.sendDay) return send(200, { err: 'day', left: Math.max(0, GIFT.sendDay - giftSent(a)) });
    if (giftable(a) < n) return send(200, { err: a.w.tokens - GIFT.keep >= n ? 'hold' : a.w.tokens >= n ? 'keep' : 'money', keep: GIFT.keep }); // just bought, or the first 1000, or not enough
    const t = await store.byId(to); if (!t) return send(200, { err: 'who' });
    return lockId('rcv:' + to, async () => { // the receiver's daily cap is checked and written in one step
      const got = await store.giftSumTo(to, kwStart()); if (got + n > GIFT.getDay) return send(200, { err: 'full' });
      const c0 = giftCount(a), s0 = giftSent(a), sc0 = strCount(a), ss0 = strSent(a), dw0 = dwSent(a, to), dwKeep = a.w.gday === kwDay() ? (a.w.gdw || {}) : {}; a.w.tokens -= n; a.w.gday = kwDay(); a.w.gsent = s0 + n; a.w.gcnt = c0 + 1; a.w.gscnt = sc0 + (str ? 1 : 0); a.w.gssent = ss0 + (str ? n : 0); a.w.gdw = dwOnly(w) ? { ...dwKeep, [to]: dw0 + n } : dwKeep; kiramAdd(a, n);
      const g = await store.giftSend(a, { src: a.id, dst: to, n, kind: 'gold', why: w.why.join(','), sname: a.prof.name || 'لاعب' });
      try { require('./stats').bump('giftN'); require('./stats').bump('giftR', n) } catch (e) {}
      try { const nm = a.prof.name || 'لاعب'; setTimeout(() => require('./push').to(to, { kind: 'gift', title: '🎁 أوراق ذهبية', body: `${nm} أهداك ${n.toLocaleString('en')} روبية. افتح اللعبة واستلمها` }), 10) } catch (e) {} // (16 Dec) an Apple notification
      return send(200, me(a, { giftSent: { id: g.id, n, to, name: t.prof.name || 'لاعب' } })) }) }
  if (url === '/api/gift/inbox') { const L = await store.giftsTo(a.id, true), out = [];
    for (const g of L) { const f = await store.byId(g.src); const av = f && f.prof.av || 'p:0'; out.push({ id: g.id, n: g.n, from: g.src, name: f && f.prof.name || g.sname, av: /^p:/.test(av) ? av : (av.length < 40000 ? av : 'p:0'), at: g.at }) }
    return send(200, { list: out }) }
  if (url === '/api/gift/claim' && body) { const g = await store.giftClaim(a, Math.floor(+body.id || 0)); if (!g) return send(200, { err: 'nf' }); if (g.kind !== 'refund') { kiramGot(a, g.n); await store.put(a) } return send(200, me(a, { gift: { id: g.id, n: g.n, from: g.src, name: g.sname } })) }
  if (url === '/api/gift/log') { const L = await store.giftsOf(a.id); return send(200, { list: L.map(g => ({ id: g.id, n: g.n, out: g.src === a.id, who: g.src === a.id ? g.dst : g.src, name: g.src === a.id ? '' : g.sname, at: g.at, got: g.got })) }) }
  return null }
// ---------- HTTP: /api/... ----------
// ---------- (17 Dec) Apple purchases: what each one gives (iap.js checks they are real) ----------
const IAP = require('./iap');
async function byIdRaw(id) { return store.byId(id) }
/** gives what the transaction bought; -> the rupees given, 0 for a membership, null when nothing holds any more */
function iapGive(a, tx) { const k = tx.prod.kind, now = Date.now();
  if (k === 'cash') { const got = cashGives(a, tx.prod.n); a.w.topped = (a.w.topped || 0) + 1; credit(a, Math.max(0, Math.min(1000000, a.w.tokens + got) - a.w.tokens)); a.w.paid = [...(a.w.paid || []).filter(p => now - p.at < GIFT.holdMs), { n: got, at: now }]; a.w.spent = +((a.w.spent || 0) + tx.prod.usd).toFixed(2); return got }
  // (20 Dec, team review 1) the starter pack is once: a second one paid for (two phones at once) gives what the $1.99 pack gives, not the 3,000 again
  if (k === 'starter' && a.w.starter) { const got = cashGives(a, 1200); a.w.topped = (a.w.topped || 0) + 1; credit(a, Math.max(0, Math.min(1000000, a.w.tokens + got) - a.w.tokens)); a.w.paid = [...(a.w.paid || []).filter(p => now - p.at < GIFT.holdMs), { n: got, at: now }]; a.w.spent = +((a.w.spent || 0) + tx.prod.usd).toFixed(2); console.log('IAP STARTER AGAIN', a.id, tx.id); return got }
  if (k === 'starter') { a.w.starter = a.w.starter || now; credit(a, STARTER.n); a.w.paid = [...(a.w.paid || []).filter(p => now - p.at < GIFT.holdMs), { n: STARTER.n, at: now }]; a.w.spent = +((a.w.spent || 0) + tx.prod.usd).toFixed(2); return STARTER.n }
  if (k === 'vip') { const until = tx.expires || (tx.bought + VIP_DAYS * 864e5); if (until <= now) return null; if (!isVip(a)) a.vipStart = now; a.vip = Math.max(a.vip || 0, until); a.vipSub = tx.orig; return 0 }
  if (k === 'pass') { if (tx.bought < PASS.start || tx.bought >= PASS.end) return null; passOf(a).gold = true; return 0 }
  return null }
/** a refund: the rupees still there go back, a membership ends (support sees the row in the iap table) */
async function iapTakeBack(a, tx) { const row = await store.iapGet(tx.id); if (row && row.revoked) return; await store.iapMark(tx.id, 'revoked', 1);
  const k = tx.prod.kind; let short = 0;
  if (k === 'cash' || k === 'starter') { const due = (row && row.gave) || tx.prod.n, n = Math.min(a.w.tokens, due); a.w.tokens -= n; short = due - n }
  else if (k === 'vip') a.vip = Math.min(a.vip || 0, Date.now()); else if (k === 'pass') passOf(a).gold = false;
  await store.put(a);
  // (19 Dec, team review: buy, wait out the 48 hours, gift it, then ask Apple for the money back) what is missing is followed into the gifts sent since the purchase
  // (20 Dec, team review 4) the gifts are only found here; the chase runs after the buyer's lock is let go (refundChase)
  return short > 0 && tx.bought ? { id: a.id, tx: tx.id, since: tx.bought, short } : null }
async function refundChase(c) { let short = c.short;
  try { short -= await store.giftVoidOpen(c.id, c.since, short);
    for (const g of short > 0 ? await store.giftsGotSince(c.id, c.since) : []) { if (short <= 0) break;
      await lockId(g.dst, async () => { const t = await store.byId(g.dst); if (!t) return; const n = Math.min(t.w.tokens, g.n, short); if (n <= 0) return; t.w.tokens -= n; short -= n; await store.put(t); console.log('IAP REFUND CHASE', c.tx, c.id, '->', t.id, n) }) }
  } catch (e) { console.error('refund chase', e) } if (short > 0) console.log('IAP REFUND SHORT', c.tx, c.id, short) }
async function http(req, res, url) {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)) };
  const body = await new Promise(r => { let b = ''; req.on('data', d => { b += d; if (b.length > (url.startsWith('/api/iap/') ? 2000000 : 120000)) req.destroy() }); req.on('end', () => { try { r(b ? JSON.parse(b) : {}) } catch (e) { r({}) } }) });
  const tok = String(req.headers.authorization || '').replace(/^Bearer /, '');
  try {
    // ---------- (17 Dec) Apple's own news about a purchase: a renewal, an expiry, a refund (App Store Server Notifications v2) ----------
    if (url === '/api/iap/notify' && req.method === 'POST') { let n; try { n = IAP.notification(body) } catch (e) { console.warn('iap notify refused', e.message); return send(400, { err: 'iap' }) }
      const tx = n.tx; if (!tx) return send(200, { ok: true });
      // (20 Dec, team review 2) a purchase Apple sends back without our account mark (appAccountToken) is found by its own row
      if (!tx.acct) { const row = (await store.iapGet(tx.id)) || (tx.orig && tx.orig !== tx.id ? await store.iapGet(tx.orig) : null); if (!row || !row.acct) { console.warn('iap notify: no account for', tx.id); return send(200, { ok: true }) } tx.acct = row.acct }
      // (19 Dec, team review) the account is changed under its own lock, as every other write is
      let chase = null; await lockId(tx.acct, async () => { const a = await byIdRaw(tx.acct); if (!a) return;
        if (n.type === 'REFUND' || n.type === 'REVOKE' || tx.revoked) chase = await iapTakeBack(a, tx); else if (tx.prod.kind === 'vip') { iapGive(a, tx); await store.put(a) } });
      if (chase) await refundChase(chase);   // (20 Dec, team review 4) outside the buyer's lock: never one account's lock inside another's
      return send(200, { ok: true }) }
    if (url === '/api/guest' && req.method === 'POST') { const { token, a } = await create(body.local); return send(200, { token, me: me(a, { welcome: true }) }) }
    // ---------- round 348, for the App Store ----------
    // the player deletes his own account: everything the server keeps about him goes (the account, his friends list, his private messages, his place in other players' lists)
    if (url === '/api/delete' && req.method === 'POST') { const a = await load(tok); if (!a) return send(401, { err: 'auth' }); if (body.sure !== 'DELETE') return send(400, { err: 'sure' });
      try { require('./social').forget(a.id) } catch (e) { console.error('forget', e.message) } try { await store.giftAnon(a.id) } catch (e) { console.error('giftAnon on delete', a.id, e.message) } /* (check L2) */ await store.del(a.id); console.log('ACCOUNT DELETED', a.id); return send(200, { ok: true }) }
    // the player agreed to the terms of use (no abuse in chat, voice and names)
    if (url === '/api/terms' && req.method === 'POST') { const a0 = await load(tok); if (!a0) return send(401, { err: 'auth' }); return await lockId(a0.id, async () => { const a = await store.byId(a0.id); a.terms = Date.now(); await store.put(a); return send(200, me(a)) }) }
    // the owner removes an abusive player: no rooms, chat or voice until the date (days: 0 lifts it, 3650 is for good). ADMIN_KEY only.
    if (url === '/api/admin/ban' && req.method === 'POST') { if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return send(403, { err: 'no' });
      const t = await store.byId(String(body.id || '')); if (!t) return send(404, { err: 'nf' }); const days = Math.max(0, Math.min(3650, +body.days || 0)); t.ban = days ? Date.now() + days * 864e5 : 0; await store.put(t); console.log('BAN', t.id, days, 'days'); return send(200, { ok: true, ban: t.ban }) }
    if (url === '/api/admin/gifts' && req.method === 'POST') { if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return send(403, { err: 'no' }); return send(200, { list: await store.giftsOf(String(body.id || '')) }) } // support: every gift a player sent or got
    // (19 Dec, team review) make it up to a player after a fault: the rupees lost +20% (at least 100); a lost item comes back with +200. ADMIN_KEY only; ref stops the same fault paying twice
    // (20 Dec, team check S1) the store's items for the support page's list (ADMIN_KEY only)
    if (url === '/api/admin/items' && req.method === 'POST') { if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return send(403, { err: 'no' }); return send(200, { items: Object.keys(CAT.items).filter(k => CAT.items[k] > 0 || (CAT.passOnly || []).includes(k)).sort().map(k => ({ id: k, n: CAT.items[k] })) }) }
    if (url === '/api/comp/seen' && req.method === 'POST') return withToken(String(req.headers.authorization || '').replace(/^Bearer /, ''), async a => { if (!a) return send(401, { err: 'auth' }); let ch = false; for (const c of (a.comp || [])) if (!c.seen) { c.seen = 1; ch = true } if (ch) await store.put(a); return send(200, { ok: true }) });
    if (url === '/api/admin/comp' && req.method === 'POST') { if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return send(403, { err: 'no' });
      const id = String(body.id || ''), ref = short(body.ref, 40), lost = Math.max(0, Math.floor(+body.lost || 0)), item = short(body.item, 40); if (!/^[0-9a-f]{12}$/.test(id) || !ref || (!lost && !item)) return send(400, { err: 'bad' }); if (item && !Object.hasOwn(CAT.items, item)) return send(400, { err: 'item' }); /* (20 Dec, team review 10) only a real item */
      return lockId(id, async () => { const t = await store.byId(id); if (!t) return send(404, { err: 'nf' }); t.comp = t.comp || [];
        if (t.comp.some(c => c.ref === ref)) return send(200, { err: 'dup' });
        let n = lost ? lost + Math.max(100, Math.ceil(lost * .2)) : 0 /* (23 Dec, team batch 77) what he lost and 20% on top, the extra never less than 100 */, gaveItem = false; if (item) { t.w.owned = t.w.owned || []; if (!t.w.owned.includes(item)) { t.w.owned.push(item); gaveItem = true } n += 200 }
        credit(t, n); t.comp.push({ ref, n, item: gaveItem ? item : '', at: Date.now(), why: short(body.why, 80) }); t.comp = t.comp.slice(-30); await store.put(t);
        try { require('./push').to(id, { kind: 'comp', title: '🎁 تعويض', body: `وصلك ${n.toLocaleString('en')} روبية تعويض${gaveItem ? ' ورجع لك غرضك' : ''}. السموحة على اللي صار` }) } catch (e) {}
        return send(200, { ok: true, n, item: gaveItem ? item : '', tokens: t.w.tokens }) }) }
    if (url === '/api/admin/verify' && req.method === 'POST') { // you give the blue check yourself: ADMIN_KEY on Render, then the player's account number
      if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY) return send(403, { err: 'no' });
      const t = await store.byId(String(body.id || '')); if (!t) return send(404, { err: 'nf' }); t.verified = body.on !== false; await store.put(t); return send(200, { ok: true, verified: t.verified }) }
    // move an account to another phone or browser: the old one asks for a 6-digit code (10 minutes, one use), the new one types it and gets the same account
    if (url === '/api/auth/config') return send(200, { google: GOOGLE_ID, apple: APPLE_IDS[APPLE_IDS.length - 1] || '', main: MAIN_HOST });
    if (url === '/api/auth/apple' && req.method === 'POST') { if (!APPLE_IDS.length) return send(503, { err: 'off' });
      let g = null; try { g = await aVerify(body.credential) } catch (e) { console.error('apple', e); return send(502, { err: 'apple' }) } if (!g) return send(401, { err: 'bad' });
      g.name = short(body.name, 16).trim(); const cur = tok ? await load(tok) : null; return send(200, await gSignIn(g, cur, !!body.force)) }
    if (url === '/api/auth/google' && req.method === 'POST') { if (!GOOGLE_ID) return send(503, { err: 'off' });
      let g = null; try { g = await gVerify(body.credential) } catch (e) { console.error('google', e); return send(502, { err: 'google' }) } if (!g) return send(401, { err: 'bad' });
      const cur = tok ? await load(tok) : null; return send(200, await gSignIn(g, cur, !!body.force)) }
    if (url === '/api/xfer/use' && req.method === 'POST') { const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), now = Date.now();
      const t = XTRY.get(ip) || { n: 0, t: now }; if (now - t.t > 600000) { t.n = 0; t.t = now } if (t.n >= 6) return send(429, { err: 'slow' });
      const raw = String(body.code || ''), code = raw.length > 8 ? raw.slice(0, 40) : raw.replace(/\D/g, ''), x = XFER.get(code); // a long code is the one the game makes by itself when it moves a player to the new address
      if (!x || now > x.until) { t.n++; XTRY.set(ip, t); return send(404, { err: 'nf' }) }
      XFER.delete(code); const acc = await load(x.token); if (!acc) return send(404, { err: 'nf' }); return send(200, { token: x.token, name: acc.prof.name || '' }) }
    const a0 = await load(tok); if (!a0) return send(401, { err: 'auth' });
    return await lockId(a0.id, async () => { const a = await store.byId(a0.id); if (!a) return send(401, { err: 'auth' });
    if (url.startsWith('/api/gift/')) { const r = await giftHttp(a, url, req.method === 'POST' ? body : null, send); if (r !== null) return r }
    if (url === '/api/xfer/make' && req.method === 'POST') { const now = Date.now(); for (const [k, v] of XFER) if (now > v.until || v.id === a.id) XFER.delete(k);
      let code; do { code = body.long ? crypto.randomBytes(18).toString('base64url') : String(crypto.randomInt(100000, 1000000)) } while (XFER.has(code)); XFER.set(code, { id: a.id, token: tok, until: now + (body.long ? 120000 : 600000) }); return send(200, { code, min: 10 }) }
    if (url === '/api/me') { const gin = (await store.giftsTo(a.id, true)).length; const pe = passSettle(a); const sz = season(a); const g = daily(a); const got = checkAch(a); let tt = false; if (TEST_MODE && !a.w.t100) { a.w.t100 = 1; tt = true; if (a.w.tokens < 100000) credit(a, 100000 - a.w.tokens) } /* test phase: everyone is topped up to 100,000 once */ if (g || got.length || sz || tt || pe) await store.put(a); return send(200, { ...me(a, g || got.length || sz || pe ? { daily: g, dstep: g ? a.w.dstep : 0, ach: got, season: sz, passEnd: pe || undefined } : null), giftIn: gin }) }
    if (url === '/api/top') { // (16 Dec, owner design 7 and 8) tabs: الكل (all) · الأصدقاء (friends) · ديوانيتي (diwan) · الكرام (kiram)
      const tab = ['friends', 'diwan', 'kiram'].includes(body && body.tab) ? body.tab : 'all', w = kwWeek();
      const row = (x, k) => ({ pos: k + 1, id: x.id === a.id ? 'me' : '', name: x.prof.name || 'لاعب', av: /^p:/.test(x.prof.av || '') ? x.prof.av : (x.prof.av && x.prof.av.length < 40000 ? x.prof.av : 'p:0'), flag: x.prof.flag, rp: x.st.rp || 0, vip: isVip(x), verified: !!x.verified, title: titleOf(x), gave: x.st.kw && x.st.kw.w === w ? x.st.kw.n : 0 });
      const myGave = a.st.kw && a.st.kw.w === w ? a.st.kw.n : 0;
      if (tab === 'kiram') { const list = await store.kiramTop(50, w); const pos = myGave > 0 ? (await store.kiramAbove(myGave, w)) + 1 : 0; return send(200, { tab, week: w, me: { pos, rp: a.st.rp || 0, gave: myGave }, list: list.map(row) }) }
      if (tab !== 'all') { let ids = []; try { ids = tab === 'friends' ? require('./social').friendsOf(a.id) : require('./diwan').mates(a.id) } catch (e) {}
        const set = [...new Set([a.id, ...ids])].slice(0, 300), accs = (await Promise.all(set.map(id => id === a.id ? a : store.byId(id)))).filter(Boolean).sort((x, y) => (y.st.rp || 0) - (x.st.rp || 0));
        const pos = accs.findIndex(x => x.id === a.id) + 1; return send(200, { tab, me: { pos, rp: a.st.rp || 0, gave: myGave }, list: accs.slice(0, 50).map(row) }) }
      const list = await store.top(50); const mine = await store.above(a.st.rp || 0);
      return send(200, { tab, me: { pos: mine + 1, rp: a.st.rp || 0, gave: myGave }, list: list.map(row) }) }

    if (url === '/api/sync' && req.method === 'POST') return send(200, await sync(a, body));
    if (url === '/api/offline' && req.method === 'POST') return send(200, await offline(a, body));
    if (url === '/api/pass/claim' && req.method === 'POST') return send(200, await passClaim(a, body));
    if (url === '/api/pass/test' && req.method === 'POST') { // testing only: the gold track for free while the game is tried (the real one is an Apple purchase, $4.99, once a season)
      if (!TEST_MODE) return send(403, { err: 'store' }); if (Date.now() >= PASS.end) return send(200, { err: 'ended' }); /* (19 Dec) not after the season */ passOf(a).gold = true; await store.put(a); return send(200, me(a, { pass: { gold: true } })) }
    if (url === '/api/push/token' && req.method === 'POST') return send(200, await require('./push').token(a, body)); // (16 Dec) the phone's Apple notification token
    if (url === '/api/rent' && req.method === 'POST') return send(200, await rent(a, body)); // (16 Dec) «أجّره»
    if (url === '/api/rentbuy' && req.method === 'POST') return send(200, await rentBuy(a, body)); // (19 Dec) buy a theme he is renting
    if (url === '/api/task/claim' && req.method === 'POST') return send(200, await taskClaim(a, body));
    if (url === '/api/challenge' && req.method === 'POST') return send(200, await challenge(a, body));
    if (url === '/api/boost' && req.method === 'POST') return send(200, await buyBoost(a));
    if (url === '/api/test/topup' && req.method === 'POST') { // testing only (round 196): the money-exchange packs add rupees for free while the game is being tried; off when TEST_MODE is off
      if (!TEST_MODE) return send(403, { err: 'store' });
      if (body && body.n === 'starter') { if (a.w.starter) return send(200, me(a, { refused: ['starter'] })); a.w.starter = Date.now(); credit(a, STARTER.n); a.w.paid = [...(a.w.paid || []).filter(p => Date.now() - p.at < GIFT.holdMs), { n: STARTER.n, at: Date.now() }]; await store.put(a); return send(200, me(a, { topup: STARTER.n, starter: true })) } // (16 Dec) the starter pack, once
      const n = Math.floor(+(body && body.n)); if (!CASH_PACKS.includes(n)) return send(400, { err: 'pack' });
      const got = cashGives(a, n); a.w.topped = (a.w.topped || 0) + 1; credit(a, Math.max(0, Math.min(1000000, a.w.tokens + got) - a.w.tokens)); a.w.paid = [...(a.w.paid || []).filter(p => Date.now() - p.at < GIFT.holdMs), { n: got, at: Date.now() }]; await store.put(a); return send(200, me(a, { topup: got })); }
    // ---------- (17 Dec) a real Apple purchase: the phone sends the signed transaction; it is given once, then the phone finishes it ----------
    if (url === '/api/iap/apple' && req.method === 'POST') { let tx; try { tx = IAP.txOf(body.jws) } catch (e) { return send(200, me(a, { iap: { err: e.message } })) }
      if (tx.acct && tx.acct !== a.id) return send(200, me(a, { iap: { err: 'other' } })); if (tx.revoked) return send(200, me(a, { iap: { err: 'revoked' } }));
      // (19 Dec, team review) the row and the rupees in one step; a membership seen again (a renewal) still counts
      const r = await store.iapBuy(a, { tx: tx.id, acct: a.id, product: tx.product, env: tx.env }, () => iapGive(a, tx));
      if (!r.fresh) { if (tx.prod.kind === 'cash' || tx.prod.kind === 'starter') return send(200, me(a, { iap: { ok: true, dup: true, product: tx.product } })); iapGive(a, tx); await store.put(a); return send(200, me(a, { iap: { ok: true, product: tx.product, got: 0 } })) }
      return send(200, me(a, { iap: { ok: true, product: tx.product, got: r.got }, topup: r.got || undefined })) }
    // «استرجاع المشتريات»: what still holds (VIP, the season's gold track) comes back on this player; rupees bought are already in his balance
    if (url === '/api/iap/restore' && req.method === 'POST') { const L = Array.isArray(body.list) ? body.list.slice(0, 50) : []; const back = [];
      for (const j of L) { let tx; try { tx = IAP.txOf(j) } catch (e) { continue } if (tx.revoked || (tx.acct && tx.acct !== a.id)) continue;
        if (tx.prod.kind === 'vip' || tx.prod.kind === 'pass') { await store.iapTake({ tx: tx.id, acct: a.id, product: tx.product, env: tx.env }); if (iapGive(a, tx) !== null) back.push(tx.product) } }
      await store.put(a); return send(200, me(a, { restored: [...new Set(back)] })) }
    if (url === '/api/vip/test' && req.method === 'POST') { // testing only: buy a month of VIP with rupees (the real one is bought in the App Store)
      if (!TEST_MODE) return send(403, { err: 'store' }); if (a.w.tokens < VIP_TEST_PRICE) return send(200, me(a, { refused: ['vip'] }));
      a.w.tokens -= VIP_TEST_PRICE; const now = Date.now(); if (!isVip(a)) a.vipStart = now; a.vip = Math.max(a.vip || 0, now) + VIP_DAYS * 864e5; await store.put(a); return send(200, me(a, { vip: true })) }
    return send(404, { err: 'nf' }); });
  } catch (e) { console.error('api', e); return send(500, { err: 'server' }) }
}
async function withToken(token, fn) { const a0 = await load(token); if (!a0) return fn(null); return lockId(a0.id, async () => fn(await store.byId(a0.id))) } // load, change and save one account with nobody else writing it meanwhile
// ---------- (24 Dec, team batch 47, the lawyer's text) the daily clean-up ----------
// purchases: a row goes 5 years after the purchase, unless Apple took it back in the last 90 days, or its buyer has a compensation not yet seen or an open report
// gold notes: a row goes a year after it was opened (or, never opened, a year after it was sent: its rupees go back to the sender once, if his account is
// still there); a gift called back by a refund chase (kind 'refund') stays 90 days from that day
// reports: social.js (90 days after they were closed). `dry` only counts: nothing is removed and no rupee moves.
const P47 = { iapMs: 5 * 365 * 864e5, giftMs: 365 * 864e5, holdMs: 90 * 864e5 };
async function purge47(dry, now) { now = now || Date.now(); await ready; const SO = require('./social');
  const out = { dry: !!dry, at: now, iap: { old: 0, del: 0, kept: 0 }, gifts: { old: 0, del: 0, kept: 0, back: [], backSum: 0, noSender: 0 }, reports: null };
  { const rows = await store.iapOld(now - P47.iapMs); out.iap.old = rows.length; const go = [];
    for (const r of rows) { let keep = !!(r.revoked && now - r.revoked < P47.holdMs);
      if (!keep) { const t = await store.byId(r.acct); keep = !!(t && (t.comp || []).some(c => !c.seen)) || SO.openReportOn(r.acct) }
      if (keep) out.iap.kept++; else go.push(r.tx) }
    out.iap.del = dry ? go.length : await store.iapDel(go) }
  { const rows = await store.giftsOld(now - P47.giftMs); out.gifts.old = rows.length; const go = [];
    for (const g of rows) {
      if (g.kind === 'refund' && g.got && now - g.got < P47.holdMs) { out.gifts.kept++; continue }
      if (g.got) { go.push(g.id); continue }
      const snd = await store.byId(g.src);
      if (!snd) { out.gifts.noSender++; go.push(g.id); continue }
      if (dry) { out.gifts.back.push({ to: g.src, n: g.n, id: g.id }); out.gifts.backSum += g.n; out.gifts.del++; continue }
      const n = await lockId(g.src, async () => { const a = await store.byId(g.src); return a ? store.giftBack(a, g.id) : null });
      if (n != null) { out.gifts.back.push({ to: g.src, n, id: g.id }); out.gifts.backSum += n; out.gifts.del++ } else out.gifts.kept++ /* opened or gone meanwhile: looked at again tomorrow */ }
    out.gifts.del += dry ? go.length : await store.giftDel(go) }
  out.reports = await SO.purgeReports(dry, now);
  return out }
/** the day's run (server.js calls it every minute): only when PURGE47 is set (count: counts only; on: removes), once a day at 4 in the morning in Kuwait; the very first run only counts, whatever the setting */
async function purge47Tick(now) { const mode = process.env.PURGE47; if (mode !== 'on' && mode !== 'count') return null; now = now || Date.now();
  const kw = new Date(now + 3 * 36e5), day = kw.toISOString().slice(0, 10); if (kw.getUTCHours() !== 4) return null;
  await ready; const m = (await store.metaGet('purge47')) || {}; if (m.day === day) return null;
  const dry = mode !== 'on' || !m.runs; await store.metaSet('purge47', { day, runs: (m.runs || 0) + 1 });
  const r = await purge47(dry, now); console.log('PURGE47', JSON.stringify({ ...r, gifts: { ...r.gifts, back: r.gifts.back.slice(0, 200) } })); return r }
const byId = async id => { await ready; return /^[0-9a-f]{12}$/.test(String(id)) ? store.byId(String(id)) : null };
module.exports = { purge47, purge47Tick, _store47: store /* for the tests */, _pass: { SEASONS, passTof, set: id => Object.assign(PASS, SEASONS.find(x => x.id === id)) } /* for the tests */, kiramClose, kiramWeek: kwWeek, kiramGift, cupPrize, withToken, lockId, GIFT, _g: { verify: gVerify, signIn: gSignIn, setCerts: k => { GCERT = { at: Date.now(), keys: k } } }, byId, titleOf, SLAM_COST, spend, isVip, http, load, pub, me, warWon, gameOver, save, CAT, ready };
