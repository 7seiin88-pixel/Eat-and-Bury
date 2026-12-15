// pictures of the cup's pages (registration, then the tree with my match) on a local server whose cup clock is moved by hand
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3995';
require('../server'); const CUP = require('../cup');
const { chromium } = require('playwright');
const post = (u, b, t) => fetch('http://localhost:3995' + u, { method: 'POST', headers: t ? { authorization: 'Bearer ' + t } : {}, body: JSON.stringify(b || {}) }).then(r => r.json());
const wait = ms => new Promise(r => setTimeout(r, ms)), OUT = process.argv[2] || '/tmp/';
(async () => {
  await wait(6000); const T = CUP._t.TEST, day = CUP.weekOf(Date.now()), t = hm => Date.parse(day + 'T' + hm + ':00+03:00');
  CUP._t.C().all = []; T.now = t('17:31');
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 402, height: 778 }, deviceScaleFactor: 2 }); const errs = [];
  for (const [tag, w, h] of [['p', 402, 778], ['l', 1180, 820]]) {
    const p = tag === 'p' ? await ctx.newPage() : await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { window.__no351 = 1; try { localStorage.setItem('eb-tut', '1'); localStorage.setItem('eb-terms', '1'); localStorage.setItem('eb-music', 'off') } catch (e) {} });
    await p.goto('http://localhost:3995/'); await wait(5000); await p.evaluate(() => { const d = document.getElementById('d7'); if (d) d.remove() });
    if (tag === 'p') { for (let i = 0; i < 13; i++) { const g = await post('/api/guest', { local: { name: ['سالم', 'نورة', 'ناصر', 'مريم', 'فيصل', 'دانة', 'يوسف', 'هيا', 'خالد', 'سارة', 'عبدالله', 'مها', 'نور'][i] } }); await post('/api/cup/join', {}, g.token) } }
    await p.evaluate(() => C16.open()); await wait(1500); await p.screenshot({ path: OUT + 'cup-reg-' + tag + '.png' });
    await p.evaluate(async () => { await api('/api/cup/join', {}); document.querySelector('.c16-ov').remove(); await C16.open() }); await wait(1200); await p.screenshot({ path: OUT + 'cup-in-' + tag + '.png' });
    await p.evaluate(() => document.querySelector('.c16-ov').remove()); await p.close();
  }
  T.now = t('20:46'); CUP.tick(); T.now = t('21:30') + 30000; CUP.tick(); await wait(500);
  const p = await ctx.newPage();
  await p.addInitScript(() => { window.__no351 = 1; try { localStorage.setItem('eb-tut', '1'); localStorage.setItem('eb-terms', '1'); localStorage.setItem('eb-music', 'off') } catch (e) {} });
  await p.goto('http://localhost:3995/'); await wait(5000); await p.evaluate(() => { const d = document.getElementById('d7'); if (d) d.remove() });
  // the last browser account is in the cup: show its tree
  await p.evaluate(() => C16.open()); await wait(1500); await p.screenshot({ path: OUT + 'cup-tree-p.png' });
  console.log('errors', errs); await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1) });
