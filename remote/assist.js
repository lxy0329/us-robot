// A self-contained overlay keeps task details and the chat draft underneath intact.
function mountRemoteAssistance({state,privateStage,member,people,records,taskBody,send,guide,scene,archive,hasArchive}) {
  const {active,titles,example}=RemoteState;
  const paths={
    headset:'M3 14v-2a9 9 0 0 1 18 0v5a4 4 0 0 1-4 4h-4 M3 12h4v7H5a2 2 0 0 1-2-2z M21 12h-4v6h4',
    arrow:'m9 5 7 7-7 7', back:'m15 5-7 7 7 7', close:'M6 6l12 12M18 6 6 18',
    camera:'M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM16 10l6-3v10l-6-3',
    move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
    shield:'M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5z M8.5 11.5 11 14l5-5',
    zoom:'M3 9V3h6M15 3h6v6M3 15v6h6M15 21h6v-6',
    clock:'M3 12a9 9 0 1 0 9-9 9 9 0 0 0-8 5 M3 3v5h5 M12 7v5l3 2',
    check:'m4 12 5 5L20 6', plus:'M5 12h14M12 5v14', stop:'M6 6h12v12H6z',
    pause:'M8 5v14M16 5v14', send:'M3 3l19 9-19 9 4-9zM7 12h15'
  };
  function node(tag,cls='',text=''){
    const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;
  }
  function icon(name){
    const n=node('span','ra-icon');
    n.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[name]+'"/></svg>';
    return n;
  }
  function button(text,fn,cls='',symbol){
    const n=node('button',cls,text);n.type='button';n.onclick=fn;
    if(symbol)n.prepend(icon(symbol));
    return n;
  }
  function tool(label,symbol,fn){
    const b=button('',fn,'ra-tool',symbol);b.setAttribute('aria-label',label);return b;
  }
  const time=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
  const date=t=>new Date(t).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' '+time(t);
  const task=id=>state().task(id);
  const can=id=>state().authorize(task(id),member());
  const restricted=()=>privateStage() || (state().busy&&!records.has(state().busy)?task(state().busy).stage:'');
  const dialog=node('dialog','ra');
  dialog.setAttribute('aria-labelledby','ra-title');document.body.append(dialog);
  const home=node('section','ra ra-home');
  taskBody.querySelector('.task-tiles').before(home);
  const mapBars=[...document.querySelectorAll('.map-block')].map(map=>{
    const bar=node('div','ra ra-map');map.before(bar);return bar;
  });
  let page='',ref='',sessionId='',revision='',busy=false,back,body,foot,alert;
  const close=()=>dialog.close();
  function go(view,id='',key=''){
    page=view;ref=id;sessionId=key;render();
    if(!dialog.open)dialog.showModal();
  }
  function open(id){
    if(!records.has(id))return go('hub');
    const t=task(id);
    go(t.stage==='suggested'?'suggest':active(t.stage)?'progress':records.get(id).done?'hub':'apply',id);
  }
  function frame(title,previous,sheet=false){
    back=previous||close;
    const wrap=node('section','ra-wrap'+(sheet?' ra-sheet':''));
    const header=node('header'),heading=node('h2','',title);heading.id='ra-title';
    header.append(previous?tool('返回','back',previous):node('span'),heading,tool('关闭','close',close));
    body=node('div','ra-body');foot=node('footer');alert=node('div','ra-error');
    alert.setAttribute('role','alert');
    wrap.append(header,body,alert,foot);dialog.replaceChildren(wrap);
    if(sheet){
      const handle=node('div','ra-handle');wrap.prepend(handle);
      handle.onpointerdown=e=>{
        const start=e.clientY;handle.setPointerCapture(e.pointerId);
        handle.onpointerup=p=>{if(p.clientY-start>40)close();};
      };
    }
  }
  dialog.oncancel=e=>{
    e.preventDefault();
    const zoom=dialog.querySelector('.ra-zoom .ra-tool');
    if(zoom)zoom.click();else back?.();
  };
  dialog.onclick=e=>{if(e.target===dialog)close();};
  function row(label,desc,fn,symbol='headset'){
    const b=button('',fn,'ra-row'),copy=node('span','ra-copy');
    copy.append(node('strong','',label),node('small','',desc));
    b.append(icon(symbol),copy,icon('arrow'));return b;
  }
  function photo(id,stage){
    const frame=node('div','ra-photo');
    const file=stage==='completed'?'wardrobe':stage==='live'?'approaching':'blocked';
    const src=id===example?null:scene(records.get(id));
    const label=id===example?'模拟画面 · 卧室':src?'模拟画面':'示例画面 · 非任务现场';
    const image=node('img');image.src=src||'remote/'+file+'.jpg';image.alt=label;
    const toggle=()=>{
      const zoom=frame.classList.toggle('ra-zoom');
      zoomBtn.setAttribute('aria-label',zoom?'收起画面':'放大画面');
      zoomBtn.replaceChildren(icon(zoom?'close':'zoom'));
    };
    const zoomBtn=tool('放大画面','zoom',toggle);
    frame.append(image,node('span','ra-tag',label),zoomBtn);
    return frame;
  }
  function tick(){
    for(const timer of document.querySelectorAll('.ra time[data-start]')){
      const sec=Math.max(0,Math.floor((Date.now()-Number(timer.dataset.start))/1000));
      timer.textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
    }
  }
  setInterval(tick,1000);
  function elapsed(start){
    const n=node('time');n.dataset.start=start;return n;
  }
  function prompt(r){
    return r.id===example?'毛巾在夹爪里偏到了一侧。我试了两次，还是没能稳稳地放进衣柜，已经停下来了。':
      '我连续两次没能完成「'+r.name+'」的当前步骤，已暂停操作。';
  }
  function request(r){
    return r.id===example?'调整夹爪角度，把干毛巾平稳放进衣柜。':
      '请协助完成「'+r.name+'」中受阻的步骤。'+(r.waiting?r.question:r.rule||'');
  }
  function writable(id){
    const r=records.get(id);
    if(!r||r.done)return '请选择尚未完成的任务。';
    if(!can(id))return '仅家庭管理员或任务创建者可以授权。';
    if(r.pending)return '请先确认或取消任务修改。';
    if(restricted()||state().busy)return '小禾正在处理另一条远程协助申请。';
    return '';
  }
  async function act(id,action,extras={},version=task(id).version,after){
    if(busy)return;
    busy=true;
    const wasOpen=dialog.open;
    try{
      await send(id,{action,version,...extras});
      if(wasOpen&&(!dialog.open||ref!==id))return;
      if(after)after();
      else if(action==='suggested')go('suggest',id);
      else go('progress',id);
    }catch(error){
      if(dialog.open)alert.textContent=error.message;else toast(error.message);
    }finally{busy=false;}
  }
  function hub(){
    frame('远程协助');
    body.append(node('h3','','选择需要帮助的任务'));
    if(restricted())body.append(node('p','ra-sub','私人任务 · '+titles[restricted()]));
    const list=node('div','ra-list'),history=[];
    for(const r of records.values()){
      const t=task(r.id);
      if(!r.done&&(!r.help||active(t.stage)||t.stage==='suggested')){
        const desc=active(t.stage)||t.stage==='suggested'?titles[t.stage]:r.room||'申请专业协助';
        list.append(row(r.name,desc,()=>open(r.id)));
      }
      for(const s of t.history)history.push({id:r.id,name:r.name,s});
    }
    if(!list.children.length)list.append(node('p','ra-sub','暂无可申请的任务。'));
    body.append(list,node('h3','','协助记录'));
    for(const {id,name,s} of history.sort((a,b)=>b.s.updated-a.s.updated)){
      body.append(row(name,date(s.updated)+' · '+titles[s.stage],()=>go('progress',id,s.id),'clock'));
    }
    if(!history.length)body.append(node('p','ra-sub','申请、授权和操作记录会保留在这里。'));
    if(hasArchive())body.append(button('查看旧版记录',()=>{close();archive();},'ra-link'));
    body.append(node('p','ra-caption','原型演示 · 不会联系真人或传输摄像头画面。'));
  }
  function suggest(r){
    frame('小禾需要协助',()=>go('hub'));
    body.append(photo(ref,'suggested'),node('div','ra-eyebrow',r.name+' · 当前步骤已暂停'),
      node('h3','ra-lead','需要请远程协助员帮忙吗？'),node('p','ra-sub',prompt(r)),
      row('专业远程协助','由协助员查看画面，短暂接手操作。',()=>go('apply',r.id)));
    body.append(node('p','ra-caption','模拟受阻 · 你确认前，不会发送申请或共享画面。'));
    const issue=writable(ref);
    if(issue)body.append(node('p','ra-sub',issue));
    const yes=button('查看并授权',()=>go('apply',r.id),'ra-primary');
    yes.disabled=!!issue;
    foot.append(yes);
    if(can(ref)){
      const line=node('div','ra-pair');
      const skip=next=>act(r.id,'declined',{},task(r.id).version,()=>{close();next();});
      line.append(button('我来指导',()=>skip(()=>guide(r.id)),'ra-quiet'),
        button('暂时不用',()=>skip(()=>toast('未发出申请，当前步骤保持暂停。')),'ra-quiet'));
      foot.append(line);
    }
  }
  function apply(r){
    const id=r.id,version=task(id).version;
    frame('申请远程协助',()=>go(task(id).stage==='suggested'?'suggest':'hub',id),true);
    const line=node('div','ra-context'),copy=node('div','ra-copy');
    copy.append(node('strong','',r.name),node('small','','专业协助员 · 模拟服务'));
    line.append(photo(id,'pending'),copy);body.append(line);
    function field(title,value,max,placeholder){
      const label=node('label','ra-field',title),input=node('textarea');
      input.maxLength=max;input.rows=value?2:1;input.value=value.slice(0,max);input.placeholder=placeholder;
      label.append(input);body.append(label);return input;
    }
    const text=field('协助内容',request(r),500,'说明需要帮助的步骤');
    const note=field('补充要求（选填）','',200,'例如，请勿移动旁边的物品');
    body.append(node('h3','','本次授权范围'));
    for(const [symbol,label] of [['camera','接入后查看摄像头画面'],['move','控制小禾移动和机械臂'],['shield','仅限本次，结束即收回权限']]){
      const item=node('div','ra-permission',label);item.prepend(icon(symbol));body.append(item);
    }
    body.append(node('p','ra-caption','等待时只提交以上文字。不会提供聊天记录、历史影像或家庭习惯。演示不会连接真实设备。'));
    const check=node('input');check.type='checkbox';
    const consent=node('label','ra-check','我同意以上单次授权');consent.prepend(check);
    const submit=button('确认并发送申请',()=>{
      if(check.checked&&text.value.trim())act(id,'pending',{text:text.value.trim(),note:note.value.trim(),scope:'camera-arm-base-once'},version);
    },'ra-primary');
    const validate=()=>submit.disabled=!!writable(id)||!check.checked||!text.value.trim();
    check.onchange=text.oninput=validate;validate();
    alert.textContent=writable(id);
    foot.append(consent,submit);
  }
  function progress(r,s){
    const id=r.id,stage=s.stage;

    const controlling=['live','paused'].includes(stage),running=active(stage),live=stage==='live';
    const manager=member()===s.actor||member()==='cathy';
    const version=task(id).version;
    frame(running?'远程协助':'协助记录',()=>go('hub'));
    const summary=node('div','ra-summary');
    const title=node('strong','',titles[stage]);title.prepend(icon(stage==='completed'?'check':controlling?'headset':'clock'));
    summary.append(title,running?elapsed(s.start):node('small','',date(s.updated)));body.append(summary);
    const notes={
      pending:'正在匹配协助员。小禾已停下，画面和控制权限均未开放。',
      ready:'协助员已接单，等待接入。此时尚未共享画面。',
      live:id===example?'正在调整夹爪的角度，准备把毛巾放上隔板。':'协助员正在处理你指定的步骤。',
      paused:'操作和画面共享已暂停，恢复后协助员才能继续。',
      stopped:'已停止操作并关闭共享。小禾会保持暂停，等待你的指导。',
      withdrawn:'已撤回申请，未开放画面或控制权。当前步骤已暂停。',
      declined:'未发送申请。你可以回到任务详情继续指导小禾。',
      completed:'协助已结束，操作权已交还小禾，画面共享已关闭。家务任务保留原有进度。'
    };
    if(live||stage==='completed'){
      const view=photo(id,stage);
      if(live)view.append(button('立即终止',()=>act(id,'stopped',{session:s.id},version),'ra-zoom-stop ra-danger','stop'));
      body.append(view);
    }
    if(controlling||stage==='ready'){
      const operator=node('div','ra-agent'),label=node('div','ra-copy');
      label.append(node('strong','','协助员 0268'),node('small','',live?'正在控制小禾 · 模拟':'尚未控制小禾 · 模拟'));
      operator.append(icon('headset'),label);body.append(operator);
    }
    body.append(node('p','ra-sub',notes[stage]));
    if(['ready','live','paused','pending'].includes(stage)){
      const rail=node('div','ra-rail'),n=stage==='pending'?0:stage==='ready'?1:2;
      ['已申请','已接单','协助中','已结束'].forEach((label,i)=>rail.append(node('span',i<=n?'ra-lit':'',label)));
      body.append(rail);
    }
    body.append(node('h3','',r.name),node('p','ra-sub',s.text||prompt(r)));
    if(s.note)body.append(node('p','ra-sub','补充要求 · '+s.note));
    if(controlling&&manager){
      const form=node('form','ra-message'),input=node('input');
      input.placeholder='给协助员留言（模拟）';input.maxLength=200;input.setAttribute('aria-label','给协助员留言');
      const submit=tool('发送留言','send',null);submit.type='submit';
      form.onsubmit=e=>{e.preventDefault();if(input.value.trim())act(id,'note',{text:input.value.trim()},version);};
      form.append(input,submit);body.append(form);
    }
    body.append(node('h3','','操作记录'));
    const logs={pending:'同意单次授权，提交申请',ready:'协助员 0268 接单',live:'开放画面与操作权限',paused:'暂停共享和操作',completed:'协助完成，已收回权限',stopped:'终止遥操，已收回权限'};
    for(const e of [...s.events].reverse()){
      const a=e.fields.action,line=node('div','ra-log');
      line.append(node('time','',time(e.time)),node('span','',(people[e.actor]||'家人')+' · '+(a==='note'?e.fields.text:logs[a]||titles[a])));
      body.append(line);
    }
    const action=(label,key,cls,symbol)=>button(label,()=>act(id,key,{session:s.id},version),cls,symbol);
    if(controlling){
      const line=node('div','ra-pair');
      if(live)line.append(action('暂停遥操','paused','ra-muted','pause'));
      else if(manager)line.append(action('恢复遥操','live','ra-primary'));
      line.append(action('立即终止','stopped','ra-danger','stop'));
      if(live&&manager)foot.append(action('模拟协助完成','completed','ra-link','check'));
      foot.append(line);
    }else if(running&&manager){
      foot.append(stage==='pending'?action('模拟接单','ready','ra-primary'):action('模拟接入','live','ra-primary'),
        action('撤回申请','withdrawn','ra-quiet'));
    }else if(!running){
      foot.append(button('返回协助列表',()=>go('hub'),'ra-muted'));
    }
    if(running)body.append(node('p','ra-caption','本地模拟 · 离开此页不会结束申请或协助。'));
    tick();
  }
  function render(){
    const r=records.get(ref),t=r&&task(ref);
    revision=[t?.version,state().busy,restricted(),r?.done].join('|');
    if(!r||page==='hub')return hub();
    if(page==='suggest'&&t.stage==='suggested')return suggest(r);
    const s=sessionId?t.history.find(item=>item.id===sessionId):t.session;
    if(s&&(page==='progress'||active(t.stage)))return progress(r,s);
    if(page==='apply'&&!r.done)return apply(r);
    hub();
  }
  function detail(r,container){
    const t=task(r.id);
    if(r.done&&!t.history.length)return;
    const box=node('section','ra ra-detail');
    if(!r.done)box.append(row(t.stage==='suggested'?'小禾建议远程协助':active(t.stage)?titles[t.stage]:'申请远程协助',
      t.stage==='suggested'?'当前步骤受阻，请你决定':active(t.stage)?'查看进度与操作记录':'由专业协助员接手当前步骤',()=>open(r.id)));
    if(t.session&&!active(t.stage)&&t.stage!=='suggested')box.append(button('上次协助 · '+titles[t.session.stage],()=>go('progress',r.id,t.session.id),'ra-link','clock'));
    if(!r.done&&!active(t.stage)&&t.stage!=='suggested'&&can(r.id)&&!r.pending){
      box.append(button('模拟小禾遇到困难',()=>act(r.id,'suggested'),'ra-link'));
    }
    container.append(box);
  }
  function refresh(){
    const list=[...records.values()];
    const current=records.get(state().busy)||list.find(r=>!r.done&&task(r.id).stage==='suggested');
    const personal=restricted();
    home.replaceChildren();

    const head=node('div','ra-home-head');
    head.append(button('远程协助',()=>go('hub'),'ra-entry','headset'),button('申请与记录',()=>go('hub'),'ra-link','arrow'));
    home.append(head);
    if(personal)home.append(node('p','ra-sub','私人任务 · '+titles[personal]));
    else if(current){
      const id=current.id,stage=task(id).stage,suggested=stage==='suggested';
      const b=button('',()=>open(id),'ra-banner'),copy=node('span','ra-copy');
      const img=node('img');img.src='remote/blocked.jpg';img.alt='';
      copy.append(node('strong','',suggested?'小禾遇到了困难':titles[stage]),
        node('small','',current.name+' · '+(suggested?'查看求助': '查看详情')));
      b.append(id===example?img:icon('headset'),copy,icon('arrow'));home.append(b);
      if(['live','paused'].includes(stage)){
        const session=task(id).session.id;
        home.append(button('立即终止遥操',()=>act(id,'stopped',{session}),'ra-link ra-stop','stop'));
      }
    }
    for(const bar of mapBars){
      bar.hidden=!state().busy&&!personal;bar.replaceChildren();
      if(personal)bar.append(node('small','','私人任务 · '+titles[personal]));
      else if(state().busy){
        const id=state().busy,stage=task(id).stage;
        bar.append(button(titles[stage]+' · 查看',()=>open(id),'ra-entry','headset'));
        if(['live','paused'].includes(stage)){
          const session=task(id).session.id;
          bar.append(button('立即终止',()=>act(id,'stopped',{session}),'ra-link ra-stop'));
        }
      }
    }
    if(!dialog.open)return;
    const r=records.get(ref);
    if(page==='hub'||revision!==[r&&task(ref).version,state().busy,personal,r?.done].join('|')){
      if(page==='apply'&&r&&active(task(ref).stage))page='progress';
      render();
    }
  }
  return {refresh,open,detail,hub:()=>go('hub')};
}
