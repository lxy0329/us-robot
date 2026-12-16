// Two isolated member contexts for the LAN version, then two file tabs for offline mode.
// Pass the local Chromium/Edge debugging port as the first argument.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {pathToFileURL} = require('node:url');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const debugPort = Number(process.argv[2] || 9237);
const directory = fs.mkdtempSync(path.join(os.tmpdir(),'xiaohe-family-check-'));
let server, socket, protocol, requests = 0;
const contexts = [], pending = new Map(), errors=[];
async function startServer(){
  server=spawn(process.execPath,[path.join(__dirname,'family-server.cjs'),'--port','0','--data-dir',directory],{windowsHide:true,stdio:['ignore','pipe','inherit']});
  const [line]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('test server exited');})]);
  return line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
}
async function openBrowser(){
  const version=await (await fetch('http://127.0.0.1:'+debugPort+'/json/version')).json();
  socket=new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=event=>{
    const m=JSON.parse(event.data);
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
    const entry=pending.get(m.id);
    if(entry){pending.delete(m.id);if(m.error)entry.reject(Error(m.error.message));else entry.resolve(m.result);}
  };
  protocol=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
    const id=++requests;pending.set(id,{resolve,reject});socket.send(JSON.stringify({method,params,sessionId,id}));
  });
}
const utilities="window.qa={v:s=>document.querySelector(s),click:s=>{const n=document.querySelector(s);if(!n)throw Error('missing '+s);n.click()},text:(root,t)=>{const n=[...document.querySelectorAll(root+' button')].find(b=>b.textContent.trim()===t);if(!n)throw Error('missing button '+t);n.click()},set:(s,v)=>{const n=document.querySelector(s);n.value=v;n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input',{bubbles:true}))},send:t=>{qa.set('.family-composer textarea',t);document.querySelector('.family-composer').requestSubmit()}}";
async function browserContext(){const {browserContextId}=await protocol('Target.createBrowserContext',{disposeOnDetach:true});contexts.push(browserContextId);return browserContextId;}
async function openTab(url,width,context){
  const {targetId}=await protocol('Target.createTarget',{url:'about:blank',browserContextId:context,background:false});
  const {sessionId}=await protocol('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params)=>protocol(method,params,sessionId);
  await call('Runtime.enable');await call('Page.enable');await call('Network.enable');
  await call('Network.setBlockedURLs',{urls:['https://*','http://*.sketchfab.com/*']});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:utilities});await call('Page.navigate',{url});
  async function ev(expression){
    const response=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(response.exceptionDetails)throw Error(response.exceptionDetails.exception?.description||response.exceptionDetails.text);
    return response.result.value;
  }
  async function until(expression){
    const end=Date.now()+9000;while(Date.now()<end){if(await ev(expression))return;await wait(120);}
    throw Error(await ev("location.protocol+' '+qa.v('#notice').textContent+' '+Object.keys(localStorage).filter(k=>k.includes('lock:')).map(k=>localStorage.getItem(k))")+'Timed out: '+expression+'\n'+await ev("document.querySelector('#modal[open]')?.innerText?.slice(-700)||document.querySelector('.active h1')?.innerText")+'\n'+errors.slice(-2).join('\n'));
  }
  await until("!!document.querySelector('.active .group-feed .thread-card')");
  return {ev,until,call};
}
async function shot(tab,name){
  if(!process.env.FAMILY_PREVIEW_DIR)return;
  await tab.call('Page.bringToFront');await wait(380);
  const result=await tab.call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(process.env.FAMILY_PREVIEW_DIR,name+'.png'),Buffer.from(result.data,'base64'));
}
async function exitModal(tab){await tab.ev("closeModalPage()");await tab.until("!modal.open");}
async function main(){
  const origin=await startServer();await openBrowser();
  const redirect=await fetch(origin,{redirect:'manual'});assert.equal(redirect.status,302);
  const cathy=new URL(redirect.headers.get('location'),origin);
  const info=await (await fetch(origin+'/api/family',{headers:{Authorization:'Bearer '+cathy.searchParams.get('seat')}})).json();
  const a=await openTab(cathy.href,390,await browserContext());
  const b=await openTab(info.invites.alex,375,await browserContext());
  await b.until("document.querySelector('[data-node-id=\"91:323\"]').textContent==='Alex'");

  assert.equal(await a.ev("qa.v('.active h1').textContent"),'群聊');
  const atEnd="(()=>{const n=qa.v('.active .group-feed').parentElement;return n.scrollHeight-n.scrollTop-n.clientHeight<3})()";
  await a.until(atEnd);
  await shot(a,'family-inbox');
  await shot(b,'family-alex');
  for(const tab of [a,b]){
    assert(await tab.ev("!!qa.v('.active .group-message.mine') && !!qa.v('.active .group-message[data-sender=robot]')"));
    assert(await tab.ev("qa.v('.active .group-add').getBoundingClientRect().bottom<=qa.v('.active [data-name=BottomNavigation]').getBoundingClientRect().top"));
  }
  await b.ev("qa.click('.active .group-add')");
  await b.until("!!qa.v('#modal .send-sheet')");
  await shot(b,'family-picker');
  await b.ev("qa.set('.pick-search','客厅日常整理');qa.click('.send-sheet .family-list-row')");
  await b.until("!modal.open && !!qa.v('.active .dock-selection button')");await b.ev("qa.click('.active .dock-selection button')");
  await b.until("!!qa.v('.plan-row[data-field=rule]')");
  assert(await b.ev("qa.v('.plan-row[data-field=rule]').textContent.includes('收纳盘')&&qa.v('.plan-row[data-field=timing]').textContent.includes('每天 14:30')"));
  await shot(b,'family-task-overview');
  await b.ev("qa.click('.plan-row[data-field=timing]');qa.set('.plan-editor [name=time]','15:45');qa.set('.plan-editor [name=repeat]','工作日')");
  await shot(b,'family-schedule');
  await b.ev("qa.click('.send-footer .family-primary');qa.click('.plan-row[data-field=room]');qa.set('.plan-editor [name=room]','书房');qa.click('.send-footer .family-primary')");
  await b.ev("qa.click('.plan-row[data-field=owner]');qa.set('.plan-editor [name=owner]','alex');qa.click('.send-footer .family-primary')");
  await b.ev("qa.click('.plan-row[data-field=rule]');qa.set('.send-sheet [name=rule]','遥控器留在茶几上，书放回书架。');qa.click('.send-footer .family-primary')");
  assert.equal(await b.ev("document.querySelectorAll('.plan-row.modified').length"),4);
  await shot(b,'family-send');
  await b.ev("qa.click('.send-footer .family-primary')");
  await b.until("!!qa.v('#modal[open] .summary-button') && !qa.v('.thread-choice button')");
  await a.until("qa.v('.active .group-feed [data-record=demo-task-2]')?.closest('.group-message').dataset.sender==='alex'");
  await a.until("qa.v('.task-planned [data-record=demo-task-2]') && qa.v('.active .group-feed [data-record=demo-task-2]').textContent.includes('未完成')");
  await exitModal(b);
  await a.until(atEnd);
  assert(await a.ev("qa.v('.active .group-feed').lastElementChild.dataset.ref==='demo-task-2'"));
  await b.ev("qa.v('.active .group-feed').parentElement.scrollTop=0");
  await a.ev("qa.click('.active .group-add');qa.click('.send-sheet [data-record=demo-task-2]')");
  await a.until("!modal.open && !!qa.v('.active .dock-selection button')");await a.ev("qa.click('.active .dock-selection button')");
  await a.until("qa.v('.plan-row[data-field=rule]')?.textContent.includes('遥控器')");
  assert(await a.ev("['工作日 15:45','书房','Alex'].every(value=>qa.v('.plan-rows').textContent.includes(value))"));
  await a.ev("qa.click('.send-footer .family-primary')");
  await a.until("!!qa.v('#modal[open] .family-composer')");
  await exitModal(a);
  await b.until("qa.v('.active .group-feed [data-record=demo-task-2]').closest('.group-message').dataset.sender==='cathy'");
  assert.equal(await b.ev("document.querySelectorAll('.active .group-feed [data-record=demo-task-2]').length"),1);
  assert(await b.ev("!qa.v('.active .jump-latest').hidden"));
  await b.ev("qa.click('.active .jump-latest')");
  await b.until(atEnd);

  await a.ev("show('153:385');editPlan();qa.set('#modal [name=name]','收纳书籍');qa.set('#modal [name=instructions]','放在第二层');qa.set('#modal [name=owner]','alex');qa.v('#modal form').requestSubmit()");
  await a.until("!modal.open");
  await b.until("qa.v('.family-task-item')?.parentElement.innerText.includes('收纳书籍') || qa.v('.family-task-item')?.parentElement.textContent.includes('收纳书籍')");
  assert(await b.ev("!qa.v('.active .group-feed').textContent.includes('收纳书籍')"));
  await a.ev("qa.v('#notice').textContent=''");
  await shot(a,'family-tasks');
  const id=await a.ev("[...document.querySelectorAll('.family-task-item')].find(b=>b.textContent.includes('收纳书籍')).dataset.record");
  const tile='.family-task-item[data-record='+id+']',card='.active .group-feed [data-record='+id+']';
  await a.ev("qa.click('"+tile+"')");
  await a.until("!!qa.v('#modal[open] .detail-title')");
  await a.ev("qa.text('.detail-actions','查看任务对话')");
  await a.ev("qa.click('[aria-label=更多操作]');qa.text('.family-chat-tools','模拟小禾求助')");
  await b.until("qa.v('"+card+"')?.dataset.unread==='true'");
  await b.ev("qa.click('"+card+"')");await b.until("!modal.open && qa.v('#notice').textContent.includes('Cathy')");
  await exitModal(a);await wait(300);
  await b.ev("qa.click('"+card+"')");await b.until("!!qa.v('#modal[open] .family-composer')");
  await b.ev("qa.send('放在书架第三层')");
  await b.until("qa.v('.thread-choice').textContent.includes('确认修改')");
  assert(await b.ev("!qa.v('"+tile+"').textContent.includes('第三层')"));
  await shot(b,'family-chat');
  await b.ev("qa.text('.thread-choice','确认修改')");
  await a.until("qa.v('"+tile+"').textContent.includes('第三层')");
  await b.ev("qa.click('.thread-at');qa.text('.family-chat-tools','@Cathy');qa.send('@Cathy 你看这样好吗？')");
  await a.ev("show('167:719')");await a.until("qa.v('"+card+"')?.dataset.unread==='true'");
  assert.equal(await a.ev("document.querySelectorAll('"+card+"').length"),1);
  await exitModal(b);await wait(250);
  await a.ev("qa.click('"+card+"')");await a.until("!!qa.v('#modal[open] .family-composer')");
  await a.ev("qa.click('#modal [aria-label=更多操作]');qa.text('.family-chat-tools','设为仅我可见')");
  await b.until("!qa.v('"+card+"')&&!qa.v('"+tile+"')");
  await exitModal(a);
  await a.ev("show('153:385');qa.click('.active .completed-entry');qa.click('[aria-label=\"查看历史任务：收纳马克杯\"]')");
  await a.until("qa.v('#modal[open] .detail-values')?.textContent.includes('首次确认杯子放在边柜上层')");
  await a.ev("qa.text('.detail-actions','分享到群聊')");
  await b.until("qa.v('.active .group-feed').textContent.includes('收纳马克杯')");
  await exitModal(a);
  await a.ev("show('137:683');qa.click('.active .family-map-entry');qa.text('.family-panel','＋ 新增标注');qa.set('[name=mapRoom]','书房');qa.set('.family-panel [name=name]','绘本角');qa.set('.family-panel [name=rule]','正在看的书留在桌面。');qa.text('.family-panel','保存')");
  await a.until("qa.v('.family-panel')?.dataset.familyView==='map' && qa.v('.family-list').innerText.includes('绘本角')");
  await b.ev("show('137:683');qa.click('.active .family-map-entry')");
  await b.until("!!qa.v('.family-minimap [aria-label=\"标注：绘本角\"]')");
  await shot(b,'family-map');
  for(const tab of [a,b])await tab.ev("qa.click('.family-minimap [aria-label=\"标注：绘本角\"]')");
  await a.until("qa.v('.family-panel .family-status').innerText.includes('Alex')");
  await a.ev("qa.set('.family-panel [name=name]','书房绘本角')");
  await b.ev("qa.set('.family-panel [name=rule]','蓝色绘本放在最前面。')");
  await a.ev("qa.text('.family-panel','保存')");
  await b.until("qa.v('.family-panel [name=name]').value==='书房绘本角'");
  await b.ev("qa.text('.family-panel','保存')");
  await a.until("qa.v('.family-list')?.innerText.includes('蓝色绘本放在最前面。')");
  for(const tab of [a,b])await tab.ev("qa.click('.family-minimap [aria-label=\"标注：书房绘本角\"]')");
  await a.ev("qa.set('.family-panel [name=rule]','先按大小排。')");
  await b.ev("qa.set('.family-panel [name=rule]','先按颜色排。');qa.text('.family-panel','保存')");
  await a.until("qa.v('.family-conflict')?.innerText.includes('先按颜色排。') && qa.v('.family-panel [type=submit]').disabled");
  await a.ev("qa.text('.family-panel','保留我的修改');qa.text('.family-panel','保存')");
  await b.until("qa.v('.family-list')?.innerText.includes('先按大小排。')");
  await b.ev("qa.text('.family-tabs','成员动态')");
  for(const who of ['Alex','Cathy'])assert((await b.ev("qa.v('.family-scroll').innerText")).includes(who));
  assert(await b.ev("qa.v('.family-scroll').scrollWidth<=qa.v('.family-scroll').clientWidth+1"));
  const previousLoad=await b.ev('performance.timeOrigin');
  await b.call('Page.reload');await b.until("performance.timeOrigin!=="+previousLoad+" && !!document.querySelector('.active .family-map-entry')");
  await b.ev("qa.click('.active .family-map-entry')");await b.until("qa.v('.family-list')?.innerText.includes('先按大小排。')");
  await a.ev("qa.click('.family-panel [aria-label=\"查看家庭成员\"]');qa.v('.family-add-member').open=true;qa.set('.family-add-member [name=nickname]','林夕');qa.v('.family-add-member form').requestSubmit()");
  await a.until("qa.v('.family-invite a')?.textContent==='以 林夕 打开'");
  const memberLink=await a.ev("qa.v('.family-invite a').href");
  const third=await openTab(memberLink,390,await browserContext());
  await third.until("qa.v('[data-node-id=\"91:323\"]').textContent==='林夕'");
  await third.until("qa.v('.active .group-feed').textContent.includes('收纳马克杯')");
  assert(await third.ev("!document.body.innerText.includes('收纳书籍')"));
  const file=pathToFileURL(path.join(__dirname,'index.html')).href, ctx=await browserContext();
  const f=await openTab(file+'#167-719',390,ctx),g=await openTab(file+'?as=alex#167-719',375,ctx);
  await f.ev("qa.click('.active .thread-card')");
  await f.until("!!qa.v('#modal[open] .family-composer')");
  await g.ev("qa.click('.active .thread-card')");
  await g.until("!modal.open&&qa.v('#notice').textContent.includes('Cathy')");
  await exitModal(f);await wait(200);
  await g.ev("qa.click('.active .thread-card')");await g.until("!!qa.v('#modal[open] .family-composer')");
  const layout=await g.ev("(()=>{const p=qa.v('.family-panel'),s=qa.v('.family-chat-log'),f=qa.v('.family-composer');return [p.clientWidth,p.scrollWidth,s.clientHeight,s.scrollHeight,Math.round(f.getBoundingClientRect().bottom)]})()");
  assert(layout[0]>=370&&layout[1]<=layout[0]+1&&layout[2]>130&&layout[4]<=845,JSON.stringify(layout));
  await exitModal(g);
  await f.ev("show('137:683');qa.click('.active .group-nav')");
  await f.until("current==='167:719'");
  await f.ev("show('137:683');openMapTask(0)");
  await f.until("modal.classList.contains('map-task-popup')");
  await f.ev("qa.click('#modal [aria-label=更多操作]');qa.text('.family-chat-tools','位置');qa.text('.family-chat-tools','杯子收纳位');qa.v('.family-composer').requestSubmit()");
  await f.until("qa.v('.thread-choice').textContent.includes('确认修改')");
  await f.ev("qa.text('.thread-choice','确认修改')");
  await g.until("qa.v('.active .group-feed').lastElementChild.querySelector('.resolved')?.textContent.includes('确认物品收纳位置')");
  await exitModal(f);
  await g.until(atEnd);
  await g.ev("qa.v('#notice').textContent='';qa.v('.active .group-feed').lastElementChild.scrollIntoView({block:'nearest'})");
  await shot(g,'family-resolved');
  await f.ev("show('153:385');qa.click('.plan-index');qa.click('.task-planned .thread-card')");
  await f.until("!!qa.v('#modal[open] .detail-actions')");
  await f.ev("qa.text('.detail-actions','查看任务对话')");
  await f.ev("qa.send('@小禾 文件夹放回书架')");
  await g.until("qa.v('.group-feed').textContent.includes('客厅日常整理')");
  await f.ev("qa.text('.thread-choice','取消修改')");
  await exitModal(f);
  await f.ev("openNewChat();const composer=modal.querySelector('.chat-composer');if(!composer.querySelector('.chat-plus')||!composer.elements.remember)throw Error('private composer controls missing');composer.elements.answer.value='帮我整理书桌';composer.requestSubmit(composer.querySelector('[value=submit]'))");
  await g.until("qa.v('.task-tiles').textContent.includes('整理书桌')");
  await f.until("qa.v('#modal[open] .family-panel h2')?.textContent.includes('整理书桌')");
  assert(await g.ev("!plans.some(p=>p.name==='整理书桌')"));
  await exitModal(f);
  await f.ev("editPlan();qa.set('#modal [name=name]','私人衣物');qa.set('#modal [name=privacy]','private');qa.v('#modal form').requestSubmit()");
  await f.until("!modal.open&&qa.v('.task-tiles').textContent.includes('私人衣物')");
  assert(await g.ev("!qa.v('.task-tiles').textContent.includes('私人衣物')"));
  await f.ev("show('167:719');qa.click('.active .group-add');qa.set('.pick-search','私人衣物')");
  assert(await f.ev("!qa.v('.send-sheet .family-list-row')"));
  await exitModal(f);
  await g.ev("qa.click('.active .group-add');qa.set('.pick-search','收纳马克杯');qa.click('.send-sheet .family-list-row')");
  await g.until("!modal.open && !!qa.v('.active .dock-selection button')");await g.ev("qa.click('.active .dock-selection button')");
  await g.until("!!qa.v('#modal[open] .send-result')");
  const past=await g.ev("qa.v('.send-result').textContent");
  await g.ev("qa.click('.plan-row[data-field=name]');qa.set('.plan-editor input','整理早餐杯');qa.click('.send-footer .family-primary');qa.click('.plan-row[data-field=timing]');qa.set('.plan-editor [name=mode]','scheduled');qa.set('.plan-editor [name=date]','2027-01-10');qa.set('.plan-editor [name=time]','09:30');qa.click('.send-footer .family-primary')");
  await shot(g,'family-next-plan');
  await g.ev("qa.click('.send-footer .family-primary')");
  await g.until("qa.v('.thread-summary')?.textContent.includes('整理早餐杯')");
  await exitModal(g);
  await f.ev("qa.click('.active .group-add');qa.set('.pick-search','收纳马克杯');qa.click('.send-sheet .family-list-row')");
  await f.until("!modal.open && !!qa.v('.active .dock-selection button')");await f.ev("qa.click('.active .dock-selection button')");
  await f.until("qa.v('#modal[open] .plan-rows')?.textContent.includes('2027-01-10 09:30')");
  assert.equal(await f.ev("qa.v('.send-result').textContent"),past);
  assert.equal(await f.ev("qa.v('.send-title strong').textContent"),'收纳马克杯');
  await exitModal(f);
  await f.ev("qa.click('.active .group-add');qa.click('.send-sheet [data-record=demo-task-1]')");
  await f.until("!modal.open");
  await f.ev("qa.text('.active .dock-tags','@Alex');qa.set('.active .group-dock textarea','你来决定吧');qa.click('.active .group-dock [type=submit]')");
  await f.until("qa.v('#modal[open] .summary-button') && [...modal.querySelectorAll('.family-bubble')].at(-1)?.textContent==='@Alex 你来决定吧'");
  assert(await f.ev("!qa.v('.summary-button').textContent.includes('你来决定吧')&&!qa.v('.thread-actions').textContent.includes('编辑任务')"));
  await exitModal(f);
  await f.ev("qa.click('.active .group-add');qa.click('.send-sheet [data-record=demo-task-1]')");
  await f.until("!modal.open");
  await f.ev("qa.text('.active .dock-tags','@Alex');qa.text('.active .dock-tags','@小禾');qa.set('.active .group-dock textarea','杯子放在第二层')");
  assert(await f.ev("qa.v('.active .dock-tags').textContent.includes('@Max')"));
  await new Promise(resolve=>setTimeout(resolve,3500));await shot(f,'family-compose');
  await f.ev("qa.click('.active .group-dock [type=submit]')");
  await f.until("qa.v('#modal[open] .summary-button')?.textContent.includes('杯子放在第二层')");
  assert(await f.ev("!qa.v('.active .group-feed').textContent.includes('杯子放在第二层')"));
  await shot(f,'family-thread');
  await f.ev("qa.text('.thread-actions','立即暂停')");
  await g.until("qa.v('.active .group-feed [data-record=demo-task-1]').textContent.includes('已暂停')");
  await f.ev("qa.text('.thread-actions','继续执行')");
  await f.until("qa.v('.thread-actions').textContent.includes('立即暂停')");
  await f.until("!qa.v('.thread-choice button')");
  await g.until("qa.v('.active .group-feed [data-record=demo-task-1] .card-mentions')?.textContent.includes('@Alex') && qa.v('.active .group-feed [data-record=demo-task-1] .card-mentions')?.textContent.includes('@小禾')");
  await g.ev("qa.v('.active .group-feed').parentElement.scrollTop=99999");await shot(g,'family-mentions');
  await f.ev("qa.click('.summary-button')");
  await shot(f,'family-detail');
  assert(await f.ev("modal.innerText.includes('抓取杯子')&&!modal.innerText.includes('已更新，我会')"));
  assert(await g.ev("qa.v('.active [data-record=demo-task-1] .mine-tag').textContent==='@Alex'"));
  const detail=await f.ev("qa.v('.detail-values').innerText");
  await exitModal(f);
  await f.ev("show('153:385');qa.click('.family-task-item[data-record=demo-task-1]')");
  await f.until("!!qa.v('#modal[open] .detail-values')");
  assert.equal(await f.ev("qa.v('.detail-values').innerText"),detail);
  await f.ev("qa.text('.detail-actions','标记完成')");
  await g.until("!!qa.v('.active .group-feed .resolved[data-record=demo-task-1]')");
  await exitModal(f);
  await g.ev("qa.click('.active .group-feed [data-record=demo-task-1]')");
  await g.until("qa.v('#modal[open] .thread-actions')?.textContent.includes('继续任务')");
  await g.ev("qa.text('.thread-actions','继续任务')");
  await f.until("qa.v('.task-planned [data-record=demo-task-1]')?.textContent.includes('未完成')");
  await exitModal(g);
  const testPhoto="window.publishFamilyAvatar(document.createElement('canvas').toDataURL('image/jpeg'))";
  await a.ev(testPhoto);await f.ev(testPhoto);
  await b.until("qa.v('.group-feed [data-person=cathy] img')?.naturalWidth>0");
  await g.until("qa.v('.group-feed [data-person=cathy] img')?.naturalWidth>0");
  const cathyToken=cathy.searchParams.get('seat'), alexToken=new URL(info.invites.alex).searchParams.get('seat');
  const check=await (await fetch(origin+'/api/family',{headers:{Authorization:'Bearer '+alexToken}})).json();
  assert(!check.events.some(e=>e.ref===id));
  const patch=(token,id,fields,base)=>fetch(origin+'/api/family',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({kind:'pin',id,ref:'pin-cups',fields,base})
  });
  const disjoint=await Promise.all([patch(cathyToken,'check-name',{name:'测试杯架'},{name:''}),patch(alexToken,'check-rule',{rule:'常用杯向前'},{rule:''})]);
  assert.deepEqual(disjoint.map(r=>r.status),[200,200]);
  const collision=await Promise.all([patch(cathyToken,'check-rule-c',{rule:'把手向外'},{rule:'check-rule'}),patch(alexToken,'check-rule-a',{rule:'白杯在前'},{rule:'check-rule'})]);
  assert.deepEqual(collision.map(r=>r.status).sort(),[200,409]);
  const win=collision.findIndex(r=>r.ok),sequence=(await collision[win].json()).cursor;
  const retry=await (win===0?patch(cathyToken,'check-rule-c',{rule:'把手向外'},{rule:'check-rule'}):patch(alexToken,'check-rule-a',{rule:'白杯在前'},{rule:'check-rule'}));
  assert.equal(retry.status,200);assert.equal((await retry.json()).cursor,sequence);
  const stopped=once(server,'exit');server.kill();await stopped;
  const restored=await startServer();
  const journal=await (await fetch(restored+'/api/family',{headers:{Authorization:'Bearer '+alexToken}})).json();
  assert.equal(journal.member,'alex');assert.equal(journal.cursor,sequence);
  assert.deepEqual(errors,[]);
  console.log('PASS · card-only group, member routing, @mentions, locks, task visibility, confirmation, archived records, simultaneous map merges and conflict resolution, live presence, retry and restart, 375/390 pt, file-based two-window collaboration.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(async()=>{
  if(protocol)for(const ctx of contexts)await protocol('Target.disposeBrowserContext',{browserContextId:ctx}).catch(()=>{});
  if(socket)socket.close();if(server)server.kill();
  try{fs.unlinkSync(path.join(directory,'family.json'));fs.rmdirSync(directory);}catch{}
});
