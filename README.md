# K-BLACK 个人站 · V4 预览

> 零前端框架 · 自有 Node 构建内核 + 四层运行时壳（数据 / 路由 / 正文缓存 / 视图投影）
> 架构参考 [Strata](https://github.com/Wry-Zen/Strata)。页面布局和控件参考 [Endfield UI](https://icaruszezen.github.io/endfield-ui/design/components/)、[内容页示例](https://icaruszezen.github.io/endfield-ui/?path=/docs/示例-内容页--docs) 与 [EndfieldHUD](https://github.com/DDDuoDuo/EndfieldHUD/blob/main/README.zh-CN.md)，沿用原生 HTML、CSS 和 JavaScript 实现。
> 文章与媒体在独立仓库 [K-Blaaaack/articles](https://github.com/K-Blaaaack/articles)。

## 架构分层（互不越界，单一数据流）

| 层 | 文件 | 职责（绝不碰其它层的内部状态） |
| --- | --- | --- |
| 数据层 | `src/core/data.js` | 持有清单、标签、技术栈、外链状态；本地 `/meta.json` **只拉一次**（共享 Promise）；通过 `prepareLine()` 在启动时做线路优选，然后并发同步远端清单。纯状态 + 发布订阅，**零 DOM**。 |
| 源适配层 | `src/core/sources.js` | 统一管理公共 jsDelivr 多节点、GitHub raw 兜底与**自建文章 CDN**。负责 URL 生成、延迟探测与线路优选。 |
| 路由层 | `src/core/router.js` | URL ↔ 视图状态单向映射（`/`、`/posts/`、`/posts/<slug>/`、`/#profile` 等）。打开文章压一条 `pushState`，`J`/`K` 翻篇用 `replaceState`（后退一步即回列表，不积累垃圾历史）。**零 DOM**。 |
| 正文层 | `src/core/content.js` | 以文章 `hash` 为缓存键写入浏览器 **Cache Storage**：`hash` 未变直接 0 网络请求命中；本地构建预渲染正文若与当前 `hash` 一致则直接命中；图片路径自动重写到选中线路的 CDN。`marked` / `highlight.js` 本地按需分包。 |
| 视图层 | `src/shell/app.js`、`src/shell/search.js` | 订阅数据层与路由层渲染 DOM。只改自己视图内的 DOM，不再与数据层互相覆盖。 |
| 开屏层 | `src/shell/loader.js` + `templates/partials/loader.mjs` | 复刻终末地官网开屏：左缘竖向黄进度条（竖屏底部横向）+ 弹簧物理读数（stiffness 120 / damping 20）+ 背景随进度对焦 + 黄幕 `scaleX` 扫屏退场。**开屏进度直接由线路优选、清单拉取、图纸解码与字体就绪这些真实任务驱动**。 |
| 首页工作台 | `src/shell/dashboard.js` | 根据真实文章和标签生成最近发布、统计和筛选入口。 |
| 目录 | `src/shell/outline.js` | 合并滚动事件，跟踪首页分区、文章标题和阅读进度。 |

## 自建文章 CDN（为中国大陆加速预留）

配置入口在 `data/site.toml` 的 `[cdn]` 段，改完运行 `npm run build` 即自动注入所有页面：

```toml
[cdn]
owner_repo = "K-Blaaaack/articles"
branch = "main"
probe_on_boot = true   # 启用开屏测速决定线路（默认开启）

[cdn.custom]
enabled = true         # 开启后，开屏时会对所有 CDN 节点做真实测速并自动选线
base = "https://cdn.k-black.top"
name = "国内加速CDN"
kind = "custom"        # custom | jsdelivr | github-raw
url_template = "{base}/{ref}/{path}"   # 默认路径约定；支持自定义占位符
```

### URL 模板占位符与自建 CDN 目录约定

- `{base}`：CDN 根域名；`{ref}`：分支或 commit；`{path}`：仓库内相对路径（已百分号编码）；`{slug}`：文章 slug；`{owner}` / `{repo}`：仓库归属。
- 默认约定 `url_template = "{base}/{ref}/{path}"` 时，你的 CDN 服务器需要能提供：
  - 清单：`GET {base}/main/meta.json`
  - 正文：`GET {base}/main/posts/<slug>/index.md`
  - 图片附件：`GET {base}/main/posts/<slug>/<图片相对路径>`（浏览器里的图片地址会自动重写到当前选中的 CDN 上！）
- **CORS 要求**：自建 CDN 响应头必须包含 `Access-Control-Allow-Origin: *`（或你的站点域名），前端跨域 fetch 才能读到内容。
- **多节点**：可在 `[[cdn.nodes]]` 下配置多个 CDN 节点，开屏并发测速，优先使用延迟最低的自建节点；全部自建节点挂掉时**自动回退** jsDelivr 多节点（主站 / Fastly / Gcore / Cloudflare）。
- **临时灰度测试（无需改代码）**：在浏览器地址栏加 `?cdn=https://你的CDN域名` 即可临时强制走该 CDN（`?cdn=off` 恢复），或用 `?cdn=...&cdn_tpl=...` 指定模板。
- **部署到 CDN 同步内容**：内容仓库（`K-Blaaaack/articles`）结构为 `meta.json` + `posts/<slug>/index.md` + 同目录图片。只需在文章仓库 push 后，用 CI 把 `posts/`、`meta.json` 同步（rsync / ossutil / rclone / wrangler r2 object put）到你的 CDN 源站即可。

## 命令

需要 **Node ≥ 22.22**（推荐 24，见 `.nvmrc`）。

```bash
npm ci
npm run build           # 自动准备内容仓库（git clone 失败自动走 zip 包）→ css → js → site
npm run build:clean     # 清空 dist/ 后全量构建
npm run serve           # 本地预览 http://127.0.0.1:4173（模拟 _headers 缓存与安全头）
npm run check           # 全部门禁：tokens / links / budget / url parity / architecture / 单元测试 / html-validate
npm run test:e2e        # 无头 Chrome 全流程测试（壳内路由、哈希缓存 0 请求、搜索、标签页、主题）
npm run test:cdn        # 验证选线、故障回退、开屏进度与黄幕退场及移动端布局
```

## 部署（Cloudflare Pages）

`npm run build` 产出的 `dist/` 可直接部署到 Cloudflare Pages：
- **构建命令**：`npm run build`
- **输出目录**：`dist`
- **环境变量**：`NODE_VERSION=24`
- 仓库根目录 `functions/posts/[[slug]].js` 会在新文章已 push 但未重建时验证仓库确实存在该文后返回 `200` 阅读壳；**不存在的地址返回真正的 HTTP 404**（不会把乱输地址当 200 被搜索引擎收录）。
- `static/_headers` 为指纹 CSS/JS 配置 `max-age=31536000, immutable`；`meta.json` 配置 `must-revalidate`。
- `.github/workflows/ci.yml` 每次 push 自动跑全门禁 + 浏览器 E2E；`deploy.yml` 配置了 Cloudflare 凭据后可自动发布。

## 目录

```
build/        构建内核（content / markdown / media / routes / render / feeds / manifest / search）
templates/    页面与组件模板
src/core/     运行时纯逻辑层：data / sources / router / content / rank / emitter
src/shell/    视图层：app / search / loader
src/styles/   样式：tokens（唯一色值源头）/ base / components / pages / motion / platform-* / shell
data/         站点配置（site.toml 含 [cdn] 数据源配置）与文案
static/       直通资源（_headers / 字体 / 图纸 SVG / 开屏背景）
functions/    Cloudflare Pages Functions（/posts/* 兜底）
scripts/      构建与生产门禁、E2E 测试
```
