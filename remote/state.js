// Shared by the browser's offline event log and the family demo server.
(function (root) {
  'use strict';
  const example = 'demo-task-4';
  const helpRefs=new Set(['167-734','167-735','167-736','167-740','167-741','sample-toy-pieces',
    'sample-desk-receipt','sample-laundry-knit','sample-toy-car'].map(id=>'demo-help-'+id));
  const active = s => ['pending','ready','live','paused'].includes(s);
  const titles = {
    suggested:'待你决定', pending:'等待接单', ready:'已接单', live:'远程协助中',
    paused:'遥操已暂停', completed:'协助已完成', declined:'暂不求助',
    withdrawn:'申请已撤回', stopped:'遥操已终止'
  };
  const next = {
    suggested:['declined','pending'], pending:['withdrawn','ready'],
    ready:['withdrawn','live'], live:['paused','stopped','completed','note'],
    paused:['live','stopped','note']
  };
  function create() {
    const tasks = new Map();
    let busy = '';
    function task(ref) {
      if (!tasks.has(ref)) tasks.set(ref, {
        creator:ref==='demo-help-167-736'?'alex':'cathy', version:'', done:ref.startsWith('hist-'), pending:false,
        stage:ref===example?'suggested':'', history:[]
      });
      return tasks.get(ref);
    }
    function authorize(t, member) {
      return !!member && (member==='cathy' || member===t.creator);
    }
    function check({kind,ref,fields:f},member) {
      if (kind!=='remote') {
        if (busy===ref && ref && !['share','message'].includes(kind))
          return '请先结束远程协助，再修改任务。';
        return;
      }
      const t=task(ref), action=f.action;
      // A stop may race with a note or pause. It must only affect the same live session.
      const emergency=action==='stopped' && f.session && f.session===t.session?.id;
      if (!action || (!emergency&&t.version!==f.version) || t.done || t.pending)
        return '任务状态已变化，请重新查看。';
      if (action==='pending') {
        if (busy) return '小禾已有协助申请，请先查看进度。';
        if (!authorize(t,member)) return '请由家庭管理员或任务创建者授权。';
        if (f.scope!=='camera-arm-base-once' || !f.text?.trim()) return '请确认本次授权和协助内容。';
        return;
      }
      if (action==='suggested' && !active(t.stage) && t.stage!=='suggested' && authorize(t,member)) return;
      if (!next[t.stage]?.includes(action)) return '当前状态不支持此操作。';
      if (action==='declined' && !authorize(t,member)) return '请由管理员或任务创建者处理。';
      if (action==='note' && !f.text?.trim()) return '请输入留言。';
      if (!['declined','stopped','paused'].includes(action) && member!==t.session?.actor && member!=='cathy')
        return '请由申请人或管理员操作。';
    }
    function apply(e) {
      const {ref,kind,fields:f}=e;
      if (!ref || kind==='pin') return;
      const t=task(ref);
      t.version=e.id;
      if (kind==='assign') t.creator=e.actor;
      if (kind==='share') return;
      if (helpRefs.has(ref)) {
        if (kind==='say'&&f.proposal) {
          if(f.card==='2') t.done=true;
          else t.pendingRule=true;
        }
        if (kind==='confirm'&&t.pendingRule)t.done=true;
        if (['cancel','confirm'].includes(kind))t.pendingRule=false;
      }
      if (kind==='finish') t.done=true;
      if (kind==='reopen') t.done=false;
      if (kind==='say' && ['proposal','nameNext','roomNext','timingNext','ownerNext'].some(k=>Object.hasOwn(f,k)))
        t.pending=f.card!=='2';
      if (['confirm','cancel','finish'].includes(kind)) t.pending=false;
      if (kind!=='remote') {
        if (t.stage==='suggested' && ['finish','start','confirm','pause'].includes(kind)) t.stage='';
        return;
      }
      if (f.action==='suggested') {t.stage='suggested';return;}
      if (f.action==='pending' || f.action==='declined') {
        t.session={id:e.id,actor:e.actor,start:e.time,events:[],text:f.text,note:f.note,stage:f.action};
        t.history.unshift(t.session);
      }
      if (f.action!=='note') t.stage=f.action;
      if (active(t.stage)) busy=ref;
      else if (busy===ref) busy='';
      if (t.session) {
        t.session.events.push(e);
        t.session.stage=t.stage;
        t.session.updated=e.time;
      }
    }
    return {task,authorize,check,apply,get busy(){return busy;}};
  }
  const api={create,example,active,titles,helpRefs};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.RemoteState=api;
})(globalThis);
