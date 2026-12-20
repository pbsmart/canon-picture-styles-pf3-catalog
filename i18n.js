/**
 * Canon Picture Styles Suite - Modern Internationalization (i18n) Engine
 * 
 * Client-side locale detection based on browser preferences (navigator.languages),
 * regional IANA timezones (Intl API), and explicit persistent preference (localStorage).
 * Provides seamless parallel bilingual support (Spanish / English) without reload.
 */

(function(window) {
    'use strict';

    const STORAGE_KEY = 'canon_locale';

    const TRANSLATIONS = {
        'zh-CN': {
            "meta": {
                "page_title": "佳能照片风格：互动目录与快速筛选",
                "lang_code": "简中",
                "lang_switch_title": "当前语言：简体中文"
            },
            "brand": {
                "badge": "EOS",
                "title": "照片风格"
            },
            "drag": {
                "title": "将照片拖放到这里，预览不同风格",
                "sub": "支持佳能 RAW（.CR3 / .CR2 / .CRW）和 JPG / PNG / WebP"
            },
            "header": {
                "view_grid": "网格",
                "view_grid_title": "网格视图（快捷键 V）",
                "view_carousel": "逐张",
                "view_carousel_title": "逐张筛选（快捷键 V）",
                "sample_photo_title": "选择示例照片",
                "sample_photo_header": "示例照片",
                "upload_btn": "上传",
                "upload_btn_title": "上传自己的照片（.CR3 / .CR2 / JPG / PNG）",
                "category_filter_title": "按大类筛选",
                "all_categories": "全部分类",
                "search_placeholder": "搜索风格、胶片或作者…",
                "search_aria": "按名称、胶片或作者搜索照片风格",
                "clear_search_aria": "清除搜索",
                "fav_filter_title": "仅显示收藏",
                "density_group_title": "缩略图尺寸",
                "density_compact": "紧凑视图（更多缩略图）",
                "density_normal": "标准视图",
                "density_large": "大图视图",
                "original_btn": "原图",
                "original_btn_title": "按住按钮或空格键查看原图",
                "status_pill_title": "当前显示数量 / 总数量",
                "intensity_label": "LUT",
                "intensity_title": "全局调色强度（0–100%）",
                "support_btn": "支持作者",
                "support_btn_title": "支持目录维护或捐助",
                "collapse_header_title": "隐藏顶栏（快捷键 H）",
                "restore_header_title": "显示顶栏（快捷键 H）",
                "restore_header_label": "顶栏"
            },
            "carousel": {
                "after_mode": "调色后",
                "before_mode": "原图",
                "mode_toggle_title": "切换原图与调色图（空格或 B）",
                "mode_11_title": "同时查看 11 张示例（快捷键 G）",
                "mode_1_title": "查看单张大图（快捷键 G）",
                "display_mode_title": "逐张视图显示模式（快捷键 G）",
                "queue_mode_title": "筛选队列模式",
                "queue_pending": "待筛选",
                "queue_pending_title": "连续筛选，不含已排除的风格",
                "queue_all": "全部",
                "queue_all_title": "浏览完整目录",
                "folder_filter_title": "按文件夹筛选",
                "all_folders": "全部文件夹",
                "discard_btn": "排除",
                "discard_title": "从队列排除并进入下一项（D 或左方向键）",
                "skip_btn": "跳过",
                "skip_title": "暂时跳过，不从队列排除（S 或下方向键）",
                "keep_btn": "保留",
                "keep_title": "加入收藏并进入下一项（K、回车或右方向键）",
                "star_title": "切换收藏（快捷键 M）",
                "restart_title": "重置队列并恢复已排除项（快捷键 R）",
                "drawer_title": "打开收藏与已排除列表",
                "fit_full": "完整照片",
                "fit_fill": "填满画面",
                "fit_title": "在完整照片与填满画面之间切换（快捷键 F）",
                "skipped_badge": "已跳过",
                "badge_original": "原图",
                "badge_applied": "已应用风格",
                "badge_active": "启用中",
                "end_of_triage": "筛选结束",
                "entire_catalog": "整个目录"
            },
            "hud": {
                "look_label": "色调特征",
                "best_for_label": "适用场景",
                "heritage_label": "胶片原型与沿革",
                "author_label": "来源与作者",
                "hide_info": "隐藏信息（?）",
                "show_info": "显示信息（?）"
            },
            "shortcuts": {
                "space": "原图 / 调色",
                "keep": "保留",
                "discard": "排除",
                "skip": "跳过",
                "prev": "上一项",
                "star": "收藏",
                "scenes": "11 张 / 1 张",
                "fit": "完整 / 填满",
                "uibar": "顶栏",
                "reset": "重置"
            },
            "empty": {
                "title_all": "筛选完成！",
                "title_folder": "文件夹「{folder}」筛选完成！",
                "desc": "已浏览当前范围内的全部风格。<br>收藏已保存。",
                "desc_no_favs": "此列表还没有收藏。<br>按 K 或点击「保留」即可收藏风格。",
                "btn_reset": "重置队列",
                "btn_grid": "查看网格"
            },
            "drawer": {
                "tab_favorites": "收藏（{count}）",
                "tab_discarded": "已排除（{count}）",
                "close_title": "关闭列表（Esc）",
                "copy_eos": "复制前三项供 EOS Utility 使用",
                "export_json": "导出 JSON",
                "import_json": "导入 JSON",
                "restore_all": "恢复全部已排除项",
                "support_title": "支持此目录",
                "support_desc": "项目免费开放，由社区捐助维持",
                "support_btn": "支持作者",
                "no_favorites": "暂无收藏。筛选时按 K 或点击「保留」即可收藏。",
                "no_discarded": "暂无已排除的风格。",
                "camera_slot": "槽位 {slot}：",
                "unassigned": "未分配",
                "notes_placeholder": "自定义备注…",
                "download_btn_title": "下载相机用的 .pf2/.pf3 文件",
                "remove_title": "取消收藏",
                "restore_btn": "恢复"
            },
            "keep_modal": {
                "title": "加入收藏",
                "desc": "为这条收藏添加自定义名称或备注：",
                "name_label": "自定义名称",
                "notes_label": "备注 / 色调感受",
                "notes_placeholder": "例如：适合黄金时刻人像的暖色调…",
                "cancel_btn": "取消",
                "save_btn": "保存（回车）"
            },
            "modal": {
                "category_badge": "分类",
                "close_title": "关闭（Esc）",
                "star_title": "切换收藏",
                "look_label": "色调特征",
                "best_for_label": "适用场景",
                "heritage_label": "胶片原型与沿革",
                "author_label": "来源与作者",
                "intensity_label": "此窗口的调色强度",
                "download_btn": "下载相机文件",
                "export_png": "导出调色照片（PNG）",
                "export_loading": "正在加载此风格…",
                "export_unavailable": "此预览暂不能导出。请使用支持 WebGL 2 的浏览器，或试用较小的照片。",
                "export_lut_error": "无法加载此风格，关闭预览后重试。",
                "export_encoding": "正在生成 PNG…",
                "export_started": "已发起下载，可在浏览器的下载列表查看。",
                "export_error": "无法生成 PNG，请试用较小的照片。",
                "prev_btn": "上一项",
                "next_btn": "下一项",
                "donate_btn": "支持目录维护"
            },
            "guide": {
                "btn_label": "使用指南",
                "btn_title": "相机安装指南与兼容性",
                "dialog_title": "佳能 EOS 相机安装指南",
                "subtitle": "在受支持的相机上注册原生照片风格或安装 3D LUT",
                "format_native_title": "🟣 佳能原生照片风格（.pf3 / .pf2）",
                "format_native_desc": "使用佳能 Picture Style Editor 创建的相机风格（1D 曲线、色彩矩阵与选择性色彩）。",
                "format_native_tool": "用 Canon EOS Utility 3 安装",
                "format_native_steps_html": "1. 通过 USB 连接相机，模式设为 P、Tv、Av 或 M，并关闭相机 Wi-Fi。<br>2. 打开 EOS Utility 3，依次进入<em>相机设置</em>和<em>注册照片风格文件</em>。<br>3. 选择用户定义 1、2 或 3，载入 .pf3/.pf2 文件后确认。",
                "format_lut_title": "🟢 胶片模拟 LUT（12 级 Hald PNG）",
                "format_lut_desc": "完整 3D 色彩映射（33³ / 35,937 色），用于模拟胶片色彩。",
                "format_lut_tool": "使用 Canon Style Studio（第三方工具）",
                "format_lut_steps_html": "1. 完全退出 EOS Utility。<br>2. 打开 Canon Style Studio，将<em>基础照片风格</em>保持为<strong>中性（Neutral）</strong>。<br>3. 点击<strong>添加 LUT（Add LUT）</strong>并选中下载的 PNG。<br>4. 点击<strong>发送至相机（Send to Camera）</strong>，选择用户定义槽位 1–3，再选<em>独立安装（Install independently…）</em>。请先确认机型适用，不要把 LUT 当成原生 PF3。",
                "golden_tips_title": "⚡ 常见安装问题（原项目提供）",
                "tip_disabled_slot_html": "<strong>槽位未启用或结构不一致（Slot style envelope is disabled or inconsistent）：</strong>可能是对应槽位未初始化。原作者建议先在 EOS Utility 中为该槽位注册一个 .pf3，关闭 EOS Utility 后再尝试安装 LUT。",
                "tip_controls_mismatch_html": "<strong>槽位基础控件不匹配（Slot Basic controls differ）：</strong>对比度、饱和度、色调或阈值不一致。将 Canon Style Studio 侧栏四项调节与相机报告对照。",
                "tip_camera_settings_html": "<strong>相机设置：</strong>在相机设置菜单关闭 Wi-Fi 和蓝牙，并将模式设为 <strong>P、Tv、Av 或 M</strong>。自动或短片模式可能不支持注册照片风格。"
            },
            "donation": {
                "badge": "支持",
                "title": "支持此目录",
                "close_title": "关闭（Esc）",
                "desc": "目录免费、开源且无广告。如果这些照片风格对你有帮助，可以通过以下渠道支持原作者继续维护。",
                "kofi_pill": "快速捐助",
                "kofi_meta": "支持银行卡、Apple Pay、Google Pay 或 PayPal，无需注册",
                "github_pill": "GitHub 账户",
                "github_meta": "通过 GitHub 账户选择单次或每月捐助"
            },
            "categories": {
                "01_Fujifilm": "富士",
                "02_Kodak": "柯达",
                "03_Black_and_White": "黑白",
                "04_Cinema_and_Log": "电影与 Log",
                "05_Vintage_and_Instant": "复古与即时成像",
                "06_Portraits_and_Brands": "人像与品牌",
                "07_Creative_and_Artistic": "创意与艺术",
                "favorites": "收藏"
            },
            "toasts": {
                "fav_added": "已收藏：{name}",
                "fav_removed": "已取消收藏：{name}",
                "preset_kept": "已保存到收藏：{name}",
                "preset_discarded": "已排除：{name}",
                "preset_skipped": "已跳过：{name}",
                "queue_reset": "筛选队列已重置",
                "sample_changed": "已切换示例：{name}",
                "copied_eos": "已复制前三项供 EOS Utility 使用！",
                "copied_name": "已复制风格名称",
                "exported_json": "已导出 {count} 条收藏到 JSON",
                "imported_json": "已导入 {count} 条收藏（其中 {existing} 条已存在）",
                "import_invalid_json": "JSON 文件无效或无法识别其结构",
                "import_no_presets": "未在 JSON 中找到匹配的照片风格",
                "restored_all": "已恢复所有排除项",
                "raw_extracted": "已从 RAW 提取 JPEG 预览（{time} 毫秒）",
                "raw_error": "处理 RAW 文件时出错：{msg}",
                "lang_switched": "已切换至简体中文",
                "fit_contain": "⛶ 完整照片（不裁切）",
                "fit_cover": "🔲 填满画面（裁切）"
            },
            "samples": {
                "scene_1": {
                    "name": "1. 人像与肤色",
                    "desc": "肤色与柔和阴影"
                },
                "scene_2": {
                    "name": "2. 高反差人像",
                    "desc": "面部反差与中间调"
                },
                "scene_3": {
                    "name": "3. 户外人像",
                    "desc": "直射阳光与自然色调"
                },
                "scene_4": {
                    "name": "4. 风景与天空",
                    "desc": "蓝天、水面与远景植被"
                },
                "scene_5": {
                    "name": "5. 植物与自然",
                    "desc": "叶片绿色与植被饱和度"
                },
                "scene_6": {
                    "name": "6. 城市建筑",
                    "desc": "线条、纹理与中等反差"
                },
                "scene_7": {
                    "name": "7. 街头场景",
                    "desc": "城市反差与浓重阴影"
                },
                "scene_8": {
                    "name": "8. 高动态范围",
                    "desc": "高光过渡与深阴影"
                },
                "scene_9": {
                    "name": "9. 黄金时刻日落",
                    "desc": "金黄色彩与暖调渐变"
                },
                "scene_10": {
                    "name": "10. 室内环境光",
                    "desc": "钨丝灯、混合光与暖色"
                },
                "scene_11": {
                    "name": "11. 纹理与细节",
                    "desc": "微反差、颗粒与细节锐度"
                }
            }
        },
        en: {
            meta: {
                page_title: "Canon Picture Styles — Interactive Catalog & Fast Triage",
                lang_code: "EN",
                lang_switch_title: "Switch language to Spanish (ES) / Cambiar a Español"
            },
            brand: {
                badge: "EOS",
                title: "Picture Styles"
            },
            drag: {
                title: "Drop your photo to preview the catalog",
                sub: "Supported formats: Canon RAW (.CR3 / .CR2 / .CRW) & JPG / PNG / WebP"
            },
            header: {
                view_grid: "Grid",
                view_grid_title: "Grid View (550 presets) - Key: V",
                view_carousel: "Carousel",
                view_carousel_title: "1-by-1 Fast Triage (Carousel) - Key: V",
                sample_photo_title: "Select sample photo",
                sample_photo_header: "Sample Photo",
                upload_btn: "Upload",
                upload_btn_title: "Upload your own photo (.CR3 / .CR2 / JPG / PNG)",
                category_filter_title: "Filter by macro-category",
                all_categories: "All categories",
                search_placeholder: "Search preset, film stock, or author...",
                search_aria: "Search presets by name, film stock, or author",
                clear_search_aria: "Clear search input",
                fav_filter_title: "Show favorites only",
                density_group_title: "Thumbnail size",
                density_compact: "Compact view (more thumbnails)",
                density_normal: "Standard view",
                density_large: "Large view",
                original_btn: "Original",
                original_btn_title: "Hold click or press SPACEBAR to view original",
                status_pill_title: "Visible presets / Total",
                intensity_label: "LUT",
                intensity_title: "Global grading intensity (0-100%)",
                support_btn: "Support",
                support_btn_title: "Support this catalog / Donate",
                collapse_header_title: "Hide top bar (Shortcut: H)",
                restore_header_title: "Show top bar (Shortcut: H)",
                restore_header_label: "Top Bar"
            },
            carousel: {
                after_mode: "AFTER",
                before_mode: "BEFORE",
                mode_toggle_title: "Toggle Before/After (Shortcut: SPACE or B)",
                mode_11_title: "View all 11 sample scenes at once (Shortcut: G)",
                mode_1_title: "View single large photo (Shortcut: G)",
                display_mode_title: "Carousel display mode (Shortcut: G)",
                queue_mode_title: "Triage queue mode",
                queue_pending: "Pending",
                queue_pending_title: "Continuous queue (excludes discarded presets)",
                queue_all: "All",
                queue_all_title: "Browse full catalog",
                folder_filter_title: "Filter carousel by folder",
                all_folders: "All folders",
                discard_btn: "Discard",
                discard_title: "Discard style from loop and move to next (Shortcut: D or Left Arrow)",
                skip_btn: "Skip",
                skip_title: "Skip for now without discarding (Shortcut: S or Down Arrow)",
                keep_btn: "Keep",
                keep_title: "Save to favorites and advance (Shortcut: K, ENTER, or Right Arrow)",
                star_title: "Toggle favorite star (Shortcut: M)",
                restart_title: "Reset loop and restore discarded presets (Shortcut: R)",
                drawer_title: "Open favorites & discarded drawer",
                fit_full: "Full Photo",
                fit_fill: "Fill Crop",
                fit_title: "Toggle between Fit (full photo) and Fill (crop) (Shortcut: F)",
                skipped_badge: "Skipped",
                badge_original: "ORIGINAL",
                badge_applied: "PRESET APPLIED",
                badge_active: "active",
                end_of_triage: "End of triage",
                entire_catalog: "the entire catalog"
            },
            hud: {
                look_label: "Tonal Profile (Look)",
                best_for_label: "Best For",
                heritage_label: "Heritage / Emulsion",
                author_label: "Origin / Author",
                hide_info: "Hide info (▾)",
                show_info: "Show info (▴)"
            },
            shortcuts: {
                space: "Before/After",
                keep: "Keep",
                discard: "Discard",
                skip: "Skip",
                prev: "Prev",
                star: "Star",
                scenes: "11/1",
                fit: "Fit/Fill",
                uibar: "Top Bar",
                reset: "Reset"
            },
            empty: {
                title_all: "Triage Completed!",
                title_folder: "Folder Completed: {folder}!",
                desc: "You have reviewed all styles in this selection.<br>Your favorites are saved and ready.",
                desc_no_favs: "You have no saved favorites in this list yet.<br>Press K or click Keep to save styles.",
                btn_reset: "Reset Loop",
                btn_grid: "View in Grid"
            },
            drawer: {
                tab_favorites: "Favorites ({count})",
                tab_discarded: "Discarded ({count})",
                close_title: "Close drawer (Esc)",
                copy_eos: "Copy for EOS Utility (Top 3)",
                export_json: "Export JSON",
                import_json: "Import JSON",
                restore_all: "Restore all discarded",
                support_title: "Support this Catalog",
                support_desc: "Kept free & maintained by community donations",
                support_btn: "Support",
                no_favorites: "No saved presets yet. Press K or click Keep during triage.",
                no_discarded: "No discarded presets.",
                camera_slot: "Slot {slot}:",
                unassigned: "Unassigned",
                notes_placeholder: "Custom notes...",
                download_btn_title: "Download .pf2/.pf3 file for camera",
                remove_title: "Remove from favorites",
                restore_btn: "Restore"
            },
            keep_modal: {
                title: "Save to Favorites",
                desc: "Assign a custom name or notes for your session:",
                name_label: "Custom Name",
                notes_label: "Notes / Tonal Feel",
                notes_placeholder: "e.g., Warm tones for golden hour portraits...",
                cancel_btn: "Cancel",
                save_btn: "Save (Enter)"
            },
            modal: {
                category_badge: "Category",
                close_title: "Close (Esc)",
                star_title: "Toggle favorite",
                look_label: "Tonal Profile (Look)",
                best_for_label: "Best For",
                heritage_label: "Emulsion / Historical Heritage",
                author_label: "Origin / Author",
                intensity_label: "Modal Intensity",
                download_btn: "Download Camera File",
                export_png: "Export graded photo (PNG)",
                export_loading: "Loading this style…",
                export_unavailable: "Export unavailable. Try a browser with WebGL 2 or a smaller photo.",
                export_lut_error: "Could not load this style. Reopen the preview to retry.",
                export_encoding: "Generating PNG…",
                export_started: "Download started. Check your browser downloads.",
                export_error: "Could not create PNG. Try a smaller photo.",
                prev_btn: "Prev",
                next_btn: "Next",
                donate_btn: "Support catalog maintenance"
            },
            guide: {
                btn_label: "Guide",
                btn_title: "Camera Installation Guide & Compatibility",
                dialog_title: "Canon EOS Camera Installation Guide",
                subtitle: "How to register 3D LUTs and Native Picture Styles to your camera hardware",
                format_native_title: "🟣 Native Canon Styles (.pf3 / .pf2)",
                format_native_desc: "Authentic styles created with Canon Picture Style Editor (1D curves, color matrix & selective color).",
                format_native_tool: "Install via: Canon EOS Utility 3",
                format_native_steps_html: "1. Connect camera via USB (Dial in P/Tv/Av/M, Wi-Fi off).<br>2. Open EOS Utility 3 → <em>Camera settings</em> → <em>Register Picture Style File</em>.<br>3. Select User Def. 1, 2, or 3, load the .pf3/.pf2 file and confirm.",
                format_lut_title: "🟢 Film Simulation LUTs (Hald PNG Level 12)",
                format_lut_desc: "Full 3D volumetric color transformations (33³ / 35,937 colors) emulating analog film stocks.",
                format_lut_tool: "Inject via: Canon Style Studio",
                format_lut_steps_html: "1. Close EOS Utility completely.<br>2. Open Canon Style Studio → Keep <em>Base Picture Style</em> on <strong>Neutral</strong>.<br>3. Click <strong>Add LUT</strong> → choose the downloaded .png file.<br>4. Click <strong>Send to Camera</strong> → choose slot (User Def 1-3) → <em>Install independently...</em>",
                golden_tips_title: "⚡ Golden Troubleshooting Tips (Hardware Validated)",
                tip_disabled_slot_html: "<strong>Error 'Slot style envelope is disabled or inconsistent':</strong> The slot is uninitialized in the camera. <em>Foolproof fix:</em> Open EOS Utility, register any .pf3 into that slot to format the memory structure, close EOS Utility, and then inject your LUT in Canon Style Studio.",
                tip_controls_mismatch_html: "<strong>Error 'Slot Basic controls differ':</strong> Contrast, Saturation, Tone, or Threshold don't match. <em>Fix:</em> Match the 4 sliders in Canon Style Studio's sidebar with the values shown in the camera report.",
                tip_camera_settings_html: "<strong>Camera Settings:</strong> Turn off Wi-Fi/Bluetooth in camera menu (yellow wrench) and set mode dial to <strong>P, Tv, Av, or M</strong>. Auto/Movie mode disables Picture Style transfer."
            },
            donation: {
                badge: "Support",
                title: "Support this Catalog",
                close_title: "Close (Esc)",
                desc: "This catalog is 100% free, open-source, and ad-free. If these styles save you time or help your photography, you can support ongoing maintenance through either platform:",
                kofi_pill: "Quick Tip",
                kofi_meta: "Card, Apple Pay, Google Pay or PayPal • No account required",
                github_pill: "GitHub Account",
                github_meta: "One-time or monthly contribution via your GitHub profile"
            },
            categories: {
                "01_Fujifilm": "Fujifilm",
                "02_Kodak": "Kodak",
                "03_Black_and_White": "Black and White",
                "04_Cinema_and_Log": "Cinema and Log",
                "05_Vintage_and_Instant": "Vintage and Instant",
                "06_Portraits_and_Brands": "Portraits and Brands",
                "07_Creative_and_Artistic": "Creative and Artistic",
                "favorites": "Favorites"
            },
            samples: {
                scene_1: { name: "1. Portrait & Skin", desc: "Skin tones and soft shadows" },
                scene_2: { name: "2. High-Contrast Portrait", desc: "Facial contrast and midtones" },
                scene_3: { name: "3. Outdoor Portrait", desc: "Direct sunlight and natural tones" },
                scene_4: { name: "4. Landscape & Sky", desc: "Blue skies, water, and distant foliage" },
                scene_5: { name: "5. Foliage & Nature", desc: "Chlorophyll greens and botanical saturation" },
                scene_6: { name: "6. Urban Architecture", desc: "Straight lines, textures, and medium contrast" },
                scene_7: { name: "7. Street Scene", desc: "Urban contrast and dense shadows" },
                scene_8: { name: "8. High Dynamic Range", desc: "Highlight roll-off and deep shadows" },
                scene_9: { name: "9. Golden Hour Sunset", desc: "Golden tones and warm gradation" },
                scene_10: { name: "10. Indoor Ambient Light", desc: "Tungsten, mixed lighting, and warmth" },
                scene_11: { name: "11. Textures & Detail", desc: "Micro-contrast, grain, and fine sharpness" }
            },
            toasts: {
                fav_added: "Added to favorites: {name}",
                fav_removed: "Removed from favorites: {name}",
                preset_kept: "Saved to favorites: {name}",
                preset_discarded: "Discarded: {name}",
                preset_skipped: "Skipped: {name}",
                queue_reset: "Triage loop reset",
                sample_changed: "Sample changed: {name}",
                copied_eos: "Copied top presets for EOS Utility!",
                copied_name: "Preset name copied to clipboard",
                exported_json: "Exported {count} favorites to JSON",
                imported_json: "Imported {count} favorites ({existing} already saved)",
                import_invalid_json: "Invalid JSON file or unreadable structure",
                import_no_presets: "No matching Picture Styles found in JSON file",
                restored_all: "Restored all discarded presets",
                raw_extracted: "Extracted JPEG preview from RAW ({time} ms)",
                raw_error: "Error processing RAW file: {msg}",
                lang_switched: "Language switched to English",
                fit_contain: "⛶ Full Photo (no crop)",
                fit_cover: "🔲 Fill Crop (full frame)"
            }
        },

        es: {
            meta: {
                page_title: "Canon Picture Styles — Catálogo Interactivo y Triaje Rápido",
                lang_code: "ES",
                lang_switch_title: "Cambiar idioma a Inglés (EN) / Switch to English"
            },
            brand: {
                badge: "EOS",
                title: "Estilos de Imagen"
            },
            drag: {
                title: "Suelta tu foto para previsualizar el catálogo",
                sub: "Formatos compatibles: Canon RAW (.CR3 / .CR2 / .CRW) y JPG / PNG / WebP"
            },
            header: {
                view_grid: "Mosaico",
                view_grid_title: "Vista Mosaico (550 estilos) - Tecla: V",
                view_carousel: "Carrusel",
                view_carousel_title: "Triaje 1 a 1 Rápido (Carrusel) - Tecla: V",
                sample_photo_title: "Seleccionar foto de muestra",
                sample_photo_header: "Foto de Muestra",
                upload_btn: "Subir",
                upload_btn_title: "Sube tu propia foto (.CR3 / .CR2 / JPG / PNG)",
                category_filter_title: "Filtrar por macro-categoría",
                all_categories: "Todas las categorías",
                search_placeholder: "Buscar estilo, película o autor...",
                search_aria: "Buscar estilos por nombre, tipo de película o autor",
                clear_search_aria: "Borrar búsqueda",
                fav_filter_title: "Mostrar solo favoritos",
                density_group_title: "Tamaño de miniaturas",
                density_compact: "Vista compacta (más miniaturas)",
                density_normal: "Vista estándar",
                density_large: "Vista grande",
                original_btn: "Original",
                original_btn_title: "Mantén pulsado o presiona ESPACIO para ver el original",
                status_pill_title: "Estilos visibles / Total",
                intensity_label: "LUT",
                intensity_title: "Intensidad global de gradación (0-100%)",
                support_btn: "Apoyar",
                support_btn_title: "Apoyar este catálogo / Donar",
                collapse_header_title: "Ocultar barra superior (Tecla: H)",
                restore_header_title: "Mostrar barra superior (Tecla: H)",
                restore_header_label: "Barra Superior"
            },
            carousel: {
                after_mode: "DESPUÉS",
                before_mode: "ANTES",
                mode_toggle_title: "Alternar Antes/Después (Atajo: ESPACIO o B)",
                mode_11_title: "Ver las 11 escenas de muestra a la vez (Atajo: G)",
                mode_1_title: "Ver foto individual grande (Atajo: G)",
                display_mode_title: "Modo de visualización de carrusel (Atajo: G)",
                queue_mode_title: "Modo de cola de triaje",
                queue_pending: "Pendientes",
                queue_pending_title: "Cola continua (excluye estilos descartados)",
                queue_all: "Todos",
                queue_all_title: "Explorar el catálogo completo",
                folder_filter_title: "Filtrar carrusel por carpeta",
                all_folders: "Todas las carpetas",
                discard_btn: "Descartar",
                discard_title: "Descartar estilo del bucle y pasar al siguiente (Atajo: D o Flecha Izq)",
                skip_btn: "Saltar",
                skip_title: "Saltar por ahora sin descartar (Atajo: S o Flecha Abajo)",
                keep_btn: "Guardar",
                keep_title: "Guardar en favoritos y avanzar (Atajo: K, ENTER o Flecha Der)",
                star_title: "Alternar estrella de favorito (Atajo: M)",
                restart_title: "Reiniciar bucle y restaurar estilos descartados (Atajo: R)",
                drawer_title: "Abrir panel de favoritos y descartados",
                fit_full: "Foto Completa",
                fit_fill: "Llenar Recorte",
                fit_title: "Alternar entre Ajustar (foto completa) y Llenar (recorte) (Atajo: F)",
                skipped_badge: "Saltado",
                badge_original: "ORIGINAL",
                badge_applied: "ESTILO APLICADO",
                badge_active: "activos",
                end_of_triage: "Fin del triaje",
                entire_catalog: "todo el catálogo"
            },
            hud: {
                look_label: "Perfil Tonal (Look)",
                best_for_label: "Ideal Para",
                heritage_label: "Emulsión / Historia",
                author_label: "Origen / Autor",
                hide_info: "Ocultar info (▾)",
                show_info: "Mostrar info (▴)"
            },
            shortcuts: {
                space: "Antes/Después",
                keep: "Guardar",
                discard: "Descartar",
                skip: "Saltar",
                prev: "Anterior",
                star: "Favorito",
                scenes: "11/1",
                fit: "Ajustar/Llenar",
                uibar: "Barra Superior",
                reset: "Reiniciar"
            },
            empty: {
                title_all: "¡Triaje Completado!",
                title_folder: "Carpeta Completada: {folder}!",
                desc: "Has revisado todos los estilos de esta selección.<br>Tus favoritos están guardados y listos.",
                desc_no_favs: "No tienes favoritos guardados en esta lista todavía.<br>Presiona K o haz clic en Guardar para conservar estilos.",
                btn_reset: "Reiniciar Bucle",
                btn_grid: "Ver en Mosaico"
            },
            drawer: {
                tab_favorites: "Favoritos ({count})",
                tab_discarded: "Descartados ({count})",
                close_title: "Cerrar panel (Esc)",
                copy_eos: "Copiar para EOS Utility (Top 3)",
                export_json: "Exportar JSON",
                import_json: "Importar JSON",
                restore_all: "Restaurar todos los descartados",
                support_title: "Apoya este Catálogo",
                support_desc: "Gratuito y mantenido con donaciones de la comunidad",
                support_btn: "Apoyar",
                no_favorites: "No hay estilos guardados aún. Presiona K o haz clic en Guardar durante el triaje.",
                no_discarded: "No hay estilos descartados.",
                camera_slot: "Ranura {slot}:",
                unassigned: "Sin asignar",
                notes_placeholder: "Notas personalizadas...",
                download_btn_title: "Descargar archivo .pf2/.pf3 para la cámara",
                remove_title: "Quitar de favoritos",
                restore_btn: "Restaurar"
            },
            keep_modal: {
                title: "Guardar en Favoritos",
                desc: "Asigna un nombre personalizado o notas para tu sesión:",
                name_label: "Nombre Personalizado",
                notes_label: "Notas / Sensación Tonal",
                notes_placeholder: "ej. Tonos cálidos para retratos en hora dorada...",
                cancel_btn: "Cancelar",
                save_btn: "Guardar (Enter)"
            },
            modal: {
                category_badge: "Categoría",
                close_title: "Cerrar (Esc)",
                star_title: "Alternar favorito",
                look_label: "Perfil Tonal (Look)",
                best_for_label: "Ideal Para",
                heritage_label: "Emulsión / Legado Histórico",
                author_label: "Origen / Autor",
                intensity_label: "Intensidad Modal",
                download_btn: "Descargar Archivo para Cámara",
                export_png: "Exportar foto editada (PNG)",
                export_loading: "Cargando este estilo…",
                export_unavailable: "No se puede exportar. Prueba un navegador con WebGL 2 o una foto más pequeña.",
                export_lut_error: "No se pudo cargar el estilo. Vuelve a abrir la vista previa.",
                export_encoding: "Generando PNG…",
                export_started: "Descarga iniciada. Revisa las descargas del navegador.",
                export_error: "No se pudo generar el PNG. Prueba una foto más pequeña.",
                prev_btn: "Anterior",
                next_btn: "Siguiente",
                donate_btn: "Apoyar mantenimiento del catálogo"
            },
            guide: {
                btn_label: "Guía",
                btn_title: "Guía de Instalación en Cámara y Compatibilidad",
                dialog_title: "Guía de Instalación en Cámaras Canon EOS",
                subtitle: "Cómo registrar LUTs 3D y Estilos Nativos en los slots de hardware de tu cámara",
                format_native_title: "🟣 Estilos Nativos de Canon (.pf3 / .pf2)",
                format_native_desc: "Perfiles analíticos creados en Picture Style Editor (splines 1D, matrices HSL y color selectivo).",
                format_native_tool: "Instalar con: Canon EOS Utility 3",
                format_native_steps_html: "1. Conecta la cámara por USB (Dial en P/Tv/Av/M, Wi-Fi apagado).<br>2. Abre EOS Utility 3 → <em>Configuración de la cámara</em> → <em>Registrar archivo de estilo de imagen</em>.<br>3. Elige Usuario 1, 2 o 3, carga el archivo .pf3/.pf2 y confirma.",
                format_lut_title: "🟢 Emulaciones de Película en LUT (Hald PNG Level 12)",
                format_lut_desc: "Mallas volumétricas 3D completas (33³ / 35.937 colores) con emulaciones de película analógica.",
                format_lut_tool: "Inyectar con: Canon Style Studio",
                format_lut_steps_html: "1. Cierra EOS Utility por completo.<br>2. Abre Canon Style Studio → Mantén <em>Base Picture Style</em> en <strong>Neutral</strong>.<br>3. Pulsa <strong>Add LUT</strong> → selecciona el archivo .png descargado.<br>4. Pulsa <strong>Send to Camera</strong> → elige ranura (User Def 1-3) → <em>Install independently...</em>",
                golden_tips_title: "⚡ Trucos de Oro de Hardware (Validados en M100 y M6 Mark II)",
                tip_disabled_slot_html: "<strong>Error 'Slot style envelope is disabled or inconsistent':</strong> El slot no está inicializado en la cámara. <em>Solución infalible:</em> Abre EOS Utility, carga cualquier .pf3 en esa ranura para que Canon formatee la estructura de memoria, cierra EOS Utility y luego inyecta tu LUT con Canon Style Studio.",
                tip_controls_mismatch_html: "<strong>Error 'Slot Basic controls differ':</strong> Los ajustes de Contraste, Saturación, Tono o Umbral no coinciden. <em>Solución:</em> Iguala los 4 deslizadores en el panel lateral de Canon Style Studio a los números que indica el reporte de la cámara.",
                tip_camera_settings_html: "<strong>Ajustes de la cámara:</strong> Desactiva Wi-Fi/Bluetooth en el menú de la cámara (llave inglesa) y pon el dial en <strong>P, Tv, Av o M</strong>. En modo Auto o Vídeo el bus de Picture Styles queda bloqueado."
            },
            donation: {
                badge: "Apoyo",
                title: "Apoya este Catálogo",
                close_title: "Cerrar (Esc)",
                desc: "Este catálogo es 100% gratuito, de código abierto y sin publicidad. Si estos estilos te ahorran tiempo o impulsan tu fotografía, puedes apoyar su mantenimiento continuo en cualquiera de estas plataformas:",
                kofi_pill: "Donación Rápida",
                kofi_meta: "Tarjeta, Apple Pay, Google Pay o PayPal • Sin registro obligatorio",
                github_pill: "Cuenta GitHub",
                github_meta: "Contribución única o mensual con tu cuenta de GitHub"
            },
            categories: {
                "01_Fujifilm": "Fujifilm",
                "02_Kodak": "Kodak",
                "03_Black_and_White": "Blanco y Negro",
                "04_Cinema_and_Log": "Cine y Log",
                "05_Vintage_and_Instant": "Vintage e Instantáneo",
                "06_Portraits_and_Brands": "Retratos y Marcas",
                "07_Creative_and_Artistic": "Creativo y Artístico",
                "favorites": "Favoritos"
            },
            samples: {
                scene_1: { name: "1. Retrato y Piel", desc: "Tonos de piel y sombras suaves" },
                scene_2: { name: "2. Retrato de Alto Contraste", desc: "Contraste facial y tonos medios" },
                scene_3: { name: "3. Retrato en Exteriores", desc: "Luz solar directa y tonos naturales" },
                scene_4: { name: "4. Paisaje y Cielo", desc: "Cielos azules, agua y vegetación lejana" },
                scene_5: { name: "5. Follaje y Naturaleza", desc: "Verdes clorofila y saturación botánica" },
                scene_6: { name: "6. Arquitectura Urbana", desc: "Líneas rectas, texturas y contraste medio" },
                scene_7: { name: "7. Escena Callejera", desc: "Contraste urbano y sombras densas" },
                scene_8: { name: "8. Alto Rango Dinámico", desc: "Transición de altas luces y sombras profundas" },
                scene_9: { name: "9. Puesta de Sol Dorada", desc: "Tonos dorados y gradación cálida" },
                scene_10: { name: "10. Iluminación Interior", desc: "Tungsteno, luces mixtas y calidez ambiental" },
                scene_11: { name: "11. Texturas y Detalles", desc: "Microcontraste, grano y nitidez fina" }
            },
            toasts: {
                fav_added: "Añadido a favoritos: {name}",
                fav_removed: "Eliminado de favoritos: {name}",
                preset_kept: "Guardado en favoritos: {name}",
                preset_discarded: "Descartado: {name}",
                preset_skipped: "Saltado: {name}",
                queue_reset: "Cola de triaje reiniciada",
                sample_changed: "Escena cambiada: {name}",
                copied_eos: "¡Estilos Top copiados para EOS Utility!",
                copied_name: "Nombre copiado al portapapeles",
                exported_json: "{count} favoritos exportados a JSON",
                imported_json: "Importados {count} favoritos ({existing} ya guardados)",
                import_invalid_json: "Archivo JSON inválido o estructura no reconocida",
                import_no_presets: "No se encontraron estilos válidos en el archivo JSON",
                restored_all: "Todos los descartados han sido restaurados",
                raw_extracted: "JPEG extraído de RAW en {time} ms",
                raw_error: "Error al procesar archivo RAW: {msg}",
                lang_switched: "Idioma cambiado a Español",
                fit_contain: "⛶ Foto Completa (sin recorte)",
                fit_cover: "🔲 Llenar Recorte (pantalla completa)"
            }
        }
    };

    /**
     * Regional Hispanic/Spanish-speaking timezones for geolocation inference
     */
    const SPANISH_TIMEZONES = [
        'Europe/Madrid', 'Europe/Ceuta', 'Atlantic/Canary',
        'America/Mexico_City', 'America/Cancun', 'America/Merida', 'America/Monterrey', 'America/Mazatlan', 'America/Tijuana',
        'America/Hermosillo', 'America/Chihuahua', 'America/Bogota', 'America/Buenos_Aires', 'America/Cordoba',
        'America/Argentina', 'America/Santiago', 'America/Lima', 'America/Caracas', 'America/Guatemala',
        'America/Havana', 'America/Santo_Domingo', 'America/Tegucigalpa', 'America/Managua', 'America/San_Jose',
        'America/Panama', 'America/Montevideo', 'America/Asuncion', 'America/Guayaquil', 'America/La_Paz',
        'America/El_Salvador', 'America/Puerto_Rico'
    ];

    /**
     * Determines user's preferred language using modern Web APIs:
     * 1. localStorage override
     * 2. navigator.languages (BCP 47 language preference list)
     * 3. IANA TimeZone regional detection (Intl API)
     */
    function detectLocale() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved === 'es' || saved === 'en') return saved;
        } catch (e) {}

        // Check browser language preferences
        const userLangs = (navigator.languages && navigator.languages.length)
            ? navigator.languages
            : [navigator.language || navigator.userLanguage || ''];

        for (const l of userLangs) {
            if (!l) continue;
            const code = l.toLowerCase();
            if (code.startsWith('es')) return 'es';
        }

        // Check regional origin via Intl TimeZone
        try {
            const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
            if (SPANISH_TIMEZONES.some(zone => tz === zone || tz.startsWith(zone))) {
                return 'es';
            }
        } catch (e) {}

        return 'en';
    }

    let currentLocale = 'zh-CN';

    /**
     * Resolves nested property path in translation dictionary (e.g. "header.search_placeholder")
     */
    function resolveKey(obj, path) {
        if (!obj || !path) return null;
        const parts = path.split('.');
        let curr = obj;
        for (const p of parts) {
            if (curr && typeof curr === 'object' && p in curr) {
                curr = curr[p];
            } else {
                return null;
            }
        }
        return curr;
    }

    /**
     * Get translated text with optional token interpolation (e.g., {count}, {name})
     */
    function t(key, params = {}, fallback = '') {
        const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
        let text = resolveKey(dict, key);
        if (text === null || text === undefined) {
            text = resolveKey(TRANSLATIONS.en, key);
        }
        if (text === null || text === undefined) {
            return fallback || key;
        }

        if (typeof text === 'string' && params && typeof params === 'object') {
            for (const [pKey, pVal] of Object.entries(params)) {
                text = text.replace(new RegExp(`\\{${pKey}\\}`, 'g'), String(pVal));
            }
        }
        return text;
    }

    function getCategory(catId) {
        const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
        if (dict.categories && dict.categories[catId]) {
            return dict.categories[catId];
        }
        return TRANSLATIONS.en.categories[catId] || catId;
    }

    function getSample(sampleId) {
        const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
        if (dict.samples && dict.samples[sampleId]) {
            return dict.samples[sampleId];
        }
        return TRANSLATIONS.en.samples[sampleId] || null;
    }

    /**
     * Translates all DOM elements containing data-i18n attributes
     */
    function translateDOM(root = document) {
        // Document language tag & title
        document.documentElement.lang = currentLocale;
        const pageTitle = t('meta.page_title');
        if (pageTitle) document.title = pageTitle;

        // Text content
        root.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            const val = t(key);
            if (val) {
                if (key.endsWith('_html')) {
                    el.innerHTML = val;
                } else {
                    el.textContent = val;
                }
            }
        });

        // Tooltip / title attribute
        root.querySelectorAll('[data-i18n-title]').forEach(el => {
            const key = el.getAttribute('data-i18n-title');
            const val = t(key);
            if (val) el.setAttribute('title', val);
        });

        // Placeholder attribute
        root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            const key = el.getAttribute('data-i18n-placeholder');
            const val = t(key);
            if (val) el.setAttribute('placeholder', val);
        });

        // Accessibility aria-label
        root.querySelectorAll('[data-i18n-aria]').forEach(el => {
            const key = el.getAttribute('data-i18n-aria');
            const val = t(key);
            if (val) el.setAttribute('aria-label', val);
        });

        // Update language toggle button label
        const langCodeLabel = document.getElementById('langCodeLabel');
        if (langCodeLabel) {
            langCodeLabel.textContent = currentLocale.toUpperCase();
        }
        const langToggleBtn = document.getElementById('btnLangToggle');
        if (langToggleBtn) {
            langToggleBtn.setAttribute('title', t('meta.lang_switch_title'));
            langToggleBtn.setAttribute('aria-label', t('meta.lang_switch_title'));
        }
    }

    /**
     * Switch locale programmatically
     */
    function setLocale(newLocale) {
        if (newLocale !== 'es' && newLocale !== 'en') return;
        currentLocale = newLocale;
        try {
            localStorage.setItem(STORAGE_KEY, newLocale);
        } catch (e) {}

        translateDOM(document);

        // Dispatch CustomEvent for application components to reactively update
        window.dispatchEvent(new CustomEvent('canon-locale-changed', {
            detail: { locale: newLocale }
        }));
    }

    function toggleLocale() {
        setLocale(currentLocale === 'es' ? 'en' : 'es');
    }

    // Export to global window
    window.I18N = {
        get locale() { return currentLocale; },
        detectLocale,
        getLocale: () => currentLocale,
        setLocale,
        toggleLocale,
        t,
        getCategory,
        getSample,
        translateDOM,
        SPANISH_TIMEZONES
    };

    // Set document lang early on parse
    document.documentElement.lang = currentLocale;

})(window);
