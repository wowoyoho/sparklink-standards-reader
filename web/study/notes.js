import {el, button, field, site} from './ui.js';

const prefix = `sparklink.notes.1:${site.pathname}:`;
const drafts = new Map();

export function renderNotes(container, section, subject = '') {
  const scope = `${prefix}${section.anchor}:`;
  let draft = drafts.get(scope) || {text: '', subject: ''};
  if (subject && !draft.text) draft = {text: '', subject};
  const box = el('div', 'study-compose');
  const textarea = el('textarea');
  textarea.rows = 4;
  textarea.required = true;
  textarea.maxLength = 8000;
  textarea.placeholder = '写下你的理解或待确认的问题…';
  textarea.value = draft.text;
  const form = el('form');
  if (draft.subject) form.append(el('blockquote', 'study-quote', draft.subject));
  const status = el('p', 'study-status');
  status.setAttribute('role', 'status');
  const save = el('button', 'study-primary', draft.id ? '保存修改' : '保存批注');
  save.type = 'submit';
  const actions = el('div', 'study-actions');
  actions.append(save);
  const refresh = () => renderNotes(container, section);
  if (draft.id || draft.subject) actions.append(button('取消', () => { drafts.delete(scope); refresh(); }, 'study-text-button'));
  form.append(field(draft.id ? '修改批注' : '添加批注', textarea), actions, status);
  const list = el('div', 'study-note-list');
  box.append(form, el('p', 'study-footnote', '批注保存在此浏览器。'));
  container.replaceChildren(box, list);
  textarea.addEventListener('input', () => { draft.text = textarea.value; drafts.set(scope, draft); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = textarea.value.trim();
    if (!text) { status.textContent = '请先填写批注。'; return; }
    try {
      const id = draft.id || crypto.randomUUID();
      const record = {id, text, subject: draft.subject, time: new Date().toISOString()};
      localStorage.setItem(scope + id, JSON.stringify(record));
      drafts.delete(scope);
      refresh();
    } catch { status.textContent = '浏览器未能保存批注，请复制文本后检查存储空间或权限。'; }
  });
  let notes;
  try {
    notes = Object.keys(localStorage).filter(key => key.startsWith(scope)).flatMap(key => {
      try {
        const note = JSON.parse(localStorage.getItem(key));
        return note && scope + note.id === key && typeof note.text === 'string' ? [note] : [];
      } catch { return []; }
    }).sort((a, b) => b.time.localeCompare(a.time));
  } catch { status.textContent = '当前浏览器无法访问本地批注。'; return; }
  for (const note of notes) {
    const item = el('div', 'study-saved-note');
    const meta = el('div', 'study-note-meta');
    const date = new Date(note.time);
    meta.append(el('time', '', date.toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit'})));
    meta.append(button('修改', () => {
      drafts.set(scope, {...note}); refresh(); container.querySelector('textarea').focus();
    }, 'study-text-button'), button('删除', () => {
      if (!window.confirm('删除这条批注？')) return;
      try {
        localStorage.removeItem(scope + note.id);
        if (draft.id === note.id) drafts.delete(scope);
        refresh();
      } catch { status.textContent = '删除失败，请检查浏览器存储权限。'; }
    }, 'study-text-button'));
    if (note.subject) item.append(el('blockquote', 'study-quote', note.subject));
    item.append(el('p', 'study-note-text', note.text), meta);
    list.append(item);
  }
}
