import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildNotes } from './study_notes.mjs';
import { readings } from './study_note_readings.mjs';
import { readBody } from './study_note_sources.mjs';

// Exercise the public section contract directly from this edition's 819 MyST
// chapters. This fixture does not depend on a built website or its cached data.
const readSource = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const manifest = JSON.parse(readSource('metadata/reading-manifest.json'));
const corpus = manifest.documents.map(({ code, standard, chapters }) => ({
  code, standard,
  pages: chapters.map(({ title, slug: route, path }) => {
    const text = readSource(path);
    const headings = [...text.matchAll(/^(?:\(([^)\n]+)\)=\n)?(#{1,6})[ \t]+([^\n]+)$/gm)];
    const sections = headings.map((match, i) => ({
      anchor: i === 0 ? route : match[1] || `${route}-section-${i + 1}`,
      level: match[2].length, title: match[3],
      body: text.slice(match.index + match[0].length, headings[i + 1]?.index ?? text.length),
    }));
    return { title, route, sections };
  }),
}));
const notes = buildNotes(corpus);
const sources = new Map(corpus.flatMap(doc => doc.pages.flatMap(page =>
  page.sections.map(section => [section.anchor, { section, page, doc, body: readBody(section.body) }]))));
const normalize = s => s.replace(/[\s。；;：:，,·]/g, '');

test('all sections have distinct explanatory text and traceable evidence within the same document', () => {
  assert.equal(corpus.length, 17);
  assert.equal(corpus.reduce((n, d) => n + d.pages.length, 0), 819);
  assert.equal(sources.size, 3036);
  assert.deepEqual(new Set(Object.keys(notes)), new Set(sources.keys()));
  for (const [anchor, { section, doc, body }] of sources) {
    const note = notes[anchor];
    const selected = sources.get(note.evidenceAnchor || anchor);
    assert.equal(selected.doc, doc, anchor);
    for (const key of ['why', 'application', 'evidence']) assert.ok(note[key]?.trim(), `${anchor} ${key}`);
    assert.notEqual(note.why, note.application, anchor);
    assert.notEqual(note.evidence, note.why, anchor);
    assert.ok(!/(?:<t[hd]>|<p>|:::\{div}|:class:|undefined)/.test(Object.values(note).join('')), anchor);
    if (note.evidenceAnchor) {
      assert.equal(note.evidenceRoute, selected.page.route, anchor);
      assert.notEqual(note.evidenceAnchor, anchor);
    }
    if (!body.all.length) assert.ok(note.evidenceAnchor && note.evidenceRoute, section.title);
    const content = normalize(selected.body.all.join(' '));
    for (const excerpt of note.evidence.split(/[　…]/).map(normalize).filter(Boolean)) {
      assert.ok(content.includes(excerpt), `${anchor} -> ${selected.section.anchor}: ${excerpt}`);
    }
  }
});

test('every authored reading matches the cited edition and reaches its public note', () => {
  for (const [code, edition] of Object.entries(readings)) {
    const d = corpus.find(doc => doc.code === code);
    const sections = d.pages.flatMap(page => page.sections);
    for (const [key, [, why]] of Object.entries(edition)) {
      const suffix = /^[A-Z]$/.test(key) ? `-appendix-${key.toLowerCase()}` : /^\d/.test(key) ? `-clause-${key.replaceAll('.', '-')}` : `-${key}`;
      const section = sections.find(s => s.anchor.endsWith(suffix));
      assert.ok(section && notes[section.anchor].why.includes(why), `${code} ${key}`);
    }
  }
});

test('cross-page, appendix and unnumbered parents link to actual descendant text', () => {
  const at = key => notes[key];
  assert.equal(at('gbt-48336-101-2026-clause-6').evidenceAnchor, 'gbt-48336-101-2026-clause-6-1');
  assert.match(at('gbt-48336-101-2026-clause-6').evidence, /DLI.*格式以及相应物理接口.*SLP 仅包含物理层/);
  assert.match(at('gbt-48336-101-2026-clause-3-8').evidence, /单个 G 节点.*G 链路、T 链路和附链路/);
  assert.match(at('gbt-48336-101-2026-clause-7-1-3').why, /125 μs.*1 ms/);
  assert.match(at('gbt-48336-202-2026-clause-6-1').evidenceRoute, /clause-6-1-/);
  assert.equal(at('gbt-48336-201-2026-preface').evidenceAnchor, 'gbt-48336-201-2026-preface-section-2');
  assert.equal(at('gbt-48336-301-2026-appendix-a').evidenceAnchor, 'gbt-48336-301-2026-clause-a-1');
  assert.match(at('gbt-48336-301-2026-appendix-a').why, /资料性/);
  assert.match(at('gbt-46803-1-2025-appendix-e').why, /规范性/);
  assert.match(at('gbt-46803-1-2025-appendix-e').evidence, /0　0　29　40/);
  assert.match(at('gbt-46803-2-2025-clause-6-2-19-2').evidence, /同步等时链路参数交互请求.*响应/);
  assert.match(at('gbt-46803-1-2025-clause-6-4-1-4-2').evidence, /G\/T 事件偏移/);
  assert.match(at('gbt-48336-301-2026-introduction').evidence, /第\s*301\s*部分/);
});

test('engineering cases keep the actual variables, role, field range and option level', () => {
  assert.match(notes['gbt-46803-1-2025-clause-7-4-1'].why, /156/);
  assert.match(notes['gbt-46803-2-2025-clause-6-3-2-45'].evidence, /32位.*2\^30-1.*基础时隙/);
  assert.match(notes['gbt-48336-202-2026-clause-6-1-1-2'].why, /a\)必选.*c\)可选/);
  assert.match(notes['gbt-48336-203-2026-clause-5-2-2'].application, /125 μs.*MCS8.*1、2、4 MHz/);
  assert.match(notes['gbt-48336-403-2026-clause-9'].evidence, /相同的生效时间/);
  assert.match(notes['gbt-48336-406-2026-clause-10-4'].application, /IPv4、IPv6.*PI 为 1、2/);
});

test('payload totals are never parsed as data fields, including zero-length signals', () => {
  let emptyPayloads = 0;
  for (const [anchor, { body }] of sources) {
    const fieldTable = body.tables.find(t => t.header.includes('字段名称') && t.rows.some(r => r[0] === '总位数'));
    if (!fieldTable) continue;
    const note = notes[anchor];
    assert.doesNotMatch(note.why + note.application, /[“「]总(?:位数|字节数|长度)[”」]/, anchor);
    const zero = fieldTable.rows.some(r => r[0] === '总位数' && /^0\s*位$/.test(r[1]));
    if (zero && fieldTable.rows.every(r => ['总位数', '总字节数'].includes(r[0]))) {
      emptyPayloads++;
      assert.match(note.why, /载荷长度为零/, anchor);
    }
  }
  assert.ok(emptyPayloads > 1);
  const suspend = notes['gbt-46803-2-2025-clause-6-3-2-10'];
  assert.match(suspend.why, /索引 0x0008/);
  assert.match(suspend.evidence, /0位.*0字节/);
  assert.match(notes['gbt-46803-2-2025-clause-6-3-2-47'].why, /系统管理帧周期/);
});

test('schema aliases, optional members, enumerations and compound case labels retain their meaning', () => {
  assert.match(notes['gbt-48336-201-2026-clause-7-5-3-14'].why, /DomainID.*UINT24/);
  assert.match(notes['gbt-48336-201-2026-clause-7-5-2-21'].why, /xrc-Identifier.*causeReject.*OPTIONAL/);
  assert.ok(Object.values(notes).some(n => /TimeToTrigger.*ms0、ms5120/.test(n.why)));
  assert.match(notes['gbt-48336-203-2026-clause-9-5-2'].why, /同步反馈组播链路.*无线帧类型1/);
  assert.match(notes['gbt-48336-402-2026-clause-8-2'].why, /0x00.*集合组建邀请/);
});

test('plain Markdown and arbitrary route/anchor names obey the same contract', () => {
  const doc = { code: 'fixture', standard: '测试文件', pages: [
    { route: '/parent', title: '5 测量', sections: [{ anchor:'__proto__', title:'5 测量', level:1, body:'' }] },
    { route: '/child', title: '5.1 信道', sections: [
      { anchor:'samples', title:'5.1 信道', level:1, body:'约定使用 2 MHz 信道进行测量。' },
      { anchor:'fields', title:'5.1.1 参数定义', level:2, body:'| 字段 | 长度 | 描述 |\n| --- | --- | --- |\n| 帧号 | 8 比特 | 当前无线帧编号 |' },
    ] },
  ] };
  const result = buildNotes([doc]);
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.deepEqual(new Set(Object.keys(result)), new Set(['__proto__', 'samples', 'fields']));
  assert.equal(result.__proto__.evidenceRoute, '/child');
  assert.equal(result.__proto__.evidenceAnchor, 'samples');
  assert.match(result.fields.evidence, /帧号.*8 比特/);
  assert.deepEqual(buildNotes([]), {});
});
