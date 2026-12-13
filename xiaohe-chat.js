const byId = id => document.getElementById(id);
const chat = byId('chat');
const status = byId('status');
const reply = byId('reply');
const outcome = byId('outcome');
const robotView = byId('robot-view');
const viewImage = byId('view-image');
const viewMeta = byId('view-meta');
const modelDialog = byId('model-dialog');
const modelForm = byId('model-form');
const keyInput = byId('api-key');

const targets = { wardrobe: '衣柜', basket: '收纳篮', bed: '床上' };
const fixedCaptureTargets = ['wardrobe', 'basket'];
const vagueLocations = ['这边', '那边', '这里', '那里', '这儿', '那儿', '随便', '随便哪儿', '别处', '原处'];
const images = {
  holding: '夹爪夹着干毛巾，前方是衣柜和收纳篮',
  approaching: '夹爪向收纳位置靠近，毛巾仍在夹爪上',
  blocked: '夹爪停下，毛巾仍夹在手上',
  wardrobe: '干毛巾放在衣柜搁板上',
  basket: '干毛巾放在收纳篮里',
  bed: '干毛巾放在床上，夹爪已松开',
};
const examples = [
  '爱放哪放哪吧。',
  '放到床上。',
  '放在床头柜上。',
  '干的放衣柜，湿的先放篮子。以后也这样。',
  '放那边。',
  '还是放篮子吧。',
  '做到哪了？',
];

let state;
let timer;
let latestFrame;
let activeConfig;
let serverDefault;
let connectionTest;
let currentTurn;
let savedRule;
try {
  savedRule = JSON.parse(localStorage.getItem('xiaohe-towel-rule'));
} catch {
  savedRule = null;
}
let exampleIndex = 0;

function isLocation(value) {
  return typeof value === 'string' && (Object.hasOwn(targets, value) || (
    value.length >= 2 && value.length <= 24
    && /^[\u3400-\u9fff0-9A-Za-z]+(?:[ ·-][\u3400-\u9fff0-9A-Za-z]+)*$/.test(value)
    && /[\u3400-\u9fff]/.test(value) && !vagueLocations.includes(value)
  ));
}

function locationName(target) {
  return Object.hasOwn(targets, target) ? targets[target] : target;
}

function placementPhrase(target) {
  return (fixedCaptureTargets.includes(target) ? '进' : '到') + locationName(target);
}

function updateRobotView() {
  if (!latestFrame) return;
  viewImage.src = latestFrame.src;
  viewImage.alt = latestFrame.alt;
  const label = state.frame ? '最近一张演示快照' : '当前步骤暂无画面，显示上一张演示快照';
  viewMeta.textContent = status.textContent + ' · ' + label + ' ' + latestFrame.time;
}

function attachCapture(bubble) {
  if (state.frame) {
    latestFrame = {
      src: 'xiaohe-chat-media/' + state.frame + '.jpg',
      alt: images[state.frame],
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    };
  }
  if (!latestFrame) return;
  const figure = document.createElement('figure');
  figure.className = 'capture';
  const img = document.createElement('img');
  img.src = latestFrame.src;
  img.alt = latestFrame.alt;
  const caption = document.createElement('figcaption');
  caption.textContent = (state.frame ? '演示快照' : '当前步骤暂无画面 · 上一张演示快照') + ' · ' + latestFrame.time;
  figure.append(img, caption);
  bubble.append(figure);
  if (robotView.open) updateRobotView();
}

function attachMessageTools(bubble) {
  const tools = document.createElement('div');
  tools.className = 'message-tools';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'view-link';
  button.title = '进入机器人实时视角';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-haspopup', 'dialog');
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="5.5" width="12.5" height="13" rx="2.5"/><path d="M15.5 10 21 7.5v9L15.5 14"/></svg>';
  button.onclick = () => {
    updateRobotView();
    if (!robotView.open) robotView.showModal();
  };
  tools.append(button);
  bubble.after(tools);
}

function follow() {
  chat.scrollTop = chat.scrollHeight;
}

function message(body, { user = false, capture = false } = {}) {
  const row = document.createElement('div');
  row.className = 'entry' + (user ? ' user' : '');
  const name = document.createElement('small');
  name.className = 'name';
  name.textContent = user ? '你' : '小禾';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  const copy = document.createElement('p');
  copy.className = 'bubble-copy';
  copy.textContent = body;
  bubble.append(copy);
  row.append(name, bubble);
  if (!user && capture) {
    attachCapture(bubble);
    attachMessageTools(bubble);
  }
  chat.append(row);
  follow();
  return bubble;
}

function card(bubble, lines, buttons, kind = 'task') {
  const el = document.createElement('div');
  el.className = 'card';
  for (const line of lines) {
    const p = document.createElement('p');
    p.textContent = line;
    el.append(p);
  }
  if (buttons.length) {
    const actions = document.createElement('div');
    actions.className = 'actions ' + kind + '-actions';
    for (const [label, run, primary] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (primary) button.className = 'primary';
      button.onclick = run;
      actions.append(button);
    }
    el.append(actions);
  }
  bubble.append(el);
  follow();
  return el;
}

function clearActions(kind = 'task') {
  for (const button of chat.querySelectorAll('.' + kind + '-actions button')) button.disabled = true;
}

function stage(phase, label) {
  state.phase = phase;
  status.textContent = label;
}

function targetButtons() {
  return Object.entries(targets).map(([target, label]) => [
    label, () => submitGuidance('放' + placementPhrase(target), { intent: 'place', target }),
  ]);
}

function askTarget(text, { capture = false } = {}) {
  clearActions();
  stage('waiting', '等待指导');
  card(message(text, { capture }), [], targetButtons());
}

function setPending(pending) {
  byId('pending').hidden = !pending;
  byId('send').disabled = pending;
}

function cancelPending() {
  currentTurn?.abort();
  currentTurn = null;
  setPending(false);
}

function reset() {
  clearTimeout(timer);
  cancelPending();
  state = { phase: 'waiting', failed: false, frame: 'holding', target: null, previousGuidance: '' };
  chat.replaceChildren();
  askTarget('我拿着一条卧室的干毛巾。你想让我放在哪里？可以选一个位置，也可以直接告诉我。', { capture: true });
  reply.value = '';
}

function ruleLines(rule) {
  const lines = [];
  if (isLocation(rule?.dry)) lines.push('干毛巾放' + placementPhrase(rule.dry));
  if (isLocation(rule?.wet)) lines.push('湿毛巾放' + placementPhrase(rule.wet));
  return lines;
}

function offerRule(bubble, decision) {
  if (!decision.dry && !decision.wet) return;
  clearActions('preference');
  const proposed = { dry: decision.dry, wet: decision.wet };
  const updated = { dry: proposed.dry ?? savedRule?.dry, wet: proposed.wet ?? savedRule?.wet };
  const replaces = ['dry', 'wet'].some(key => proposed[key] && savedRule?.[key] && proposed[key] !== savedRule[key]);
  const prefix = replaces ? '更新卧室收纳习惯' : '记为卧室收纳习惯';
  const lines = [prefix + ' · ' + ruleLines(updated).join('，')];
  if (replaces) lines.push('原规则 · ' + ruleLines(savedRule).join('，'));
  const result = card(bubble, lines, [
    ['不保存', () => finish('这次的任务照常处理。我不会保存这条习惯。')],
    ['确认记住', () => {
      savedRule = updated;
      let label = '这条卧室收纳习惯已保存在当前浏览器。';
      try {
        localStorage.setItem('xiaohe-towel-rule', JSON.stringify(savedRule));
      } catch {
        label = '这条习惯已记在本次演示中，刷新后会清除。';
      }
      finish(label);
    }, true],
  ], 'preference');
  function finish(text) {
    clearActions('preference');
    result.append(Object.assign(document.createElement('p'), { textContent: '已处理' }));
    message(text);
  }
}

function execute(target) {
  clearActions();
  state.target = target;
  const hasProcessFrames = fixedCaptureTargets.includes(target);
  state.frame = hasProcessFrames ? 'approaching' : null;
  stage('running', '执行中');
  card(message('我已开始尝试把毛巾放' + placementPhrase(target) + '。', { capture: true }), [], [
    ['暂停', () => {
      cancelPending();
      pauseTask();
    }],
  ]);
  timer = setTimeout(() => {
    clearActions();
    if (outcome.value === 'fail' && !state.failed) {
      state.failed = true;
      state.frame = hasProcessFrames ? 'blocked' : null;
      stage('blocked', '需要协助');
      card(message('夹爪没能对准放置位置（' + locationName(target) + '）。我已停下，毛巾还在夹爪上。', { capture: true }), [], [
        ['重试当前目标', () => execute(target), true],
        ['换个位置', () => askTarget('我会保持停下。你希望我把毛巾放在哪里？')],
      ]);
      return;
    }
    state.frame = Object.hasOwn(images, target) ? target : null;
    stage('done', '已完成');
    message('这条干毛巾已经放' + placementPhrase(target) + '。', { capture: true });
  }, 6500);
}

function pauseTask() {
  if (state.phase === 'running') {
    clearTimeout(timer);
    clearActions();
    state.frame = 'holding';
    stage('paused', '已暂停');
    return message('我已暂停，毛巾还在夹爪上。你可以告诉我新的收纳位置。', { capture: true });
  }
  if (state.phase === 'blocked') return message('我已经停下，毛巾还在夹爪上。');
  if (state.phase === 'waiting' || state.phase === 'paused') return message('我现在停着，正在等你的指导。');
  return reportStatus();
}

function reportStatus() {
  const details = {
    waiting: '我停在收纳这一步，正在等你选位置。',
    paused: '我已暂停，毛巾还在夹爪上。',
    running: '我正在尝试把这条干毛巾放' + placementPhrase(state.target) + '。',
    blocked: '我没能对准放置位置（' + locationName(state.target) + '），已经停下。毛巾还在夹爪上。',
    done: '这条干毛巾已经放' + placementPhrase(state.target) + '。',
    cancelled: '这次任务已结束，毛巾停留在夹爪中。',
  };
  return message(details[state.phase]);
}

function replyToChat(text) {
  const bridge = {
    waiting: '手上这条毛巾，你想让我放在哪里？',
    paused: '毛巾还在夹爪上。你准备好了，再告诉我放在哪里。',
    running: '我正在把毛巾放' + placementPhrase(state.target) + '，有结果我再告诉你。',
    blocked: '毛巾这边还停着。你可以点刚才的「重试当前目标」或「换个位置」。',
    done: '毛巾这边已经放' + placementPhrase(state.target) + '了。',
    cancelled: '刚才的毛巾收纳已经取消了。',
  };
  const bubble = message(text + '\n\n' + bridge[state.phase]);
  if (state.phase === 'waiting' || state.phase === 'paused') {
    clearActions();
    card(bubble, [], targetButtons());
  }
}

function applyDecision(decision, userText) {
  const { intent, target } = decision;
  if (intent === 'greeting' || intent === 'chat') {
    const spoken = decision.reply ?? '你好呀，我是小禾。';
    if (userText) state.previousChat = { user: userText, reply: spoken };
    return replyToChat(spoken);
  }
  if (userText && ['place', 'delegate', 'clarify', 'pause', 'cancel', 'rule'].includes(intent)) state.previousGuidance = userText;
  if (intent === 'status') return reportStatus();
  if (intent === 'pause') return pauseTask();
  if (intent === 'rule') return offerRule(message('我把这条指导理解为以后的收纳习惯。'), decision);
  if (state.phase === 'done' || state.phase === 'cancelled') {
    return offerRule(message('这次任务已经结束。要试另一条指令，可以点「重新演示」。'), decision);
  }
  if (intent === 'cancel') {
    clearTimeout(timer);
    clearActions();
    state.frame = 'holding';
    stage('cancelled', '已取消');
    return message('我已停止这次收纳。毛巾还在夹爪上。', { capture: true });
  }
  if (intent === 'unsupported') return message('这次我在处理手上这条干毛巾。你可以告诉我一个适合放它的具体位置。');
  if (intent === 'clarify') {
    const question = decision.reply ?? '你指的是哪个位置？可以直接说，比如「床头柜上」。';
    if (state.phase === 'running') {
      clearTimeout(timer);
      state.frame = 'holding';
      return askTarget('我先暂停了。' + question, { capture: true });
    }
    return askTarget(question);
  }
  const delegated = intent === 'delegate';
  if ((intent !== 'place' && !delegated) || !isLocation(target)) return;
  if (state.phase === 'running' && state.target === target) {
    return offerRule(reportStatus(), decision);
  }
  const changing = state.phase === 'running';
  if (changing) {
    clearTimeout(timer);
    state.frame = 'holding';
    stage('paused', '已暂停');
  }
  if (delegated) {
    const lead = changing ? '我停下原来的动作了。这次我来选，先放' : '那我先把毛巾放';
    message(lead + placementPhrase(target) + '。' + (decision.reply ?? '这样下次拿也方便。'));
  } else {
    const understood = changing
      ? '收到，改放' + placementPhrase(target) + '。我已停下原来的动作，接下来会尝试新的位置。'
      : '收到，这条干毛巾放' + placementPhrase(target) + '。接下来我会尝试放置。';
    offerRule(message(understood), decision);
  }
  execute(target);
}

function localLocation(text, isPlacement) {
  if (/^衣柜(?:里|内|里面)?$/.test(text)) return 'wardrobe';
  if (/^(?:收纳篮|篮子|篮)(?:里|内|里面)?$/.test(text)) return 'basket';
  if (/^床(?:上|上面|面)?$/.test(text)) return 'bed';
  if (
    isLocation(text)
    && !/不要|别|或|还是|以及|和|同时|然后|再去|再放|再把|火上|炉灶|人身上/.test(text)
    && (isPlacement ? /(?:[上面侧边角里内柜架头尾桌椅窗]|沙发)$/.test(text) : /[上侧边角]$/.test(text))
  ) return text;
  return null;
}

function localDecision(source) {
  const greeting = /^(?:你好[呀啊哇]?(?:小禾)?|您好[呀啊]?|哈喽|嗨[呀啊]?|小禾在吗|在吗|hello|hi)(?=$|[，。！？、,.!?\s])/i;
  const input = source.trim().replace(greeting, '').replace(/^[，。！？、,.!?\s]+/, '');
  if (!input) return { intent: 'greeting' };
  const clean = input.replace(/[，。！？、,.!?\s]/g, '');
  if (/^(先)?(暂停|停一下|先停|先停一下|等一下|等等)(吧|一下)?$/.test(clean)) return { intent: 'pause' };
  if (/^(取消|结束|停止)(这次|任务|这次任务)?(吧)?$/.test(clean)) return { intent: 'cancel' };
  if (/进度|做到哪|还要多久|在做什么|完成了吗|放好了吗/.test(clean)) return { intent: 'status' };
  const plain = clean.replace(/[吧呀啊]$/, '');
  const leavesChoice = /^(?:你)?(?:看着办|决定|自己选|来选|随意|随便选|说了算)$/.test(plain)
    || /^(?:(?:放)?哪(?:里|儿|边)?)?都(?:行|可以)$/.test(plain)
    || /^随便(?:放(?:哪(?:儿|里)?)?)?$/.test(plain)
    || /^(?:爱|想)放哪(?:儿|里)?就?放哪(?:儿|里)?$/.test(plain);
  if (leavesChoice) {
    let target = 'wardrobe';
    if (state.phase === 'running') target = state.target;
    if (state.phase === 'blocked' && state.target === 'wardrobe') target = 'basket';
    return { intent: 'delegate', target };
  }
  const proposed = { dry: null, wet: null };
  const wantsRule = /以后|记住|每次/.test(clean);
  const negative = /不(?:要|能|放|是)|别|或者|还是.*还是/.test(clean) || /[?？]/.test(input);
  if (wantsRule && !negative) {
    const ruleFor = condition => {
      const pattern = new RegExp(condition + '(?:毛巾|的)?(?:都|就|默认)?(?:先)?放(?:进|到|在)?([^，。！？、,.!\\s]+)');
      const location = input.match(pattern)?.[1];
      return location ? localLocation(location, true) : null;
    };
    proposed.dry = ruleFor('干');
    proposed.wet = ruleFor('湿');
  }
  const primary = input.split(/[，。！？、,.!?]|以后|记住|每次/)[0].trim().replace(/(?:吧|好了|就行)$/, '');
  const direct = primary.match(/^(?:麻烦|请|还是|先|就|这次|(?:把)?(?:手上的?|这条)?(?:干毛巾|毛巾|它))*(?:改放|放|摆|搁)(?:进|到|在|回)?(.+)$/);
  const example = /^干(?:的|毛巾)放衣柜[，、,]\s*湿(?:的|毛巾)(?:先)?放(?:收纳篮|篮子)[。。，,\s]*(?:以后|下次)也这样[。！!\s]*$/.test(input);
  const target = negative || /(?:放|搁|摆)(?:到|进|在)?(?:火|炉灶|人身)/.test(clean)
    ? null
    : example ? 'wardrobe' : localLocation(direct?.[1] ?? primary, Boolean(direct));
  if (target && wantsRule && /以后也这样|记住这条/.test(clean) && !proposed.dry) proposed.dry = target;
  if (target) return { intent: 'place', target, ...proposed };
  if (proposed.dry || proposed.wet) return { intent: 'rule', ...proposed };
  if (/放|搁|摆|哪里|那边|这边|衣柜|篮/.test(clean)) return { intent: 'clarify' };
  return { intent: 'unsupported' };
}

async function modelRequest(payload, signal) {
  const { config, ...request } = payload;
  const credentials = config.provider === 'kimi' ? { provider: 'kimi' } : { config };
  const response = await fetch('/api/chat/interpret', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...request, ...credentials }),
    signal,
  });
  const parsed = await response.json().catch(() => ({}));
  if (!response.ok || !parsed.decision) {
    throw new Error(parsed.error || '没有收到模型结果，请确认本机服务正在运行。');
  }
  return parsed.decision;
}

async function submitGuidance(text, knownDecision, options = {}) {
  if (currentTurn) return;
  clearActions('retry');
  if (!options.retry) message(text, { user: true });
  const previousGuidance = options.previousGuidance ?? state.previousGuidance;
  const local = knownDecision ?? localDecision(text);
  if (!activeConfig || knownDecision || local.intent === 'pause' || local.intent === 'cancel') {
    applyDecision(local, text);
    return;
  }
  if (state.phase === 'running' && local.intent === 'place' && local.target !== state.target) {
    clearTimeout(timer);
    clearActions();
    state.frame = 'holding';
    stage('paused', '已暂停');
    message('我已暂停当前动作，先确认你希望我怎么调整。', { capture: true });
  }
  const turn = new AbortController();
  currentTurn = turn;
  setPending(true);
  try {
    const decision = await modelRequest({
      config: activeConfig,
      context: { phase: state.phase, currentTarget: state.target, previousGuidance, previousChat: state.previousChat, message: text },
    }, turn.signal);
    if (currentTurn === turn) applyDecision(decision, text);
  } catch (error) {
    if (currentTurn !== turn) return;
    card(message('我没能从模型取得可用的回答。'), [error.message], [
      ['重试', () => submitGuidance(text, null, { retry: true, previousGuidance }), true],
      ['用本地规则处理这句', () => {
        clearActions('retry');
        applyDecision(local, text);
      }],
    ], 'retry');
  } finally {
    if (currentTurn === turn) {
      currentTurn = null;
      setPending(false);
    }
  }
}

function modelFeedback(message, error = false) {
  const feedback = byId('model-feedback');
  feedback.textContent = message;
  feedback.dataset.error = String(error);
}

function showMode() {
  const mode = activeConfig?.provider === 'kimi' ? 'Kimi' : '大模型对话';
  byId('mode-label').textContent = activeConfig ? mode : '规则演示';
  byId('model-mode').textContent = activeConfig ? '已启用 · ' + activeConfig.model : '当前使用本地规则';
  byId('use-rules').disabled = !activeConfig;
}

async function serviceStatus() {
  const response = await fetch('/api/chat/health', { signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error();
  const health = await response.json();
  if (health.service !== 'xiaohe-chat') throw new Error();
  return health;
}

async function initializeModel() {
  if (location.protocol === 'file:') return;
  setPending(true);
  byId('pending').hidden = true;
  byId('open-model').disabled = true;
  try {
    const { defaultModel } = await serviceStatus();
    if (defaultModel?.provider !== 'kimi') return;
    serverDefault = defaultModel;
    activeConfig = defaultModel;
    byId('base-url').value = defaultModel.baseUrl;
    byId('model-name').value = defaultModel.model;
    keyInput.placeholder = '本机服务已配置 · 无需再填';
    byId('key-hint').textContent = '使用默认 Kimi 时留空。更换服务时可填写对应密钥。';
    showMode();
  } catch {
    // The static preview can still run without the model service.
  } finally {
    setPending(false);
    byId('open-model').disabled = false;
  }
}

async function openModel() {
  byId('activate-model').disabled = true;
  modelDialog.showModal();
  if (location.protocol === 'file:') {
    byId('activate-model').disabled = true;
    modelFeedback('双击打开时可离线演示。接入模型请运行小禾本机服务后打开 http://127.0.0.1:4174/。');
    return;
  }
  try {
    await serviceStatus();
    byId('activate-model').disabled = Boolean(connectionTest);
  } catch {
    byId('activate-model').disabled = true;
    modelFeedback('请通过小禾本机服务打开此页，再测试模型连接。', true);
  }
}

modelForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (connectionTest || byId('activate-model').disabled) return;
  const baseUrl = byId('base-url').value.trim();
  const model = byId('model-name').value.trim();
  const apiKey = keyInput.value.trim()
    || (activeConfig?.baseUrl === baseUrl && activeConfig.model === model ? activeConfig.apiKey : '');
  const useServerKey = !apiKey && serverDefault?.baseUrl === baseUrl && serverDefault.model === model;
  const config = useServerKey ? serverDefault : { baseUrl, model, apiKey };
  const test = new AbortController();
  connectionTest = test;
  for (const input of modelForm.querySelectorAll('input')) input.disabled = true;
  byId('activate-model').disabled = true;
  modelFeedback('正在请模型解析一句示例指导…');
  try {
    const decision = await modelRequest({ config, test: true }, test.signal);
    if (connectionTest !== test) return;
    activeConfig = config;
    keyInput.value = '';
    keyInput.placeholder = useServerKey ? '本机服务已配置 · 无需再填'
      : apiKey ? '已保留密钥 · 留空继续使用' : '此连接未使用密钥';
    showMode();
    modelFeedback('连接成功 · 小禾把示例指导理解为「放' + placementPhrase(decision.target) + '」。');
  } catch (error) {
    if (connectionTest === test) modelFeedback(error.message + (activeConfig ? ' 此前启用的连接仍可用。' : ''), true);
  } finally {
    if (connectionTest === test) {
      connectionTest = null;
      for (const input of modelForm.querySelectorAll('input')) input.disabled = false;
      byId('activate-model').disabled = false;
    }
  }
});

modelDialog.addEventListener('close', () => {
  if (!connectionTest) return;
  connectionTest.abort();
  connectionTest = null;
  for (const input of modelForm.querySelectorAll('input')) input.disabled = false;
  byId('activate-model').disabled = false;
  modelFeedback('已停止等待连接测试。');
});

byId('use-rules').onclick = () => {
  if (connectionTest) {
    connectionTest.abort();
    connectionTest = null;
    for (const input of modelForm.querySelectorAll('input')) input.disabled = false;
    byId('activate-model').disabled = false;
  }
  activeConfig = null;
  keyInput.value = '';
  keyInput.placeholder = serverDefault ? '本机服务已配置 · 无需再填' : '仅保留在本次页面会话';
  cancelPending();
  showMode();
  modelFeedback('已切回本地规则。');
};
byId('open-model').onclick = openModel;
byId('composer').onsubmit = event => {
  event.preventDefault();
  const text = reply.value.trim();
  if (!text || currentTurn) return;
  reply.value = '';
  submitGuidance(text);
};
byId('example').onclick = () => {
  reply.value = examples[exampleIndex++ % examples.length];
  reply.focus();
};
byId('reset').onclick = reset;
showMode();
reset();
initializeModel();
