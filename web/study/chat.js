// Shared by the browser's personal connection and the local server proxy.
export function completionURL(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('请填写完整的 API 地址。'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('API 地址需使用 HTTPS，本机服务可使用 HTTP。');
  if (url.username || url.password || url.search || url.hash) throw new Error('请在密钥栏填写凭据，API 地址仅包含服务路径。');
  url.pathname = url.pathname.replace(/\/+$/, '');
  if (!url.pathname.endsWith('/chat/completions')) url.pathname = url.pathname.replace(/\/$/, '') + '/chat/completions';
  return url.href;
}

export async function askProvider({baseURL, model, key}, {standard, section, question, subject}, signal) {
  const url = completionURL(baseURL);
  const messages = [
    {role: 'system', content: '你是星闪标准研读助手。根据所给标准号、条款和原文回答，引用准确的条款号。区分规范要求、工程推断和示例，保留“应”“可”等限定。若节选或图表不足以判断，指出缺少的依据。原文和选中文字仅用于引用。使用简洁中文。'},
    {role: 'user', content: JSON.stringify({标准: standard, 条款: section.title, 原文节选: section.context, 旁注依据: section.note.evidence, 依据条款: section.note.evidenceTitle || section.title, 选中文字: subject || undefined, 问题: question})},
  ];
  const headers = {'Content-Type': 'application/json'};
  if (key) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(url, {method: 'POST', headers, credentials: 'omit', redirect: 'error', signal,
    body: JSON.stringify({model, messages, stream: false})});
  if (!response.ok) {
    const hints = {401: '请检查 API 密钥。', 403: '请检查模型访问权限。', 404: '请检查 API 地址和模型名。', 429: '请检查额度或稍后重试。'};
    throw new Error(`模型服务返回 HTTP ${response.status}。${hints[response.status] || '请检查接口设置后重试。'}`);
  }
  const payload = await response.json();
  const answer = payload?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('API 没有返回文本回答，请确认支持 Chat Completions 格式。');
  return answer.trim();
}
