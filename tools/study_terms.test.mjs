import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {buildGlossary} from './study_terms.mjs';
import {createMatcher} from '../web/study_match.mjs';

function section(anchor, title, body, level = 1) { return {anchor, title, body, level}; }
function page(route, title, ...sections) { return {route, title, sections}; }
function document(code, ...pages) { return {code, standard: code, pages}; }
function names(match, text) { return match(text).map(({start, end, termId}) => [text.slice(start, end), termId]); }

test('matches original UTF-16 spans, the longest alias, mixed spacing and whole identifiers', () => {
  const terms = [
    {code: 'A', id: 'OFDM', label: 'OFDM'}, {code: 'A', id: 'CP', label: 'CP-OFDM'},
    {code: 'A', id: 'q', label: 'QoS'}, {code: 'A', id: 'flow', label: 'QoS流', aliases: ['QoS flow']},
    {code: 'A', id: 'g', label: '组播组'}, {code: 'A', id: 'm', label: '组播组成员'},
  ];
  const match = createMatcher(terms, 'A');
  const text = '😀CP⁃OFDM、CP ‑ OFDM、（OFDM）组播组成员、组播组、QoS 流、QoS流、QoS FLOW';
  assert.deepEqual(names(match, text), [
    ['CP⁃OFDM', 'CP'], ['CP ‑ OFDM', 'CP'], ['OFDM', 'OFDM'], ['组播组成员', 'm'], ['组播组', 'g'],
    ['QoS 流', 'flow'], ['QoS流', 'flow'], ['QoS FLOW', 'flow'],
  ]);
  assert.deepEqual(match(text)[0], {start: 2, end: 9, termId: 'CP'});
  assert.deepEqual(match('xOFDM OFDM3 _OFDM OFDM_field X‑OFDM CP-OFDM-Z ofdm https://ex/OFDM'), []);
});

test('prefers a local definition, requires a single foreign target and blocks shorter ambiguous fragments', () => {
  const terms = [
    {code: 'A', id: 'A:sps', label: 'SPS'}, {code: 'B', id: 'B:sps', label: 'SPS'},
    {code: 'A', id: 'A:r', label: '时间间隔'}, {code: 'B', id: 'B:r', label: '时间间隔'},
    {code: 'A', id: 'unit', label: '时间'}, {code: 'B', id: 'key', label: '密钥标识'},
    {code: 'A', id: 'a1', label: 'PIN'}, {code: 'A', id: 'a2', label: 'PIN'},
    {code: 'A', id: 'image', label: '媒体', aliases: ['media']},
  ];
  assert.deepEqual(names(createMatcher(terms, 'A'), 'SPS PIN 时间间隔 密钥标识'), [['SPS', 'A:sps'], ['时间间隔', 'A:r'], ['密钥标识', 'key']]);
  assert.deepEqual(names(createMatcher(terms, 'B'), 'SPS'), [['SPS', 'B:sps']]);
  assert.deepEqual(names(createMatcher(terms.toReversed(), 'C'), 'SPS PIN 时间间隔 密钥标识 媒体接入层 MEDIA'), [['密钥标识', 'key']]);
  assert.deepEqual(createMatcher([{id: 'A:r', label: '时间间隔', code: 'A'}, terms[4]], 'A')('时间间隔', 'A:r'), []);
});

const S = 'GBT-A';
const fixture = document(S,
  page('definitions', '4 符号和缩略语',
    section('4', '4 符号和缩略语', ''),
    section('4-1', '4.1 符号', '$K$\n: 计数。\n\nXQ\n: 符号。', 2),
    section('4-2', '4.2 缩略语', 'CRC\n: 循环冗余校验（CRC）。\n\n<dl><dt>ACK</dt><dd>确认 CRC。</dd></dl>\n\nCRC2\n: 带有 ACK 的另一编码。', 2)),
  page('terms', '3 术语和定义',
    section('3', '3 术语和定义', '下列术语和定义适用于本文件。'),
    section('3-1', '3.1 管理节点 grant⁃node', '<p>G<strong> </strong><strong>节点</strong>处理 CRC。</p>', 2),
    section('3-2', '3.2 循环冗余校验 redundancy check; CRC', '<p>通过管理节点完成循环冗余校验。</p>\n<p>简称“校验过程”。</p>', 2)),
  page('technical', '6 接口',
    section('6', '6 接口', ':::{div}\n:class: section-links\n\n- [6.1 CRC](next)\n\n:::'),
    section('6-1', '6.1 编码', `:::{div}
:class: standard-paragraph

<p title="CRC > ACK">CRC、C&#82;C、<em>CRC</em>、<a href="CRC">CRC</a>。<code>CRC</code></p>
:::
<table><tr><th>CRC</th><td>CRC2</td><td>CR</td><td>C</td></tr></table>
<ul><li>ACK 和 CRC。</li></ul>
<dl><dt>CRC</dt><dd>CRC</dd></dl>

| 协议 | 说明 |
| ---- | ---- |
| **CRC** | ACK |

- CRC

<pre><code>CRC</code></pre><span class="katex"><span>CRC</span></span><script>let CRC</script>
<!-- <p>CRC</p> -->
[CRC](https://example.test/CRC) ![CRC](CRC.png) [CRC][CRC] <https://x/CRC>
\`CRC\`、\`\`a \`CRC\` b\`\`、$\\mathrm{CRC}$、\\(CRC\\)、\\[CRC\\]
$$
CRC
$$
(CRC)=
\`\`\`\`js
CRC
\`\`\`
CRC
\`\`\`\`
:::{div}
:class: standard-algorithm

<p>CRC</p>
:::

    CRC
`, 2),
    section('6-2', '6.2 节点', '<p>管理节点，G节点、G 节点、grant‑node、校验过程。<span data-x="CRC">ACK</span></p>', 2)));

test('maps exact definition rows including non-term dt elements and separates labels from heading aliases', () => {
  const {terms, uses} = buildGlossary([fixture]);
  const get = label => terms.find(t => t.label === label);
  assert.deepEqual(terms.map(t => t.label), ['CRC', 'ACK', 'CRC2', '管理节点', '循环冗余校验']);
  const crc = get('CRC'), ack = get('ACK'), node = get('管理节点'), redundancy = get('循环冗余校验');
  assert.deepEqual([crc.route, crc.anchor, crc.definitionLabel, crc.definitionIndex], ['definitions', '4-2', 'CRC', 2]);
  assert.deepEqual([ack.definitionIndex, get('CRC2').definitionIndex], [3, 4]);
  assert.notEqual(crc.definitionAnchor, ack.definitionAnchor);
  assert.equal(node.description, '处理 CRC。');
  assert.deepEqual(node.aliases, ['管理节点', 'grant⁃node', 'G 节点']);
  assert.deepEqual(redundancy.aliases, ['循环冗余校验', 'redundancy check', 'CRC', '校验过程']);
  assert.equal(createMatcher(terms, S)('CRC')[0].termId, crc.id);
  const counts = label => Object.fromEntries(uses[get(label).id].map(r => [r.anchor, r.count]));
  assert.deepEqual(counts('CRC'), {'4-2': 1, '3-1': 1, '6-1': 8});
  assert.deepEqual(counts('ACK'), {'4-2': 1, '6-1': 2, '6-2': 1});
  assert.deepEqual(counts('CRC2'), {'6-1': 1});
  assert.deepEqual(counts('管理节点'), {'3-2': 1, '6-2': 4});
  assert.deepEqual(counts('循环冗余校验'), {'4-2': 1, '6-2': 1});
  assert.deepEqual(JSON.parse(JSON.stringify({terms, uses})), {terms, uses});
});

test('keeps conflicting definitions addressable without generating a link for the ambiguous name', () => {
  const d = document('B', page('dupes', '4 缩略语', section('4', '4 缩略语', 'PSK\n: 相移键控。\n\nPSK\n: 预共享密钥。')),
    page('other', '5 规则', section('5', '5 规则', 'PSK、PSK。')));
  const external = document('C', page('use', '8 规则', section('8', '8 规则', 'ACK、管理节点、PSK。')));
  const {terms, uses} = buildGlossary([d, fixture, external]);
  const both = terms.filter(t => t.label === 'PSK');
  assert.deepEqual(both.map(t => t.definitionIndex), [0, 1]);
  assert.notEqual(both[0].id, both[1].id);
  for (const t of both) assert.deepEqual(uses[t.id], []);
  assert.deepEqual(uses[terms.find(t => t.label === 'ACK').id].at(-1), {code: 'C', route: 'use', anchor: '8', title: '8 规则', count: 1});
});

test('extracts actual GB/T 48336.101 definition rows and .302 bilingual headings', () => {
  const root = new URL('../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('metadata/reading-manifest.json', root), 'utf8'));
  const routes = new Set(['gbt-48336-101-2026-clause-4', 'gbt-48336-302-2026-clause-3']);
  const documents = manifest.documents.map(({code, standard, chapters}) => ({code, standard, pages: chapters.filter(c => routes.has(c.slug)).map(c => {
    const md = readFileSync(new URL(c.path, root), 'utf8');
    const headings = [...md.matchAll(/^\(([^)]+)\)=\n(#{1,6}) (.+)$/gm)];
    return page(c.slug, c.title, ...headings.map((h, i) => section(h[1], h[3], md.slice(h.index + h[0].length, headings[i + 1]?.index ?? md.length), h[2].length)));
  })})).filter(d => d.pages.length);
  const {terms, uses} = buildGlossary(documents);
  const ack = terms.find(t => t.label === 'ACK');
  assert.equal(ack.definitionIndex, 16);
  assert.equal(ack.definitionLabel, 'ACK');
  assert.equal(ack.anchor, 'gbt-48336-101-2026-clause-4-2');
  assert.match(ack.description, /确认/);
  const flow = terms.find(t => t.label === 'QoS流');
  assert.deepEqual(flow.aliases, ['QoS流', 'QoS flow']);
  assert.ok(uses[flow.id].some(u => u.anchor === 'gbt-48336-302-2026-clause-3-4' && u.count === 1));
  assert.deepEqual(terms.filter(t => t.kind === 'abbreviation').length, 51);
});
