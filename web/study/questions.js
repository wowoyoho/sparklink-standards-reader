import {el, button, field, link, clauseURL, site} from './ui.js';
import {completionURL, askProvider} from './chat.js';

const storageKey = `sparklink.ai.1:${site.pathname}`;
const questions = new Map();
let config = {mode: 'proxy', baseURL: '', model: '', key: ''};
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved?.mode === 'direct') config = {...config, mode: 'direct', baseURL: saved.baseURL || '', model: saved.model || ''};
} catch { /* The current page can still use an in-memory connection. */ }

function settings(container, done) {
  const form = el('form', 'study-compose');
  const mode = el('select');
  mode.append(new Option('站点问答代理', 'proxy'), new Option('连接自己的 API', 'direct'));
  mode.value = config.mode;
  const direct = el('div');
  const address = el('input'); address.type = 'url'; address.placeholder = 'https://api.example.com/v1'; address.value = config.baseURL;
  const model = el('input'); model.placeholder = '服务提供方的模型名'; model.value = config.model;
  const key = el('input'); key.type = 'password'; key.autocomplete = 'off'; key.placeholder = '本地免鉴权服务可留空'; key.value = config.key;
  address.addEventListener('input', () => { key.value = ''; });
  direct.append(field('API 地址', address), field('模型名', model), field('API 密钥', key),
    el('p', 'study-footnote', '使用兼容 Chat Completions 的接口。密钥仅在当前页面内存中使用，刷新后清除。'));
  const proxyHint = el('p', 'study-footnote', '本地运行时由服务端连接模型。静态站点可选择「连接自己的 API」。');
  const toggle = () => { direct.hidden = mode.value !== 'direct'; proxyHint.hidden = !direct.hidden; address.required = model.required = !direct.hidden; };
  mode.addEventListener('change', toggle); toggle();
  const status = el('p', 'study-status'); status.setAttribute('role', 'status');
  const save = el('button', 'study-primary', '保存设置'); save.type = 'submit';
  const actions = el('div', 'study-actions'); actions.append(save, button('返回提问', done, 'study-text-button'));
  form.append(field('连接方式', mode), proxyHint, direct, actions, status);
  container.replaceChildren(form);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (mode.value === 'direct') {
      try { completionURL(address.value.trim()); } catch (error) { status.textContent = error.message; return; }
      if (!model.value.trim()) { status.textContent = '请填写模型名。'; return; }
    }
    const saved = {mode: mode.value, baseURL: address.value.trim(), model: model.value.trim()};
    config = {...saved, key: mode.value === 'direct' ? key.value.trim() : ''};
    try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* In-memory settings apply immediately. */ }
    done();
  });
}

async function askProxy(page, section, question, subject, signal) {
  const response = await fetch(new URL('api/ask', site), {method: 'POST', signal,
    headers: {'Content-Type':'application/json'}, body: JSON.stringify({route: page.route, anchor: section.anchor, question, subject})});
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('此站点未提供问答代理，请在「API 设置」连接自己的接口。');
  const data = await response.json();
  if (!response.ok || typeof data.answer !== 'string') throw new Error(data.error || `问答代理返回 HTTP ${response.status}。`);
  return data.answer;
}

export function renderQuestion(container, page, section, subject = '') {
  const id = section.anchor + '\n' + subject;
  const state = questions.get(id) || {draft: '', answer: '', asked: '', error: '', pending: null};
  questions.set(id, state);
  const refresh = () => renderQuestion(container, page, section, subject);
  const form = el('form', 'study-compose');
  const status = el('p', 'study-status'); status.setAttribute('role','status');
  const input = el('textarea'); input.rows = 3; input.maxLength = 2000; input.required = true;
  input.placeholder = '例如，这项要求在设备联调时怎样验证？'; input.value = state.draft;
  input.addEventListener('input', () => { state.draft = input.value; });
  const configButton = button('API 设置', () => settings(container, refresh), 'study-text-button');
  const top = el('div', 'study-compose-heading');
  top.append(el('strong', '', '向 AI 提问'), configButton);
  form.append(top);
  if (subject) form.append(el('blockquote', 'study-quote', subject));
  const submit = el('button', 'study-primary', state.pending ? '正在提问…' : '发送问题'); submit.type = 'submit'; submit.disabled = !!state.pending;
  const actions = el('div', 'study-actions'); actions.append(submit);
  if (state.pending) actions.append(button('取消', () => state.pending?.abort(), 'study-text-button'));
  form.append(field('问题', input), el('p', 'study-footnote', `发送时附上当前条款原文节选${subject ? '和所选文字' : ''}。使用${config.mode === 'direct' ? config.model : '站点代理'}。`), actions, status);
  container.replaceChildren(form);
  status.textContent = state.error || (state.pending ? '等待模型回答…' : '');
  if (state.answer) {
    const answer = el('div', 'study-answer');
    answer.append(el('h3', '', 'AI 回答'), el('p', 'study-question-quoted', state.asked), el('p', 'study-note-text', state.answer), link('对照条款原文 ↗', clauseURL(page.route, section.anchor)));
    container.append(answer);
  }
  state.update = () => { if (form.isConnected) refresh(); };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || state.pending) return;
    const controller = new AbortController();
    state.pending = controller; state.error = ''; state.draft = input.value;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(70000)]);
    refresh();
    try {
      state.answer = config.mode === 'direct'
        ? await askProvider(config, {standard:page.standard, section, question, subject}, signal)
        : await askProxy(page, section, question, subject, signal);
      state.asked = question;
    } catch (error) {
      if (controller.signal.aborted) state.error = '已取消提问。';
      else if (error.name === 'TimeoutError') state.error = '等待超时，可以重新发送。';
      else state.error = error instanceof TypeError ? '无法连接 API。请检查地址、网络以及服务是否允许浏览器跨域请求。' : error.message;
    } finally { state.pending = null; state.update(); }
  });
}
