import {markArticle} from './article.js';
import {renderNotes} from './notes.js';
import {renderQuestion} from './questions.js';
import {el, button, link, clauseURL, loadJSON} from './ui.js';

const narrow = matchMedia('(max-width: 1023px)');
const glossary = () => termsRequest ||= loadJSON('terms.json').catch(error => { termsRequest = null; throw error; });
let termsRequest, current;
const css = el('link'); css.rel = 'stylesheet'; css.href = new URL('study.css', import.meta.url).href;
const tabs = [['read', '解读'], ['notes', '批注'], ['ask', '问 AI']];

class StudyRail {
  constructor(route, article) {
    this.route = route; this.article = article; this.heading = article.querySelector('h1');
    this.events = new AbortController(); this.tab = 'read'; this.open = !narrow.matches;
    this.selectedText = null; this.subject = ''; this.hitIndex = 0;
    this.rail = el('aside', 'study-rail'); this.rail.id = 'study-rail'; this.rail.setAttribute('aria-label','阅读旁注');
    this.launch = button('§　条款旁注', () => { this.show(true); this.closeButton.focus({preventScroll:true}); }, 'study-launch');
    this.launch.setAttribute('aria-controls', this.rail.id);
    const head = el('div', 'study-head');
    const identity = el('div', 'study-identity');
    const sign = el('span', 'study-sign', '§'); sign.setAttribute('aria-hidden','true');
    identity.append(sign, el('h2', '', '阅读旁注'));
    this.closeButton = button('×', () => { this.show(false); this.launch.focus({preventScroll:true}); }, 'study-close');
    this.closeButton.setAttribute('aria-label','收起旁注');
    head.append(identity, this.closeButton);
    this.picker = el('select'); this.picker.setAttribute('aria-label','选择当前条款');
    this.picker.addEventListener('change', () => {
      const anchor = this.picker.value;
      this.switchSection(anchor, this.tab);
      this.marks.nodes.get(anchor)?.scrollIntoView({block:'start', behavior:'instant'});
      history.replaceState(history.state, '', clauseURL(this.route, anchor));
    });
    const selector = el('label', 'study-picker'); selector.append(el('span','','当前条款'), this.picker);
    this.tabBar = el('div', 'study-tabs'); this.tabBar.setAttribute('aria-label', '旁注工具');
    for (const [id, label] of tabs) {
      const b = button(label, () => {
        const selection = this.selectedText;
        const term = this.term;
        this.switchSection(selection?.anchor || this.anchor, id, id === 'read' ? '' : (selection?.text || (term ? term.label : '')));
      }, 'study-tab');
      b.dataset.tab = id; this.tabBar.append(b);
    }
    this.content = el('div', 'study-content'); this.content.setAttribute('aria-label','旁注内容');
    this.content.append(el('p','study-footnote','正在读取条款旁注…'));
    this.rail.append(head, selector, this.tabBar, this.content);
    document.body.append(this.rail, this.launch);
    this.show(this.open); this.position();
    const {signal} = this.events;
    this.article.addEventListener('click', event => this.onArticleClick(event), {signal});
    document.addEventListener('selectionchange', () => this.rememberSelection(), {signal});
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.open && (narrow.matches || this.rail.contains(document.activeElement))) {
        this.show(false); this.launch.focus({preventScroll:true});
      }
    }, {signal});
    window.addEventListener('scroll', () => this.followReading(), {passive:true, signal});
    window.addEventListener('resize', () => this.position(), {passive:true, signal});
    window.addEventListener('hashchange', () => this.followURL(), {signal});
    narrow.addEventListener('change', () => this.show(!narrow.matches), {signal});
    window.addEventListener('storage', event => {
      if (this.page && this.tab === 'notes' && !this.rail.contains(document.activeElement) && event.key?.includes(`:${this.anchor}:`)) this.render();
    }, {signal});
  }

  show(open) {
    this.open = open; this.rail.hidden = !open; this.launch.hidden = open;
    this.launch.setAttribute('aria-expanded', String(open));
    if (open) this.position();
  }

  position() {
    if (!this.open || narrow.matches || !this.heading) return;
    const width = this.rail.offsetWidth;
    const left = Math.min(this.heading.getBoundingClientRect().right + 28, innerWidth - width - 16);
    this.rail.style.setProperty('--study-left', `${Math.round(left)}px`);
  }

  async load() {
    try {
      const [page, terms] = await Promise.all([loadJSON(`pages/${this.route}.json`), glossary()]);
      if (current !== this) return;
      this.page = page; this.byId = new Map(terms.map(term => [term.id, term]));
      this.sections = new Map(page.sections.map(section => [section.anchor, section]));
      this.marks = markArticle(this.article, page, terms);
      for (const section of page.sections) this.picker.append(new Option(section.title, section.anchor));
      this.switchSection(this.marks.atPosition(150)); this.followURL(); this.position();
      this.rail.dataset.ready = 'true';
    } catch (error) {
      if (current !== this) return;
      this.content.replaceChildren(el('p', 'study-status', error.message), button('重新读取', () => this.load()));
    }
  }

  anchorAt(node) {
    if (!this.marks) return null;
    let last = this.page.sections[0].anchor;
    for (const [anchor, heading] of this.marks.nodes) {
      if (heading === node || heading.contains(node)) return anchor;
      if (!(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      last = anchor;
    }
    return last;
  }

  rememberSelection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || !this.article.contains(selection.anchorNode) || !this.article.contains(selection.focusNode)) return;
    const range = selection.getRangeAt(0);
    this.selectedText = {anchor:this.anchorAt(range.startContainer), text:selection.toString().trim().slice(0,1000)};
  }

  onArticleClick(event) {
    if (!this.page) return;
    const a = event.target.closest('.study-term');
    if (a && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      this.openTerm(a.dataset.term, a.dataset.section, a); this.show(true);
      if (event.detail === 0 || narrow.matches) this.rail.querySelector('.study-back')?.focus({preventScroll:true});
    } else if (!event.target.closest('a,button') && window.getSelection()?.isCollapsed) {
      this.selectedText = null;
      const anchor = this.anchorAt(event.target);
      if (anchor && (this.anchor !== anchor || this.term)) this.switchSection(anchor, 'read');
    }
  }

  followReading() {
    if (this.frame || !this.marks || this.tab !== 'read' || this.term) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      const anchor = this.marks.atPosition(150);
      if (anchor !== this.anchor) this.switchSection(anchor);
    });
  }

  followURL() {
    if (!this.marks) return;
    const query = new URLSearchParams(location.search);
    let hash;
    try { hash = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const term = this.byId.get(query.get('term') || query.get('ref'));
    if (term) {
      const section = this.sections.has(hash) ? hash : term.route === this.route ? term.anchor : this.anchor;
      this.openTerm(term.id, section); this.show(true);
      if (query.has('ref') && this.hits.length) this.scrollToHit();
      else {
        this.definitionTarget = document.getElementById(hash);
        this.definitionTarget?.classList.add('study-definition-target');
        this.definitionTarget?.scrollIntoView({block:'start',behavior:'instant'});
      }
    } else if (this.sections.has(hash)) {
      this.switchSection(hash); this.marks.nodes.get(hash)?.scrollIntoView({block:'start',behavior:'instant'});
    }
  }

  clearHighlights() {
    this.definitionTarget?.classList.remove('study-definition-target');
    this.definitionTarget = null;
    for (const node of this.hits || []) node.classList.remove('study-hit');
    this.hits = [];
  }

  setAnchor(anchor) {
    cancelAnimationFrame(this.frame); this.frame = null;
    this.clearHighlights();
    if (this.anchor !== anchor) this.selectedText = null;
    this.marks.nodes.get(this.anchor)?.classList.remove('study-active-heading');
    this.anchor = anchor; this.picker.value = anchor;
    this.marks.nodes.get(anchor)?.classList.add('study-active-heading');
  }

  switchSection(anchor, tab = 'read', subject = '') {
    if (!this.sections?.has(anchor)) return;
    this.setAnchor(anchor);
    this.term = null; this.tab = tab; this.subject = subject;
    this.render();
  }

  openTerm(id, anchor, clicked) {
    const term = this.byId.get(id);
    if (!term || !this.sections.has(anchor)) return;
    this.setAnchor(anchor);
    this.selectedText = null; this.term = term; this.tab = 'read';
    this.hits = [...this.article.querySelectorAll('.study-term')].filter(n => n.dataset.term === id && n.dataset.section === anchor && !n.dataset.definition);
    this.hitIndex = Math.max(0, this.hits.indexOf(clicked));
    this.hits.forEach(n => n.classList.add('study-hit'));
    this.render();
  }

  scrollToHit() {
    this.hits[this.hitIndex]?.scrollIntoView({block:narrow.matches ? 'start' : 'center', behavior:'instant'});
  }

  render() {
    const section = this.sections.get(this.anchor);
    for (const tab of this.tabBar.children) tab.setAttribute('aria-pressed',String(tab.dataset.tab === this.tab));
    this.content.scrollTop = 0;
    if (this.tab === 'notes') return renderNotes(this.content, section, this.subject);
    if (this.tab === 'ask') return renderQuestion(this.content, this.page, section, this.subject);
    if (this.term) return this.renderTerm(this.term);
    const note = section.note;
    const why = el('section', 'study-card study-purpose');
    why.append(el('h3', '', '为什么这样规定'), el('p', '', note.why));
    const use = el('section', 'study-card study-application');
    use.append(el('h3', '', '如何应用'), el('p', '', note.application));
    const evidence = el('details', 'study-evidence');
    evidence.append(el('summary', '', '查看原文依据'), el('blockquote', 'study-quote', note.evidence),
      link(`定位${note.evidenceTitle ? ' ' + note.evidenceTitle : '原文'} ↗`, clauseURL(note.evidenceRoute || this.route, note.evidenceAnchor || this.anchor)));
    this.content.replaceChildren(why, use, evidence);
    const ids = [...(this.marks.sectionTerms.get(this.anchor) || [])];
    if (ids.length) {
      const wrap = el('details', 'study-related');
      wrap.append(el('summary', '', `本条术语（${ids.length}）`));
      const row = el('div', 'study-chips');
      for (const id of ids) row.append(button(this.byId.get(id).label, () => this.openTerm(id, this.anchor), 'study-chip'));
      wrap.append(row); this.content.append(wrap);
    }
    this.content.append(el('p', 'study-footnote', '编辑解读 · 规范要求以所引原文为准。'));
  }

  renderTerm(term) {
    const back = button('‹ 返回条款解读', () => this.switchSection(this.anchor), 'study-back');
    const card = el('section', 'study-card study-definition');
    const source = el('div', 'study-term-source', term.code.replace('GBT-', 'GB/T '));
    card.append(source, el('h3', '', term.label), el('p', '', term.description), link('打开定义原文 ↗', clauseURL(term.route, term.definitionAnchor || term.anchor, {term:term.id})));
    const actions = el('div', 'study-actions');
    actions.append(button('批注此术语', () => this.switchSection(this.anchor, 'notes', term.label)),
      button('询问此术语', () => this.switchSection(this.anchor, 'ask', `${term.label} · ${term.description}`.slice(0,1200))));
    const references = el('section', 'study-references');
    references.append(el('h3', '', `引用位置（${term.usesCount} 条）`));
    if (this.hits.length > 1) {
      const jump = button(`本条第 ${this.hitIndex + 1} / ${this.hits.length} 处　›`, () => {
        this.hitIndex = (this.hitIndex + 1) % this.hits.length;
        this.scrollToHit();
        jump.textContent = `本条第 ${this.hitIndex + 1} / ${this.hits.length} 处　›`;
      }, 'study-text-button'); references.append(jump);
    }
    this.content.replaceChildren(back, card, actions, references);
    const list = el('div', 'study-ref-list'); references.append(list);
    const load = async () => {
      list.textContent = '正在查找引用…';
      try {
        const refs = await loadJSON(term.usesFile);
        if (!list.isConnected) return;
        list.replaceChildren();
        if (!refs.length) { list.textContent = '索引中尚无此术语的正文引用。'; return; }
        let cursor = 0;
        const more = button('显示更多引用', () => append(), 'study-text-button');
        const append = () => {
          more.remove();
          for (const ref of refs.slice(cursor, cursor + 16)) {
            const a = link('', clauseURL(ref.route, ref.anchor, {ref:term.id}), 'study-ref');
            a.append(el('small', '', `${ref.standard} · ${ref.count} 处`), el('span', '', ref.title)); list.append(a);
          }
          cursor += 16;
          if (cursor < refs.length) list.append(more);
        };
        append();
      } catch { if (list.isConnected) list.replaceChildren(button('重试加载引用', load)); }
    };
    load();
  }

  destroy() {
    this.events.abort(); cancelAnimationFrame(this.frame); this.clearHighlights(); this.marks?.clear();
    this.rail.remove(); this.launch.remove();
  }
}

export function syncStudy(route, article) {
  if (!css.isConnected) document.head.append(css);
  const heading = article?.querySelector('h1');
  if (current && (route !== current.route || heading !== current.heading || !current.rail.isConnected)) { current.destroy(); current = null; }
  if (!route || !heading || current) return;
  current = new StudyRail(route, article);
  current.load();
}
