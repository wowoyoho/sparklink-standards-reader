import { best, quote, readBody, short, weight } from './study_note_sources.mjs';
import { readings } from './study_note_readings.mjs';
import { documentTopics, topics } from './study_note_topics.mjs';

function clause(section) {
  const fromAnchor = section.anchor.match(/-(?:clause|appendix)-([\da-z]+(?:-[\da-z]+)*)$/i);
  if (fromAnchor) return fromAnchor[1].replaceAll('-', '.').toUpperCase();
  const title = section.title.trim();
  const number = title.match(/^(?:附录\s*)?([A-Z](?:\.\d+)*|\d+(?:\.\d+)*)(?=\s|[（(]|$)/);
  if (number) return number[1];
  if (/^前\s*言$/.test(title)) return 'preface';
  if (/^引\s*言$/.test(title)) return 'introduction';
  return '';
}

function name(title) {
  return title.trim().replace(/^(?:附录\s*)?(?:[A-Z](?:\.\d+)*|\d+(?:\.\d+)*)(?=\s|[（(]|$)\s*/, '')
    .replace(/^[（(](?:资料性|规范性)[)）]\s*/, '').trim() || title.trim();
}

function documentSections(doc) {
  const sections = [], byClause = new Map();
  for (const page of doc.pages) {
    const ancestors = [];
    for (const section of page.sections) {
      const node = { ...section, number: clause(section), name: name(section.title), route: page.route, pageTitle: page.title, data: readBody(section.body), children: [] };
      while (ancestors.length && ancestors.at(-1).level >= node.level) ancestors.pop();
      node.parent = ancestors.at(-1);
      ancestors.push(node);
      sections.push(node);
      if (node.number) byClause.set(node.number, node);
    }
  }
  for (const node of sections) {
    // Numbered descendants may start on a separate page. Appendix page anchors
    // and A.n clause anchors intentionally share the same canonical number.
    if (!node.parent) {
      const parts = node.number.split('.');
      while (parts.length > 1 && !node.parent) {
        parts.pop();
        node.parent = byClause.get(parts.join('.'));
      }
    }
    node.parent?.children.push(node);
  }
  return sections;
}

function* subtree(node) {
  yield node;
  for (const child of node.children) yield* subtree(child);
}

const squash = s => s.replace(/[\s，,；;。.:：、（）()]/g, '').toLowerCase();
function authored(node, entries) {
  const reading = entries?.[node.number];
  if (!reading) return;
  const [selector, why, application] = reading;
  const fragments = Array.isArray(selector) ? selector : [selector];
  for (const source of subtree(node)) {
    const passages = fragments.map(fragment => {
      const text = source.data.all.find(t => squash(t).includes(squash(fragment)));
      return text && quote(text, fragment);
    });
    if (passages.every(Boolean)) return { source, note: { why, application, evidence: passages.join('　') } };
  }
}

function titleContext(node) {
  const generic = /^(?:概述|通则|总则|一般要求|适用范围|技术要求|特性描述|特性测试例|数据格式|服务概述|系统架构|测试目的|功能描述|测试步骤|测试流程|测试内容|测试方法|测试配置|预期结果|定义|描述|消息格式|字段描述|参数描述)$/;
  if (node.parent && generic.test(node.name)) return `${node.parent.name}的${node.name}`;
  return node.name;
}

function columns(table, pattern) {
  return table.header.findIndex(h => pattern.test(h.replace(/\s+/g, '')));
}

function tableEvidence(table, row, limit = 180) {
  const cells = row.filter(Boolean);
  if (cells.join('　').length <= limit) return cells.join('　');
  // Keep every column represented when possible, especially a final obligation
  // or expected result after a long description. Ellipses explicitly mark gaps.
  const sizes = cells.map(c => Math.min(c.length, 16));
  let left = limit - cells.length + 1 - sizes.reduce((a,b) => a + b, 0);
  while (left > 0) {
    let used = 0;
    for (let i = 0; i < cells.length && left > 0; i++) {
      if (sizes[i] < cells[i].length) { sizes[i]++; left--; used++; }
    }
    if (!used) break;
  }
  return cells.map((c,i) => c.length <= sizes[i] ? c : c.slice(0, sizes[i] - 1) + '…').join('　');
}

const stripStop = text => text.replace(/^[—\s]+|[。.;；，,：:\s]+$/g, '');
const label = text => short(text, 48);
const summaryRow = cell => /^(?:总(?:位数|比特数|字节数|长度)|(?:合计|总计|总和)(?:长度)?)(?:$|[（(:：])/.test(cell.replace(/\s+/g, ''));
const meaningfulRow = row => row.length > 1 && row.filter(Boolean).length > 1 && !summaryRow(row[0]) && !/^(?:注[:：]|说明[:：]|预留|保留|—+$)/.test(row[0]);

function tableReading(node) {
  const d = node.data, title = titleContext(node);
  const purpose = d.paragraphs.find(s => /^测试目的\s*[:：]/.test(s));
  const procedure = d.tables.find(t => columns(t, /预期结果/) >= 0 && columns(t, /具体描述|测试步骤/) >= 0);
  if (procedure) {
    const expected = columns(procedure, /预期结果/), step = columns(procedure, /具体描述|测试步骤/), point = columns(procedure, /测试点/);
    const row = procedure.rows.find(r => r[expected] && /[\p{L}\p{N}]/u.test(r[expected]) && r[step]);
    if (row) {
      const config = d.tables.find(t => t.header[0] === '配置' && t.header[1] === '参数');
      const variable = config?.rows.find(r => meaningfulRow(r) && r[1].length < 95);
      const objective = purpose && stripStop(purpose.replace(/^测试目的\s*[:：]\s*(?:验证|测试)/, ''));
      const why = `${objective ? '要验证' + short(objective, 65) : title + '的判定'}，观察点落在${row[0]}。本步骤以“${short(row[expected], 77)}”判断操作是否达到预期。`;
      const preparation = variable ? `按表中“${label(variable[0])}”的配置准备输入，` : '';
      const application = `${preparation}在${row[0]}${point >= 0 && row[point] ? '的测试点 ' + short(row[point], 14) : ''}记录“${short(row[step], 73)}”的实际结果，并与预期对照。`;
      return { why, application, evidence: tableEvidence(procedure, row) };
    }
  }
  // Another test family expresses the purpose, initial conditions and pass
  // criteria in prose. Preserve those conditions even if a parameter table follows.
  const verdict = d.paragraphs.find(s => /^(?:预期结果|通过判定|通过准则)\s*[:：]/.test(s));
  if (purpose && verdict) {
    const target = purpose.replace(/^测试目的\s*[:：]\s*(?:验证|测试)?\s*/, '').split(/(?:[,，]\s*支持\s*\[|。)/)[0];
    const check = verdict.replace(/^(?:预期结果|通过判定|通过准则)\s*[:：]\s*(?:通过判定\s*[:：])?/, '');
    const setup = d.paragraphs.find(s => /测试初始配置[:：]/.test(s));
    const basis = setup?.split(/测试初始配置[:：]/).at(-1);
    const sweep = d.paragraphs.find(s => /本条测试包括\s*\d+\s*组/.test(s));
    const variables = [...new Set((purpose + (sweep || '')).match(/\[[^\]]{1,20}\]/g) || [])];
    const count = sweep?.match(/\d+\s*组/)?.[0];
    const settings = variables.length ? `按${variables.join('、')}${count ? '展开' + count + '配置' : '所列取值准备输入'}` : basis ? `先满足初始配置“${short(basis, 56)}”` : `按${title}的测试步骤施加输入`;
    return { why: `这项试验验证${short(target, 68)}。判定时观察“${short(check, 78)}”。`, application: `${settings}，为每组输入保存对应步骤的结果；最后按“${short(check, 54)}”复核。`, evidence: quote(verdict) };
  }
  const features = d.tables.find(t => columns(t, /^特性序号$/) >= 0 && columns(t, /^要求$/) >= 0);
  if (features) {
    const id = columns(features, /^特性序号$/), feature = columns(features, /^特性$/), rule = columns(features, /^要求$/), detail = columns(features, /^说明$/);
    const row = features.rows.find(r => r[id] && r[feature] && r[rule]);
    if (row) {
      const obligation = row[rule].replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '');
      const item = label(row[feature]);
      const req = obligation.length <= 76 ? obligation : obligation.slice(0, 75) + '…';
      const specifics = (row[detail] || '').replace(/^特性(?:构成|组成)\s*[。:：]?\s*/,'');
      const first = specifics.match(/(?:^|\s)a[)）]\s*(.*?)(?:\s*b[)）]|[。;；]|$)/)?.[1] || specifics;
      const why = /可选/.test(obligation) && /必选/.test(obligation) ? `“${item}”的子项有不同要求。能力清单需要保留每个子项与“${req}”的对应关系。` : /可选|宣称/.test(obligation) ? `本条把“${item}”列作“${req}”。评估该项时，要先确定设备所声明的能力范围。` : `特性 ${row[id]} 将“${item}”与“${req}”关联，要求的强度针对这一表项。`;
      return { why, application: `在设备能力记录中登记 ${row[id]} 和${item}${first ? '，为“' + short(first, 55) + '”保存相应的配置与测试结果' : '，对照本行要求保存测试结果'}。`, evidence: tableEvidence(features, row) };
    }
  }
  const cases = d.tables.find(t => columns(t, /用例编号/) >= 0);
  if (cases?.rows.length) {
    const row = cases.rows.find(r => r.some(c => /验证|检查|支持/.test(c))) || cases.rows[0];
    const id = row.at(-1), check = row.slice(0, -1).filter(Boolean).join('／') || title;
    const params = d.paragraphs.filter(s => /\[[^\]]+\]/.test(s)).slice(0, 3).map(p => short(p, 40));
    return { why: `测试点要求观测“${short(check, 76)}”。用例编号把这一项能力关联到具体收发流程，测试记录应能回溯到同一编号。`, application: `${params.length ? '设置' + params.join('，') + '，' : ''}运行 ${short(id, 68)}，按测试点分别保存设备响应。`, evidence: tableEvidence(cases, row) };
  }
  const fields = d.tables.find(t => columns(t, /^字段名称$|^字段(?:\(field\))?$|^消息参数$|^参数$/) >= 0 && columns(t, /位宽|长度|有效范围/) >= 0);
  if (fields) {
    const field = columns(fields, /^字段名称$|^字段(?:\(field\))?$|^消息参数$|^参数$/), size = columns(fields, /位宽|长度|有效范围/), range = columns(fields, /取值范围|有效范围/);
    const totals = fields.rows.filter(r => summaryRow(r[0]));
    const payload = fields.rows.filter(meaningfulRow);
    if (!payload.length && totals.length && totals.every(r => /^0\s*(?:位|比特|字节)$/.test(r[size]))) {
      const type = fields.banner.find(s => /^0x[\da-f]+$/i.test(s));
      return {
        why: `${title}的载荷长度为零。接收方${type ? '根据数据类型索引 ' + type : '根据信令类型'}识别这条消息。`,
        application: `解码${title}时${type ? '先核对类型索引 ' + type + '，' : '，'}在类型识别后结束载荷读取，保留后续数据给下一结构。`,
        evidence: [fields.banner, ...totals].filter(r => r.length).map(r => r.filter(Boolean).join('　')).join('　'),
      };
    }
    const row = payload.find(r => r[field] && r[size] && !/数据类型索引|字段名称|预留|保留/.test(r[field]));
    if (row) {
      const spec = row[size].match(/^([^：:]{2,41})[:：]\s*(.+)/);
      const item = label(spec?.[1] || row[field]), amount = short(spec?.[2] || row[size], 65), heading = label(fields.header[size]);
      const detail = payload.find(r => r !== row && r.length === fields.header.length && r[field] && r[size] && !/预留|保留/.test(r[field]));
      const amountDescription = `${heading}为“${amount}”`;
      return { why: `${title}把“${item}”单独编码，${amountDescription}。${detail ? '同一结构还要分别解释“' + label(detail[field]) + '”。' : '收发两端要按同一约定解释这一项。'}`, application: `${range >= 0 && row[range] ? '用表中范围“' + short(row[range], 38) + '”检查' : '按“' + heading + '”列配置测试数据，观察'}“${item}”的编码与解码结果${detail ? '，同时核查“' + label(detail[field]) + '”' : ''}。`, evidence: tableEvidence(fields, row) };
    }
  }
  const service = d.tables.find(t => columns(t, /服务结构成员/) >= 0 && columns(t, /操作指示/) >= 0);
  if (service) {
    const row = service.rows.find(r => meaningfulRow(r));
    if (row) {
      const idx = columns(service, /操作指示/), requirement = columns(service, /选项|要求/);
      return { why: `${title}通过结构成员公开能力。“${label(row[0])}”在表中属于${label(row[1])}，其可用操作和适用条件要按同一行读取。`, application: `在服务目录中定位“${label(row[0])}”，比对操作指示“${short(row[idx] || '—', 42)}”${row[requirement] ? '和要求“' + short(row[requirement], 42) + '”' : ''}，再执行相应访问。`, evidence: tableEvidence(service, row) };
    }
  }
  const codes = d.tables.find(t => columns(t, /^(?:操作码|result值|取值|值|UUID)$/i) === 0 && columns(t, /含义|描述|意义|说明/) > 0);
  if (codes) {
    const named = columns(codes, /^名称$|^含义$|^意义$|^描述$|^说明$/);
    const meaning = named >= 0 ? named : columns(codes, /含义|描述|意义|说明/);
    const row = codes.rows.find(r => meaningfulRow(r) && r[meaning] && !/预留|保留/.test(r[meaning]));
    if (row) return { why: `“${label(row[0])}”在${title}中对应“${short(row[meaning], 63)}”。接收端需要用本条的取值表解释这一字段。`, application: `给解析器输入${label(codes.header[0])}“${label(row[0])}”，检查输出的含义是否与“${short(row[meaning], 60)}”匹配。`, evidence: tableEvidence(codes, row) };
  }
}

function frontMatter(node, info, part) {
  const d = node.data, title = node.name.replace(/\s/g, ''), [subject, scope, use] = info;
  if (title === '前言' || title === '前言与引言') {
    const ref = d.paragraphs.find(s => /本文件采信/.test(s)) || d.paragraphs.find(s => /本文件是\s*GB|本文件为\s*GB/.test(s)) || d.paragraphs[0];
    if (ref) return { why: `前言交代${subject}在系列文件中的位置和起草依据。设计引用必须能对应到具体分册及版本。`, application: `为“${scope}”建立规范清单时，记录本部分的完整编号、年份和前言说明的来源。`, evidence: quote(ref) };
  }
  if (title === '引言') {
    const edition = part?.split('.').at(-1);
    const ref = d.paragraphs.find(s => edition && s.replace(/\s/g, '').includes(`第${edition}部分`)) || d.paragraphs.find(s => /旨在|目的在于|各模式针对|用于支撑/.test(s)) || d.paragraphs[0];
    if (ref) return { why: `引言说明${subject}与系列其他部分的分工，本部分对应的工程对象包括${scope}。`, application: `${use}时，先用引言确定此处涉及的层次，再到相应正文查具体要求。`, evidence: quote(ref) };
  }
  if (title === '范围') {
    const primary = d.paragraphs.find(s => /本文件(?:规定|描述|给出|确立)/.test(s)) || d.paragraphs[0];
    const applies = d.paragraphs.find(s => /本文件适用/.test(s));
    if (primary) return { why: `本部分界定${subject}的适用边界，${scope}是分配设计与验证任务时需要识别的对象。`, application: `${use}时，先确认产品及活动${applies ? '落在“' + short(applies.replace(/^本文件适用于?/, ''), 65) + '”的范围内' : '属于本部分处理的对象'}。`, evidence: quote(primary) };
  }
  if (title.includes('规范性引用文件')) {
    const rule = d.paragraphs.find(p => /不注日期|没有规范性引用文件|无规范性引用文件/.test(p));
    const ref = d.paragraphs.find(p => /^(?:GB\s*\/|GB\s*\d|ISO|IEC|IEEE|ITU|RFC|3GPP)/.test(p));
    if (rule) return /没有|无规范性/.test(rule) ? { why: `${subject}没有列入规范性引用的外部文件，本部分的验证依据从其自身条款建立。`, application: `为${scope}编制追溯表时，先登记本部分的条号和版本。`, evidence: quote(rule) } : { why: `${subject}所引用条款的适用版本取决于是否注明日期。测试与实现引用同一标准号时，仍需核实版本。`, application: `${ref ? '将“' + short(ref, 73) + '”登记到依赖清单，' : '登记正文实际引用的文件，'}有日期的保留指定版，未注明日期的查最新版本及修改单。`, evidence: quote(rule) };
  }
  if ((title.includes('符号') || title.includes('缩略语')) && d.definitions.length) {
    const pairs = d.definitions.slice(0, 2), example = pairs.map(([k,v]) => `${k}（${short(v.split(/[（(]/)[0], 31)}）`);
    return { why: `${subject}中的记号有确定含义。${example.join('、')}在参数表或公式中各有自己的解释。`, application: `整理${subject}的配置或测量记录时，将 ${pairs.map(([k]) => k).join('、')} 与原文释义一起记录，保持公式和日志中的名称一致。`, evidence: pairs.map(([k,v]) => k + '　' + v).join('；') };
  }
  if ((title === '术语和定义' || title === '术语') && d.paragraphs.length) {
    const base = d.paragraphs.find(s => /适用于|界定/.test(s));
    if (base) return { why: `${subject}沿用这里界定的技术含义，术语的适用范围会影响对后续角色、数据或过程的判断。`, application: `为${scope}编写接口或测试说明时，把出现的术语对应到本章定义和明确引用的定义来源。`, evidence: quote(base) };
  }
}

function schemaReading(node) {
  const lines = node.data.schemas[0];
  if (!lines) return;
  const start = lines.findIndex(line => /^[\w-]+\s*::=/.test(line));
  if (start < 0) return;
  const text = lines.slice(start).join(' ');
  const [, type, base] = text.match(/^([\w-]+)\s*::=\s*([\w-]+)/) || [];
  if (!base || base === 'BEGIN') return;
  const title = titleContext(node);
  const evidence = quote(text);
  const limit = text.match(/^(?:[^{]+?)(?:SIZE\s*\(\s*)?\(\s*(-?\d+)\s*\.\.\s*(-?\d+)\s*\)/);
  if (base === 'ENUMERATED') {
    const items = text.match(/\{([^}]+)\}/)?.[1].split(/\s*,\s*/).filter(x => x && x !== '...');
    if (!items?.length) return;
    const sample = [items[0], items.at(-1)].filter((v,i,a) => a.indexOf(v) === i).join('、');
    return { why: `${title}采用枚举 ${type}，${sample}是定义中列出的选项。参数通过枚举项传递，取值要与接收端使用的同一份定义对应。`, application: `从 ${type} 的两端选取${sample}，分别编码和解码，核对恢复的枚举名及对应业务设置。`, evidence };
  }
  if ((base === 'INTEGER' || base === 'SEQUENCE' && /SIZE/.test(lines[start])) && limit) {
    const variable = base === 'INTEGER' ? '整数取值' : '列表元素数量';
    return { why: `${type} 对${title}的${variable}设定了 ${limit[1]} 至 ${limit[2]} 的范围。双方读取这个类型时需要采用同样的上下界。`, application: `对 ${type} 分别构造${variable}为 ${limit[1]} 和 ${limit[2]} 的实例，核查两个边界的往返编码结果。`, evidence };
  }
  if (base === 'SEQUENCE' || base === 'CHOICE') {
    const fields = [];
    let depth = 1;
    for (const line of lines.slice(start + 1)) {
      if (line.includes('::=')) break;
      const match = depth === 1 && line.match(/^([\w-]+)\s+([A-Za-z][\w-]*)\b/);
      const change = (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (match && change === 0) fields.push({ name: match[1], type: match[2], optional: /\b(?:OPTIONAL|DEFAULT)\b/.test(line), line });
      depth += change;
      if (depth <= 0) break;
    }
    if (!fields.length) return;
    if (base === 'CHOICE') {
      const names = fields.slice(0, 3).map(f => f.name).join('、');
      return { why: `${type} 为 ${title}提供选项 ${names} 等，同一个 CHOICE 实例只会选中其中一个分支。选择的分支决定后续内容的类型。`, application: `分别构造 ${names} 的实例，检查发端选中的分支和收端解出的分支及内容是否相符。`, evidence };
    }
    const required = fields.find(f => !f.optional), optional = fields.find(f => /\bOPTIONAL\b/.test(f.line)), first = required || fields[0];
    if (optional) return { why: `${title}以 ${type} 传输。${required ? required.name + ' 是该序列中的固定成员，' : ''}${optional.name} 标有 OPTIONAL，其是否出现要与本次消息的条件一起判断。`, application: `在实际适用条件下，分别构造带有和省略 ${optional.name} 的 ${type}，检查解析后${required ? '的 ' + required.name + ' 和该可选项' : '该项的存在状态'}。`, evidence: lines[start] + '　' + (required ? required.line + '　' : '') + optional.line };
    return { why: `${title}使用序列 ${type}，其中 ${first.name} 的类型为 ${first.type}。同一字段名需要按这里声明的类型解释。`, application: `在 ${type} 的编解码记录中定位 ${first.name}${fields[1] ? ' 和 ' + fields[1].name : ''}，逐项比较输入值和解码结果。`, evidence };
  }
  const definition = lines[start].slice(lines[start].indexOf('::=') + 3).trim();
  const detail = best(node.data.prose.filter(isTechnicalDetail));
  return { why: `${title}在协议中名为 ${type}，类型定义为 ${definition}。该名称标明用途，值的表示方式由右侧类型决定。`, application: `按 ${definition} 编解码 ${type}${detail ? '，并用“' + short(detail, 62) + '”核对解码值的业务含义' : '，核对发端和收端恢复出的值'}。`, evidence: detail ? lines[start] + '　' + quote(detail) : lines[start] };
}

function isTechnicalDetail(s) {
  return /\p{L}/u.test(s) && !/^(?:测试编号|测试目的|测试流程|必选特性|可选特性|参数应按|下列|式中|其中[:：]|\[来源|[图表]\s*[A-Z\d]+\s+)|均?见[图表]\s*[A-Z\d.]+(?:所示)?[。.]?$/.test(s);
}

function domainReading(node, info) {
  const d = node.data, title = titleContext(node);
  let line = best(d.prose.filter(isTechnicalDetail)) || best(d.prose) || d.tableRows.find(s => /[\u3400-\u9fff]/.test(s)) || d.all[0];
  const table = d.tables.find(t => t.rows.some(meaningfulRow));
  const tableRow = table?.rows.find(meaningfulRow);
  // A caption or a reference to a table is not its technical content.
  if (tableRow && (!line || weight(line) < 2 || /如?[图表]\s*[\dA-Z.]+(?:所示)?[。.]?$/.test(line))) line = tableEvidence(table, tableRow);
  const bareReference = !line || /(?:如|见)\s*[图表]\s*[\dA-Z.]+(?:和[图表]\s*[\dA-Z.]+)?(?:所示)?[。.]?$/.test(line);
  if (bareReference && d.diagrams.length) {
    const { steps, setup } = d.diagrams[0];
    const [first, second] = steps;
    return {
      why: `${title}的时序由${first.from}向${first.to}发送“${first.message}”开始。${second ? '随后由' + second.from + '发送“' + second.message + '”，两步的先后关系给出了核对消息记录的依据。' : '发送方向决定由哪个节点发起这一操作。'}`,
      application: `${setup[0] ? '以“' + short(setup[0], 70) + '”为起始条件，' : ''}在${first.from}与${first.to}两端记录${first.message}${second ? '和后续的' + second.message : ''}，按箭头方向核对。`,
      evidence: [setup[0], first.message, second?.message].filter(Boolean).join('　'),
    };
  }
  if (bareReference && d.figures.length) line = d.figures[0];
  const evidence = quote(line);
  const topic = topics.find(([r]) => r.test(title)) || topics.find(([r]) => r.test(line));
  const implication = topic?.[1] || `这里给出了${info[0]}中${title}的处理依据。`;
  const practice = topic?.[2] || `将本项用于${info[2]}，把实际输入和结果与所引原文逐项对应。`;
  const purpose = line.match(/(?:目的是(?:为了)?|目的在于|以便|以确保|从而|用于|以使|旨在|防止)(.{4,82}?)(?:[。；;]|$)/);
  const condition = line.match(/(?:如果|若|只有)(.{3,53}?)(?:[时，,]|则|才能)/) || line.match(/(?:当且仅当|当)(.{3,50}?)时/);
  if (condition) condition[1] = condition[1].trim();
  const useChoice = line.match(/(?:是否|可选用|可选择)(.{2,45}?)(?:由|留给)(.{2,25}?)(?:决定|选择|[。；;])/);
  if (useChoice) return { why: `${title}把是否采用“${short(useChoice[1], 42)}”留给${short(useChoice[2], 30)}。同一条款允许实现作不同选择，互通分析要先知道设备实际采用的策略。`, application: `记录双方对“${short(useChoice[1], 42)}”的实际设置，再按相同输入比较处理结果。`, evidence };
  const duty = line.match(/(?:^|[，,；;])\s*([^，,。；;]{1,48}?)\s*(不应|不得|不宜|宜(?=采用|使用|配置|提供|设置|满足|根据)|应当|应(?=支持|提供|使用|采用|配置|能|包括|包含|通过|进行|符合|满足|为|由|承载|发送|接收|更新|设置|保留|处理|维护|保存|启动|检查|向|将|按照|记录|返回|公开|允许|优先|反馈|执行|传输)|可(?=采用|使用|配置|支持|提供|包括|通过|选择))([^。；;]{3,88})/);
  if (duty && !/^(?:用|对|响|适|相)$/.test(duty[1].trim()) && !/对应|响应|适应/.test(duty[1].slice(-2) + duty[2])) {
    const actor = short(duty[1].trim(), 40), action = short(duty[3].split(/[，,]/)[0], 58);
    const scope = condition ? `在“${short(condition[1], 46)}”的条件下，` : '';
    const force = /不得|不应/.test(duty[2]) ? '禁止' : duty[2] === '不宜' ? '不推荐' : duty[2] === '宜' ? '推荐' : duty[2].startsWith('可') ? '允许' : '要求';
    // Retain the modal force of the source. The second observation is an
    // engineering check; it does not establish a new conformance requirement.
    return { why: `${scope}本条${force}${actor}${action}。${implication}`, application: `针对${actor}记录“${action}”${force === '禁止' || force === '不推荐' ? '是否发生' : force === '允许' || force === '推荐' ? '是否采用及采用后的结果' : '的执行结果'}。${practice}`, evidence };
  }
  const values = [...line.matchAll(/(?:0x[\da-fA-F]+|[+-]?\d+(?:\.\d+)?\s*(?:[kMG]?Hz|[μunm]?s\b|dB[mμ]?|字节|比特|个位?\b|个(?:无线帧|子载波)|位(?!置)|帧|次|级|组))/gi)].map(m => m[0]);
  let why, application;
  if (condition) {
    why = `“${short(condition[1], 49)}”限定了${title}中这一步的适用情形。${implication}`;
    application = `对“${short(condition[1], 45)}”分别准备满足和未满足条件的记录。${practice}`;
  } else if (purpose) {
    why = `${title}在这段原文中的用途是${short(purpose[1], 68)}。${implication}`;
    application = `以“${short(purpose[1], 47)}”为观察目标。${practice}`;
  } else if (values.length) {
    const units = [...new Set(values)].slice(0, 4).join('、');
    why = `${title}给出了${units}等具体取值，数值要与所描述的字段、单位或工作条件一起使用。${implication}`;
    application = `对照原文标出的${units}，在相应配置下取数。${practice}`;
  } else if (/^3(?:\.|$)/.test(node.number) && !/^(?:术语和定义|缩略语)/.test(node.name)) {
    why = `“${title.split(/\s+(?=[a-z])/i)[0]}”在本文指${short(line, 77)}。${implication}`;
    application = `识别${title.split(/\s+(?=[a-z])/i)[0]}时，以定义中的限定条件为准。${practice}`;
  } else if (tableRow && d.prose.filter(p => weight(p) >= 5).length === 0) {
    const example = short(tableRow.filter(Boolean).slice(0,2).join('／'), 58);
    why = `${title}的表中列出“${example}”。读这项数据要同时对应其行标和列标。${implication}`;
    application = `从“${short(tableRow.find(Boolean), 40)}”所在行读取对应的 ${table.header.filter(Boolean).slice(0,3).map(label).join('、')}，再比较实现结果。`;
  } else {
    const terms = [...new Set(line.match(/\b(?:[A-Z][A-Z\d_-]{1,}|[A-Z][a-z]+(?:[A-Z][a-z]+)+)\b/g) || [])].filter(x => !['GB','RFC','ITU','IEC','ISO'].includes(x)).slice(0,3);
    why = `${title}${terms.length ? '涉及 ' + terms.join('、') + '。' : '中，'}${implication}`;
    application = `${terms.length ? '在' + title + '的记录中标出 ' + terms.join('、') + '。' : '针对' + title + '，'}${practice}`;
  }
  return { why, application, evidence };
}

function appendix(node, note) {
  const kind = node.pageTitle.match(/[（(]\s*(资料性|规范性)\s*[）)]/)?.[1] || node.title.match(/[（(]\s*(资料性|规范性)\s*[）)]/)?.[1];
  if (kind === '资料性') return { ...note, why: `本资料性附录提供${node.number.includes('.') ? '解释或示例' : '参考材料'}。${note.why}`, application: `作为参考示例，${note.application}` };
  if (kind === '规范性') return { ...note, why: `本附录标为规范性。${note.why}` };
  return note;
}

/** Build provenance-bearing study notes from the original bodies of all sections. */
export function buildNotes(documents) {
  const notes = {};
  for (const doc of documents) {
    const code = doc.code || doc.standard, part = code.match(/\d{5}\.\d+/)?.[0];
    const info = documentTopics[part] || [doc.standard || code, '本部分规定的技术对象', '核查现场配置与原文条件'];
    const entries = readings[code] || readings[code.replace(/^GB\s*\/\s*T\s*/, 'GBT-').replace(/[—–]/g, '-')];
    for (const node of documentSections(doc)) {
      const custom = authored(node, entries);
      const source = custom?.source || (node.data.all.length ? node : [...subtree(node)].find(desc => desc.data.all.length));
      if (!source) throw new Error(`没有可引用的本条或子条款原文：${code} ${node.anchor}`);
      let note = custom?.note || frontMatter(source, info, part) || tableReading(source) || schemaReading(source) || domainReading(source, info);
      if (!custom && node !== source) {
        note = { ...note, why: `从${source.number || source.name}${source.number ? '“' + source.name + '”' : ''}可见，${note.why}` };
      }
      note = appendix(node, note);
      if (node !== source) note = { ...note, evidenceAnchor: source.anchor, evidenceRoute: source.route };
      if (Object.hasOwn(notes, node.anchor)) throw new Error(`重复的条款锚点：${node.anchor}`);
      // Define the own property even if an externally supplied anchor is '__proto__'.
      Object.defineProperty(notes, node.anchor, { value: note, enumerable: true, writable: true, configurable: true });
    }
  }
  return notes;
}
