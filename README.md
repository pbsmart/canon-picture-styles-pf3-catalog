# 佳能照片风格与 3D LUT 目录

[打开简体中文版](https://pbsmart.github.io/canon-picture-styles-pf3-catalog/) · [英文原项目](https://github.com/MercuryDCD/canon-picture-styles-pf3-catalog) · [风格来源与技术资料](CATALOG_SOURCES_AND_HISTORY.md)

本项目收录 **550 款照片风格与 3D LUT**，按拍摄题材和色彩风格分为七类。在浏览器中就能用同一张照片比较富士、柯达、伊尔福、宝丽来等胶片风格，也能筛选电影色调、经典数码相机色彩和创意预设。

## 浏览、对比和收藏

- **网格浏览**：按类别筛选或搜索原始风格名。点击卡片可进入原图／调色对比，拖动分割线，或调整效果强度。风格页标注色调特点、适用场景和来源。
- **逐张筛选**：依次查看预设，决定保留、丢弃或稍后再看；可以切换 11 张测试场景的对照视图。收藏可在面板回顾、导出 JSON，或整理相机的三个用户定义槽位。
- **用自己的照片**：拖入 JPG、PNG、WebP 或支持的佳能 RAW 文件。网页使用 WebGL 2.0 在本机预览，不上传你选的照片；RAW 使用文件内嵌的 JPEG 预览，不是对 RAW 原始数据重新显影。预览效果不等同于佳能机内直出。
- **下载**：根据卡片标注下载原格式。照片风格、调色 LUT 和预览图不是同一种文件，不要只看扩展名以外的外观来判断是否可导入相机。
- **导出调色照片**：在风格预览里点「导出调色照片（PNG）」，按当前强度导出整张照片，不含分割线、界面或预览裁切。RAW 导出的是调色后的内嵌预览。

## 快捷键

| 按键 | 适用界面 | 操作 |
| --- | --- | --- |
| `V` | 全局 | 切换网格浏览和逐张筛选 |
| `H` | 全局 | 显示或隐藏顶部栏 |
| 方向键 | 网格 | 移动预设卡片焦点 |
| `Enter` | 网格 | 打开当前卡片的原图／调色对比 |
| 空格 | 网格／逐张筛选／对比 | 网格中按住看原图；其他两处切换原图和调色 |
| `K` / `Enter` | 逐张筛选 | 保留当前风格并继续 |
| `D` | 逐张筛选 | 丢弃当前风格并继续 |
| `S` | 逐张筛选 | 跳过，稍后再看 |
| 左方向键 | 逐张筛选 | 返回上一项 |
| `M` | 全局 | 切换星标收藏 |
| `G` | 逐张筛选 | 切换单图和多场景对照 |
| `F` | 逐张筛选／对比 | 切换完整显示和铺满画面 |
| `R` | 逐张筛选 | 重新开始筛选，保留收藏 |
| `Esc` | 对比／弹出面板 | 关闭当前面板 |

## 如何把照片风格注册到佳能 EOS R7

1. 从目录下载原生 `.pf3` 或 `.pf2` 风格文件，确认它适用于相机。
2. 用 USB 数据线连接相机与电脑，打开 **EOS Utility**。
3. 进入 **相机设定 → 注册照片风格文件**。
4. 选 **用户定义 1、2 或 3**，打开下载的文件，再点 **确定**。
5. 回到相机的 **照片风格** 菜单，选对应的用户定义槽位，并拍一张测试照片对照。

具体机型限制以[佳能 EOS Utility 中文手册](https://cam.start.canon/zh/S003/manual/html/UG-02_CameraSetting_0020.html)为准。Hald PNG 或 `.cube` 是调色查找表，不是可以在 EOS Utility 里直接注册的照片风格。建议先在浏览器预览，看中效果后选择与相机兼容的原生风格；LUT 则留给支持对应格式的后期工具。网页不会连接相机，也不会写入固件。

## 本地运行

下载或克隆完整仓库后，Windows 可以双击 `START_CATALOG.bat`。也可以在仓库目录运行：

```sh
python -m http.server 8080
```

打开 <http://localhost:8080/>。不要直接双击 `index.html`，浏览器可能拦截页面读取本地 LUT。在线版用的是同一套静态文件，无需本地安装。

## 目录结构

| 目录 | 条目数 | 内容 |
| --- | ---: | --- |
| [`01_Fujifilm`](01_Fujifilm/) | 103 | 富士胶片及数码色彩，如 Provia、Velvia、Astia、Classic Chrome、Pro Neg |
| [`02_Kodak`](02_Kodak/) | 58 | 柯达彩色胶片，如 Portra、Kodachrome、Ektachrome、Ektar |
| [`03_Black_and_White`](03_Black_and_White/) | 95 | 伊尔福、富士 Acros、柯达 Tri-X／T-Max 等黑白风格 |
| [`04_Cinema_and_Log`](04_Cinema_and_Log/) | 40 | CineStyle、Marvels Cine、Flaat、Panalog 等电影与 Log 风格 |
| [`05_Vintage_and_Instant`](05_Vintage_and_Instant/) | 94 | 宝丽来、爱克发、Lomography 等即时成像与复古风格 |
| [`06_Portraits_and_Brands`](06_Portraits_and_Brands/) | 26 | 人像肤色与经典数码相机色彩，如佳能 5D、尼康 D2X、徕卡 |
| [`07_Creative_and_Artistic`](07_Creative_and_Artistic/) | 134 | Pixelmator Pro、PictureFX、日系淡彩、红外等创意调色 |

`samples/` 提供 11 张场景样图；`Favorites/` 是上游的精选合集，不计入上表 550 条。网页入口为 `index.html`，由 `i18n.js` 提供界面文案，`presets_data.js` 提供目录，`lut_engine.js` 负责浏览器预览。网站在 GPU 上对三维 LUT 插值；运行速度取决于浏览器、显卡和图片大小。

## 来源、授权与致谢

简体中文版基于 [MercuryDCD 原项目](https://github.com/MercuryDCD/canon-picture-styles-pf3-catalog)。保留原作者署名、预设原始文件名、原始文件及 [MIT 许可证文本](LICENSE)。目录中涉及第三方作品时，其来源、使用和再分发条件以各原作者或发行方的条款为准；本项目不代表佳能或胶片品牌。

感谢 MercuryDCD、Thomas Fransson、Vision Wrangler、Kevin Wang、Martin Beek、Similaar、LvClFER 和参与整理的摄影社区。若要支持原项目，可访问 [Ko-fi](https://ko-fi.com/dcorral) 或 [GitHub Sponsors](https://github.com/sponsors/MercuryDCD)。
