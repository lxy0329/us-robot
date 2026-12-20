// Run with node --test check-remote.cjs. All state is local to each test.
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,example}=require('./remote/state.js');
function setup(){
  const device=create();
  let seq=0;
  function act(action,{ref=example,actor='cathy',fields={},kind='remote'}={}){
    const e={kind,ref,actor,id:'event-'+(++seq),time:seq,
      fields:kind==='remote'?{action,version:device.task(ref).version,...fields}:fields};
    const issue=device.check(e,actor);
    if(issue)throw Error(issue);
    device.apply(e);
    return e;
  }
  const apply=(options={})=>act('pending',{fields:{text:'调整夹爪',scope:'camera-arm-base-once'},...options});
  return {device,act,apply};
}
test('小禾建议不等于申请，拒绝后不自动授权',()=>{
  const {device,act,apply}=setup();
  assert.equal(device.task(example).stage,'suggested');
  assert.equal(device.busy,'');
  assert.throws(()=>act('live'));
  assert.throws(()=>apply({actor:'alex'}));
  assert.throws(()=>act('pending',{fields:{text:'同意'}}));
  act('declined');
  assert.equal(device.busy,'');
  act('suggested');apply();
  assert.equal(device.task(example).history.length,2);
  assert.throws(()=>apply({ref:'demo-task-1'}));
  assert.throws(()=>act('live'));
  act('withdrawn');
  assert.equal(device.busy,'');
});
test('接单、暂停、恢复、完成不覆盖原任务状态',()=>{
  const {device,act,apply}=setup();
  apply();act('ready');act('live');
  assert.throws(()=>act('',{kind:'finish'}));
  act('paused',{actor:'alex'});
  assert.throws(()=>act('live',{actor:'alex'}));
  act('live');act('completed');
  assert.equal(device.task(example).done,false);
  assert.equal(device.busy,'');
  assert.throws(()=>act('live'));
});
test('同一会话的紧急终止优先于并发留言，旧操作不能终止下一次协助',()=>{
  const {device,act,apply}=setup();
  const session=apply().id;act('ready');const version=act('live').id;
  act('note',{fields:{text:'慢一点'}});
  const stop=()=>act('stopped',{actor:'alex',fields:{version,session}});
  stop();assert.equal(device.busy,'');
  apply();act('ready');act('live');
  assert.throws(stop);
  assert.equal(device.task(example).history[1].stage,'stopped');
});
test('成员仅可为自己创建的任务发起授权，任务更新后须重新确认',()=>{
  const {act,apply}=setup();
  const ref='group-a';
  act('',{kind:'assign',actor:'alex',ref});
  assert.throws(()=>apply({actor:'max',ref}));
  assert.throws(()=>apply({actor:'alex',ref,fields:{text:'调整角度',scope:'camera-arm-base-once',version:''}}));
  apply({actor:'alex',ref});act('withdrawn',{actor:'alex',ref});
  act('',{kind:'finish',ref});
  assert.throws(()=>apply({ref}));
});
