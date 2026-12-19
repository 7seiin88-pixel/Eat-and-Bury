process.env.TEST_MODE='on';process.env.PORT='3992';require('../server');
const post=(u,b,t)=>fetch('http://localhost:3992'+u,{method:'POST',headers:t?{authorization:'Bearer '+t}:{},body:JSON.stringify(b||{})}).then(r=>r.json());
const get=(u,t)=>fetch('http://localhost:3992'+u,{headers:{authorization:'Bearer '+t}}).then(r=>r.json());
(async()=>{await new Promise(r=>setTimeout(r,1500));const A=await post('/api/guest'),B=await post('/api/guest');
const d=await post('/api/dw/create',{name:'ديوانية',icon:0,color:0},A.token);const mine=await post('/api/dw/mine',{},A.token);const code=mine.list[0].code;
const j=await post('/api/dw/join',{code},B.token);const w=await get('/api/gift/who',A.token);const w2=await get('/api/gift/who',B.token);
console.log(w.list.some(x=>x.id===B.me.id&&x.why.includes('diwan'))?'ok - diwaniya owner can gift his member':'FAIL '+JSON.stringify(w));
console.log(!w2.list.some(x=>x.id===A.me.id)?'ok - a member cannot gift the owner just for being a member':'FAIL member '+JSON.stringify(w2));process.exit(0)})();
