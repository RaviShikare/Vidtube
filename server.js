try{require('fs').readFileSync(require('path').join(__dirname,'.env'),'utf8').split('\n').forEach(l=>{const m=l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2].replace(/^["']|["']$/g,'')})}catch(e){}
const express=require('express'),multer=require('multer'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const nodemailer=(()=>{try{return require('nodemailer')}catch(e){return null}})();
const E=process.env,mailer=nodemailer&&E.SMTP_HOST?nodemailer.createTransport({host:E.SMTP_HOST,port:+E.SMTP_PORT||587,secure:+E.SMTP_PORT===465,auth:{user:E.SMTP_USER,pass:E.SMTP_PASS}}):null;
const smsOn=!!(E.TWILIO_SID&&E.TWILIO_TOKEN&&E.TWILIO_FROM);
async function sendMail(to,subject,text){
  if(!mailer){console.log(`\n[DEV EMAIL -> ${to}] ${subject}\n${text}\n`);return 'dev'}
  try{await mailer.sendMail({from:E.MAIL_FROM||E.SMTP_USER,to,subject,text});return 'sent'}catch(e){console.log('Email error:',e.message);return 'fail'}
}
async function sendSms(to,text){
  if(!smsOn){console.log(`\n[DEV SMS -> ${to}] ${text}\n`);return 'dev'}
  try{const r=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${E.TWILIO_SID}/Messages.json`,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(E.TWILIO_SID+':'+E.TWILIO_TOKEN).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({To:to,From:E.TWILIO_FROM,Body:text})});
    if(!r.ok)console.log('SMS error:',r.status,await r.text());return r.ok?'sent':'fail'}catch(e){console.log('SMS error:',e.message);return 'fail'}
}
const otps=new Map();
const normMob=m=>{m=String(m||'').replace(/[\s-]/g,'');if(!m)return '';if(/^\+\d{8,15}$/.test(m))return m;if(/^\d{10}$/.test(m))return '+91'+m;return null};
function checkFields(o){
  const f={name:str(o.name,60).trim(),email:str(o.email,120).trim().toLowerCase(),city:str(o.city,60).trim(),state:str(o.state,60).trim(),pin:str(o.pin,6).trim(),dob:str(o.dob,10),mobile:normMob(o.mobile)};
  if(!f.name)return {error:'Naam daalein'};
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email))return {error:'Sahi email daalein'};
  const d=new Date(f.dob);if(!/^\d{4}-\d\d-\d\d$/.test(f.dob)||isNaN(d)||d>new Date())return {error:'Sahi date of birth daalein'};
  if((Date.now()-d)/31557600000<13)return {error:'Kam se kam 13 saal umar honi chahiye'};
  if(!f.city||!f.state)return {error:'City aur State daalein'};
  if(!/^\d{6}$/.test(f.pin))return {error:'Pin code 6 digit ka hona chahiye'};
  if(f.mobile===null)return {error:'Sahi mobile number daalein'};
  return {f};
}
const PORT=process.env.PORT||3000,DATA=process.env.DATA_DIR||path.join(__dirname,'data'),UP=path.join(DATA,'uploads'),DBF=path.join(DATA,'db.json');
fs.mkdirSync(UP,{recursive:true});
let db={channels:[],videos:[],comments:[],users:[]};
try{db=JSON.parse(fs.readFileSync(DBF,'utf8'))}catch(e){}
db.users=db.users||[];db.sessions=db.sessions||{};db.posts=db.posts||[];db.searches=db.searches||{};db.lists=db.lists||{};db.feedback=db.feedback||[];
let t;const persist=()=>{clearTimeout(t);t=setTimeout(()=>fs.writeFile(DBF,JSON.stringify(db),()=>{}),300)};
const app=express();app.use(express.json({limit:'100kb'}));
// Session: cookie me secret token (public user-id se alag). Sign out = token delete.
const hs=t=>crypto.createHash('sha256').update(t).digest('hex'),anon=new Map();
function newSession(res,uid,keep){const t=crypto.randomBytes(24).toString('hex'),h=hs(t);keep?(db.sessions[h]=uid,persist()):anon.set(h,uid);
  res.append('Set-Cookie',`vt_sid=${t}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);return h}
app.use('/api',(req,res,next)=>{
  const c=req.headers.cookie||'',m=c.match(/vt_sid=([a-f0-9]{48})/);let uid=m&&(db.sessions[hs(m[1])]||anon.get(hs(m[1])));
  if(uid){req.sidHash=hs(m[1])}
  else{const l=c.match(/vt_uid=([a-f0-9]{32})/),old=l&&db.users.find(u=>u.id===l[1]);uid=old?old.id:crypto.randomBytes(16).toString('hex');
    req.sidHash=newSession(res,uid,!!old);if(l)res.append('Set-Cookie','vt_uid=; Path=/; Max-Age=0')}
  req.uid=uid;next();
});
const up=multer({storage:multer.diskStorage({destination:UP,filename:(q,f,cb)=>cb(null,crypto.randomBytes(12).toString('hex')+(path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g,'')||'.mp4'))}),
  limits:{fileSize:(+process.env.MAX_MB||4000)*1048576},fileFilter:(q,f,cb)=>cb(null,/^video\//.test(f.mimetype)||/\.(mp4|webm|mkv|mov|m4v|3gp)$/i.test(f.originalname))});
const str=(s,n)=>String(s??'').slice(0,n);
const sLast=new Map();
app.post('/api/search-log',(q,r)=>{
  const t=str(q.body?.q,40).trim().toLowerCase().replace(/\s+/g,' ');if(t.length<2)return r.json({ok:1});
  const k=q.uid+'|'+t,now=Date.now();if(now-(sLast.get(k)||0)<3600000)return r.json({ok:1});sLast.set(k,now);
  const e=db.searches[t]||(db.searches[t]={n:0,u:[]}),h=hs(q.uid).slice(0,8);e.n++;e.ts=now;e.u=e.u||[];if(!e.u.includes(h)&&e.u.length<20)e.u.push(h);
  const ks=Object.keys(db.searches);if(ks.length>2000)ks.sort((a,b)=>db.searches[a].n-db.searches[b].n).slice(0,500).forEach(x=>delete db.searches[x]);
  persist();r.json({ok:1});
});
app.get('/api/lists',(q,r)=>r.json(db.lists[q.uid]||{later:[],playlists:[]}));
app.post('/api/lists',(q,r)=>{
  if(!db.users.find(u=>u.id===q.uid))return r.status(401).json({error:'Pehle sign in karein'});
  const o=q.body||{},ids=a=>(Array.isArray(a)?a:[]).filter(x=>typeof x==='string'&&x.length<=40).slice(0,500);
  db.lists[q.uid]={later:ids(o.later),playlists:(Array.isArray(o.playlists)?o.playlists:[]).slice(0,50).map(p=>({id:str(p.id,40),name:str(p.name,60),items:ids(p.items)}))};persist();r.json({ok:1});
});
app.post('/api/profile/update',(q,r)=>{
  const u=db.users.find(x=>x.id===q.uid);if(!u)return r.status(401).json({error:'Pehle sign in karein'});const o=q.body||{},name=str(o.name,60).trim();
  if(name)u.name=name;if(/^\/uploads\/[a-f0-9.a-z]+$/.test(o.photo||''))u.photo=o.photo;persist();r.json({ok:1});
});
app.post('/api/feedback',(q,r)=>{const t=str(q.body?.text,1000).trim();if(!t)return r.status(400).json({error:'Feedback khaali hai'});db.feedback.push({uid:q.uid,text:t,ts:Date.now()});db.feedback=db.feedback.slice(-500);persist();r.json({ok:1})});
app.get('/api/export',(q,r)=>{
  const u=db.users.find(x=>x.id===q.uid);if(!u)return r.status(401).json({error:'Pehle sign in karein'});
  const ch=db.channels.filter(c=>c.owner===q.uid),ids=new Set(ch.map(c=>c.id));
  r.setHeader('Content-Disposition','attachment; filename=vidtube-my-data.json');
  r.json({profile:u,channels:ch,videos:db.videos.filter(v=>ids.has(v.channel)),posts:db.posts.filter(p=>ids.has(p.channel)),comments:db.comments.filter(c=>c.uid===q.uid),lists:db.lists[q.uid]||{}});
});
app.post('/api/account/delete',(q,r)=>{
  const u=db.users.find(x=>x.id===q.uid);if(!u||q.body?.confirm!=='DELETE')return r.status(400).json({error:'DELETE likhkar confirm karein'});
  const ids=new Set(db.channels.filter(c=>c.owner===q.uid).map(c=>c.id)),mv=db.videos.filter(v=>ids.has(v.channel)),vids=new Set(mv.map(v=>v.id));
  mv.forEach(v=>fs.unlink(path.join(UP,path.basename(v.url||'x')),()=>{}));
  db.videos=db.videos.filter(v=>!ids.has(v.channel));db.posts=db.posts.filter(p=>!ids.has(p.channel));db.comments=db.comments.filter(c=>c.uid!==q.uid&&!vids.has(c.video));
  db.channels=db.channels.filter(c=>c.owner!==q.uid);db.videos.forEach(v=>{v.likes=(v.likes||[]).filter(x=>x!==q.uid)});db.channels.forEach(c=>{c.subs=(c.subs||[]).filter(x=>x!==q.uid)});
  db.users=db.users.filter(x=>x.id!==q.uid);delete db.lists[q.uid];Object.keys(db.sessions).forEach(k=>{if(db.sessions[k]===q.uid)delete db.sessions[k]});
  newSession(r,crypto.randomBytes(16).toString('hex'),false);persist();r.json({ok:1});
});
app.get('/api/me',(q,r)=>{const u=db.users.find(x=>x.id===q.uid);r.json({uid:q.uid,user:u?{name:u.name,email:u.email,mobile:u.mobile,dob:u.dob,city:u.city,state:u.state,pin:u.pin,photo:u.photo,ts:u.ts}:null})});
app.post('/api/logout',(q,r)=>{delete db.sessions[q.sidHash];anon.delete(q.sidHash);newSession(r,crypto.randomBytes(16).toString('hex'),false);persist();r.json({ok:1})});
app.post('/api/login/send',async(q,r)=>{
  const email=str(q.body?.email,120).trim().toLowerCase(),u=db.users.find(x=>x.email===email),now=Date.now();
  let o=otps.get(q.uid)||{sent:[]};o.sent=o.sent.filter(t=>now-t<3600000);
  if(o.sent.length&&now-o.sent[o.sent.length-1]<30000)return r.status(429).json({error:'30 second baad dobara try karein'});
  if(o.sent.length>=5)return r.status(429).json({error:'Bahut zyada OTP request. 1 ghante baad try karein'});
  o.sent.push(now);let dev=false;
  if(u){const code=String(crypto.randomInt(0,1000000)).padStart(6,'0');Object.assign(o,{code,login:u.id,email,exp:now+600000,tries:0,ok:false});
    const st=await sendMail(u.email,'VidTube sign in OTP',`VidTube sign in OTP: ${code}. 10 minute tak valid hai. Kisi ko na batayein.`);dev=st==='dev';if(st==='fail'){otps.set(q.uid,o);return r.status(502).json({error:'OTP bhej nahi paye. Email setting check karein'})}}
  otps.set(q.uid,o);r.json({ok:1,dev});
});
app.post('/api/login/verify',(q,r)=>{
  const o=otps.get(q.uid);if(!o||!o.login||Date.now()>o.exp)return r.status(400).json({error:'OTP expire ho gaya, dobara bhejein'});
  if(++o.tries>5){otps.delete(q.uid);return r.status(429).json({error:'Bahut galat try. Naya OTP mangayein'})}
  if(String(q.body?.code||'')!==o.code)return r.status(400).json({error:'Galat OTP'});
  otps.delete(q.uid);anon.delete(q.sidHash);newSession(r,o.login,true);r.json({ok:1});
});
app.get('/api/data',(q,r)=>{
  const mine=new Set(db.channels.filter(c=>c.owner===q.uid).map(c=>c.id)),vids=new Set(db.videos.filter(v=>mine.has(v.channel)).map(v=>v.id)),see=new Set([q.uid]);
  db.channels.filter(c=>mine.has(c.id)).forEach(c=>(c.subs||[]).forEach(u=>see.add(u)));
  db.videos.filter(v=>vids.has(v.id)).forEach(v=>(v.likes||[]).forEach(u=>see.add(u)));
  db.comments.filter(c=>vids.has(c.video)).forEach(c=>see.add(c.uid));
  r.json({channels:db.channels,videos:db.videos,comments:db.comments,posts:db.posts,trending:Object.entries(db.searches).filter(([t,e])=>(e.u||[]).length>=(+process.env.TRENDING_MIN_USERS||1)).sort((a,b)=>b[1].n-a[1].n||b[1].ts-a[1].ts).slice(0,10).map(x=>x[0]),users:db.users.map(u=>({id:u.id,name:u.name,photo:u.photo,ts:u.ts,...(see.has(u.id)?{email:u.email}:{})}))});
});
const upImg=multer({storage:up.storage,limits:{fileSize:3*1048576},fileFilter:(q,f,cb)=>cb(null,/^image\//.test(f.mimetype))});
app.post('/api/photo',upImg.single('file'),(q,r)=>q.file?r.json({url:'/uploads/'+q.file.filename}):r.status(400).json({error:'Sirf image (max 3MB)'}));
app.post('/api/otp/send',async(q,r)=>{
  const c=checkFields(q.body||{});if(c.error)return r.status(400).json(c);const f=c.f,ch=q.body.channel==='sms'?'sms':'email';
  if(db.users.find(u=>u.email===f.email&&u.id!==q.uid))return r.status(409).json({error:'Is email se account pehle se hai'});
  if(db.users.find(u=>u.id===q.uid))return r.status(409).json({error:'Aapka account pehle se bana hua hai'});
  if(ch==='sms'&&!f.mobile)return r.status(400).json({error:'SMS ke liye mobile number daalein'});
  const now=Date.now();let o=otps.get(q.uid)||{sent:[]};o.sent=o.sent.filter(t=>now-t<3600000);
  if(o.sent.length&&now-o.sent[o.sent.length-1]<30000)return r.status(429).json({error:'30 second baad dobara try karein'});
  if(o.sent.length>=5)return r.status(429).json({error:'Bahut zyada OTP request. 1 ghante baad try karein'});
  const code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  Object.assign(o,{code,email:f.email,mobile:f.mobile,exp:now+600000,tries:0,ok:false});o.sent.push(now);otps.set(q.uid,o);
  const msg=`VidTube OTP: ${code}. 10 minute tak valid hai. Kisi ko na batayein.`;
  const st=ch==='sms'?await sendSms(f.mobile,msg):await sendMail(f.email,'VidTube verification OTP',msg);
  if(st==='fail')return r.status(502).json({error:'OTP bhej nahi paye. Server ki email/SMS setting check karein'});
  r.json({ok:1,dev:st==='dev',channel:ch});
});
app.post('/api/otp/verify',(q,r)=>{
  const o=otps.get(q.uid);if(!o||Date.now()>o.exp)return r.status(400).json({error:'OTP expire ho gaya, dobara bhejein'});
  if(++o.tries>5){otps.delete(q.uid);return r.status(429).json({error:'Bahut galat try. Naya OTP mangayein'})}
  if(String(q.body?.code||'')!==o.code)return r.status(400).json({error:'Galat OTP'});
  o.ok=true;o.okExp=Date.now()+900000;r.json({ok:1});
});
app.post('/api/profile',async(q,r)=>{
  const o=q.body||{},old=db.users.find(u=>u.id===q.uid);
  if(old)return r.status(409).json({error:'Account pehle se bana hua hai'});
  const c=checkFields(o);if(c.error)return r.status(400).json(c);const f=c.f,v=otps.get(q.uid);
  if(!v||v.login||!v.ok||Date.now()>v.okExp||v.email!==f.email||v.mobile!==f.mobile)return r.status(403).json({error:'Pehle OTP verify karein'});
  if(db.users.find(u=>u.email===f.email))return r.status(409).json({error:'Is email se account pehle se hai'});
  const photo=/^\/uploads\/[a-f0-9.a-z]+$/.test(o.photo||'')?o.photo:'';
  db.users.push({id:q.uid,...f,photo,ts:Date.now()});otps.delete(q.uid);db.sessions[q.sidHash]=q.uid;anon.delete(q.sidHash);persist();
  const msg=`Namaste ${f.name}! VidTube par aapka account successfully ban gaya hai. Ab aap channel bana kar videos upload kar sakte hain.`;
  const notified={email:await sendMail(f.email,'VidTube: Account create ho gaya ✅',msg)};
  if(f.mobile)notified.sms=await sendSms(f.mobile,msg);
  r.json({ok:1,notified});
});
// ---- ffmpeg: auto compress / mp4 convert (quality same: copy ya CRF 22) ----
const {execFile,spawn}=require('child_process');
let HAS_FF=false;execFile('ffmpeg',['-version'],e=>{HAS_FF=!e;console.log(HAS_FF?'ffmpeg mila: badi videos auto-compress hongi':'ffmpeg nahi mila. Install: pkg install ffmpeg')});
const TARGET=+process.env.TARGET_MB||2000,ABOVE=+process.env.COMPRESS_ABOVE_MB||TARGET,jobs=new Map();let chain=Promise.resolve();
const probe=f=>new Promise(res=>execFile('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,codec_name','-of','json',f],(e,o)=>{try{const j=JSON.parse(o),g=t=>(j.streams.find(s=>s.codec_type===t)||{}).codec_name;res({dur:+j.format.duration||0,v:g('video'),a:g('audio')})}catch(x){res(null)}}));
const ff=(args,dur,job)=>new Promise((res,rej)=>{const p=spawn('ffmpeg',['-y','-nostdin','-v','error','-progress','pipe:1','-nostats',...args]);let err='';
  p.stdout.on('data',d=>{const m=String(d).match(/out_time_(?:us|ms)=(\d+)/g);if(m&&dur)job.pct=Math.min(99,Math.round(+m[m.length-1].split('=')[1]/1e6/dur*100))});
  p.stderr.on('data',d=>err+=d);p.on('close',c=>c===0?res():rej(new Error(err.slice(-200)||'ffmpeg code '+c)));p.on('error',rej)});
const mbOf=f=>fs.statSync(f).size/1048576;
async function runJob(job,inp,pr){
  const out=inp.replace(/\.[^.]*$/,'')+'c.mp4',dur=pr?.dur||0,mb=mbOf(inp),okc=pr&&pr.v==='h264'&&(!pr.a||['aac','mp3'].includes(pr.a));
  const enc=['-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart'];
  job.state='running';
  try{
    if(okc&&mb<=ABOVE)await ff(['-i',inp,'-c','copy','-movflags','+faststart',out],dur,job);          // lossless, bas mp4 container
    else{
      await ff(['-i',inp,...enc.slice(0,4),'-crf','22',...enc.slice(4),out],dur,job);                    // visually same quality
      if(mbOf(out)>TARGET&&dur){job.msg='(2000 MB ke andar laa rahe hain)';job.pct=0;const vb=Math.max(200000,Math.floor(TARGET*.95*8388608/dur)-128000);
        await ff(['-i',inp,'-c:v','libx264','-b:v',String(vb),'-maxrate',String(Math.floor(vb*1.15)),'-bufsize',String(vb*2),...enc.slice(2),out],dur,job)}
    }
    if(mbOf(out)>TARGET)throw new Error('Compress ke baad bhi '+TARGET+' MB se badi hai');
    job.size=fs.statSync(out).size;job.url='/uploads/'+path.basename(out);job.pct=100;job.state='done';fs.unlink(inp,()=>{});
  }catch(e){console.log('Compress error:',e.message);fs.unlink(inp,()=>{});fs.unlink(out,()=>{});job.state='error';job.error='Compress fail: '+e.message.slice(0,120)}
}
app.post('/api/upload',up.single('file'),async(q,r)=>{
  if(!db.users.find(u=>u.id===q.uid)){if(q.file)fs.unlink(q.file.path,()=>{});return r.status(401).json({error:'Pehle sign in karein'})}
  if(!q.file)return r.status(400).json({error:'Sirf video file allowed'});
  const f=q.file,mb=f.size/1048576,ext=path.extname(f.filename).toLowerCase();
  if(!HAS_FF){if(mb>TARGET){fs.unlink(f.path,()=>{});return r.status(413).json({error:`File ${TARGET} MB se badi hai. Compress ke liye Termux me: pkg install ffmpeg`})}return r.json({url:'/uploads/'+f.filename,size:f.size})}
  const pr=await probe(f.path),okc=pr&&pr.v==='h264'&&(!pr.a||['aac','mp3'].includes(pr.a));
  if(ext==='.mp4'&&okc&&mb<=ABOVE)return r.json({url:'/uploads/'+f.filename,size:f.size});
  const id=crypto.randomBytes(8).toString('hex'),job={id,uid:q.uid,state:'queued',pct:0};jobs.set(id,job);
  chain=chain.then(()=>runJob(job,f.path,pr)).catch(()=>{});r.json({job:id});
});
app.get('/api/job/:id',(q,r)=>{const j=jobs.get(q.params.id);if(!j||j.uid!==q.uid)return r.status(404).json({error:'Job nahi mila (server restart hua?). Dobara upload karein'});r.json({state:j.state,pct:j.pct,msg:j.msg,url:j.url,size:j.size,error:j.error})});
app.post('/api/save/:col',(q,r)=>{
  const col=q.params.col,o=q.body||{};
  if(!db[col]||!o.id||typeof o.id!=='string'||o.id.length>40)return r.status(400).json({error:'bad'});
  const old=db[col].find(x=>x.id===o.id);let n;
  if(!db.users.find(u=>u.id===q.uid))return r.status(401).json({error:'Pehle sign up karein'});
  if(col==='channels'){
    if(old){
      old.subs=old.subs||[];old.subAt=old.subAt||{};const had=old.subs.includes(q.uid),want=(o.subs||[]).includes(q.uid);
      if(want&&!had){old.subs.push(q.uid);old.subAt[q.uid]=Date.now()}if(!want&&had){old.subs=old.subs.filter(u=>u!==q.uid);delete old.subAt[q.uid]}
      if(old.owner===q.uid){old.name=str(o.name,60)||old.name;if(typeof o.desc==='string')old.desc=str(o.desc,500);
        if(typeof o.handle==='string'&&o.handle.toLowerCase()!==old.handle){const hd=o.handle.toLowerCase();
          if(!/^[a-z0-9_.]{3,30}$/.test(hd)||db.channels.some(c=>c.id!==old.id&&c.handle===hd))return r.status(409).json({error:'Handle invalid hai ya pehle se liya hua hai (3-30 akshar: a-z 0-9 _ .)'});old.handle=hd}}
      return persist(),r.json({ok:1});
    }
    const slug=str(o.name,30).toLowerCase().replace(/[^a-z0-9]/g,'')||'channel';let hd;do{hd=slug+crypto.randomInt(1000,9999)}while(db.channels.some(c=>c.handle===hd));
    n={id:o.id,name:str(o.name,60),owner:q.uid,subs:[],subAt:{},created:Date.now(),handle:hd,desc:''};
  }else if(col==='videos'){
    if(old){
      old.likes=old.likes||[];old.likeAt=old.likeAt||{};const had=old.likes.includes(q.uid),want=(o.likes||[]).includes(q.uid);
      if(want&&!had){old.likes.push(q.uid);old.likeAt[q.uid]=Date.now()}if(!want&&had){old.likes=old.likes.filter(u=>u!==q.uid);delete old.likeAt[q.uid]}
      if(o.views>old.views&&o.views-old.views<=1)old.views=o.views;
      if(db.channels.find(c=>c.id===old.channel)?.owner===q.uid){old.title=str(o.title,120)||old.title;old.desc=str(o.desc,2000)}
      return persist(),r.json({ok:1});
    }
    if(!db.channels.find(c=>c.id===o.channel&&c.owner===q.uid))return r.status(403).json({error:'Apna channel banayein'});
    if(!/^\/uploads\/[a-f0-9.a-z]+$/.test(o.url||''))return r.status(400).json({error:'video file nahi mili'});
    n={id:o.id,title:str(o.title,120),desc:str(o.desc,2000),url:o.url,channel:o.channel,views:0,likes:[],likeAt:{},ts:Date.now(),name:str(o.name,100),size:+o.size||0,cat:['music','gaming','movies','podcasts','other'].includes(o.cat)?o.cat:'other',short:!!o.short};
  }else if(col==='posts'){
    const ch=db.channels.find(c=>c.owner===q.uid);if(!ch||old)return r.status(403).json({error:'Post ke liye channel chahiye'});
    if(!str(o.text,1000).trim())return r.status(400).json({error:'Post khaali hai'});
    n={id:o.id,channel:ch.id,text:str(o.text,1000),ts:Date.now()};
  }else{
    if(old)return r.status(403).json({error:'edit nahi'});
    n={id:o.id,video:str(o.video,40),by:str(o.by,40),uid:q.uid,text:str(o.text,1000),ts:Date.now()};
  }
  old?Object.assign(old,n):db[col].push(n);persist();r.json({ok:1});
});
app.use('/uploads',express.static(UP,{maxAge:'30d'}));
app.get('/ads.txt',(q,r)=>r.type('text/plain').send(process.env.ADSENSE_PUB_ID?`google.com, ${process.env.ADSENSE_PUB_ID.replace('ca-','')}, DIRECT, f08c47fec0942fa0\n`:''));
app.use(express.static(path.join(__dirname,'public')));
app.use((err,q,r,n)=>{
  console.log('Error:',err.code||'',err.message);
  const big=err.code==='LIMIT_FILE_SIZE';
  r.status(big?413:500).json({error:big?`File bahut badi hai (max ${process.env.MAX_MB||4000} MB)`:err.code==='ENOSPC'?'Phone me storage khatam ho gaya':'Server error: '+(err.message||err.code||'')});
});
app.listen(PORT,()=>console.log('VidTube chal raha hai: http://localhost:'+PORT));
