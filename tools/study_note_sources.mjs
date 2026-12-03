// Read the MyST/HTML fragments used by the corpus. The visible words of each
// passage and table cell come from the supplied body, never from a page title.
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', minus: '−' };

function visibleText(value) {
  return value.replace(/<br\s*\/?>\s*(?=(?:[a-z][)）、]|[●•—]))/gi, ' ').replace(/<br\s*\/?>\s*/gi, '').replace(/<\/?(?:a|b|strong|i|em|sub|sup|span|p|code)(?:\s+[^>]*?)?>/gi, '')
    .replace(/\[([^\]]+)\]\((?:[^()\n]|\([^()]*\))+\)/g, '$1')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (literal, name) => {
      if (!name.startsWith('#')) return entities[name] ?? literal;
      const n = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : literal;
    }).replace(/[\s\u3000]+/g, ' ').trim();
}

// Inline mathematics in evidence uses readable notation, without changing values.
function prettyMath(value) {
  return value.replace(/\$(.*?)\$/g, (_match, expr) => expr
    .replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\(mu|alpha|beta|Delta|pi|times|cdot|leq?|geq?|lt|gt|pm)\b/g, (_, key) => ({ mu:'μ', alpha:'α', beta:'β', Delta:'Δ', pi:'π', times:'×', cdot:'·', le:'≤', leq:'≤', ge:'≥', geq:'≥', lt:'<', gt:'>', pm:'±' })[key])
    .replace(/([_^])\{([\w+−-]+)\}/g, '$1$2').replace(/\\([{}_])/g, '$1').replace(/μ\s+s\b/g, 'μs').trim());
}

export function sentences(value) {
  return (value.match(/[^。！？；;]+[。！？；;]?/gu) || []).map(s => s.trim()).filter(Boolean);
}

export function quote(text, needle = '', limit = 175) {
  if (text.length <= limit) return text;
  const parts = sentences(text);
  const sentence = parts.find(s => needle && s.includes(needle)) || parts[0];
  if (sentence.length <= limit) return sentence;
  const offset = Math.max(0, sentence.indexOf(needle));
  const start = Math.max(0, offset - Math.floor(limit / 3));
  const last = Math.min(sentence.length, start + limit - 2);
  return (start ? '…' : '') + sentence.slice(start, last).trim() + (last < sentence.length ? '…' : '');
}

export function short(text, limit = 56) {
  const result = text.replace(/^(?:[—•●]+|[a-z]\s*[)）])\s*/i, '').replace(/[。；;，,：:\s]+$/g, '');
  return result.length <= limit ? result : result.slice(0, limit - 1) + '…';
}

function tableFrom(rawRows) {
  const rows = rawRows.map(cells => cells.map(cell => prettyMath(visibleText(cell))));
  const first = rows[0] || [];
  // Some field layouts put the data-type index in a banner above the header.
  const fieldHeader = rows.findIndex(row => row.includes('字段名称') && row.some(c => /位宽/.test(c)));
  const headerIndex = fieldHeader >= 0 ? fieldHeader : 0;
  return { header: rows[headerIndex] || [], rows: rows.slice(headerIndex + 1), all: rows, banner: headerIndex ? first : [] };
}

export function readBody(body = '') {
  const paragraphs = [], definitions = [], captions = [], figures = [], formulas = [], tables = [], schemas = [], diagrams = [];
  const store = (list, text) => {
    const clean = prettyMath(visibleText(text));
    if (clean && /[\p{L}\p{N}]/u.test(clean)) list.push(clean);
  };
  let residual = body.replace(/:::+\{div\}\s*\n:class:\s*section-links[^\n]*\n[\s\S]*?^:::+[ \t]*$/gm, '')
    .replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, table) => {
      const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r =>
        [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => c[1]));
      if (rows.length) tables.push(tableFrom(rows));
      return '\n';
    }).replace(/```\{(\w+)\}[^\n]*\n([\s\S]*?)^```[ \t]*$/gm, (_, kind, contents) => {
      if (kind === 'mermaid') {
        const aliases = new Map([...contents.matchAll(/^\s*(?:participant|actor)\s+(\S+)\s+as\s+(.+)$/gm)].map(m => [m[1], m[2].trim()]));
        const steps = [...contents.matchAll(/^\s*([\w-]+?)\s*[-<=]+>>?\s*([\w-]+)\s*:\s*(.+)$/gm)]
          .map(([,from,to,message]) => ({ from: aliases.get(from) || from, to: aliases.get(to) || to, message: visibleText(message) }));
        const setup = [...contents.matchAll(/^\s*Note\s+(?:over|left of|right of)\s+[^:\n]+:\s*(.+)$/gmi)].map(m => visibleText(m[1])).filter(s => /[\p{L}\p{N}]/u.test(s));
        if (steps.length) diagrams.push({ steps, setup });
      }
      if (kind === 'math') store(formulas, contents.replace(/\\tag\{[^}]+\}/g, '').trim());
      if (kind === 'image') { const alt = contents.match(/^:alt:\s*(.+)$/m); if (alt) store(figures, alt[1]); }
      return '\n';
    }).replace(/^```asn1[^\n]*\n([\s\S]*?)^```[ \t]*$/gm, (_, contents) => {
      const lines = contents.split('\n').map(line => line.split('--')[0].trim()).filter(Boolean);
      if (lines.length) schemas.push(lines);
      return '\n';
    }).replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, text) => {
      const plain = visibleText(text);
      const list = /^(?:图|表)\s*[\dA-Z]+[.\dA-Z]*\s+[^，。]+$/.test(plain) ? captions : paragraphs;
      store(list, text);
      return '\n';
    }).replace(/^([^\s:<>()][^\n]*)\n:\s+([^\n]+)/gm, (_, name, description) => {
      definitions.push([prettyMath(visibleText(name)), prettyMath(visibleText(description))]);
      return '\n';
    });
  // The same synchronous API also accepts ordinary Markdown paragraphs and tables.
  residual = residual.replace(/(?:^\s*\|[^\n]+\|[ \t]*(?:\n|$))+/gm, raw => {
    const rows = raw.trim().split(/\n/).map(line => line.trim().slice(1, -1).split('|').map(x => x.trim()))
      .filter(row => !row.every(c => /^:?-{3,}:?$/.test(c)));
    if (rows.length) tables.push(tableFrom(rows));
    return '\n';
  });
  for (const block of residual.split(/\n\s*\n/)) {
    const text = block.split('\n').filter(line => !/^\s*(?:$|:{2,}|:[\w-]+:|\([^)]*\)=\s*$|#{1,6}\s|<\/?[\w-]+(?:\s|>)|```|[-*]?\s*\[[^\]]+\]\([^)]*\.md[^)]*\)\s*$)/.test(line)).join(' ').trim();
    if (text) store(paragraphs, text);
  }
  // A PDF page break sometimes splits a single list item into two divs.
  // Rejoin only unfinished prose. Keep new list items and references separate.
  for (let i = paragraphs.length - 1; i > 0; i--) {
    const before = paragraphs[i - 1], after = paragraphs[i];
    if (before.length > 5 && !/[。！？!?；;：:）)]$/.test(before) &&
        !/^(?:[—•●]|[a-z\d]+[)）.]|(?:GB|ISO|IEC|ITU|RFC)\b|\[?来源|图\s*\d|表\s*\d)/i.test(after) &&
        !/^(?:GB|ISO|IEC|ITU|RFC)\b/.test(before)) {
      paragraphs.splice(i - 1, 2, before + (/\w$/.test(before) && /^\w/.test(after) ? ' ' : '') + after);
    }
  }
  const prose = paragraphs.flatMap(sentences);
  const tableRows = tables.flatMap(table => table.all.map(row => row.filter(Boolean).join('　'))).filter(Boolean);
  const entries = definitions.map(([k, v]) => k + '　' + v);
  const labels = diagrams.flatMap(d => [...d.setup, ...d.steps.map(s => s.message)]);
  const all = [...paragraphs, ...entries, ...tableRows, ...schemas.map(lines => lines.join(' ')), ...labels, ...captions, ...figures, ...formulas];
  return { paragraphs, prose, definitions, tables, tableRows, schemas, diagrams, captions, figures, formulas, all };
}

const boilerplate = /^(?:式中|其中|见图|见表|如图\s*[A-Z\d]|如表\s*[A-Z\d]|标引序号说明|测试流程|测试步骤|单位为|下列.*适用于本文件|参数应按照以下要求配置)[：:。\s]*$/;
export function weight(text) {
  if (!text || boilerplate.test(text) || /^(?:测试编号|本文件起草单位|本文件主要起草人)/.test(text)) return -50;
  let n = Math.min(36, text.length) / 6;
  if (/(?:为了|目的是|用于|以便|从而|以使|以确保|防止|目的在于|确保|避免)/.test(text)) n += 4;
  if (/(?:应当|应支持|应采用|不得|不应|需[要在]|应由|应为|宜|可选|必选|当.{1,28}时|如果|只有|至少|最多|不超过)/.test(text)) n += 5;
  if (/(?:[0-9]\s*(?:[GMk]?Hz|[μmnu]?s|dB|MHz|GHz|位|个|比特|字节|次|帧)|0x[0-9a-f]+)/i.test(text)) n += 4;
  if (/^(?:\[?来源|注[:：]|[。；;,:：，])|[:：]$|^表 |^图 |(?:见|如)\s*[图表]\s*[A-Z\d.]+\s*(?:所示)?[。.;；]?$/.test(text)) n -= 8;
  if (/^[\W\d_]+$/u.test(text) && !/[\u3400-\u9fff]/.test(text)) n -= 6;
  if (text.length < 9) n -= 7;
  if (text.length > 220) n -= 2;
  return n;
}

export function best(items, scoring = weight) {
  let chosen = '', top = -Infinity;
  for (const item of items) {
    const score = scoring(item);
    if (score > top) { chosen = item; top = score; }
  }
  return chosen;
}
