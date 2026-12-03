# SparkLink Docs

星闪国家标准的 MyST 在线文档工程。包含 GB/T 48336 系列 15 份、GB/T 46803 系列 2 份标准，按条款和附录组织为 819 个页面，支持全文搜索、技术引用、原生公式、连续表格和手机阅读。本工程基于 [sanchuanhehe/sparklink-standards-myst](https://github.com/sanchuanhehe/sparklink-standards-myst)，并加入逐条研读旁注。

[在线阅读](https://wowoyoho.github.io/sparklink-standards-reader/) · [验收记录](metadata/html-quality.md) · [维护工具](tools/README.md)

## 本地预览

需要 Node.js 24：

```sh
npm ci
npm run build
npm start
```

打开 <http://127.0.0.1:8800/>。构建产物保存在 `_build/html/`，不提交到 Git。

## 条款研读

从首页选择「从系统架构开始研读」，或打开任意条款。桌面右侧的「阅读旁注」随正文滚动，也可以在卡片顶部选择条款。手机通过右下角「条款旁注」展开卡片。

「为什么这样规定」和「如何应用」是编辑解读。「查看原文依据」给出节选并可定位到对应条款。当前覆盖 17 份标准、819 页的 3,036 个标题，含附录、前言和引言。其中 155 条有逐条撰写的精读，第 101 部分占 125 条。其余解读按原文中的条件、字段、表格、时序或测试步骤生成。

点击正文中的等宽术语可以查看定义，沿「打开定义原文」定位到定义行，再从「引用位置」跳回具体条款。反向引用按条款汇总并显示出现次数。术语按本标准的定义解析，跨标准匹配限于含义明确的名称。

在「批注」中记录当前条款的理解，也可以先选中正文或点击术语再批注。批注保存在当前浏览器，可以修改和删除。

## AI 问答与 API

在「问 AI」中打开「API 设置」。两种方式均在发送问题时提供标准号、条款标题、原文节选和选中文字。回答下方提供原文链接。

- **本机代理**随 `npm start` 提供，服务端读取以下环境变量。密钥只在服务端使用。API 基址可指向云服务或本机兼容服务。
- **直接连接**适用于 GitHub Pages 等静态部署。在界面中填写 API 地址、模型名和个人密钥，服务需支持浏览器 CORS。浏览器保存地址和模型，密钥只在当前页面内存中使用。本机免鉴权服务可以留空。

```sh
export SPARKLINK_AI_BASE_URL='https://api.example.com/v1'
export SPARKLINK_AI_MODEL='your-model-id'
# 服务需要鉴权时，在启动环境中设置 SPARKLINK_AI_API_KEY
npm start
```

代理接受 `POST /api/ask`（部署在子路径时加上 `BASE_URL`）。必须提供 `route`、`anchor` 和 `question`，可用 `subject` 附上所选文字。代理从已构建的页面索引中读取原文。成功响应包含 `answer`、`model` 和 `source`，失败响应包含 `error` 和相应 HTTP 状态码。

```sh
curl http://127.0.0.1:8800/api/ask \
  -H 'Content-Type: application/json' \
  -d '{"route":"gbt-48336-101-2026-clause-6","anchor":"gbt-48336-101-2026-clause-6-1","question":"DLI 连接哪两个层？"}'
```

两种方式均向兼容接口的 `/chat/completions` 提交 `model`、`messages` 和 `stream: false`，读取 `choices[0].message.content`。[OpenAI Docs](https://developers.openai.com/api/docs/guides/conversation-state?api-mode=chat)

## 目录

| 目录 | 内容 |
|---|---|
| `standards/` | 规范概览、技术条款、附录 |
| `assets/structured/` | 正文实际引用的 831 张插图及原始栅格代码 |
| `assets/brand/` | 站点标识 |
| `metadata/` | 源文映射、经复核的公式与字形数据、逐段逐格验收依据 |
| `web/`、`styles/` | 阅读交互、搜索辅助、数学字体和排版 |
| `tools/` | 可复用的构建、转换、校验工具，分类见工具说明 |
| `.github/workflows/pages.yml` | 完整构建、浏览器校验、GitHub Pages 部署 |

旧封面、印刷目录、GB 封面图形、页码提示和双阅读模式已从网页移除。标准号、发布日期、规范引用与技术正文保留。表格及公式采用原生内容；固定比特布局图保留原图。339 个续表片段已合并，原始单元格保留到网页行列的映射。

## 校验

```sh
npx playwright install chromium
npm run check:pages
```

`check:pages` 校验所有公式、标题、站内链接、桌面和手机布局，以及搜索、跳转和图片放大。研读检查会将每条术语反向引用的次数与浏览器中的正文链接逐项比对，并验证批注的保存与修改、两种问答连接方式。可通过 `CHROME_PATH` 指定浏览器。

原始 PDF、整页 SVG 和试验性导出物不随公开工程分发。需要逐页视觉复验时，先重新生成源页资产，或设置 `SPARKLINK_AUDIT_ARCHIVE` 指向本地归档，再运行 `SOURCE_PDF_REVIEW=1 npm run check:html` 和 `npm run check:pdf`。已完成的源文比对记录见 `metadata/corpus-*-check.json` 及逐段、逐格 JSONL。

## GitHub Pages

本仓库的 Pages 发布来源是 `gh-pages` 分支。`main` 保存源码；修改后按子路径重新构建，再把 `_build/html/` 的完整内容提交到 `gh-pages`：

```sh
BASE_URL=/sparklink-standards-reader npm run build
touch _build/html/.nojekyll
```

自定义字体、图片、搜索、技术引用和旧地址转向均按同一子路径处理。本地复现部署环境时，把 `BASE_URL` 换成 `/sparklink-standards-reader`，分别运行 `npm run build`、`npm start` 和 `npm run check:pages`。

## 从 PDF 重新生成

源 PDF 来自 [SparkLink 国家标准归档](https://github.com/OpenSparklink/sparklink-national-standards-pdf)，版本和 SHA-256 保存在 `metadata/reading-manifest.json`。

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
export SPARKLINK_LFS_STORAGE=/path/to/lfs-storage
.venv/bin/python -B tools/repair_myst.py --lfs-storage "$SPARKLINK_LFS_STORAGE" --workers 3
npm run check:structure
npm run check:201
npm run build
```

完整的 PDF 复核流程见 [工具说明](tools/README.md)。生成缓存、试验日志和本地归档均由 `.gitignore` 排除。标准正文的权利归原发布方；MyST 和 KaTeX 使用各自的许可证。
