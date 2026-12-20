// Run with node family-server.cjs --lan for a shared demo on the same Wi-Fi.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
}
const lan = args.includes('--lan');
const port = Number(option('--port', 4178));
const suffix = crypto.createHash('sha256').update(__dirname).digest('hex').slice(0, 12);
const directory = option('--data-dir', path.join(os.tmpdir(), 'xiaohe-family-' + suffix + '-' + port));
const stateFile = path.join(directory, 'family.json');
const htmlPath = path.join(__dirname, 'index.html');
const seedPinIds = new Set(['pin-cups', 'pin-desk', 'pin-toys']);
const remoteState=require('./remote/state.js');
const remote=remoteState.create();
const actionFields = {
  remote:['action','version','text','scope','note','session'],
  message: ['text','to','targets'], share: [], assign: ['name','rule','text','owner','privacy','timing','room','question'],
  say:['text','card','targets','proposal','nameNext','roomNext','timingNext','ownerNext','reply'], confirm:['proposalId'], cancel:['proposalId'],
  ask:['question','owner'], finish:[], visibility:['privacy'], pause:[], reopen:[], start:[],
  pin: ['name', 'rule', 'pos'], task: ['name', 'rule']
};
const limits = {action:20,version:110,session:110,scope:32,note:200,to:110,card:1,name: 48, rule: 500, pos: 12, text: 500, reply: 700, owner:110,privacy:10,timing:80,room:40,question:240,targets:1000,proposal:500,proposalId:110,nameNext:48,roomNext:40,timingNext:80,ownerNext:110};
const views = new Set(['浏览应用', '查看家庭群聊', '查看家庭成员', '正在输入', '挑选任务记录',
  '查看任务记录', '查看语义地图', '正在编辑标注', '正在编辑任务', '查看家庭地图', '浏览对话', '查看任务']);
const safeId = /^[a-zA-Z0-9_-]{1,110}$/;
const loopbacks = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const credentials = () => crypto.randomBytes(24).toString('base64url');
fs.mkdirSync(directory, {recursive: true, mode: 0o700});
try {
  fs.writeFileSync(stateFile, JSON.stringify({seats: {cathy: credentials(), alex: credentials()}, events: []}), {flag:'wx', mode:0o600});
} catch (error) { if (error.code !== 'EEXIST') throw error; }
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
state.photos ||= {};
state.photoVersion ||= 0;
state.names ||= {cathy:'Cathy',alex:'Alex'};
if(!state.seats.max){
  state.seats.max=credentials();
  state.names.max='Max';
  store(state);
}
if(!state.profileVersion){Object.assign(state.names,{cathy:'Loki',alex:'Carol',max:'Thor'});state.profileVersion=1;store(state)}
const members = new Map(Object.entries(state.seats).map(([name, token]) => [token, name]));
const byId = new Map();
const versions = new Map();
const peers = new Map(), leases=new Map(), creators=new Map(), hidden=new Set(), proposals=new Map();
let lastVisibility=0;
function allowed(ref,member){return !hidden.has(ref)||creators.get(ref)===member;}
function owns(lock,member,client){return lock?.actor===member&&lock.client===client;}
function active(ref){const l=leases.get(ref);return l?.until>Date.now()?l:null;}
const proposes=f=>['proposal','nameNext','roomNext','timingNext','ownerNext'].some(key=>Object.hasOwn(f,key));
function indexEvent(event) {
  remote.apply(event);
  byId.set(event.id, event);
  const {ref,kind,fields:f}=event;
  if(kind==='assign')creators.set(ref,event.actor);
  if(kind==='visibility')lastVisibility=event.seq;
  if(f.privacy==='private')hidden.add(ref);
  if(f.privacy==='family')hidden.delete(ref);
  if(kind==='say'&&proposes(f)){if(f.card==='2')proposals.delete(ref);else proposals.set(ref,event.id);}
  if(['cancel','confirm','finish'].includes(kind))proposals.delete(ref);
  if (!['pin', 'task', 'assign'].includes(event.kind)) return;
  const fields = versions.get(event.ref) || {};
  for (const key of ['name', 'rule', 'pos']) if (Object.hasOwn(event.fields, key)) fields[key] = event.id;
  versions.set(event.ref, fields);
}
state.events.forEach(indexEvent);
function store(snapshot) {
  const temporary = stateFile + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(snapshot), {mode:0o600});
  fs.renameSync(temporary, stateFile);
}
function persist(event) {
  const events = [...state.events, event];
  store({...state,events});
  state.events = events;
  indexEvent(event);
}
function json(res, code, value) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(value));
}
function plain(res, code, text) {
  res.writeHead(code, {'Content-Type':'text/plain; charset=utf-8'});res.end(text);
}
function goodPoint(value) {
  if (!/^\d{1,3},\d{1,3}$/.test(value)) return false;
  const [x,y] = value.split(',').map(Number);
  return x>=10 && x<=371 && y>=29 && y<=449 && !(x>226 && y<164);
}
function historyKey(date,name) {
  let hash=2166136261;
  for(const c of date+'|'+name) hash=Math.imul(hash^c.charCodeAt(0),16777619);
  return 'hist-'+(hash>>>0).toString(36);
}
const design = /const weekDesign=(\{[^\n]*?\});/.exec(fs.readFileSync(htmlPath,'utf8'));
if (!design) throw Error('缺少任务历史记录');
const historyIds = new Set(JSON.parse(design[1]).records.map(([date,name])=>historyKey(date,name)));
function valid(raw) {
  if (!raw || typeof raw !== 'object' || !safeId.test(raw.id || '') || !Object.hasOwn(actionFields, raw.kind)) return false;
  if (typeof raw.ref !== 'string' || (raw.kind==='message' ? raw.ref!=='' : !safeId.test(raw.ref))) return false;
  const fields = raw.fields, base=raw.base;
  if (!fields || typeof fields!=='object' || Array.isArray(fields) || !base || typeof base!=='object' || Array.isArray(base)) return false;
  const keys = Object.keys(fields);
  if (keys.some(k=>!actionFields[raw.kind].includes(k) || typeof fields[k]!=='string' || fields[k].length>limits[k])) return false;
  if (keys.some(k=>['name','text'].includes(k) && !fields[k].trim()) || ('pos' in fields && !goodPoint(fields.pos))) return false;
  if (Object.keys(base).some(k=>!keys.includes(k) || typeof base[k]!=='string' || (base[k] && !safeId.test(base[k])))) return false;
  if ('owner' in fields && fields.owner && !Object.hasOwn(state.names,fields.owner))return false;
  if(fields.ownerNext&&!Object.hasOwn(state.names,fields.ownerNext))return false;
  if(['nameNext','timingNext','proposal'].some(k=>k in fields&&!fields[k].trim()))return false;
  if ('privacy' in fields && !['private','family'].includes(fields.privacy))return false;
  if(raw.kind==='message')return !!fields.text&&(!('to' in fields)||Object.hasOwn(state.names,fields.to));
  if(raw.kind==='task')return false;
  if (raw.kind==='assign') return raw.ref.startsWith('group-') && !versions.has(raw.ref) && ['name','rule','text'].every(k=>keys.includes(k));
  if (raw.kind==='pin') {
    if (!raw.ref.startsWith('pin-') || !keys.length) return false;
    if (!versions.has(raw.ref) && !seedPinIds.has(raw.ref) && keys.length!==3) return false;
  } else if (!/^demo-[a-z0-9-]+$/i.test(raw.ref) && !historyIds.has(raw.ref) && !(raw.ref.startsWith('group-') && versions.has(raw.ref))) return false;
  if(['share','finish','start','pause','reopen'].includes(raw.kind))return keys.length===0;
  if(raw.kind==='say')return !!fields.text&&(fields.card==='2'||!proposes(fields)||!proposals.has(raw.ref));
  if(raw.kind==='remote')return (/^demo-task-[0-4]$/.test(raw.ref)||remoteState.helpRefs.has(raw.ref)||creators.has(raw.ref)||historyIds.has(raw.ref)) && typeof fields.version==='string';
  if(raw.kind==='ask')return !!fields.question;
  if(raw.kind==='visibility')return !!fields.privacy;
  if(['confirm','cancel'].includes(raw.kind))return !!fields.proposalId&&fields.proposalId===proposals.get(raw.ref);
  return keys.length>0 && keys.every(k=>Object.hasOwn(base,k));
}
function lanAddress() {
  const addresses=Object.entries(os.networkInterfaces()).flatMap(([name, items])=>items.map(item=>({...item,name})))
    .filter(x=>x.family==='IPv4' && !x.internal && !x.address.startsWith('169.254.'));
  const score=x=>(/^(wi-fi|wlan|ethernet|以太网|无线)/i.test(x.name)?3:0)+(/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address)?2:0)-(/virtual|vmware|hyper-v|vethernet|wsl|vpn/i.test(x.name)?6:0);
  return addresses.sort((a,b)=>score(b)-score(a))[0]?.address;
}
const shareHost = lan ? lanAddress() : null;
function delta(since,member) {
  const reset=since<lastVisibility;
  const privateRemote=remote.busy && !allowed(remote.busy,member) ? remote.task(remote.busy).stage : '';
  return {reset,privateRemote,events:state.events.slice(reset?0:since).filter(e=>allowed(e.ref,member)&&(!e.fields.to||e.actor===member||e.fields.to===member)),
    cursor:state.events.length,roster:state.names};
}
async function handle(req,res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
  if(req.method==='GET' && ['/', '/index.html'].includes(url.pathname)){
    if(!members.has(url.searchParams.get('seat'))){
      if(!url.searchParams.has('seat') && loopbacks.has(req.socket.remoteAddress) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||'')){
        res.writeHead(302,{Location:'/?seat='+state.seats.cathy+'#167-719'});res.end();return;
      }
      plain(res,403,'请使用家庭管理员发给你的成员链接加入。');return;
    }
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    fs.createReadStream(htmlPath).on('error',()=>res.destroy()).pipe(res);return;
  }
  if(req.method==='GET' && /^\/remote\/((state|assist)\.js|assist\.css|(blocked|approaching|wardrobe)\.jpg)$/.test(url.pathname)){
    const type={js:'text/javascript',css:'text/css',jpg:'image/jpeg'}[url.pathname.split('.').pop()];
    res.writeHead(200,{'Content-Type':type});
    fs.createReadStream(path.join(__dirname,url.pathname)).on('error',()=>res.destroy()).pipe(res);return;
  }
  const addingMember=url.pathname==='/api/family/members';
  const avatarUpload=url.pathname==='/api/family/avatar'&&req.method==='POST';
  if(url.pathname!=='/api/family'&&!addingMember&&!avatarUpload){plain(res,404,'未找到');return;}
  const member=members.get((req.headers.authorization||'').replace(/^Bearer /,''));
  if(!member){json(res,403,{error:'成员链接无效。'});return;}
  if(req.headers.origin && req.headers.origin!=='http://'+req.headers.host){json(res,403,{error:'来源无效。'});return;}
  if(addingMember&&(member!=='cathy'||req.method!=='POST')){json(res,403,{error:'请由家庭管理员邀请成员。'});return;}
  const since=Number(url.searchParams.get('since')||0);
  if(!Number.isSafeInteger(since)||since<0||since>state.events.length){json(res,400,{error:'同步位置无效，请刷新。'});return;}
  if(req.method==='GET'){
    const now=Date.now(), client=url.searchParams.get('client'), view=url.searchParams.get('view'), ref=url.searchParams.get('ref')||'';
    for(const [key,p] of peers)if(p.until<=now)peers.delete(key);
    if(client&&safeId.test(client)&&views.has(view)&&(!ref||safeId.test(ref)))peers.set(member+'/'+client,{client,actor:member,view,ref,until:now+18000});
    const invites=inviteLinks(member);
    const avatars=Number(url.searchParams.get('photos'))===state.photoVersion?{}:{photos:state.photos,photoVersion:state.photoVersion};
    json(res,200,{...delta(since,member),...avatars,member,peers:[...peers.values()].filter(p=>allowed(p.ref,member)),invites});return;
  }
  if(req.method!=='POST'){json(res,405,{error:'请求方式不支持。'});return;}
  if(!(req.headers['content-type']||'').startsWith('application/json')){json(res,415,{error:'需要 JSON 数据。'});return;}
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>(avatarUpload?48000:16000)){json(res,413,{error:'内容过长。'});return;}chunks.push(chunk);}
  let raw;
  try{raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{json(res,400,{error:'格式无效。'});return;}
  if(raw?.kind==='profile'){
    const name=typeof raw.name==='string'?raw.name.trim():'';
    if(!name||name.length>20||/[@＠]/.test(name)||name==='小禾'||Object.entries(state.names).some(([id,v])=>id!==member&&v.toLowerCase()===name.toLowerCase())){json(res,400,{error:'昵称不可用'});return}
    const names={...state.names,[member]:name};store({...state,names});state.names=names;json(res,200,{roster:names});return;
  }
  if(avatarUpload){
    if(typeof raw?.photo!=='string'||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(raw.photo)){
      json(res,400,{error:'请重新选择照片。'});return;
    }
    const photos={...state.photos,[member]:raw.photo},photoVersion=state.photoVersion+1;
    store({...state,photos,photoVersion});Object.assign(state,{photos,photoVersion});
    json(res,200,{photos,photoVersion});return;
  }
  if(addingMember){
    const id=raw?.id,name=typeof raw?.name==='string'?raw.name.trim():'';
    if(!/^member-[a-z0-9-]{8,90}$/.test(id||'')||typeof name!=='string'||!name||name.length>20){json(res,400,{error:'请填写 1 至 20 个字符的昵称。'});return;}
    if(state.names[id]!==name){
      if(state.names[id]||[...Object.values(state.names),'小禾'].some(n=>n.toLowerCase()===name.toLowerCase())){json(res,400,{error:'这个名字已在家庭中使用。'});return;}
      const token=credentials(),names={...state.names,[id]:name},seats={...state.seats,[id]:token};
      store({...state,names,seats});Object.assign(state,{names,seats});members.set(token,id);
    }
    json(res,200,{roster:state.names,invites:inviteLinks(member)});return;
  }
  if(!allowed(raw?.ref,member)){json(res,403,{error:'仅创建者可见'});return;}
  if(raw?.kind==='lease'){
    const {client,ref,action}=raw;
    if(!safeId.test(client)||!safeId.test(ref)||!['open','renew','release'].includes(action)){json(res,400,{});return;}
    const lock=active(ref),mine=owns(lock,member,client);
    if(action==='release'){
      if(mine)leases.delete(ref);
      json(res,200,{});return;
    }
    if((lock&&!mine)||(!mine&&action==='renew')){json(res,423,{actor:lock?.actor});return;}
    leases.set(ref,{client,actor:member,until:Date.now()+24000});
    json(res,200,delta(raw.since<=state.events.length?raw.since:0,member));return;
  }
  const duplicate=byId.get(raw?.id);
  if(duplicate){
    if(duplicate.actor!==member||duplicate.kind!==raw.kind||duplicate.ref!==raw.ref||JSON.stringify(duplicate.fields)!==JSON.stringify(raw.fields)){json(res,400,{error:'操作编号重复。'});return;}
    json(res,200,delta(since,member));return;
  }
  if(!valid(raw)){json(res,400,{error:'请检查名称、内容和位置信息。'});return;}
  const issue=remote.check(raw,member);
  if(issue){json(res,409,{...delta(since,member),error:issue});return;}
  if(!['pin','assign','message','remote'].includes(raw.kind)&&!owns(active(raw.ref),member,raw.client)){
    json(res,423,{error:'操作已结束，请重新打开卡片。'});return;
  }
  if(raw.kind==='visibility'&&creators.get(raw.ref)!==member){json(res,403,{error:'仅创建者可更改可见范围。'});return;}
  const latest=versions.get(raw.ref)||{};
  if(Object.entries(raw.base).some(([k,version])=>(latest[k]||'')!==version)){json(res,409,delta(since,member));return;}
  persist({id:raw.id,actor:member,time:Date.now(),seq:state.events.length+1,kind:raw.kind,ref:raw.ref,fields:raw.fields});
  json(res,200,delta(since,member));
}
function inviteLinks(member){
  if(member!=='cathy')return {};
  const root='http://'+(shareHost||'127.0.0.1')+':'+server.address().port+'/?seat=';
  return Object.fromEntries(Object.entries(state.seats).filter(([name])=>name!=='cathy').map(([name,key])=>[name,root+key+'#167-719']));
}
const server=http.createServer((req,res)=>{handle(req,res).catch(error=>{
  console.error(error.message);
  if(!res.headersSent)json(res,500,{error:'修改暂未保存，请重试。'});else res.end();
});});
server.on('error',e=>{console.error(e.message);process.exitCode=1;});
server.listen(port,lan?'0.0.0.0':'127.0.0.1',()=>console.log('小禾家庭协作已启动 http://127.0.0.1:'+server.address().port+'/ · '+(shareHost?'同一 Wi-Fi 可使用成员邀请链接':'本机双窗口')));
