// (23 Dec, team batch 90, 91, 96) the shop's new prices: the team's price file against catalog.json and the web's last price step;
// «ليالي رمضان» is not sold and its owner still wears it; the eight free things are taken at 0; coffee 40 and tea 30
'use strict';
process.env.TEST_MODE = 'on';
const fs = require('fs'), path = require('path');
const ACC = require('../accounts'), CAT = require('../catalog.json'), GP = require('../gift_prices.json');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
// a small CSV reader (quoted fields with commas)
const csv = t => t.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(l => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { c += '"'; i++ } else q = false } else c += ch } else if (ch === '"') q = true; else if (ch === ',') { o.push(c); c = '' } else c += ch } o.push(c); return o });
(async () => {
  await ACC.ready;
  const rows = csv(fs.readFileSync(path.join(__dirname, 'data23', 'shop-prices-dec23.csv'), 'utf8')).slice(1);
  ok(rows.length === 178, `the price file has 178 rows (${rows.length})`);
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), m = page.match(/<script id="pr23">[\s\S]*?\nconst P=(\{.*?\});\n/);
  ok(!!m, 'the web has its last price step (pr23)'); const P = m ? JSON.parse(m[1]) : {};
  { // (23 Dec, batch 106) the phrases' script (ph23) comes after it: it adds phrases only and never reads or writes a price
    const after = page.slice(page.indexOf('<script id="pr23">') + 10).match(/<script[^>]*>/g) || [];
    /* (24 Dec, sounds) and the recorded sounds' script (snd24): it plays sounds and music only and never reads or writes a price */
    ok(after.length <= 2 && after.every(t => t === '<script id="ph23">' || t === '<script id="snd24">'), 'and it is the last script of the page that deals with prices (after it: ' + (after.join(' ') || 'nothing') + ')');
    const ph = page.slice(page.indexOf('<script id="ph23">')); ok(!/\.cost\b|HITNUMS|THEMES|WAL\./.test(ph.slice(0, ph.indexOf('</script>'))), 'ph23 touches no price and no wallet') }
  let nc = 0, nw = 0; const wrongC = [], wrongW = [];
  for (const r of rows) { const id = r[0], nw_ = r[4]; if (id === 'ما له id') continue; if (nw_ === '') { ok(id === 'ramadan', 'the only row without a new price is ramadan'); continue }
    if (CAT.items[id] === +nw_) nc++; else wrongC.push([id, CAT.items[id], +nw_]); if (P[id] && P[id][0] === +nw_) nw++; else wrongW.push([id, P[id], +nw_]) }
  ok(!wrongC.length && nc === 176, `catalog.json: ${nc} of 176 ids at the new price ${JSON.stringify(wrongC)}`);
  ok(!wrongW.length && nw === 176, `the web's price step: ${nw} of 176 ids at the new price ${JSON.stringify(wrongW)}`);
  ok(CAT.items.tarab === 4500 && P.tarab && P.tarab[0] === 4500, '96: «ليلة طرب» 4,500 on the server and the web');
  for (const [id, c] of [['hit-warcards', 3500], ['hit-gseal', 3000], ['hit-gring', 3000], ['hit-cutfire', 4000], ['hit-chip', 2500], ['hit-slot', 3500]]) ok(CAT.items[id] === c, `91: ${id} ${c} on the server`);
  ok(CAT.gifts.coffee === 40 && CAT.gifts.tea === 30 && GP.coffee === 40 && GP.tea === 30, 'coffee 40 and tea 30 (catalog and gift_prices)');
  ok(/\{id:'tea',en:'Tea',ar:'شاي',cost:15\}/.test(page) && /\{id:'coffee',en:'Coffee',ar:'قهوة',cost:20\}/.test(page), 'the web list: coffee 20 and tea 15 (doubled when the page loads)');
  ok(Object.keys(CAT.gifts).every(k => GP[k] === CAT.gifts[k]), 'every gift has one price in catalog.json and gift_prices.json');
  for (const j of ['jgold', 'jrainbow', 'jpink', 'jpurple', 'jelly', 'jgulf', 'jneon', 'jgreen', 'jcat', 'jblue', 'jred', 'fnoir']) if (!(CAT.items[j] > 0 && CAT.items[j] <= 1500)) ok(false, 'the 12 later jokers are untouched: ' + j);
  // the eight free things
  const FREE = ['felt', 'jhat', 'efx-glow', 'hit-neon', 'bd-f22', 'fr-silver', 'bub-comic', 'snd-clap'];
  ok(FREE.every(id => CAT.items[id] === 0), 'the eight are free (0)');
  const g = await call('/api/guest', null, { local: {} }), t = g.token; let me = await call('/api/me', t);
  await ACC.withToken(t, async a => { a.w.tokens = 0; await ACC.save(a) });
  let r = await call('/api/sync', t, { wal: { owned: FREE, tokens: 0 }, prof: { frame: 'silver', efx: 'glow', hit: 'neon', flag: 'b:f22', bub: 'comic', prefs: { theme: 'felt', joker: 'jhat' } } });
  ok(FREE.every(id => r.wal.owned.includes(id)) && r.wal.tokens === 0, 'a player with no rupees takes all eight');
  ok(r.prof.frame === 'silver' && r.prof.efx === 'glow' && r.prof.hit === 'neon' && r.prof.flag === 'b:f22' && r.prof.bub === 'comic' && r.prof.prefs.theme === 'felt' && r.prof.prefs.joker === 'jhat', 'and wears them');
  // ramadan
  ok(CAT.items.ramadan === 2500 && (CAT.noSale || []).includes('ramadan') && !CAT.passOnly.includes('ramadan'), 'ramadan keeps its price, is marked not sold, and is not a pass item');
  await ACC.withToken(t, async a => { a.w.tokens = 50000; await ACC.save(a) });
  r = await call('/api/sync', t, { wal: { owned: [...r.wal.owned, 'ramadan'], tokens: 47500 } });
  ok(!r.wal.owned.includes('ramadan') && r.wal.tokens === 47500, 'a sync cannot buy ramadan');
  r = await call('/api/rent', t, { id: 'ramadan' }); ok(r.note.rent.refused === 'theme', 'ramadan is not rented');
  ok(![...(r.offers ? r.offers.ids : []), ...(r.sugg ? r.sugg.all : [])].includes('ramadan'), 'ramadan is not in the offers or «مقترح لك»');
  await ACC.withToken(t, async a => { a.w.owned.push('ramadan'); await ACC.save(a) });
  r = await call('/api/sync', t, { wal: { owned: [] }, prof: { prefs: { theme: 'ramadan' } } }); ok(r.wal.owned.includes('ramadan') && r.prof.prefs.theme === 'ramadan', 'who owns ramadan keeps it and wears it');
  ok(/const noSale=\['ramadan'\]/.test(page), 'the web hides ramadan from the shop (owners keep it)');
  // the pass and the level gifts read the price list
  ok(me.pass.gval === Object.values(me.pass.goldR).reduce((s, x) => s + (x.n || CAT.items[x.item] || 0), 0), 'the pass\'s «قيمتها» is worked out from catalog.json');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
