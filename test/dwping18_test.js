// (18 Dec) the diwaniya ping tells each member when someone else last wrote and, to the owner, how many ask to join
process.env.TEST_MODE='on';process.env.PORT='3993';require('../server');
const post=(u,b,t)=>fetch('http://localhost:3993'+u,{method:'POST',headers:t?{authorization:'Bearer '+t}:{},body:JSON.stringify(b||{})}).then(r=>r.json());
(async()=>{await new Promise(r=>setTimeout(r,1500));let bad=0;const ok=(c,m)=>{console.log((c?'ok - ':'FAIL - ')+m);if(!c)bad++};
const A=await post('/api/guest'),B=await post('/api/guest');
const d=await post('/api/dw/create',{name:'ديوانية',icon:0,color:0},A.token);const mine=await post('/api/dw/mine',{},A.token);const id=mine.list[0].id,code=mine.list[0].code;
{const r=await post('/api/dw/join',{code},B.token);ok(r.err==='asked','(23 Dec) the code sends a request');const pr=await post('/api/dw/ping',{},A.token);ok(pr.list[0].req===1,'the owner sees one asking');await post('/api/dw/answer',{id,who:B.me.id,yes:true},A.token)}
let p=await post('/api/dw/ping',{},A.token);ok(Array.isArray(p.list)&&p.list.length===1&&p.list[0].id===id,'ping lists my diwaniya');ok(Array.isArray(p.inv),'ping still gives invitations');
const before=p.list[0].last;
await post('/api/dw/chat',{id,text:'هلا'},B.token);
p=await post('/api/dw/ping',{},A.token);ok(p.list[0].last>before,'a word from another member moves «last»');
const pb=await post('/api/dw/ping',{},B.token);ok(pb.list[0].last===0||pb.list[0].last<p.list[0].last,'my own word does not count for me');
await new Promise(r=>setTimeout(r,800));await post('/api/dw/chat',{id,text:'وياك'},A.token);
const p2=await post('/api/dw/ping',{},A.token);ok(p2.list[0].last===p.list[0].last,'my own word does not move my «last»');
ok(p2.list[0].req===0,'no one asks to join');
process.exit(bad?1:0)})();
