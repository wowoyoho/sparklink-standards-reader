export const site = new URL('../', import.meta.url);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function button(text, action, className = 'study-button') {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

export function link(text, href, className = 'study-link') {
  const node = el('a', className, text);
  node.href = href;
  return node;
}

export function clauseURL(route, anchor, params = {}) {
  const url = new URL(`${route}/`, site);
  url.hash = anchor;
  url.search = new URLSearchParams(params).toString();
  return url.href;
}

export async function loadJSON(file) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error(`读取研读资料失败（HTTP ${response.status}）。`);
  return response.json();
}

export function field(label, input) {
  const node = el('label', 'study-field');
  node.append(el('span', '', label), input);
  return node;
}
