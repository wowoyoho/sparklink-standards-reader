import {createMatcher, studyTextSelector, studySkipSelector} from './match.js';
import {link, el, clauseURL} from './ui.js';

const matchers = new Map();

export function markArticle(article, page, terms) {
  const headings = [...article.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  const byNode = new Map();
  const nodes = new Map();
  const sectionTerms = new Map();
  const definitions = terms.filter(term => term.route === page.route);
  const ownPhrases = new Map();
  const ownDefinitions = new WeakMap();
  if (!matchers.has(page.code)) matchers.set(page.code, createMatcher(terms, page.code));
  const matches = matchers.get(page.code);
  const byId = new Map(terms.map(term => [term.id, term]));
  for (const [index, section] of page.sections.entries()) {
    const heading = headings[index];
    if (!heading) continue;
    nodes.set(section.anchor, heading); byNode.set(heading, section.anchor);
    sectionTerms.set(section.anchor, new Set());
    if (heading.id !== section.anchor && !document.getElementById(section.anchor)) {
      const target = el('span', 'study-anchor-target'); target.id = section.anchor; heading.prepend(target);
    }
  }
  const titleBlock = headings[0]?.closest('.myst-fm-block');
  if (titleBlock) titleBlock.dataset.studyStandard = page.standard;

  function termLink(term, label, anchor, definition = false) {
    const url = clauseURL(term.route, term.definitionAnchor || term.anchor, {term:term.id});
    const a = link(label, url, 'study-term');
    a.dataset.term = term.id; a.dataset.section = anchor;
    a.title = `${term.label} · 查看定义和引用`;
    if (definition) a.dataset.definition = 'true';
    sectionTerms.get(anchor)?.add(term.id);
    return a;
  }
  const dts = [...article.querySelectorAll('dt')];
  const addedIds = [];
  for (const term of definitions) {
    sectionTerms.get(term.anchor)?.add(term.id);
    if (term.definitionIndex != null) {
      const dt = dts[term.definitionIndex];
      if (!dt || dt.textContent.trim().normalize('NFKC') !== term.definitionLabel.normalize('NFKC')) continue;
      dt.dataset.studyDefinition = term.id;
      const a = termLink(term, '', term.anchor, true);
      a.append(...dt.childNodes); dt.append(a);
      if (dt.id) a.id = term.definitionAnchor;
      else { dt.id = term.definitionAnchor; addedIds.push(dt); }
      if (dt.nextElementSibling) ownDefinitions.set(dt.nextElementSibling, term.id);
    } else {
      ownPhrases.set(term.anchor, term.id);
      const heading = nodes.get(term.anchor);
      if (!heading) continue;
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const index = node.data.indexOf(term.label);
        if (index < 0 || node.parentElement.closest('a')) continue;
        node.replaceWith(document.createTextNode(node.data.slice(0,index)), termLink(term, term.label, term.anchor, true), document.createTextNode(node.data.slice(index + term.label.length)));
        break;
      }
    }
  }
  // Take a snapshot before replacing text so a newly created link cannot be
  // counted a second time. The indexer uses the same text and exclusion rules.
  let anchor = page.sections[0].anchor;
  const edits = [];
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    if (node.nodeType === Node.ELEMENT_NODE) { if (byNode.has(node)) anchor = byNode.get(node); continue; }
    const parent = node.parentElement;
    if (!node.data.trim() || !parent.closest(studyTextSelector) || parent.closest(studySkipSelector)) continue;
    const found = matches(node.data, ownDefinitions.get(parent.closest('dd')) || ownPhrases.get(anchor));
    if (found.length) edits.push({node, anchor, found});
  }
  for (const {node, anchor, found} of edits) {
    let cursor = 0;
    const fragment = document.createDocumentFragment();
    for (const {start, end, termId} of found) {
      fragment.append(node.data.slice(cursor, start), termLink(byId.get(termId), node.data.slice(start,end), anchor));
      cursor = end;
    }
    fragment.append(node.data.slice(cursor)); node.replaceWith(fragment);
  }
  const ordered = [...nodes.entries()];
  function atPosition(y) {
    let low = 0, high = ordered.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (ordered[middle][1].getBoundingClientRect().top <= y) low = middle + 1;
      else high = middle;
    }
    return ordered[Math.max(0, low - 1)]?.[0] || page.sections[0].anchor;
  }
  function clear() {
    for (const a of article.querySelectorAll('.study-term')) a.replaceWith(...a.childNodes);
    for (const dt of addedIds) dt.removeAttribute('id');
    for (const dt of article.querySelectorAll('[data-study-definition]')) delete dt.dataset.studyDefinition;
    for (const target of article.querySelectorAll('.study-anchor-target')) target.remove();
    for (const heading of nodes.values()) heading.classList.remove('study-active-heading');
    if (titleBlock) delete titleBlock.dataset.studyStandard;
  }
  return {nodes, sectionTerms, atPosition, clear};
}
