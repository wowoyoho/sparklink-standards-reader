// Apply the matcher to each eligible text node in the article, once per node.
export const studyTextSelector = 'p,li,td,th,dd';
export const studySkipSelector = [
  'a,button,code,pre,kbd,samp,math,svg,script,style,textarea,dt,sub,sup,nav,header,footer',
  'h1,h2,h3,h4,h5,h6,[hidden],[aria-hidden="true"],.katex,.myst-fm-block',
  '.section-links,.figure-code,.standard-algorithm,.algorithm-line,.standard-diagram',
].join(',');

const dash = '[-‐‑‒–—―⁃−﹣－]';
const dashes = new RegExp(dash, 'gu');
const han = /\p{Script=Han}/u;
const word = /[A-Za-z0-9_]/;
const optionalSpace = '[ \\t\\u00a0\\u3000]*';
const mixedSpace = /(?<=\p{Script=Han}) (?=[A-Za-z0-9_])|(?<=[A-Za-z0-9_]) (?=\p{Script=Han})/gu;
// These words have ordinary senses outside their defining standard. For example,
// 媒体 in 媒体接入层 does not refer to an audio/video item in GB/T 48336.403.
const localWords = new Set(['服务', '媒体', '事件', '端口', 'service', 'media', 'event', 'port']);

function spelling(text) {
  return text.trim().replace(dashes, '-').replace(/\s*-\s*/gu, '-').replace(/\s+/gu, ' ').replace(mixedSpace, '');
}

function aliasPattern(key, fold) {
  const chars = Array.from(key);
  let pattern = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i], prev = chars[i - 1] || '';
    if ((han.test(ch) && word.test(prev)) || (word.test(ch) && han.test(prev))) pattern += optionalSpace;
    if (ch === '-') pattern += optionalSpace + dash + optionalSpace;
    else if (ch === ' ') pattern += '\\s+';
    else if (fold && /[a-z]/.test(ch)) pattern += `[${ch}${ch.toUpperCase()}]`;
    else pattern += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  // A hyphen joining two identifier components belongs to the identifier.
  // This keeps PDU out of both NAS-PDU and an unknown vendor-specific X-PDU.
  if (word.test(chars[0])) pattern = `(?<![A-Za-z0-9_]|[A-Za-z0-9_]${dash})` + pattern;
  if (word.test(chars.at(-1))) pattern += `(?![A-Za-z0-9_]|${dash}[A-Za-z0-9_])`;
  return pattern;
}

function target(entries, code, key) {
  const local = entries.filter(entry => entry.term.code === code);
  if (!local.length && localWords.has(key)) return null;
  const scope = local.length ? local : entries;
  // FTS in clauses 3 and 4 of .201 has one meaning and an exact dt. Use that
  // row only when the other heading really names its printed expansion.
  const byId = new Map(scope.map(entry => [entry.term.id, entry.term]));
  if (byId.size === 1) return byId.keys().next().value;
  const primary = [...new Set(scope.filter(entry => entry.primary).map(entry => entry.term))];
  if (primary.length !== 1 || primary[0].kind !== 'abbreviation' || !primary[0].description) return null;
  const abbreviation = primary[0];
  const compact = name => spelling(name.normalize('NFKC')).replace(/\s/g, '').toLowerCase();
  const expansion = new Set(abbreviation.description.split(/[()（）]/u).map(compact));
  byId.delete(abbreviation.id);
  for (const other of byId.values()) {
    if (other.code !== abbreviation.code || ![other.label, ...(other.aliases || [])].some(name => compact(name) !== compact(key) && expansion.has(compact(name)))) return null;
  }
  return abbreviation.id;
}

/** Compile once per standard. Offsets index the original DOM string in UTF-16.
 * Passing the optional owner id excludes self-links in the defining clause/dd.
 * Supply definitions from all standards so ambiguous foreign names stay blocked.
 */
export function createMatcher(terms, code) {
  const aliases = new Map();
  for (const term of terms) {
    for (const name of new Set([term.label, ...(term.aliases || [])])) {
      if (!name) continue;
      const alias = spelling(name);
      if (alias.length < 2 || !/[\p{L}]/u.test(alias)) continue;
      const primary = alias === spelling(term.label);
      const fold = !primary && /^[A-Za-z][A-Za-z0-9 -]*$/.test(alias) && (/\s/.test(alias) || /^[a-z-]+$/.test(alias));
      const key = fold ? alias.toLowerCase() : alias;
      if (!aliases.has(key)) aliases.set(key, {fold, entries: []});
      const bucket = aliases.get(key);
      bucket.fold ||= fold;
      bucket.entries.push({term, primary});
    }
  }
  if (!aliases.size) return () => [];
  const targets = new Map(), folded = new Map();
  const keys = [...aliases.keys()].sort((a, b) => b.length - a.length);
  const alternatives = keys.map(key => {
    const {entries, fold} = aliases.get(key);
    const id = target(entries, code, key);
    targets.set(key, id);
    if (fold) folded.set(key, id);
    return aliasPattern(key, fold);
  });
  // A visible URL can survive linkification as plain text in a native table.
  const url = String.raw`(?<![\w+.-])(?:[A-Za-z][\w+.-]*:\/\/|www\.)[A-Za-z0-9_~:/?#\[\]@!$&'()*+,;=%.-]+`;
  const pattern = new RegExp([url, ...alternatives].join('|'), 'gu');
  return function match(text, definingTermId) {
    const matches = [];
    for (const found of text.matchAll(pattern)) {
      const key = spelling(found[0]);
      const termId = targets.has(key) ? targets.get(key) : folded.get(key.toLowerCase());
      if (termId != null && termId !== definingTermId) {
        matches.push({start: found.index, end: found.index + found[0].length, termId});
      }
    }
    return matches;
  };
}
