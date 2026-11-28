// ===================== Round 4: real sound samples, longer gift shows, fire slam, theme preview, draw pile =====================
// ---------- Recorded-style samples (dog, donkey, agal, fire slam) ----------
const SAMPLES={dog:'__SND_dog__',donkey:'__SND_donkey__',agal:'__SND_agal__',slam:'__SND_slam__'};
const SBUF={},SVOL={dog:1,donkey:.8,agal:1,slam:1};
function sampleDecode(name){if(!SND.ctx)return Promise.resolve(null);if(SBUF[name]&&SBUF[name].ctx===SND.ctx)return SBUF[name].p;
  const bin=atob(SAMPLES[name]),u=new Uint8Array(bin.length);for(let k=0;k<bin.length;k++)u[k]=bin.charCodeAt(k);
  const p=new Promise(res=>{try{SND.ctx.decodeAudioData(u.buffer,b=>res(b),()=>res(null))}catch(e){res(null)}});SBUF[name]={ctx:SND.ctx,p};return p}
function playSample(name,delay=0,vol=1){if(!SND.ok())return;const at=SND.ctx.currentTime+delay;sampleDecode(name).then(b=>{if(!b||!SND.ok())return;
  const c=SND.ctx,s=c.createBufferSource(),g=c.createGain();s.buffer=b;g.gain.value=(SVOL[name]||1)*vol;s.connect(g).connect(c.destination);s.start(Math.max(at,c.currentTime))})}
// Decode early, on the first tap, so the first gift plays on time
document.addEventListener('pointerdown',function pre(){setTimeout(()=>{if(SND.ctx){Object.keys(SAMPLES).forEach(sampleDecode);document.removeEventListener('pointerdown',pre,true)}},300)},true);

const _gsX=giftSound;giftSound=function(id){if(SAMPLES[id]&&id!=='slam'){playSample(id);return}_gsX(id)};

// ---------- Gifts: a longer show, choreographed to the sound ----------
const SHOW={
  dog:{hits:[0,.32],word:['هاو!','Woof!'],dur:3000},
  donkey:{hits:[.36,1.31,2.31],word:['هيييء هااا','Hee-haw!'],dur:4200},
  agal:{hits:[.2,.7,1.22],word:['طاخ!','Whack!'],dur:3200}};
function popWord(txt,at,color){const w=addFx(txt,'gword',at);w.style.color=color||'#fff';
  w.animate([{transform:'translate(-50%,-50%) scale(.3) rotate(-8deg)',opacity:0},{transform:'translate(-50%,-90%) scale(1.25) rotate(-4deg)',opacity:1,offset:.25},{transform:'translate(-50%,-140%) scale(1) rotate(-4deg)',opacity:0}],{duration:650,easing:'ease-out'}).onfinish=()=>w.remove()}
function shakeSeat(to){const tw=document.querySelector(`[data-seat="${to}"] .tilewrap`)||document.querySelector(`[data-seat="${to}"] .who`);if(tw){tw.classList.remove('hitshake');void tw.offsetWidth;tw.classList.add('hitshake')}}
function trollShow(id,to,b){const sh=SHOW[id],ms=x=>x*1000;playSample(id);
  if(id==='agal'){
    // The agal swings down on the player's head three times
    const ag=addFx(GIFT_SVG.agal,'gagal',{x:b.x,y:b.y});const sx=b.x>$('table').clientWidth/2?-1:1;
    const kf=[];sh.hits.forEach((h,k)=>{const o=h/(sh.dur/1000);kf.push({transform:`translate(-50%,-50%) translate(${46*sx}px,-70px) rotate(${-75*sx}deg) scale(1.2)`,offset:Math.max(0,o-.06)},{transform:`translate(-50%,-50%) translate(${4*sx}px,-26px) rotate(${(k===2?18:10)*sx}deg) scale(${k===2?1.6:1.4})`,offset:o})});
    kf.unshift({transform:`translate(-50%,-50%) translate(${46*sx}px,-90px) rotate(${-75*sx}deg) scale(.6)`,opacity:0,offset:0});kf.push({transform:'translate(-50%,-50%) translate(0,-26px) rotate(0) scale(1.2)',opacity:1,offset:.85},{transform:'translate(-50%,-50%) translate(0,-40px) scale(1)',opacity:0,offset:1});
    ag.animate(kf,{duration:sh.dur/ANIM,easing:'linear'}).onfinish=()=>ag.remove();
    sh.hits.forEach((h,k)=>setTimeout(()=>{shakeSeat(to);if(to===0||(S&&S.players[to]&&S.players[to].human))buzz(k===2?[70]:[40]);
      popWord(LANG==='ar'?sh.word[0]:sh.word[1],{x:b.x+(k-1)*22,y:b.y-50},'#ffd84a');
      const r=addFx('','slapring',b);r.animate([{transform:'translate(-50%,-50%) scale(.3)',opacity:1},{transform:`translate(-50%,-50%) scale(${k===2?2.6:1.8})`,opacity:0}],{duration:420/ANIM}).onfinish=()=>r.remove();
      const st=addFx('','stars3',{x:b.x,y:b.y-34});st.animate([{transform:'translate(-50%,-50%) rotate(0) scale(.5)',opacity:1},{transform:'translate(-50%,-50%) rotate(200deg) scale(1.2)',opacity:0}],{duration:900/ANIM}).onfinish=()=>st.remove()},ms(h)));
    return}
  // Dog and donkey: a big animal pops up next to the player and jumps on every bark / bray
  const p=addFx(GIFT_SVG[id],'giftpop gbig',{x:b.x,y:b.y-6});
  const D=sh.dur/1000,kf=[{transform:'translate(-50%,-50%) scale(.3) rotate(-18deg)',opacity:0,offset:0},{transform:'translate(-50%,-50%) scale(1.5) rotate(4deg)',opacity:1,offset:.06}];
  sh.hits.forEach((h,k)=>{const o=Math.min(.9,h/D+.005);kf.push({transform:`translate(-50%,-50%) scale(1.45) rotate(${k%2?-5:5}deg)`,offset:Math.max(.07,o-.01)},{transform:`translate(-50%,-62%) scale(1.75) rotate(${k%2?8:-8}deg)`,offset:Math.min(.92,o+.035)},{transform:'translate(-50%,-50%) scale(1.45) rotate(0)',offset:Math.min(.93,o+.09)})});
  kf.sort((a,c)=>a.offset-c.offset);kf.push({transform:'translate(-50%,-50%) scale(1.45)',opacity:1,offset:.94},{transform:'translate(-50%,-80%) scale(1)',opacity:0,offset:1});
  p.animate(kf,{duration:sh.dur/ANIM,easing:'ease-out'}).onfinish=()=>p.remove();
  sh.hits.forEach((h,k)=>setTimeout(()=>{shakeSeat(to);popWord(LANG==='ar'?sh.word[0]:sh.word[1],{x:b.x+(k%2?28:-28),y:b.y-62},id==='dog'?'#fff':'#ffe08a')},ms(h)))}
const PARTS={rose:['<svg viewBox="0 0 10 10" width="12" height="12"><ellipse cx="5" cy="5" rx="5" ry="3" fill="#d81b3c"/></svg>',14],
  heart:['<svg viewBox="0 0 64 64" width="16" height="16"><path d="M32 56 C10 40 6 28 12 18 C18 9 29 11 32 20 C35 11 46 9 52 18 C58 28 54 40 32 56Z" fill="#e0284a"/></svg>',12],
  crown:['<svg viewBox="0 0 10 10" width="10" height="10"><path d="M5 0L6.2 3.8 10 5 6.2 6.2 5 10 3.8 6.2 0 5 3.8 3.8z" fill="#ffd54a"/></svg>',18,110],
  tomato:['<svg viewBox="0 0 10 10" width="9" height="9"><circle cx="5" cy="5" r="4" fill="#e23a2a"/></svg>',12,60],
  egg:['<svg viewBox="0 0 10 10" width="9" height="9"><circle cx="5" cy="5" r="4" fill="#f6b71b"/></svg>',12,60]};
sendGift=function(from,to,id,free){const g=GIFTS.find(x=>x.id===id);if(!g||!S)return;
  if(!free){if(WAL.tokens<g.cost)return;WAL.tokens-=g.cost;saveWal()}
  const a=seatPt(from),b=seatPt(to);if(!b)return;SND.ok()&&SND.hit(SND.ctx.currentTime,{f:1500,f2:2600,q:1.5,gain:.12,attack:.12,decay:.3});
  arcFly(`<div style="width:58px;height:58px">${GIFT_SVG[id]}</div>`,a||b,b,1000,()=>{if(!S)return;
    if(SHOW[id])trollShow(id,to,b);
    else{giftSound(id);if(g.troll&&(to===0))buzz([30,40,30]);
      const art=SPLAT[id]||GIFT_SVG[id];const p=addFx(art,'giftpop gbig',{x:b.x,y:b.y});if(SPLAT[id])p.style.width=p.style.height='96px';
      const k=SPLAT[id]?[{transform:'translate(-50%,-50%) scale(.3)',opacity:1},{transform:'translate(-50%,-50%) scale(1.2)',offset:.1},{transform:'translate(-50%,-50%) scale(1)',offset:.8},{transform:'translate(-50%,-40%) scale(1)',opacity:0}]
        :g.troll?[{transform:'translate(-50%,-50%) scale(.4) rotate(-20deg)'},{transform:'translate(-50%,-50%) scale(1.7) rotate(10deg)',offset:.12},{transform:'translate(-50%,-50%) scale(1.4) rotate(-8deg)',offset:.25},{transform:'translate(-50%,-50%) scale(1.5) rotate(8deg)',offset:.38},{transform:'translate(-50%,-50%) scale(1.4) rotate(-5deg)',offset:.5},{transform:'translate(-50%,-50%) scale(1.4)',offset:.88},{transform:'translate(-50%,-80%) scale(1)',opacity:0}]
        :[{transform:'translate(-50%,-50%) scale(.4)'},{transform:'translate(-50%,-50%) scale(1.6)',offset:.15},{transform:'translate(-50%,-55%) scale(1.4)',offset:.5},{transform:'translate(-50%,-50%) scale(1.45)',offset:.88},{transform:'translate(-50%,-90%) scale(1)',opacity:0}];
      p.animate(k,{duration:3600/ANIM,easing:'ease-out'}).onfinish=()=>p.remove();
      if(g.troll)setTimeout(()=>shakeSeat(to),200)}
    const pr=PARTS[id];if(pr&&typeof particles==='function'){particles(b,pr[0],pr[1],pr[2]);setTimeout(()=>S&&particles(b,pr[0],pr[1],pr[2]),900)}
    if(GIFT_DECOR[id]){S.decor=S.decor||{};S.decor[to]={id,until:Date.now()+9000};render();setTimeout(()=>{if(S)render()},9100)}
    void 0 /* no message for gifts: the gift itself says it */});
  if(from===0)log(L(`You sent ${S.players[to].name} a ${g.en.toLowerCase()}.`,`أرسلت ${g.ar} لـ${S.players[to].name}.`));
  else log(L(`${S.players[from].name} sent ${S.players[to].human?'you':S.players[to].name} a ${g.en.toLowerCase()}.`,`${S.players[from].name} ${V(S.players[from],'أرسلت','أرسل','أرسلت')} ${g.ar} لـ${(S.players[to].human&&!window.NET_ON)?'ك':S.players[to].name}.`));
  render()};

// ---------- 🔥 Fire slam: a real event ----------
const FLAME_SVG='<svg viewBox="0 0 100 160"><defs><radialGradient id="fsg" cx=".5" cy=".85" r=".8"><stop offset="0" stop-color="#fff7c2"/><stop offset=".35" stop-color="#ffc533"/><stop offset=".7" stop-color="#ff6a1a"/><stop offset="1" stop-color="#c41d0c"/></radialGradient></defs>'+
  '<path class="f1" d="M50 4c10 26 34 40 34 82 0 34-16 66-34 70-18-4-34-36-34-70 0-22 10-34 16-48 2 14 8 18 12 20-2-22 2-38 6-54z" fill="url(#fsg)"/>'+
  '<path class="f2" d="M50 56c6 16 20 26 20 50 0 22-10 42-20 46-10-4-20-24-20-46 0-12 6-20 10-28 2 8 4 10 6 12-1-14 2-24 4-34z" fill="#fff1a8" opacity=".9"/></svg>';
fireSlam=function(i,quiet){ensureStack();const at=stackAt||groundPt();const land=380*ANIM;
  setTimeout(()=>playSample('slam'),Math.max(0,land-220));
  if(i===0||(S&&S.players[i]&&S.players[i].human))setTimeout(()=>buzz([90,40,140]),land);
  setTimeout(()=>{if(!at)return;
    const sc=addFx('','scorch',at);sc.animate([{opacity:0,transform:'translate(-50%,-50%) scale(.4)'},{opacity:.85,transform:'translate(-50%,-50%) scale(1)',offset:.08},{opacity:.85,offset:.7},{opacity:0,transform:'translate(-50%,-50%) scale(1.05)'}],{duration:5000/ANIM}).onfinish=()=>sc.remove();
    const fl=addFx(FLAME_SVG,'flamecol',at);fl.animate([{transform:'translate(-50%,-92%) scale(.2,.1)',opacity:0},{transform:'translate(-50%,-92%) scale(1.25,1.4)',opacity:1,offset:.12},{transform:'translate(-50%,-92%) scale(1.05,1.15)',offset:.3},{transform:'translate(-50%,-92%) scale(1.15,1.25)',offset:.5},{transform:'translate(-50%,-92%) scale(1,1.05)',opacity:.9,offset:.75},{transform:'translate(-50%,-110%) scale(.6,.5)',opacity:0}],{duration:1600/ANIM,easing:'ease-out'}).onfinish=()=>fl.remove();
    [0,140].forEach(d=>setTimeout(()=>{const r=addFx('','firering',at);r.animate([{transform:'translate(-50%,-50%) scale(.2)',opacity:1},{transform:'translate(-50%,-50%) scale(5)',opacity:0}],{duration:750/ANIM,easing:'cubic-bezier(.1,.7,.3,1)'}).onfinish=()=>r.remove()},d));
    for(let k=0;k<34;k++){const e=addFx('','ember',at),a=-Math.PI/2+(Math.random()-.5)*Math.PI*1.6,d=70+Math.random()*170;e.style.scale=(.6+Math.random()*1.1).toFixed(2);
      e.animate([{transform:'translate(0,0)',opacity:1},{transform:`translate(${Math.cos(a)*d}px,${Math.sin(a)*d-40}px)`,opacity:0}],{duration:(700+Math.random()*700)/ANIM,easing:'cubic-bezier(.1,.8,.3,1)'}).onfinish=()=>e.remove()}
    const t=addFx(LANG==='ar'?'صفقة نار!':'FIRE SLAM!','firetext',{x:at.x,y:at.y-96});t.animate([{transform:'translate(-50%,-50%) scale(3) rotate(-10deg)',opacity:0},{transform:'translate(-50%,-50%) scale(.95) rotate(-6deg)',opacity:1,offset:.15},{transform:'translate(-50%,-50%) scale(1.05) rotate(-6deg)',offset:.3},{transform:'translate(-50%,-50%) scale(1) rotate(-6deg)',opacity:1,offset:.75},{transform:'translate(-50%,-90%) scale(1.1) rotate(-6deg)',opacity:0}],{duration:1700/ANIM,easing:'ease-out'}).onfinish=()=>t.remove();
    const v=document.createElement('div');v.className='firevig';document.body.appendChild(v);v.animate([{opacity:0},{opacity:1,offset:.1},{opacity:0}],{duration:1100/ANIM}).onfinish=()=>v.remove();
    const app=$('app');app.classList.remove('quake1','quake3','quakeF');void app.offsetWidth;app.classList.add('quakeF');setTimeout(()=>app.classList.remove('quakeF'),900);
    if(!quiet&&i!==0)say(i,'🔥')},land)};
// While armed, your hand glows with fire so you know the next card is a slam
const _slamIconX=slamIcon;slamIcon=function(){_slamIconX();document.documentElement.classList.toggle('slam-armed',!!slamArmed)};
if(typeof FLAME!=='undefined'&&$('slamBtn'))slamIcon();
// Arm sound: a burner igniting
document.addEventListener('click',e=>{if(e.target.closest('#slamBtn')&&slamArmed&&SND.ok()){const t=SND.ctx.currentTime;SND.hit(t,{type:'lowpass',f:900,gain:.5,attack:.05,decay:.45});SND.hit(t,{f:2500,q:.7,gain:.15,attack:.02,decay:.3})}});

// ---------- Draw pile: shows how many are left; the last five are laid out one by one ----------
function drawPileUI(){const dr=$('drawrow');if(!dr||!S)return;const n=S.draw.length,st=dr.querySelector('.stack');if(!st)return;
  const key=n<=5?'n'+n:'L'+Math.min(6,2+Math.ceil(n/40));if(st.dataset.k!==key){st.dataset.k=key;
    const layers=n<=5?n:Math.min(6,2+Math.ceil(n/40));st.innerHTML=Array.from({length:layers},(_,k)=>`<div class="cardback" style="--k:${layers-1-k}"></div>`).join('')}
  dr.classList.toggle('low',n>0&&n<=5);dr.style.setProperty('--n',n);dr.classList.toggle('none',n===0);
  let b=dr.querySelector('.dcnt');if(!b){b=document.createElement('div');b.className='dcnt';dr.appendChild(b)}
  b.innerHTML=n===0?L('Empty','خلصت'):n<=5?`${L('Last','آخر')} <b>${n}</b>`:`<b>${n}</b>`}
const _rDP=render;render=function(){_rDP();try{drawPileUI()}catch(e){}};

// ---------- Theme preview: see the real table before you pick or buy ----------
let tpv=null;
function tpvBar(){let bar=$('tpvBar');if(!bar){bar=document.createElement('div');bar.id='tpvBar';document.body.appendChild(bar)}
  const x=THEMES.find(z=>z.id===tpv.id),own=x.cost===0||WAL.owned.includes(x.id),inUse=WAL.theme===x.id;bar.dir=LANG==='ar'?'rtl':'ltr';
  bar.innerHTML=`<button type="button" class="tpvnav" data-tpvnav="-1" aria-label="previous">‹</button>
    <div class="tpvname"><b>${L(x.en,x.ar)}</b><small>${inUse?L('In use','مستخدم الحين'):own?L('Free / owned','مجاني / عندك'):`<i class="cn"></i> ${x.cost}`}</small></div>
    <button type="button" class="tpvnav" data-tpvnav="1" aria-label="next">›</button>
    <div class="tpvact">${inUse?`<button type="button" class="tpvgo" data-tpvdone="1">${L('Done','تم')} ✓</button>`:own?`<button type="button" class="tpvgo" data-tpvuse="1">${L('Use this theme','استخدم هالثيم')}</button>`:
      `<button type="button" class="tpvgo" data-tpvbuy="1" ${WAL.tokens<x.cost?'disabled':''}>${WAL.tokens<x.cost?L('Not enough tokens','توكنزك ما تكفي'):L('Buy for ','اشترِ بـ ')+x.cost}</button>`}
      <button type="button" class="pill" data-tpvback="1">${L('Back','رجوع')}</button></div>`;bar.hidden=false}
function tpvDemo(on){const g=$('ground');if(!g||S)return;if(on){g.innerHTML=[{id:-1,r:'A',s:'♠'},{id:-2,r:'7',s:'♥'},{id:-3,r:'K',s:'♦'}].map((c,k)=>cardHTML(c,'',`style="--tilt:${k*3-3}deg"`)).join('');g.classList.add('tpvdemo')}else{g.innerHTML='';g.classList.remove('tpvdemo')}}
function tpvShow(id){if(!tpv)tpv={fromSetup:!$('setup').hidden};tpv.id=id;themeTry=WAL.theme===id?null:id;applySkin();
  document.documentElement.classList.add('tpv');$('shopSheet').hidden=true;if(tpv.fromSetup)$('setup').hidden=true;tpvDemo(true);if(S)render();tpvBar()}
function tpvEnd(reopen){const fs=tpv&&tpv.fromSetup;tpv=null;themeTry=null;applySkin();document.documentElement.classList.remove('tpv');const bar=$('tpvBar');if(bar)bar.hidden=true;tpvDemo(false);
  if(fs){$('setup').hidden=false;refreshThemeBtn()}if(S)render();if(reopen){openShop('skins')}}
function refreshThemeBtn(){const b=$('themeBtn');if(!b)return;const th=THEMES.find(x=>x.id===WAL.theme)||THEMES[0];b.innerHTML=`${themePrev(th.id)}<span><b>${L(th.en,th.ar)}</b><small>${L('Table & cards','الثيمات والورق')}</small></span>`}
window.addEventListener('click',e=>{const t=e.target.closest('#shop [data-tpick],#tpvBar button');if(!t)return;e.stopImmediatePropagation();e.preventDefault();
  if(t.dataset.tpick)return tpvShow(t.dataset.tpick);
  /* round 224: a second tap on the preview bar after the preview had already closed (a quick double tap) crashed with "tpv.id" */
  if(!tpv){try{const b=$('tpvBar');if(b)b.hidden=true}catch(e){}return}
  if(t.dataset.tpvnav){const i=THEMES.findIndex(z=>z.id===tpv.id),n=THEMES.length;return tpvShow(THEMES[(i+ +t.dataset.tpvnav+n)%n].id)}
  if(t.dataset.tpvback)return tpvEnd(true);
  if(t.dataset.tpvdone)return tpvEnd(false);
  const x=THEMES.find(z=>z.id===tpv.id);
  if(t.dataset.tpvbuy){if(WAL.tokens<x.cost)return;WAL.tokens-=x.cost;WAL.owned.push(x.id);toast(L(`${x.en} unlocked`,`انفتح لك ثيم ${x.ar}`))}
  WAL.theme=x.id;saveWal();tpvEnd(false);toast(L(`Theme: ${x.en}`,`الثيم: ${x.ar}`))},true);

(function extrasCSS(){const st=document.createElement('style');st.textContent=`
.acc-lantern2{left:3%;top:0;width:calc(var(--W) * .09)}
.gbig{width:84px!important;height:84px!important}
.gword{position:absolute;z-index:61;font-weight:900;font-size:26px;white-space:nowrap;-webkit-text-stroke:1.5px #1b120d;text-shadow:0 3px 0 #1b120d,0 0 14px rgba(0,0,0,.6);pointer-events:none}
.gagal{position:absolute;width:110px;height:110px;z-index:61;filter:drop-shadow(0 0 3px #fff) drop-shadow(0 0 8px rgba(255,255,255,.7)) drop-shadow(0 6px 6px rgba(0,0,0,.55));pointer-events:none}.gagal svg{width:100%;height:100%}
.slapring{position:absolute;width:70px;height:70px;border-radius:50%;border:5px solid #ffdf4a;box-shadow:0 0 16px #ff8a1f;z-index:59;pointer-events:none}
.stars3{position:absolute;width:70px;height:30px;z-index:61;pointer-events:none;background:radial-gradient(circle at 15% 50%,#ffe14a 0 5px,transparent 6px),radial-gradient(circle at 50% 30%,#fff 0 4px,transparent 5px),radial-gradient(circle at 85% 55%,#ffe14a 0 5px,transparent 6px)}
.scorch{position:absolute;width:190px;height:150px;border-radius:50%;z-index:0;pointer-events:none;background:radial-gradient(ellipse,rgba(20,8,2,.75) 0 30%,rgba(60,20,5,.45) 50%,rgba(255,110,20,.18) 62%,transparent 72%);mix-blend-mode:multiply}
.flamecol{position:absolute;width:150px;height:230px;z-index:58;pointer-events:none;transform-origin:50% 92%;filter:drop-shadow(0 0 24px rgba(255,120,20,.9))}.flamecol svg{width:100%;height:100%}
.flamecol .f1{transform-origin:50% 95%;animation:flk .12s ease-in-out infinite alternate}.flamecol .f2{transform-origin:50% 95%;animation:flk .09s ease-in-out infinite alternate-reverse}
@keyframes flk{from{transform:scale(1,1) skewX(-3deg)}to{transform:scale(.94,1.06) skewX(3deg)}}
.firering{position:absolute;width:70px;height:70px;border-radius:50%;z-index:57;pointer-events:none;border:6px solid #ff8a1f;box-shadow:0 0 22px 6px rgba(255,90,20,.85),inset 0 0 18px rgba(255,220,90,.9)}
.firetext{position:absolute;z-index:62;font-weight:900;font-size:44px;white-space:nowrap;pointer-events:none;background:linear-gradient(180deg,#fff6b0 0 25%,#ffb21f 55%,#e2341a 90%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:2px #3a0d02;filter:drop-shadow(0 0 14px rgba(255,100,20,.95)) drop-shadow(0 4px 0 #3a0d02)}
.firevig{position:fixed;inset:0;z-index:56;pointer-events:none;background:radial-gradient(ellipse at center,transparent 35%,rgba(255,90,10,.35) 70%,rgba(160,20,0,.6))}
#app.quakeF{animation:qF .8s cubic-bezier(.3,.6,.4,1)}
@keyframes qF{8%{transform:translate(-14px,8px) rotate(-1deg)}18%{transform:translate(12px,-10px) rotate(.9deg)}30%{transform:translate(-10px,7px) rotate(-.6deg)}44%{transform:translate(8px,-5px)}60%{transform:translate(-5px,3px)}78%{transform:translate(2px,-1px)}}
html.slam-armed #myrow .hand .card{box-shadow:0 0 0 2px #ffb02e,0 0 14px 3px rgba(255,90,20,.85)!important;animation:flicker .45s ease-in-out infinite alternate}
.drawrow .stack .cardback{transform:translate(calc(var(--k,0) * 1.6px),calc(var(--k,0) * 1.6px))!important}
.drawrow .dcnt{margin-top:3px;background:rgba(0,0,0,.65);color:#fff;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:800;line-height:1.5;box-shadow:0 0 0 1px rgba(255,255,255,.25);white-space:nowrap}
.drawrow .dcnt b{font-family:var(--digit,inherit);font-size:13px;color:#ffd779}
.drawrow.low .stack{width:auto;display:flex;height:auto;direction:ltr}
.drawrow.low{transform:translateX(calc((var(--n,1) - 1) * var(--W) * -.045))!important}
.drawrow.low .stack .cardback{position:relative;transform:none!important;margin-inline-start:calc(var(--cw) * -.55);rotate:calc((var(--k) - 2) * 6deg);transform-origin:50% 120%}
.drawrow.low .stack .cardback:first-child{margin-inline-start:0}
.drawrow.low .dcnt{background:#c0261b;animation:lowp 1s ease-in-out infinite alternate}
@keyframes lowp{to{box-shadow:0 0 0 2px #ffd779,0 0 12px #ff5a2a}}
.drawrow.none .stack{width:calc(var(--W) * .088);height:calc(var(--W) * .125);border:2px dashed rgba(255,255,255,.45);border-radius:6px}
html.tpv #shopSheet,html.tpv #setup{display:none!important}
#tpvBar{position:fixed;left:8px;right:8px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:70;display:grid;grid-template-columns:44px 1fr 44px;grid-template-rows:auto auto;gap:8px;align-items:center;padding:10px;border-radius:18px;background:rgba(18,12,8,.88);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.5),0 0 0 1px rgba(255,215,120,.35);max-width:520px;margin:0 auto}
#tpvBar[hidden]{display:none}
.tpvnav{height:44px;border-radius:12px;border:0;background:rgba(255,255,255,.12);color:#fff;font-size:28px;line-height:1}
.tpvname{text-align:center;display:flex;flex-direction:column}.tpvname b{font-size:18px}.tpvname small{opacity:.8;font-size:12px}
.tpvact{grid-column:1/-1;display:flex;gap:8px}.tpvgo{flex:1;height:44px;border-radius:12px;border:0;font-weight:900;font-size:15px;background:linear-gradient(180deg,#ffd76a,#e0a92e);color:#2a1a05}
.tpvgo[disabled]{opacity:.5}.tpvact .pill{height:44px}
#ground.tpvdemo{display:flex;gap:8px;justify-content:center;align-items:center}
@media (prefers-reduced-motion:reduce){.flamecol .f1,.flamecol .f2,html.slam-armed #myrow .hand .card,.drawrow.low .dcnt{animation:none}}
`;document.head.appendChild(st)})();
