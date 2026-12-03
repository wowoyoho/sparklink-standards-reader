import {createMatcher, studySkipSelector, studyTextSelector} from '../web/study_match.mjs';

const skip = new Set(studySkipSelector.split(','));
const prose = new Set(studyTextSelector.split(','));
const containers = new Set('div dl table thead tbody tfoot tr ol ul aside figure section'.split(' '));
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const namedEntities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', hyphen: '‐', minus: '−'};

function decode(text) {
  return text.replace(/&(?:#(x[\da-f]+|\d+)|([a-z]+));/gi, (entity, n, name) => {
    if (!n) return Object.hasOwn(namedEntities, name) ? namedEntities[name] : entity;
    const value = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
    return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : entity;
  });
}

// The publication uses MyST divs around native HTML and Markdown definition
// lists. Erase directives/labels at block boundaries before projecting text.
function markdownBody(source) {
  const lines = source.replace(/<!--[^]*?(?:-->|$)/g, '').split(/\r?\n/);
  const output = [], directives = [];
  let fence;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker) { fence = marker[1]; output.push(''); continue; }
    const directive = /^\s*(:{3,})(?:\{([\w-]+)\}.*)?\s*$/.exec(line);
    if (directive) {
      if (directive[2]) {
        const options = [];
        while (/^:[\w-]+:/.test(lines[i + 1] || '')) options.push(lines[++i]);
        const classes = options.find(option => option.startsWith(':class:'))?.slice(7).trim().split(/\s+/) || [];
        const known = /^(?:div|admonition|note|tip|warning|important|example)$/.test(directive[2]);
        directives.push({width: directive[1].length, hidden: !known || directives.at(-1)?.hidden || classes.some(cls => skip.has('.' + cls))});
      } else if (directives.at(-1)?.width <= directive[1].length) {
        directives.pop();
      }
      output.push('');
      continue;
    }
    if (directives.at(-1)?.hidden || /^\s*\([^()\n]+\)=\s*$/.test(line) || /^\s*\[[^\]]+\]:\s*\S/.test(line)) continue;
    if (line.trim() && /^: +\S/.test(lines[i + 1] || '')) {
      const definition = [lines[++i].replace(/^: +/, '')];
      while (/^ {2,}\S/.test(lines[i + 1] || '')) definition.push(lines[++i].trim());
      output.push(`<dt>${line.trim()}</dt><dd>${definition.join('\n')}</dd>`);
    } else if (!/^(?: {4}|\t)/.test(line)) {
      output.push(line);
    }
  }
  // Use a tag as a text-node boundary, so an exclusion cannot join two words.
  return output.join('\n')
    .replace(/(?:\{[\w:-]+\})?(`+)(?!`)[^]*?(?<!`)\1(?!`)/g, '<br>')
    .replace(/(?<!\\)\$\$[^]*?\$\$|(?<!\\)\$[^$\n]+?\$|\\\([^]*?\\\)|\\\[[^]*?\\\]/g, '<br>')
    .replace(/!?\[(?:\\.|[^\]\\\n])*\](?:\((?:\\.|[^()\\]|\([^()]*\))*\)|\[[^\]\n]*\])/g, '<br>')
    .replace(/<(?:(?:https?|mailto):[^<>\s]+)>/gi, '<br>');
}

function hiddenElement(tag, raw) {
  if (tag !== 'dt' && skip.has(tag)) return true;
  const attributes = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const [, name, quoted, single, bare] of raw.matchAll(attributes)) {
    const key = name.toLowerCase(), value = quoted ?? single ?? bare ?? '';
    if (key === 'hidden' || (key === 'aria-hidden' && value === 'true')) return true;
    if (key === 'class' && value.split(/\s+/).some(cls => skip.has('.' + cls))) return true;
  }
  return false;
}

// Source text runs have the same boundaries as a browser TreeWalker. In
// particular, a table cell, an inline element and a formula each break a run.
function content(body) {
  const source = markdownBody(body);
  const definitions = [], paragraphs = [], runs = [];
  const stack = [{tag: '', eligible: true}];
  let lastDefinition, implicitParagraph;
  function textNode(raw) {
    const frame = stack.at(-1);
    if (frame.hidden || !frame.eligible || !raw) return;
    const text = decode(raw);
    if (frame.isLabel) { frame.entry.label += text; return; }
    if (frame.entry) frame.entry.description += text;
    if (frame.paragraph) frame.paragraph.text += text;
    // Outside native HTML, preserve Markdown paragraph, list, table and
    // emphasis boundaries. Identifier underscores within a word stay literal.
    const pieces = frame.native ? [text] : text
      .replace(/(?<![\w])([*_]{1,3})(?=\S)(.+?)(?<=\S)\1(?![\w])/g, '\u0000$2\u0000')
      .replace(/\\([_*[\]`\\])/g, '$1')
      .split(/(\n\s*\n)|\u0000|\||\n(?=\s*(?:[-*+] |\d+[.)] ))/);
    for (const piece of pieces) {
      if (!piece?.trim()) { if (piece?.includes('\n\n')) implicitParagraph = null; continue; }
      if (!frame.paragraph && !frame.entry && !frame.native) {
        if (!implicitParagraph) { implicitParagraph = {text: ''}; paragraphs.push(implicitParagraph); }
        implicitParagraph.text += piece;
      }
      runs.push({text: piece, entry: frame.entry});
    }
  }
  const tags = /<\/?([a-z][\w:-]*)\b(?:[^'"<>]|"[^"]*"|'[^']*')*>/gi;
  let cursor = 0;
  for (const token of source.matchAll(tags)) {
    textNode(source.slice(cursor, token.index));
    cursor = token.index + token[0].length;
    const raw = token[0], tag = token[1].toLowerCase();
    if (raw[1] === '/') {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) { stack.length = i; break; }
      }
      continue;
    }
    if (voidTags.has(tag) || raw.endsWith('/>')) continue;
    const parent = stack.at(-1);
    const frame = {...parent, tag};
    frame.hidden ||= hiddenElement(tag, raw);
    if (prose.has(tag) || tag === 'dt') { frame.eligible = true; frame.native = true; }
    else if (containers.has(tag)) frame.eligible = false;
    if (tag === 'dl') lastDefinition = null;
    if (tag === 'dt') {
      lastDefinition = {label: '', description: ''};
      definitions.push(lastDefinition);
      frame.entry = lastDefinition;
      frame.isLabel = true;
    } else if (tag === 'dd') {
      frame.entry = lastDefinition;
    } else if (!frame.hidden && tag === 'p' && !frame.entry) {
      frame.paragraph = {text: ''};
      paragraphs.push(frame.paragraph);
    }
    stack.push(frame);
  }
  textNode(source.slice(cursor));
  return {definitions, paragraphs, runs};
}

const headingNumber = /^(\d+(?:[.．]\d+)*)[\s、]+/u;
function chapterKind(title) {
  const name = title.replace(headingNumber, '').replace(/\s+/gu, '');
  if (/^术语[和与、]定义$/.test(name)) return 'phrase';
  if (/^(?:符号[和与、])?缩(?:略语|略词|写)$/.test(name)) return 'abbreviation';
  if (name === '符号') return 'symbol';
}

function numberedScope(title, chapters) {
  const number = headingNumber.exec(title)?.[1].replaceAll('．', '.');
  if (!number) return;
  const parts = number.split('.');
  while (parts.length) {
    const kind = chapters.get(parts.join('.'));
    if (kind) return kind;
    parts.pop();
  }
}

function phrase(section, paragraphs) {
  const heading = section.title.replace(headingNumber, '').trim();
  const names = heading.split(/\s*[;；]\s*/u);
  const bilingual = /^(.+?\p{Script=Han}|\p{Script=Han})\s+([A-Za-z][\x20-\x7e‐‑‒–—⁃−]+)$/u.exec(names[0]);
  const label = bilingual?.[1] || names[0];
  let description = paragraphs.find(p => p.text.trim())?.text.trim();
  if (!description || !/\p{Script=Han}/u.test(label)) return;
  const aliases = new Set([label, ...(bilingual ? [bilingual[2].trim()] : []), ...names.slice(1)]);
  // Some printed synonyms begin with a regular Latin letter and a bold noun.
  const short = /<p>\s*([A-Z])\s*(?:<strong>\s*<\/strong>)?<strong>(\p{Script=Han}{1,4})<\/strong>/u.exec(section.body);
  if (short) {
    aliases.add(`${short[1]} ${short[2]}`);
    description = description.replace(new RegExp(`^${short[1]}\\s*${short[2]}\\s*`), '');
  }
  for (const {text} of paragraphs) {
    for (const match of text.matchAll(/简称[“「]([^”」]+)[”」]/gu)) aliases.add(match[1]);
  }
  return {label, description, aliases: [...aliases]};
}

/** Build a JSON-serializable glossary and concrete clause backreferences.
 * Page routes and section anchors come from the caller's navigation index.
 * definitionIndex counts every dt on its page, including mathematical symbols.
 * Attach definitionAnchor to that dt after verifying definitionLabel in the DOM.
 */
export function buildGlossary(documents) {
  const terms = [], uses = {}, indexed = [];
  const idCounts = new Map();
  function define(base, fields) {
    const n = (idCounts.get(base) || 0) + 1;
    idCounts.set(base, n);
    const id = n === 1 ? base : `${base}:${n}`;
    terms.push({id, ...fields});
    uses[id] = [];
    return id;
  }
  for (const {code, standard, pages} of documents) {
    const chapters = new Map();
    for (const page of pages) {
      for (const {title} of [page, ...page.sections]) {
        const number = headingNumber.exec(title)?.[1];
        const kind = chapterKind(title);
        if (number && kind) chapters.set(number.replaceAll('．', '.'), kind);
      }
    }
    const sections = [];
    indexed.push({code, sections});
    for (const page of pages) {
      const parents = [];
      let definitionIndex = 0;
      for (const section of page.sections) {
        const {anchor, title, level, body} = section;
        const {definitions, paragraphs, runs} = content(body);
        while (parents.length && parents.at(-1).level >= level) parents.pop();
        const explicit = chapterKind(title);
        const kind = explicit || numberedScope(title, chapters) || parents.at(-1)?.kind || chapterKind(page.title);
        parents.push({level, kind});
        const place = {code, standard, route: page.route, anchor};
        const location = {code, route: page.route, anchor, title};
        const record = {location, runs};
        if (anchor && page.route) sections.push(record);
        if (!explicit && kind === 'phrase' && anchor && page.route) {
          const fields = phrase(section, paragraphs);
          if (fields) record.owner = define(`${code}:term:${headingNumber.exec(title)?.[1] || anchor}`, {...place, kind, ...fields});
        }
        for (const entry of definitions) {
          const index = definitionIndex++;
          const label = entry.label.trim(), description = entry.description.trim();
          if (!anchor || !page.route || kind !== 'abbreviation' || !description) continue;
          if (!/^[A-Za-z0-9]+(?:[-‐‑‒–—⁃−－][A-Za-z0-9]+)*$/u.test(label) || !/[A-Z]/.test(label) || (label.match(/[A-Z0-9]/g) || []).length < 2) continue;
          entry.owner = define(`${code}:abbr:${label}`, {
            ...place, kind, label, description, aliases: [label],
            definitionLabel: label, definitionIndex: index, definitionAnchor: `study-dt-${anchor}-${index + 1}`,
          });
        }
      }
    }
  }
  for (const {code, sections} of indexed) {
    const match = createMatcher(terms, code);
    for (const {owner, location, runs} of sections) {
      const counts = new Map();
      for (const {text, entry} of runs) {
        for (const {termId} of match(text, entry?.owner || owner)) counts.set(termId, (counts.get(termId) || 0) + 1);
      }
      for (const [termId, count] of counts) uses[termId].push({...location, count});
    }
  }
  return {terms, uses};
}
