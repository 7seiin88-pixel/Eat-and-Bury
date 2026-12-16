// (16 Dec, designs 18–19) find a diwaniya, ask to join, the owner says yes or no, the one removed gets a word
process.env.TEST_MODE='on';process.env.PORT='3993';require('../server');
const post=(u,b,t)=>fetch('http://localhost:3993'+u,{method:'POST',headers:t?{authorization:'Bearer '+t}:{},body:JSON.stringify(b||{})}).then(r=>r.json());
let bad=0;const ok=(c,m)=>{console.log((c?'ok - ':'FAIL - ')+m);if(!c)bad++};
(async()=>{await new Promise(r=>setTimeout(r,1500));const A=await post('/api/guest'),B=await post('/api/guest'),C=await post('/api/guest');
  const nm='ديوانية الطلب '+Date.now()%10000;
  const cr=await post('/api/dw/create',{name:nm},A.token);ok(cr.ok||cr.err==='money','A makes a diwaniya ('+(cr.ok?'made':cr.err)+')');if(!cr.ok){console.log('skip: no rupees');process.exit(0)}
  const br=await post('/api/dw/browse',{q:'الطلب'},B.token);const it=(br.list||[]).find(x=>x.id===cr.id);ok(!!it&&!('code' in it)&&it.n===1,'B finds it by name, without its code');
  const rq=await post('/api/dw/request',{id:cr.id},B.token);ok(rq.ok,'B asks to join');
  const rq2=await post('/api/dw/request',{id:cr.id},C.token);ok(rq2.ok,'C asks to join');
  const br2=await post('/api/dw/browse',{q:'الطلب'},B.token);ok((br2.list||[]).find(x=>x.id===cr.id).asked===true,'B sees «asked»');
  const mi=await post('/api/dw/mine',{},A.token);ok(mi.list[0].req===2,'the owner sees 2 requests on his diwaniya');
  const v=await post('/api/dw/view',{id:cr.id},A.token);ok(v.req.length===2&&v.req.every(x=>x.name),'the owner sees who asked');
  const vb=await post('/api/dw/answer',{id:cr.id,who:v.req[0].id,yes:true},B.token);ok(vb.err==='no','a stranger cannot answer');
  const idB=(await post('/api/me',{},B.token)).id,idC=(await post('/api/me',{},C.token)).id;
  const y=await post('/api/dw/answer',{id:cr.id,who:idB,yes:true},A.token);ok(y.ok,'the owner says yes to B');
  const n=await post('/api/dw/answer',{id:cr.id,who:idC,yes:false},A.token);ok(n.ok,'the owner says no to C');
  const mb=await post('/api/dw/mine',{},B.token);ok(mb.list.some(x=>x.id===cr.id)&&mb.notes.some(x=>x.k==='in'),'B is a member and gets «انقبلت»');
  const mc=await post('/api/dw/mine',{},C.token);ok(!mc.list.some(x=>x.id===cr.id)&&mc.notes.some(x=>x.k==='no'),'C is not, and gets the no');
  const v2=await post('/api/dw/view',{id:cr.id},A.token);ok(v2.req.length===0&&v2.members.length===2,'no requests left, two members');
  const vbm=await post('/api/dw/view',{id:cr.id},B.token);ok(Array.isArray(vbm.req)&&vbm.req.length===0,'a member does not see requests');
  const k=await post('/api/dw/kick',{id:cr.id,who:idB},A.token);ok(k.ok,'the owner removes B');
  const mb2=await post('/api/dw/mine',{},B.token);ok(mb2.notes.some(x=>x.k==='out'&&x.name===nm),'B gets «انشلت من ديوانية …»');
  const ag=await post('/api/dw/answer',{id:cr.id,who:idB,yes:true},A.token);ok(ag.err==='gone','an answer with no request is refused');
  console.log(bad?bad+' FAILED':'ALL PASSED');process.exit(bad?1:0)})();
