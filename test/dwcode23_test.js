// (23 Dec, team) the diwaniya's code sends a request instead of letting one in; the host's or a deputy's invitation still lets in at once,
// an ordinary member's invitation becomes a request
process.env.TEST_MODE='on';process.env.PORT='3994';require('../server');
const ACC=require('../accounts'),DW=require('../diwan'),SO=require('../social');
const post=(u,b,t)=>fetch('http://localhost:3994'+u,{method:'POST',headers:t?{authorization:'Bearer '+t}:{},body:JSON.stringify(b||{})}).then(r=>r.json());
let bad=0;const ok=(c,m)=>{console.log((c?'ok - ':'FAIL - ')+m);if(!c)bad++};
const friends=async(X,Y)=>{await post('/api/so/request',{id:Y.me.id},X.token);await post('/api/so/request',{id:X.me.id},Y.token)};
const members=id=>Object.keys(DW._all.get(id).members);
(async()=>{await new Promise(r=>setTimeout(r,1500));
  const [A,B,C,D,E,F]=await Promise.all([1,2,3,4,5,6].map(()=>post('/api/guest')));
  for(const X of [A,B,C,D,E,F])await ACC.withToken(X.token,async x=>{x.w.tokens=50000;await ACC.save(x)});
  const cr=await post('/api/dw/create',{name:'ديوانية الرمز '+Date.now()%10000,icon:0,color:0},A.token);ok(cr.ok,'A makes a diwaniya');
  const id=cr.id,code=(await post('/api/dw/mine',{},A.token)).list[0].code;
  // the code
  let r=await post('/api/dw/join',{code:'DZZZZZ'},B.token);ok(r.err==='notfound','a wrong code: notfound');
  r=await post('/api/dw/join',{code},B.token);ok(r.err==='asked'&&r.dw===id&&!('id' in r)&&!r.ok,'the right code answers «asked», not ok ('+JSON.stringify(r).slice(0,60)+')');
  ok(!members(id).includes(B.me.id),'he is not a member yet');
  const mb=await post('/api/dw/mine',{},B.token);ok(!(mb.list||[]).some(x=>x.id===id),'and the diwaniya is not in his list');
  let v=await post('/api/dw/view',{id},B.token);ok(v.err||!v.chat,'he cannot open it ('+(v.err||'opened')+')');
  r=await post('/api/dw/join',{code},B.token);ok(r.err==='asked','asking twice is still one request');
  v=await post('/api/dw/view',{id},A.token);ok(v.req.length===1&&v.req[0].id===B.me.id,'the host sees one request, his');
  r=await post('/api/dw/answer',{id,who:B.me.id,yes:true},A.token);ok(r.ok&&members(id).includes(B.me.id),'the host accepts: now he is a member');
  r=await post('/api/dw/join',{code},B.token);ok(r.ok&&r.id===id,'a member who types the code again just gets ok');
  // refused
  r=await post('/api/dw/join',{code},C.token);ok(r.err==='asked','C asks by the code');
  r=await post('/api/dw/answer',{id,who:C.me.id,yes:false},A.token);ok(r.ok&&!members(id).includes(C.me.id),'the host refuses: C stays out');
  // the host's invitation lets in at once
  await friends(A,D);r=await post('/api/dw/invite',{id,who:D.me.id},A.token);ok(r.ok,'the host invites his friend D');
  r=await post('/api/dw/invanswer',{id,yes:true},D.token);ok(r.ok&&r.id===id&&members(id).includes(D.me.id),'D says yes and is in at once ('+JSON.stringify(r).slice(0,50)+')');
  // an ordinary member's invitation becomes a request
  await friends(B,E);r=await post('/api/dw/invite',{id,who:E.me.id},B.token);ok(r.ok,'the member B invites his friend E');
  r=await post('/api/dw/invanswer',{id,yes:true},E.token);ok(r.err==='asked'&&!members(id).includes(E.me.id),'E says yes: it becomes a request, he is not in');
  v=await post('/api/dw/view',{id},A.token);ok(v.req.some(x=>x.id===E.me.id),'the host sees E asking');
  // a deputy's invitation lets in at once; a deputy can accept
  r=await post('/api/dw/role',{id,who:B.me.id,role:'mod'},A.token);ok(r.ok,'B becomes a deputy');
  r=await post('/api/dw/answer',{id,who:E.me.id,yes:true},B.token);ok(r.ok&&members(id).includes(E.me.id),'the deputy accepts E '+JSON.stringify(r));
  await friends(B,F);await post('/api/dw/invite',{id,who:F.me.id},B.token);r=await post('/api/dw/invanswer',{id,yes:true},F.token);ok(r.ok&&members(id).includes(F.me.id),'the deputy invites F: in at once');
  // saying no to an invitation
  await friends(A,C);await post('/api/dw/invite',{id,who:C.me.id},A.token);r=await post('/api/dw/invanswer',{id,yes:false},C.token);ok(r.ok&&!members(id).includes(C.me.id),'C says no to the invitation: stays out, no request left');
  v=await post('/api/dw/view',{id},A.token);ok(v.req.length===0,'no requests left');
  // the one in a diwaniya already (not VIP) cannot ask for a second
  const cr2=await post('/api/dw/create',{name:'ثانية '+Date.now()%10000,icon:0,color:0},C.token);const code2=(await post('/api/dw/mine',{},C.token)).list[0].code;
  r=await post('/api/dw/join',{code:code2},B.token);ok(r.err==='limit','a member of one diwaniya asking for a second by code: limit');
  console.log(bad?'SOME FAILED':'ALL PASSED');process.exit(bad?1:0)})().catch(e=>{console.error(e);process.exit(1)});
