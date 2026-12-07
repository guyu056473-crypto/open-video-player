# OpenVideo · 全平台网页视频播放器

一个**零构建**的开源网页播放器：打开 `index.html` 就能用，也可以直接托管到 GitHub Pages / 任意静态服务器。没有框架、没有打包步骤，代码全部可读可改。

- 在线预览：https://guyu056473-crypto.github.io/open-video-player/
- 许可：MIT

## 特性

| 能力 | 说明 |
| --- | --- |
| 格式 | MP4 / WebM / Ogg（原生），HLS `.m3u8`（Safari 原生，其它浏览器走 hls.js） |
| 公开视频源 | **NASA**（公共领域，免 Key）与 **Pexels**（免费素材，需免费 API Key），关键词搜索、点击即播 |
| 播放列表 | 多个来源排队、上一个 / 下一个、自动连播、可删除 |
| 本地文件 | 选择文件或**直接拖进页面**，不走上传、不联网 |
| 字幕 | 外挂 WebVTT：本地 `.vtt` 或同源 / CORS 允许的 URL，可切换、可关闭 |
| 画质 | HLS 多码率切换（自动 / 具体分辨率） |
| 控制 | 播放暂停、进度拖拽、音量、静音、0.5–2× 倍速、画中画、全屏 |
| 记忆 | 音量、静音、倍速、主题、上次播放位置、播放列表（localStorage） |
| 主题 | 跟随系统深浅色，也可手动切换 |
| 快捷键 | 空格 / K / ←→ / J L / ↑↓ / M / F / C / P / 0–9 |
| 响应式 | 桌面双栏、平板单栏、手机紧凑控制条；支持 iOS 内联播放 |
| 无障碍 | 按钮都有 `aria-label`，键盘焦点可见，进度条是原生 `range` |

## 公开视频源

右侧「公开视频源」有两个来源，按钮切换：

**NASA（默认，免 Key）**

- 搜索：`https://images-api.nasa.gov/search?media_type=video&q=<关键词>`（响应头带 `Access-Control-Allow-Origin: *`）
- 播放：`★~preview.mp4`，失败自动回退到 `★~orig.mp4`
- 许可：NASA 影像多为公共领域，少数含第三方素材的以官网为准；条目都保留了 `nasa_id`，可在 [images.nasa.gov](https://images.nasa.gov/) 查原条目

**Pexels（需免费 API Key）**

- 到 [pexels.com/api](https://www.pexels.com/api/) 免费申请，把 Key 填进页面的输入框，**只保存在本机 localStorage**，不会上传到任何服务器
- 搜索：`https://api.pexels.com/videos/search?query=…`（响应头带 `Access-Control-Allow-Origin: *`）
- 播放：自动挑选一条宽度 ≥1280 的 MP4
- 许可：[Pexels License](https://www.pexels.com/license/) —— 免费使用、可商用、无需署名（不建议原样转售素材本身）

**关于其它片库**：`archive.org`、Wikimedia Commons、美国国会图书馆（Cloudflare 拦截）在部分网络下访问不到，所以没有作为默认来源；如果你的网络能访问，可以按同样的方式自己接。

## 示例内容与许可

「开源示例」列出的视频**全部是可自由使用的授权素材**：

| 示例 | 作品 | 许可证 | 来源 |
| --- | --- | --- | --- |
| Big Buck Bunny · HLS 多码率 | Big Buck Bunny (2008) | CC BY 3.0 | [Blender 基金会](https://www.bigbuckbunny.org/) 开放电影，Mux 公开测试流 |
| Big Buck Bunny · 预告片 | 同上 | CC BY 3.0 | media.w3.org（W3C 公开测试素材） |
| Sintel · 预告片 | Sintel (2010) | CC BY 3.0 | [Blender 基金会](https://durian.blender.org/) 开放电影，media.w3.org |
| 花朵 | MDN 示例素材 | CC0（公共领域） | MDN Web Docs |

播放器本身只提供播放能力：你可以放任何自己有权观看的内容，但请遵守素材各自的许可与所在地法律。本仓库不提供、也不聚合任何盗版影视源。

## 快速开始

**方式一：直接打开**

下载仓库，双击 `index.html`。本地文件、同目录视频都能播；远程地址受浏览器 CORS 限制（见下文）。

**方式二：起一个静态服务器**（推荐，远程 HLS 更稳）

```bash
python -m http.server 8080
# 然后打开 http://localhost:8080
```

**方式三：GitHub Pages**

仓库 Settings → Pages → Source 选 `GitHub Actions`，推送到 `main` 会自动部署（`.github/workflows/pages.yml` 已准备好）。也可以选 `Deploy from a branch` → `main` / `/ (root)`。

## 用法

- **找公开视频**：在「公开视频源」里选 NASA 或 Pexels，输入关键词（`apollo`、`mars`、`城市`、`海洋`…），点结果即播。
- **看示例**：点「开源示例」里的任意一条，标题栏会显示许可证和署名。
- **播放网络视频**：把 `.mp4` 或 `.m3u8` 地址粘到「载入视频」输入框，回车。
- **播放本地视频**：点「选择本地文件」，或者把文件拖到页面任意位置。
- **加字幕**：先载入视频，再用「字幕」卡片加载 `.vtt`（本地或 URL），控制条右侧的下拉框切换。
- **分享链接**：支持 `?url=` 参数，例如
  `https://example.com/open-video-player/?url=https://example.com/demo.m3u8`

## 支持的格式与浏览器

| 浏览器 | MP4 (H.264/AAC) | WebM | HLS |
| --- | --- | --- | --- |
| Chrome / Edge | ✅ | ✅ | ✅（hls.js） |
| Firefox | ✅ | ✅ | ✅（hls.js） |
| Safari (macOS) | ✅ | ✅ | ✅（原生） |
| iOS Safari | ✅ | ⚠️ 视版本 | ✅（原生，内联播放） |
| Android Chrome | ✅ | ✅ | ✅（hls.js） |
| 旧版浏览器 | 取决于编解码器 | — | 需要 MSE 支持 |

HEVC / AV1 / MKV 等编码能否播放，取决于浏览器内置的解码器，网页这一层不做转码。

## 已知限制

- **CORS**：远程 `.m3u8` 和跨域字幕要求对方返回 `Access-Control-Allow-Origin`，否则 hls.js 拿不到清单，会提示「HLS 加载失败」。自己在同源服务器上放文件没有这个问题。
- **DASH（.mpd）** 暂不支持，需要另外引入 dash.js。
- **iOS 全屏**走 `webkitEnterFullscreen`，是全屏播放器而不是页面全屏；画中画在 iOS 上支持有限。
- **大文件**：本地文件通过 `URL.createObjectURL` 播放，不占内存拷贝，但受浏览器单文件解码能力限制。
- 播放位置按 URL 记录在 `localStorage`，同一浏览器同一设备有效，换设备不同步。
- 公开视频源依赖外部服务（NASA、Pexels），断网、限流或对方调整接口时会失败，这时用自己的视频即可。

## 目录结构

```
index.html   页面结构、SVG 图标、控件
styles.css   主题变量、布局、控件样式（深浅色）
app.js       播放逻辑：源加载、HLS、字幕、公开视频源、快捷键、状态持久化
.github/workflows/pages.yml   GitHub Pages 自动部署
```

## 依赖

- [hls.js](https://github.com/video-dev/hls.js) — Apache-2.0，通过 jsDelivr CDN 引入（`hls.js@1`）。离线使用可以把 `hls.min.js` 下载到本地并改 `index.html` 里的 `<script src>`。

## 许可

MIT，见 [LICENSE](./LICENSE)。欢迎 fork、提 Issue、提 PR。
