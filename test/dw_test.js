// gifting inside a diwaniya. (23 Dec, owner, team batch 95) a member who is not a friend can be gifted only after 7 days together in one diwaniya
// (counted from when the later of the two joined), up to 1,000 a day to each, inside the day's 5 gifts; the owner is like any member
process.env.TEST_MODE='on';process.env.PORT='3992';require('../server');
const ACC=require('../accounts'),DW=require('../diwan');
let bad=0;const ok=(c,m)=>{console.log((c?'ok - ':'FAIL - ')+m);if(!c)bad++};
const post=(u,b,t)=>fetch('http://localhost:3992'+u,{method:'POST',headers:t?{authorization:'Bearer '+t}:{},body:JSON.stringify(b||{})}).then(r=>r.json());
const get=(u,t)=>fetch('http://localhost:3992'+u,{headers:{authorization:'Bearer '+t}}).then(r=>r.json());
const old=(g)=>ACC.withToken(g.token,async x=>{x.created=Date.now()-10*864e5;x.st.games=20;x.w.tokens=50000;x.w.hold=[];await ACC.save(x)});
// (23 Dec) the code sends a request now; the owner accepts it
const joinBy=async(code,X,O,id)=>{const r=await post('/api/dw/join',{code},X.token);if(r.err!=='asked')return r;return post('/api/dw/answer',{id:r.id,who:X.me.id,yes:true},O.token)};
(async()=>{await new Promise(r=>setTimeout(r,1500));const A=await post('/api/guest'),B=await post('/api/guest'),C=await post('/api/guest');
await old(A);await old(B);await old(C);
const d=await post('/api/dw/create',{name:'ديوانية',icon:0,color:0},A.token);const mine=await post('/api/dw/mine',{},A.token);const code=mine.list[0].code;
await joinBy(code,B,A);
let w=await get('/api/gift/who',A.token),w2=await get('/api/gift/who',B.token);
ok(!w.list.some(x=>x.id===B.me.id)&&!w2.list.some(x=>x.id===A.me.id),'a member who joined today: neither the owner nor the member can gift the other yet');
let r=await post('/api/gift/send',{to:B.me.id,n:500},A.token);ok(r.err==='played'||r.err==='who','and the server refuses it ('+r.err+')');
// eight days later for both
const dd=[...DW._all.values()][0];for(const id in dd.members)dd.members[id].joined=Date.now()-8*864e5;
w=await get('/api/gift/who',A.token);w2=await get('/api/gift/who',B.token);
const rb=w.list.find(x=>x.id===B.me.id),ra=w2.list.find(x=>x.id===A.me.id);
ok(rb&&rb.why.includes('diwan')&&rb.cap===1000&&ra&&ra.cap===1000,'after 7 days together: the owner and the member can gift each other, 1,000 a day to each');
// the later one counts: C joins now
await joinBy(code,C,A);w=await get('/api/gift/who',A.token);
ok(!w.list.some(x=>x.id===C.me.id),'the 7 days are counted from the later one\'s joining');
r=await post('/api/gift/send',{to:B.me.id,n:500},A.token);ok(r.ok||r.gift||!r.err,'500 to the member goes ('+JSON.stringify(r).slice(0,80)+')');
r=await post('/api/gift/send',{to:B.me.id,n:1000},A.token);ok(r.err==='dday'&&r.left===500,'more than 1,000 to the same member in a day is refused, 500 left ('+r.err+')');
r=await post('/api/gift/send',{to:B.me.id,n:500},A.token);ok(!r.err,'the other 500 goes');
w=await get('/api/gift/who',A.token);ok(w.list.find(x=>x.id===B.me.id).cap===0&&w.leftN===3&&w.str.leftN===2,'it counts inside the day\'s 5 gifts (3 left), not as a stranger\'s');
console.log(bad?'SOME FAILED':'ALL PASSED');process.exit(bad?1:0)})().catch(e=>{console.error(e);process.exit(1)});
