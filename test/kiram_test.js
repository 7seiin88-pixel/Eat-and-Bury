// «الأوائل» tabs: الكل · الأصدقاء · ديوانيتي · الكرام (what each gave this week)
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; ACC.http(req, { writeHead() {}, end(s) { try { res(JSON.parse(s)) } catch (e) { res(s) } }, setHeader() {} }, url) }) }
(async () => {
  await ACC.ready; const A = (await call('/api/guest', null, {})).token, B = (await call('/api/guest', null, {})).token;
  // (19 Dec, owner: «الكرام بس ورق ذهبي») the table's gifts count nothing; what a player gave in gold notes is a.st.kw
  await ACC.kiramGift(A, 'crown'); await ACC.kiramGift(B, 'agal');
  const wk = ACC.kiramWeek(); await ACC.withToken(A, async a => { a.st.kw = { w: wk, n: 240 }; await ACC.save(a) }); await ACC.withToken(B, async a => { a.st.kw = { w: wk, n: 60 }; await ACC.save(a) });
  const k = await call('/api/top', A, { tab: 'kiram' });
  ok(k.tab === 'kiram' && k.me.gave === 240 && k.me.pos >= 1, `A gave 240 this week in gold notes (table gifts count nothing), place ${k.me.pos}`);
  const ia = k.list.findIndex(x => x.id === 'me'), b = await call('/api/top', B, { tab: 'kiram' });
  ok(b.me.gave === 60 && b.me.pos > k.me.pos, `B gave 60 and stands below A (${b.me.pos} > ${k.me.pos})`);
  ok(ia >= 0 && k.list[ia].gave === 240, 'A is in the list with what he gave');
  const f = await call('/api/top', A, { tab: 'friends' }); ok(f.tab === 'friends' && f.list.length >= 1 && f.list.some(x => x.id === 'me') && f.me.pos >= 1, 'friends: me among my friends');
  const d = await call('/api/top', A, { tab: 'diwan' }); ok(d.tab === 'diwan' && d.list.some(x => x.id === 'me'), 'diwan: me among my diwaniyas');
  const all = await call('/api/top', A, {}); ok(all.tab === 'all' && all.list.length > 0 && all.me.pos >= 1, 'all: the season as before');
  const all2 = await call('/api/top', A); ok(all2.tab === 'all' && Array.isArray(all2.list), 'a GET (the app before this) still gets the list');
  { const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', 'data', 'meta_kiram.json'), old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    await ACC.withToken(A, async a => { a.st.kw = { w: '2000-01-02', n: 99999 }; await ACC.save(a) }); fs.writeFileSync(f, JSON.stringify({ last: '2000-01-02' }));
    const r = await ACC.kiramClose(); const m = await call('/api/me', A); const pa = ACC.pub(await ACC.byId(m.id));
    ok(r && r.week === '2000-01-02' && r.ids.includes(m.id) && pa.kiram === true, 'a new week: the last week\'s first three are «كريم الأسبوع»');
    ok(pa.kiram1 === true && pa.frame === 'kiram1' && m.kiram1 === true, 'the first one wears «أول الكرام» (frame kiram1) for the week (20 Dec, owner)');
    ok((await ACC.kiramClose()) === null, 'only once a week');
    if (old != null) fs.writeFileSync(f, old); else fs.unlinkSync(f) }
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0)
})();
