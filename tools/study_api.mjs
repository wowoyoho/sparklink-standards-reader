import fs from 'node:fs/promises';
import path from 'node:path';
import {askProvider} from '../web/study/chat.js';

function reply(res, status, body) {
  if (res.destroyed) return;
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(body));
}

export async function handleStudyQuestion(req, res, root) {
  if (req.method !== 'POST') return reply(res, 405, {error: '请使用 POST 提交问题。'});
  const host = req.headers.host || '';
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host) || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
    return reply(res, 403, {error: '问答代理仅接受本机同源请求。'});
  }
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(res, 415, {error: '请求需使用 application/json。'});
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20000) return reply(res, 413, {error: '问题过长。'});
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(res, 400, {error: '请求不是有效的 JSON。'}); }
  const {route, anchor, question, subject = ''} = input || {};
  if (typeof route !== 'string' || !/^gbt-[a-z0-9-]{1,150}$/.test(route) || typeof anchor !== 'string' || anchor.length > 200 ||
    typeof question !== 'string' || !question.trim() || question.length > 2000 || typeof subject !== 'string' || subject.length > 1200) {
    return reply(res, 400, {error: '请提供有效的条款定位和 1 至 2000 字的问题。'});
  }
  let page;
  try { page = JSON.parse(await fs.readFile(path.join(root, 'study', 'pages', `${route}.json`), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return reply(res, 404, {error: '找不到该条款页面。'}); throw error; }
  const section = page.sections.find(entry => entry.anchor === anchor);
  if (!section) return reply(res, 404, {error: '该页面没有此条款。'});
  const {SPARKLINK_AI_BASE_URL: baseURL, SPARKLINK_AI_MODEL: model, SPARKLINK_AI_API_KEY: key} = process.env;
  if (!baseURL || !model) return reply(res, 503, {error: '本站尚未配置问答代理。可在「API 设置」连接自己的接口，或在服务端设置 SPARKLINK_AI_BASE_URL 和 SPARKLINK_AI_MODEL。'});
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  try {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]);
    const answer = await askProvider({baseURL, model, key}, {standard: page.standard, section, question: question.trim(), subject}, signal);
    return reply(res, 200, {answer, model, source: {standard: page.standard, route, anchor, title: section.title}});
  } catch (error) {
    if (error.name === 'TimeoutError') return reply(res, 504, {error: '模型服务超时，请稍后重试。'});
    return reply(res, 502, {error: error instanceof TypeError ? '无法连接模型服务，请检查服务端 API 地址。' : error.message});
  }
}
