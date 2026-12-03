import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {completionURL} from '../web/study/chat.js';

const route = 'gbt-48336-101-2026-clause-5';
const input = {route, anchor:route, question:'G 节点负责哪些服务？'};
test('兼容接口地址可使用根路径、API 基址与完整端点', () => {
  assert.equal(completionURL('http://localhost:9000'), 'http://localhost:9000/chat/completions');
  assert.equal(completionURL('https://example.com/v1/'), 'https://example.com/v1/chat/completions');
  assert.equal(completionURL('https://example.com/v1/chat/completions'), 'https://example.com/v1/chat/completions');
  assert.throws(() => completionURL('http://example.com/v1'));
  assert.throws(() => completionURL('https://user:password@example.com/v1'));
});

test('本机问答代理读取实际条款并转发到兼容模型服务', async t => {
  const credential = crypto.randomUUID();
  let forwarded, upstreamStatus = 200;
  const upstream = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    forwarded = {url:req.url, auth:req.headers.authorization, data:JSON.parse(Buffer.concat(chunks))};
    res.writeHead(upstreamStatus, {'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:'G 节点为覆盖内的 T 节点提供资源分配等服务。'}}]}));
  });
  await new Promise(resolve => upstream.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => { upstream.close(resolve); upstream.closeAllConnections(); }));
  const child = spawn(process.execPath, ['tools/serve_html.mjs'], {stdio:['ignore','pipe','inherit'], env:{...process.env,
    BASE_URL:'/test-book', PORT:'0', SPARKLINK_AI_BASE_URL:`http://127.0.0.1:${upstream.address().port}/v1`,
    SPARKLINK_AI_MODEL:'fixture-model', SPARKLINK_AI_API_KEY:credential}});
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) { const exit = once(child,'exit'); child.kill(); await exit; } });
  const lines = createInterface({input:child.stdout});
  const [line] = await once(lines,'line', {signal:AbortSignal.timeout(10000)}); lines.close();
  const origin = line.match(/http:\/\/\S+/)[0];
  const send = (data, extra = {}) => fetch(origin + '/api/ask', {method:'POST', headers:{'Content-Type':'application/json', ...extra},body:JSON.stringify(data)});
  const response = await send({...input, context:'客户端伪造的原文'});
  assert.equal(response.status,200);
  const result = await response.json();
  assert.equal(result.source.anchor,route); assert.match(result.answer,/资源分配/);
  assert.equal(forwarded.url,'/v1/chat/completions'); assert.equal(forwarded.auth, `Bearer ${credential}`);
  assert.equal(forwarded.data.model,'fixture-model');
  const prompt = JSON.parse(forwarded.data.messages[1].content);
  assert.equal(prompt.问题,input.question); assert.match(prompt.原文节选,/资源分配/); assert.doesNotMatch(prompt.原文节选,/伪造/);
  const parent = 'gbt-48336-101-2026-clause-6';
  assert.equal((await send({route:parent, anchor:parent, question:'DLI 连接哪两层？'})).status,200);
  const inherited = JSON.parse(forwarded.data.messages[1].content);
  assert.equal(inherited.依据条款, '6.1 系统架构'); assert.match(inherited.原文节选, /DLI/);
  assert.equal((await send({...input,anchor:'不存在'})).status,404);
  assert.equal((await send({...input,question:' '})).status,400);
  assert.equal((await send(input,{Origin:'https://unrelated.example'})).status,403);
  upstreamStatus = 429;
  const failure = await send(input); assert.equal(failure.status,502); assert.match((await failure.json()).error,/429/);
  const index = await fs.readFile('_build/html/study/terms.json','utf8'); assert.ok(!index.includes(credential));
});
