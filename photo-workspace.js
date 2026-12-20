/* EOS photo workspace — local files, local edits, no photo requests. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const mobile = matchMedia('(max-width: 720px), (pointer: coarse)').matches;
  const panels = {
    light: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
    color: ['warmth', 'tint', 'vibrance', 'saturation'],
    effects: ['clarity', 'dehaze', 'vignette', 'grain'],
    detail: ['denoiseColor', 'denoiseLuma', 'sharpness']
  };
  const baseControls = ['exposure', 'warmth', 'contrast', 'denoiseColor', 'denoiseLuma'];
  const extraKeys = Object.values(panels).flat().filter(key => !baseControls.includes(key));
  const unsigned = new Set(['grain', 'sharpness']);
  const defaults = { styleId: '', strength: 100, contrast: 0, exposure: 0, warmth: 0, split: 50, compare: false,
    denoiseColor: 0, denoiseLuma: 0, tonal: null, framing: null, masks: [], portrait: null, optics: null, cube: null,
    ...Object.fromEntries(extraKeys.map(key => [key, 0])) };
  const controls = ['strength', ...Object.values(panels).flat(), 'split'];
  const parameterResets = Array.from(document.querySelectorAll('[data-reset-param]'));
  const extraFor = settings => Object.fromEntries(extraKeys.map(key => [key, settings[key] / 100]));
  const groups = new Map();
  const styles = new Map();
  for (const item of window.CANON_PRESETS || []) {
    styles.set(item.id, item);
    if (!groups.has(item.catLabel)) groups.set(item.catLabel, []);
    groups.get(item.catLabel).push(item);
  }
  const appBase = new URL('.', location.href);
  const glEngine = new window.LutEngine($('previewCanvas'));
  let current, source, preview, settings = { ...defaults }, rows = [];
  let requestId = 0, styleRevision = 0;
  let importing = false, opening = false, exporting = false, styleOK = false;
  let exportUrl;
  let thumbUrls = [];
  let saving = false;
  const pending = new Map();
  const db = window.PhotoLibrary;
  let mode = 'browse';
  let browseScroll = 0;
  let lastGridStyle;
  const gallery = window.createStyleGrid({
    cards: $('styleGrid'), search: $('gridSearch'), category: $('gridCategory'),
    more: $('gridMore'), count: $('gridCount'), notice: $('gridNotice'),
    presets: Array.from(styles.values()), assetUrl: localAsset, onPick: pickGridStyle
  });
  const stylePicker = window.createStudioSelect($('styleSelect'), {
    searchable: true, label: '照片风格', searchText: '搜索风格，如 Portra',
    keywords: id => {
      const p = styles.get(id);
      return p ? [p.originalName, p.catLabel, p.author].join(' ') : '';
    }
  });
  window.createStudioSelect($('gridCategory'), { label: '风格分类' });
  window.createStudioSelect($('exportSize'), { label: '导出尺寸' });

  const previewCanvas = $('previewCanvas');
  const imageArea = $('imageArea');
  const croppedView = $('proCropPresentation');
  const opticsPreview = document.createElement('canvas');
  const clipOverlay = $('proClipOverlay');
  const toolPanes = { basic: $('proBasic'), frame: $('proFrameMount'), tonal: $('proToneMount'), masks: $('proMasksMount'),
    portrait: $('portraitMount'), optics: $('proOpticsMount'), cube: $('proCubeMount'), workflow: $('proWorkflowMount') };
  const toolButtons = Array.from(document.querySelectorAll('[data-pro-tool]'));
  let proTool = 'basic';
  let beforeOnly = false;
  let inspect = false;
  let inspectCenter = [0.5, 0.5];
  let inspectCanvas;
  let inspectionPan;
  let proFrame = 0;
  let geometryKey;
  let exportCamera = false, exportGeo = false;

  function setProValue(key, value) {
    if (!current || exporting) return;
    const state = value ?? (key === 'masks' ? [] : null);
    // Each committed tool event owns an immutable copy, including pending local writes.
    settings[key] = typeof globalThis.structuredClone === 'function' ? structuredClone(state) : JSON.parse(JSON.stringify(state));
    if (key === 'cube' && state) settings.strength = 100;
    clearDownload();
    if (key === 'cube') { renderControls(); void selectStyle(); }
    else render();
    flushSettings(({tonal:'曲线与 HSL',masks:'局部蒙版',framing:'构图',portrait:'人像精修',optics:'镜头校正',cube:'自定义 LUT'})[key] || '调整照片');
  }

  const tonalTools = window.createPhotoTonal?.({
    mount: toolPanes.tonal, canvas: previewCanvas, overlay: clipOverlay, change: value => setProValue('tonal', value)
  });
  const maskTools = window.createPhotoMasks?.({
    mount: toolPanes.masks, canvas: previewCanvas, overlay: $('proMaskOverlay'), getSource: () => source, change: value => setProValue('masks', value)
  });
  const frameTools = window.createPhotoFraming?.({
    mount: toolPanes.frame, canvas: previewCanvas, area: imageArea, overlay: $('proFrameOverlay'),
    change: value => setProValue('framing', value)
  });

  const portraitTools = window.createPortraitTools?.({
    mount: toolPanes.portrait, overlay: $('portraitOverlay'), canvas: previewCanvas,
    getSource: () => source, change: value => setProValue('portrait', value)
  });
  const opticsTools = window.createPhotoOptics?.({ mount: toolPanes.optics, change: value => setProValue('optics', value) });
  const cubeTools = window.createPhotoCube?.({
    mount: toolPanes.cube, getCurrentSettings: () => settings, change: value => setProValue('cube', value)
  });
  const workflow = window.createPhotoWorkflow?.({
    mount: toolPanes.workflow, getCurrent: () => current, getSettings: () => settings,
    applySettings: useEditorSettings, getRows: () => rows, applyBatch, exportBatch
  });

  function restoreProStates() {
    tonalTools?.load(settings.tonal);
    maskTools?.load(settings.masks);
    frameTools?.load(settings.framing);
    portraitTools?.load(settings.portrait);
    opticsTools?.load(settings.optics);
    cubeTools?.load(settings.cube);
  }

  function useEditorSettings(next) {
    if (!current || opening || exporting) return;
    settings = sanitize(next);
    restoreProStates();
    renderControls();
    renderStyleList();
    clearDownload();
    void selectStyle();
    flushSettings('恢复编辑状态');
  }

  function syncProModes() {
    const active = mode === 'edit' && !!current;
    for (const button of toolButtons) {
      const key = button.dataset.proTool;
      button.setAttribute('aria-pressed', String(key === proTool));
      toolPanes[key].hidden = key !== proTool;
      if (key === proTool) $('activeToolTitle').textContent = key === 'basic' ? '基础调整' : button.textContent.trim();
    }
    maskTools?.setActive(active && proTool === 'masks' && !beforeOnly);
    frameTools?.setActive(active && proTool === 'frame');
    portraitTools?.setActive(active && proTool === 'portrait' && !beforeOnly);
    workflow?.setActive?.(active);
    tonalTools?.setActive?.(active && proTool === 'tonal');
    if (!active || proTool !== 'tonal') clipOverlay.hidden = true;
    $('proZoom').setAttribute('aria-pressed', String(inspect));
    $('proZoom').textContent = inspect ? '返回适应窗口' : '100% 看细节';
    $('proOriginal').setAttribute('aria-pressed', String(beforeOnly));
    $('proOriginal').textContent = beforeOnly ? '返回调色预览' : '看原图';
    $('proDetailHint').textContent = inspect ? '100% · 拖动或用方向键查看原像素。' +
      (settings.optics && Object.values(settings.optics).some(Boolean) ? ' 此视图不应用镜头几何校正。' : '') : '';
    previewCanvas.tabIndex = inspect ? 0 : -1;
    imageArea.classList.toggle('is-inspecting', inspect);
  }

  function syncPreviewSource(force = false) {
    if (!source || !preview) return;
    let raster = preview, region = null, key = 'fit';
    if (inspect) {
      const sw = source.naturalWidth, sh = source.naturalHeight;
      const width = Math.min(sw, Math.max(180, Math.round(imageArea.clientWidth || 400)));
      const height = Math.min(sh, Math.max(180, Math.min(680, Math.round(innerHeight * (mobile ? 0.42 : 0.57)))));
      const x = Math.max(0, Math.min(sw - width, Math.round(inspectCenter[0] * sw - width / 2)));
      const y = Math.max(0, Math.min(sh - height, Math.round(inspectCenter[1] * sh - height / 2)));
      inspectCenter = [(x + width / 2) / sw, (y + height / 2) / sh];
      key = [x, y, width, height].join('/');
      if (key === geometryKey && !force) return;
      if (!inspectCanvas) inspectCanvas = document.createElement('canvas');
      if (inspectCanvas.width !== width || inspectCanvas.height !== height) {
        inspectCanvas.width = width;
        inspectCanvas.height = height;
      }
      const context = inspectCanvas.getContext('2d');
      context.clearRect(0, 0, width, height);
      context.drawImage(source, x, y, width, height, 0, 0, width, height);
      region = [x / sw, y / sh, width / sw, height / sh];
      raster = inspectCanvas;
    } else if (geometryKey === key && !force) return;
    glEngine.sourceRegion = region;
    geometryKey = key;
    glEngine.setImage(raster);
  }

  function frameOutput(canvas, option = {}, st = settings) {
    if (!st.framing || !window.PhotoFraming?.output) return canvas;
    return window.PhotoFraming.output(canvas, st.framing, option);
  }

  function opticsOutput(canvas, option = {}, st = settings) {
    return st.optics && window.PhotoOptics?.output ? window.PhotoOptics.output(canvas, st.optics, option) : canvas;
  }

  function updateProViews() {
    if (!current || mode !== 'edit' || exporting) return;
    let output = previewCanvas;
    // Manual masks and clipping use the unrotated source coordinate space.
    if (['basic','optics','cube','workflow'].includes(proTool) && !inspect && !beforeOnly && (settings.framing || settings.optics)) {
      try {
        const optical = opticsOutput(previewCanvas, { canvas: opticsPreview });
        output = frameOutput(optical, { canvas: croppedView });
      } catch (error) { console.warn('[Geometry preview]', error); }
    } else if (proTool === 'basic' && !inspect && settings.framing) {
      try { output = frameOutput(previewCanvas, { canvas: croppedView }); }
      catch (error) { console.warn('[Before preview]', error); }
    }
    const framed = output !== previewCanvas;
    if (framed && output !== croppedView) {
      if (croppedView.width !== output.width || croppedView.height !== output.height) {
        croppedView.width = output.width;
        croppedView.height = output.height;
      }
      const ctx = croppedView.getContext('2d');
      ctx.clearRect(0, 0, croppedView.width, croppedView.height);
      ctx.drawImage(output, 0, 0);
    }
    croppedView.hidden = !framed;
    imageArea.classList.toggle('show-pro-crop', framed);
    if (proTool === 'tonal') {
      const view = previewCanvas.getBoundingClientRect(), base = imageArea.getBoundingClientRect();
      clipOverlay.style.left = view.left - base.left - imageArea.clientLeft + 'px';
      clipOverlay.style.top = view.top - base.top - imageArea.clientTop + 'px';
      clipOverlay.style.width = view.width + 'px';
      clipOverlay.style.height = view.height + 'px';
      tonalTools?.refresh();
    }
    if (proTool === 'frame') frameTools?.refresh();
    if (proTool === 'masks') maskTools?.refresh();
    if (proTool === 'portrait') portraitTools?.refresh();
  }

  function queueProViews() {
    if (!proFrame) proFrame = requestAnimationFrame(() => {
      proFrame = 0;
      updateProViews();
    });
  }

  function selectProTool(tool) {
    if (!current || opening || exporting || !toolPanes[tool]) return;
    proTool = tool;
    if (['frame', 'masks', 'portrait'].includes(tool) && inspect) {
      inspect = false;
      syncPreviewSource();
    }
    syncProModes();
    render();
  }

  for (const button of toolButtons) button.addEventListener('click', () => selectProTool(button.dataset.proTool));
  $('proZoom').addEventListener('click', () => {
    if (!current || opening || exporting) return;
    // Keeping a single source coordinate space makes brush/crop guides predictable.
    if (['frame','masks','portrait'].includes(proTool)) proTool = 'basic';
    inspect = !inspect;
    syncProModes();
    syncPreviewSource();
    render();
  });
  $('proOriginal').addEventListener('click', () => {
    if (exporting || !current) return;
    beforeOnly = !beforeOnly;
    syncProModes();
    render();
  });
  previewCanvas.addEventListener('pointerdown', event => {
    if (!inspect || exporting || event.button !== 0) return;
    inspectionPan = { id: event.pointerId, x: event.clientX, y: event.clientY };
    previewCanvas.setPointerCapture(event.pointerId);
  });
  previewCanvas.addEventListener('pointermove', event => {
    if (!inspect || exporting || !inspectionPan || event.pointerId !== inspectionPan.id) return;
    inspectCenter[0] -= (event.clientX - inspectionPan.x) / source.naturalWidth;
    inspectCenter[1] -= (event.clientY - inspectionPan.y) / source.naturalHeight;
    inspectionPan.x = event.clientX;
    inspectionPan.y = event.clientY;
    syncPreviewSource();
    render();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) previewCanvas.addEventListener(type, () => { inspectionPan = null; });
  previewCanvas.addEventListener('keydown', event => {
    if (!inspect || exporting) return;
    const delta = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[event.key];
    if (!delta) return;
    event.preventDefault();
    inspectCenter[0] += delta[0] / source.naturalWidth;
    inspectCenter[1] += delta[1] / source.naturalHeight;
    syncPreviewSource();
    render();
  });
  window.addEventListener('resize', () => {
    if (!source || exporting || mode !== 'edit') return;
    if (inspect) syncPreviewSource();
    queueProViews();
  });

  $('showExport').addEventListener('click', () => {
    const panel = $('exportPanel');
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
  });

  function showMode(next, fromGrid = false) {
    if (!current || opening || exporting) return;
    const before = mode;
    if (before === 'browse' && next === 'edit') browseScroll = window.scrollY;
    mode = next;
    $('browseMode').setAttribute('aria-pressed', String(mode === 'browse'));
    $('editMode').setAttribute('aria-pressed', String(mode === 'edit'));
    $('browsePane').hidden = mode !== 'browse';
    $('editorPane').hidden = mode !== 'edit';
    gallery.setPhoto(current.id, preview, settings.styleId);
    gallery.setVisible(mode === 'browse');
    syncProModes();
    if (mode === 'edit') {
      syncPreviewSource();
      render();
      if (before !== mode) $('workspaceModes').scrollIntoView({ block: 'start' });
      if (fromGrid) $('editMode').focus({ preventScroll: true });
    } else if (before !== mode) {
      requestAnimationFrame(() => {
        window.scrollTo(0, browseScroll);
        if (lastGridStyle !== undefined) {
          const chosen = Array.from($('styleGrid').children).find(card => card.dataset.styleId === lastGridStyle);
          chosen?.focus({ preventScroll: true });
        }
      });
    }
  }

  function pickGridStyle(id) {
    if (!current || opening || importing || exporting) return;
    lastGridStyle = id;
    if (settings.styleId !== id || settings.cube) {
      settings.styleId = id;
      settings.cube = null;
      cubeTools?.load(null);
      settings.strength = 100;
      clearDownload();
      renderControls();
      renderStyleList();
      flushSettings();
      void selectStyle();
    }
    showMode('edit', true);
  }

  function notice(message = '', error = false) {
    $('notice').textContent = message;
    $('notice').classList.toggle('error', error);
  }

  function limited(value, fallback, min, max) {
    return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  }

  function sanitize(value) {
    const saved = value || {};
    return {
      styleId: styles.has(saved.styleId) ? saved.styleId : '',
      strength: limited(saved.strength, 100, 0, 100),
      exposure: limited(saved.exposure, 0, -2, 2),
      warmth: limited(saved.warmth, 0, -50, 50),
      contrast: limited(saved.contrast, 0, -50, 50),
      split: limited(saved.split, 50, 0, 100),
      compare: saved.compare === true,
      denoiseColor: limited(saved.denoiseColor, 0, 0, 100),
      denoiseLuma: limited(saved.denoiseLuma, 0, 0, 100),
      tonal: saved.tonal && typeof saved.tonal === 'object' ? saved.tonal : null,
      framing: saved.framing && typeof saved.framing === 'object' ? saved.framing : null,
      masks: Array.isArray(saved.masks) ? saved.masks.slice(0, 6) : [],
      portrait: saved.portrait && typeof saved.portrait === 'object' ? saved.portrait : null,
      optics: saved.optics && typeof saved.optics === 'object' ? saved.optics : null,
      cube: saved.cube?.version === 1 && typeof saved.cube.data === 'string' && saved.cube.data.length <= 146000 ? saved.cube : null,
      ...Object.fromEntries(extraKeys.map(key => [key, limited(saved[key], 0, unsigned.has(key) ? 0 : -100, 100)]))
    };
  }

  function flushSettings(label = '调整照片') {
    if (!current) return;
    workflow?.capture(settings, label);
    pending.set(current.id, { ...settings });
    if (saving) return;
    saving = true;
    void (async () => {
      while (pending.size) {
        const [id, value] = pending.entries().next().value;
        pending.delete(id);
        try {
          await db.updateSettings(id, value);
        } catch (error) {
          notice('未能保存本次调整。请确认浏览器允许本机存储。', true);
          console.warn('[Photo settings]', error);
        }
      }
      saving = false;
    })();
  }

  function resizeOf(image, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    return [Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale))];
  }

  function rasterOf(image, maxEdge, normalize = false) {
    const [width, height] = resizeOf(image, maxEdge);
    if (!normalize && width === image.naturalWidth && height === image.naturalHeight) return image;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new Error('Canvas is not available');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return canvas;
  }

  function decodeUrl(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => img.naturalWidth && img.naturalHeight ? resolve(img) : reject(new Error('Image has no pixels'));
      img.onerror = () => reject(new Error('Cannot decode image'));
      img.src = url;
    });
  }

  async function decodeRecord(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    const resource = await window.RawPreviewExtractor.loadFile(file);
    try {
      const image = await decodeUrl(resource.url);
      return { image, raw: resource.isRaw };
    } finally {
      resource.revoke();
    }
  }

  async function makeThumbnail(image) {
    const thumb = rasterOf(image, 112);
    if (!(thumb instanceof HTMLCanvasElement)) {
      const c = document.createElement('canvas');
      c.width = image.naturalWidth;
      c.height = image.naturalHeight;
      c.getContext('2d').drawImage(image, 0, 0);
      return new Promise(resolve => c.toBlob(resolve, 'image/jpeg', 0.78));
    }
    return new Promise(resolve => thumb.toBlob(resolve, 'image/jpeg', 0.78));
  }

  function renderLibrary() {
    for (const url of thumbUrls) URL.revokeObjectURL(url);
    thumbUrls = [];
    $('photoCount').textContent = rows.length ? rows.length + ' 张' : '';
    $('photoLibrary').replaceChildren(...rows.map(row => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.id = row.id;
      btn.title = row.name;
      btn.setAttribute('aria-label', row.name);
      btn.setAttribute('aria-current', String(row.id === current?.id));
      if (row.thumbnail instanceof Blob && row.thumbnail.size) {
        const img = document.createElement('img');
        const url = URL.createObjectURL(row.thumbnail);
        thumbUrls.push(url);
        img.src = url;
        img.alt = '';
        btn.append(img);
      }
      const label = document.createElement('span');
      label.textContent = row.name;
      btn.append(label);
      btn.addEventListener('click', () => { if (!importing && !exporting) void openPhoto(row.id); });
      return btn;
    }));
  }

  function renderStyleList() {
    const source = $('styleSelect');
    if (!source.options.length) {
      const items = [new Option('原色 · 不套风格', '')];
      for (const [group, presets] of groups) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group;
        for (const item of presets) optgroup.append(new Option(item.name, item.id));
        items.push(optgroup);
      }
      source.replaceChildren(...items);
    }
    source.value = settings.styleId;
    stylePicker.sync();
  }

  function localAsset(path) {
    if (!path) return null;
    const url = new URL(path, appBase);
    return url.origin === appBase.origin && url.pathname.startsWith(appBase.pathname) ? url.href : null;
  }

  function clearDownload() {
    if (exportUrl) {
      const old = exportUrl;
      exportUrl = undefined;
      setTimeout(() => URL.revokeObjectURL(old), 60000);
    }
    $('downloadFallback').removeAttribute('href');
    $('downloadFallback').hidden = true;
    $('exportStatus').textContent = '';
  }

  function renderControls() {
    for (const key of controls) {
      const input = $(key);
      input.value = settings[key];
      const progress = 100 * (settings[key] - Number(input.min)) / (Number(input.max) - Number(input.min));
      input.style.setProperty('--range-progress', progress + '%');
      const output = $(key + 'Value');
      if (output) output.textContent = (key === 'strength' ? settings[key] + '%' : (settings[key] > 0 ? '+' : '') + settings[key]);
    }
    $('compareToggle').setAttribute('aria-pressed', String(settings.compare));
    $('splitControl').hidden = !settings.compare;
    $('splitLabels').hidden = !settings.compare;
    syncParameterResets();
  }

  function syncParameterResets() {
    for (const button of parameterResets) {
      const key = button.dataset.resetParam;
      button.setAttribute('aria-disabled', String(!current || opening || importing || exporting || settings[key] === defaults[key]));
    }
  }

  function syncDisabled() {
    const off = !current || !styleOK || importing || opening || exporting;
    $('exportPng').disabled = off;
    $('exportJpeg').disabled = off;
    $('styleSelect').disabled = !current || importing || opening || exporting;
    $('exportSize').disabled = exporting;
    $('deletePhoto').disabled = !current || importing || opening || exporting;
    $('browseMode').disabled = $('editMode').disabled = $('quickWorkflow').disabled = !current || importing || opening || exporting;
    $('importTop').disabled = importing || exporting;
    $('importEmpty').disabled = importing || exporting;
    $('importPhotos').disabled = importing || exporting;
    for (const key of controls) $(key).disabled = !current || opening || exporting;
    $('compareToggle').disabled = $('editBack').disabled = !current || opening || exporting;
    $('resetAdjustments').disabled = !current || opening || exporting;
    $('proZoom').disabled = $('proOriginal').disabled = !current || opening || exporting;
    for (const button of toolButtons) button.disabled = !current || opening || exporting;
    for (const pane of Object.values(toolPanes)) pane.inert = exporting && pane !== toolPanes.workflow;
    syncParameterResets();
  }

  function render() {
    if (!current || !glEngine.isSupported || !glEngine.program) return;
    configureEngine(glEngine, settings, styleOK, settings.compare);
    glEngine.render({ showBefore: beforeOnly });
    queueProViews();
  }

  function configureEngine(engine, st, ready, split = false) {
    engine.intensity = ready && (st.styleId || st.cube) ? st.strength / 100 : 0;
    engine.splitEnabled = split;
    engine.splitPos = st.split / 100;
    engine.adjustments = [st.exposure, st.warmth / 50, st.contrast / 50];
    engine.extraAdjustments = extraFor(st);
    engine.denoise = { color: st.denoiseColor / 100, luma: st.denoiseLuma / 100 };
    engine.tonalSettings = st.tonal;
    engine.maskSettings = st.masks;
    engine.portraitSettings = st.portrait;
  }

  async function selectStyle() {
    const ticket = ++styleRevision;
    const style = styles.get(settings.styleId);
    const link = $('cameraStyle');
    styleOK = !style && !settings.cube;
    glEngine.currentLutTexture = glEngine.identityLutTexture;
    const asset = settings.cube ? null : localAsset(style?.download);
    link.hidden = !asset;
    if (asset) {
      link.href = asset;
      link.download = style.filename || '';
      link.textContent = /\.(pf2|pf3)$/i.test(style.filename || '') ? '下载相机风格文件' : '下载独立 LUT 文件';
    } else {
      link.removeAttribute('href');
    }
    $('styleNote').textContent = style ? (style.look || '正在加载此风格…') : '不套风格，可单独微调下方参数。';
    if (settings.cube) {
      try {
        const texture = window.PhotoCube?.texture(glEngine, settings.cube);
        if (!texture) throw new Error('无有效 LUT 纹理');
        glEngine.currentLutTexture = texture;
        styleOK = true;
        $('styleNote').textContent = '正在使用本机 LUT：' + settings.cube.title;
      } catch (error) {
        $('styleNote').textContent = '无法载入自定义 LUT，请清除或重新导入。';
      }
      render();
      cubeTools?.refresh?.();
      syncDisabled();
      return;
    }
    render();
    syncDisabled();
    if (!style) return;
    try {
      const path = localAsset(style.lut);
      const tex = path && glEngine.isSupported && glEngine.program ? await glEngine.getLutTexture(path) : null;
      if (ticket !== styleRevision) return;
      styleOK = !!tex && tex !== glEngine.identityLutTexture;
      if (styleOK) {
        glEngine.currentLutTexture = tex;
      } else {
        $('styleNote').textContent = '未能载入此风格。请选择其他风格，或选择原色后导出。';
      }
      render();
      syncDisabled();
    } catch (error) {
      if (ticket === styleRevision) {
        $('styleNote').textContent = '未能载入此风格，请重新选择。';
        syncDisabled();
      }
      console.warn('[Photo style]', error);
    }
  }

  function blank() {
    ++styleRevision;
    current = source = preview = null;
    workflow?.load(null, null);
    inspect = beforeOnly = false;
    geometryKey = undefined;
    proTool = 'basic';
    syncProModes();
    gallery.setVisible(false);
    gallery.setPhoto(null, null);
    mode = 'browse';
    browseScroll = 0;
    lastGridStyle = undefined;
    if (glEngine.gl && glEngine.imageTexture) {
      glEngine.gl.deleteTexture(glEngine.imageTexture);
      glEngine.imageTexture = glEngine.currentImage = null;
      glEngine.canvas.width = glEngine.canvas.height = 1;
    }
    styleOK = false;
    $('workspace').hidden = true;
    $('emptyState').hidden = false;
    clearDownload();
    renderLibrary();
    syncDisabled();
  }

  async function openPhoto(id, prepared) {
    const ticket = ++requestId;
    opening = true;
    syncDisabled();
    try {
      const record = await db.get(id);
      if (!record) throw new Error('Photo no longer exists');
      const decoded = prepared || await decodeRecord(record.blob, record.name);
      if (ticket !== requestId) return false;
      const small = rasterOf(decoded.image, mobile ? 1500 : 1920);
      if (!glEngine.isSupported || !glEngine.program || glEngine.gl.isContextLost()) {
        throw new Error('WebGL 2 unavailable');
      }
      inspect = beforeOnly = false;
      inspectCenter = [0.5, 0.5];
      geometryKey = 'fit';
      glEngine.sourceRegion = null;
      glEngine.setImage(small);
      if (glEngine.gl.isContextLost()) throw new Error('WebGL context lost');
      current = record;
      source = decoded.image;
      preview = small;
      frameTools?.setSourceDimensions?.(source.naturalWidth, source.naturalHeight);
      const stored = pending.get(record.id);
      settings = sanitize(stored || record.settings);
      workflow?.load(record.id, settings);
      restoreProStates();
      $('photoName').textContent = record.name;
      $('photoDimensions').textContent = source.naturalWidth + ' × ' + source.naturalHeight + ' 像素' + (decoded.raw ? ' · RAW 内嵌预览' : '');
      lastGridStyle = undefined;
      browseScroll = 0;
      $('workspace').hidden = false;
      $('emptyState').hidden = true;
      notice();
      clearDownload();
      renderControls();
      renderStyleList();
      renderLibrary();
      $('browseMode').setAttribute('aria-pressed', String(mode === 'browse'));
      $('editMode').setAttribute('aria-pressed', String(mode === 'edit'));
      $('browsePane').hidden = mode !== 'browse';
      $('editorPane').hidden = mode !== 'edit';
      gallery.setPhoto(record.id, preview, settings.styleId);
      gallery.setVisible(mode === 'browse');
      syncProModes();
      void selectStyle();
      try {
        await db.setActive(record.id);
      } catch (error) {
        notice('照片已打开，但未能保存最近打开记录。', true);
      }
      return true;
    } catch (error) {
      if (ticket === requestId) {
        notice('无法打开这张照片。请检查文件，或使用支持 WebGL 2 的浏览器。', true);
        console.warn('[Open photo]', error);
      }
      return false;
    } finally {
      if (ticket === requestId) {
        opening = false;
        syncDisabled();
      }
    }
  }

  async function importFiles(files) {
    if (importing || exporting || !files.length) return;
    if (!glEngine.isSupported || !glEngine.program) { notice('这个浏览器未启用 WebGL 2，无法进行调色。', true); return; }
    importing = true;
    syncDisabled();
    let first, firstDecoded;
    let count = 0;
    const rejected = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        notice('正在导入 ' + (i + 1) + ' / ' + files.length + '：' + file.name);
        try {
          const decoded = await decodeRecord(file, file.name);
          const thumbnail = await makeThumbnail(decoded.image).catch(() => null);
          const saved = await db.add({ blob: file, name: file.name, settings: { ...defaults }, thumbnail });
          if (!first) { first = saved; firstDecoded = decoded; }
          count++;
        } catch (error) {
          const storage = ['QuotaExceededError', 'UnknownError', 'InvalidStateError'].includes(error?.name);
          rejected.push(file.name + (storage ? '（本机存储不足或不可用）' : '（无法读取或保存）'));
          console.warn('[Import photo]', error);
        }
      }
      rows = await db.list();
      workflow?.refresh?.();
      if (first) {
        mode = 'browse';
        await openPhoto(first.id, firstDecoded);
        $('workspaceModes').scrollIntoView({ block: 'start' });
      }
      renderLibrary();
      if (rejected.length) notice('导入 ' + count + ' 张；未导入：' + rejected.join('、'), true);
      else if (count) notice('已导入 ' + count + ' 张照片并保存在此浏览器。');
    } catch (error) {
      notice('无法写入本机照片库，请检查浏览器存储设置。', true);
      console.warn('[Photo library]', error);
    } finally {
      importing = false;
      syncDisabled();
    }
  }

  function exportOptions(type, overrides = {}) {
    const size = $('exportSize').value;
    const bound = size === 'original' ? Infinity : size === 'custom'
      ? limited(Number($('exportLongEdge').value), 2560, 320, 8192) : 2048;
    return { type, bound, quality: limited(Number($('exportJpegQuality').value), 94, 50, 100) / 100,
      naming: $('exportNaming').value, camera: exportCamera, gps: exportGeo && exportCamera, ...overrides };
  }

  function configureOutputWidgets() {
    const q = Number($('exportJpegQuality').value);
    $('exportJpegQuality').style.setProperty('--range-progress', 2 * (q - 50) + '%');
    $('exportJpegQualityValue').textContent = q + '%';
    $('exportLongEdgeRow').hidden = $('exportSize').value !== 'custom';
    $('exportCameraMeta').setAttribute('aria-pressed', String(exportCamera));
    $('exportGps').setAttribute('aria-pressed', String(exportGeo && exportCamera));
    $('exportGps').disabled = !exportCamera || exporting;
  }

  async function bindOutputStyle(engine, st) {
    let texture = engine.identityLutTexture;
    if (st.cube) texture = window.PhotoCube?.texture(engine, st.cube);
    else if (st.styleId) {
      const preset = styles.get(st.styleId);
      const path = localAsset(preset?.lut);
      texture = path ? await engine.getLutTexture(path) : null;
    }
    if (!texture || ((st.styleId || st.cube) && texture === engine.identityLutTexture)) throw new Error('无法读取照片风格');
    engine.currentLutTexture = texture;
  }

  function captureOutput(engine, image, st, options) {
    const { canvas, gl } = engine;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const nativeEdge = Math.max(image.naturalWidth, image.naturalHeight);
    let edge = options.bound === Infinity ? nativeEdge : Math.min(nativeEdge, options.bound);
    if (options.bound < Infinity && st.framing && window.PhotoFraming?.geometry) {
      const crop = window.PhotoFraming.geometry(image.naturalWidth, image.naturalHeight, st.framing);
      const cropEdge = Math.max(crop?.width || 0, crop?.height || 0);
      if (cropEdge > 0) edge = Math.min(nativeEdge, max, Math.max(options.bound, mobile ? 3000 : 5200), Math.ceil(options.bound * nativeEdge / cropEdge));
    }
    const [w, h] = resizeOf(image, edge);
    if (gl.isContextLost() || Math.max(w,h) > max) throw new Error('输出超过 GPU 尺寸限制');
    const target = rasterOf(image, edge, true);
    configureEngine(engine, st, true);
    engine.sourceRegion = null;
    engine.setImage(target);
    if (gl.isContextLost() || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h || gl.getError() !== gl.NO_ERROR) {
      throw new Error('无法创建输出缓冲区');
    }
    engine.render({ splitEnabled: false, showBefore: false });
    const optical = opticsOutput(canvas, {}, st);
    const output = frameOutput(optical, options.bound < Infinity ? { maxEdge: options.bound } : {}, st);
    return { width: output.width, height: output.height, encode: window.PhotoOutput.encode(output, options.type, options.quality) };
  }

  function publishDownload(blob, name, status) {
    exportUrl = URL.createObjectURL(blob);
    const link = $('downloadFallback');
    link.href = exportUrl;
    link.download = name;
    link.hidden = false;
    $('exportStatus').textContent = status + '。如未自动下载，可点上方链接。';
    link.click();
  }

  async function exportPhoto(type) {
    if (!current || !source || !styleOK || opening || importing || exporting) return;
    exporting = true;
    syncDisabled();
    clearDownload();
    $('exportStatus').textContent = '正在生成照片…';
    const opts = exportOptions(type);
    const record = current;
    try {
      let output;
      try { output = captureOutput(glEngine, source, settings, opts); }
      finally { syncPreviewSource(true); render(); }
      const blob = await output.encode;
      const result = await window.PhotoOutput.withExif(blob, record.blob, output.width, output.height, opts);
      const retained = opts.camera && type === 'image/jpeg' ? (result.retained ? (result.gps ? ' · 已保留拍摄信息与 GPS' : ' · 已保留拍摄信息') : ' · 原图没有可保留的 JPEG 拍摄信息') : '';
      publishDownload(result.blob, window.PhotoOutput.fileName(record.name, 1, type, opts.naming),
        output.width + ' × ' + output.height + ' 像素 · sRGB' + retained);
    } catch (error) {
      $('exportStatus').textContent = opts.bound === Infinity ? '原尺寸导出未完成。可选择分享尺寸重试。' : '未能生成照片。请尝试较小的图片。';
      console.warn('[Photo export]', error);
    } finally {
      exporting = false;
      syncDisabled();
      queueProViews();
    }
  }

  async function applyBatch(ids, patch, { onProgress } = {}) {
    if (exporting || importing || opening) throw new Error('请等待当前操作结束。');
    // Positional fields are off by default and only included when the user selects those groups.
    const allowed = new Set(['styleId','strength','cube','exposure','contrast','highlights','shadows','whites','blacks',
      'warmth','tint','vibrance','saturation','clarity','dehaze','vignette','grain','denoiseColor','denoiseLuma','sharpness','tonal',
      'framing','optics','masks','portrait']);
    const clean = Object.fromEntries(Object.entries(patch || {}).filter(([key])=>allowed.has(key)));
    if (Object.hasOwn(clean,'styleId') && !Object.hasOwn(clean,'cube')) clean.cube = null;
    if (!Object.keys(clean).length) throw new Error('请选择同步项目。');
    const appliedIds=[], failedIds=[], priorSettingsById={}, nextSettingsById={};
    exporting = true;
    syncDisabled();
    try {
      while (saving) await new Promise(resolve => setTimeout(resolve, 15));
      rows=await db.list();
      const targets = [...new Set(ids)].filter(id => rows.some(row => row.id === id));
      if(!targets.length) throw new Error('请选择照片。');
      for(const id of targets) {
        const row=rows.find(r=>r.id===id), prior=sanitize(id===current?.id ? settings : row.settings);
        try {
          const next=sanitize({ ...prior, ...clean });
          const written=await db.updateSettings(id,next);
          if(!written) throw new Error('照片已经不存在');
          if(id===current?.id) {
            settings=next;
            restoreProStates();renderControls();renderStyleList();clearDownload();void selectStyle();
          }
          priorSettingsById[id]=prior;
          nextSettingsById[id]=next;
          appliedIds.push(id);
        } catch(error) { failedIds.push(id); console.warn('[Batch sync]',error); }
        onProgress?.(appliedIds.length+failedIds.length,targets.length,row.name);
      }
      rows=await db.list();
      renderLibrary();workflow?.refresh?.();
      return {count:appliedIds.length,updated:appliedIds.length,appliedIds,failedIds,priorSettingsById,nextSettingsById};
    } finally {
      exporting=false;
      syncDisabled();
      queueProViews();
    }
  }

  async function exportBatch(ids, { type='image/jpeg', naming, onProgress } = {}) {
    if(exporting || importing || opening) throw new Error('请等待当前操作结束。');
    const targets=[...new Set(ids)].filter(id=>rows.some(row=>row.id===id));
    if(!targets.length) throw new Error('请选择照片。');
    if(targets.length>40) throw new Error('一次最多导出 40 张，建议按组处理。');
    exporting=true;
    syncDisabled(); clearDownload();
    const opts=exportOptions(type,{naming:naming || $('exportNaming').value});
    const e=new window.LutEngine();
    const entries=[],failed=[];
    let total=0;
    try {
      if(!e.isSupported || !e.program) throw new Error('无法启动批量导出。');
      for(const [idx,id] of targets.entries()) {
        const row=rows.find(r=>r.id===id);
        onProgress?.(idx,targets.length,row.name);
        try {
          const record=await db.get(id);
          if(!record) throw new Error('照片已经不存在');
          const decoded=await decodeRecord(record.blob,record.name);
          const st=sanitize(id===current?.id?settings:record.settings);
          await bindOutputStyle(e,st);
          const result=captureOutput(e,decoded.image,st,opts);
          const encoded=await result.encode;
          const {blob}=await window.PhotoOutput.withExif(encoded,record.blob,result.width,result.height,opts);
          if(total+blob.size>185*1024*1024) { failed.push(...targets.slice(idx).map(rid=>rows.find(r=>r.id===rid)?.name || String(rid))); break; }
          total+=blob.size;
          entries.push({name:window.PhotoOutput.fileName(record.name,idx+1,type,opts.naming),blob});
        } catch(error) { failed.push(row.name); console.warn('[Batch export]',error); }
      }
      if(!entries.length) throw new Error('未能输出任何照片。请尝试分享尺寸或较少的照片。');
      onProgress?.(targets.length,targets.length,'正在打包');
      const zip=await window.PhotoOutput.zip(entries);
      const caption='已生成 '+entries.length+' 张照片的 ZIP'+(failed.length? '，'+failed.length+' 张未输出':'');
      publishDownload(zip,'EOS照片批量导出.zip',caption);
      return { count: entries.length, exported: entries.length, failed, message: caption, url: exportUrl, filename: 'EOS照片批量导出.zip' };
    } finally {
      e.gl?.getExtension('WEBGL_lose_context')?.loseContext();
      exporting=false;
      syncDisabled();
      queueProViews();
    }
  }

  for (const id of ['importTop', 'importEmpty']) $(id).addEventListener('click', () => $('importPhotos').click());
  $('importPhotos').addEventListener('change', event => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    void importFiles(files);
  });
  document.addEventListener('dragover', event => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    $('emptyState').classList.add('dragging');
  });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) $('emptyState').classList.remove('dragging'); });
  document.addEventListener('drop', event => {
    event.preventDefault();
    $('emptyState').classList.remove('dragging');
    void importFiles(Array.from(event.dataTransfer?.files || []));
  });
  $('browseMode').addEventListener('click', () => showMode('browse'));
  $('editMode').addEventListener('click', () => showMode('edit'));
  $('editBack').addEventListener('click', () => showMode('browse'));
  $('quickWorkflow').addEventListener('click', () => {
    if (!current || opening || exporting) return;
    showMode('edit');
    selectProTool('workflow');
  });
  $('styleSelect').addEventListener('change', () => {
    settings.styleId = $('styleSelect').value;
    settings.cube = null;
    cubeTools?.load(null);
    clearDownload();
    flushSettings();
    void selectStyle();
  });
  for (const key of controls) $(key).addEventListener('input', event => {
    settings[key] = Number(event.target.value);
    if (key !== 'split' && exportUrl) clearDownload();
    renderControls();
    render();
    const label = document.querySelector('label[for="' + key + '"]')?.childNodes[0]?.textContent?.trim() || '调整照片';
    flushSettings(label);
  });
  for (const key of controls) $(key).addEventListener('change', () => workflow?.flush?.());
  $('compareToggle').addEventListener('click', () => {
    settings.compare = !settings.compare;
    renderControls();
    render();
    flushSettings();
  });
  const editTabs = Array.from(document.querySelectorAll('[data-edit-tab]'));
  function showEditPanel(tab, focus = false) {
    for (const button of editTabs) {
      const active = tab === button;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      $(button.getAttribute('aria-controls')).hidden = !active;
    }
    if (focus) tab.focus();
  }
  for (const [index, tab] of editTabs.entries()) {
    tab.addEventListener('click', () => showEditPanel(tab));
    tab.addEventListener('keydown', event => {
      const next = { ArrowLeft: (index + editTabs.length - 1) % editTabs.length,
        ArrowRight: (index + 1) % editTabs.length, Home: 0, End: editTabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      showEditPanel(editTabs[next], true);
    });
  }
  for (const button of parameterResets) button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const key = button.dataset.resetParam;
    settings[key] = defaults[key];
    clearDownload();
    renderControls();
    render();
    flushSettings();
  });
  for (const button of document.querySelectorAll('[data-reset-group]')) button.addEventListener('click', () => {
    if (!current || opening || exporting) return;
    for (const key of panels[button.dataset.resetGroup]) settings[key] = defaults[key];
    clearDownload();
    renderControls();
    render();
    flushSettings();
  });
  $('resetAdjustments').addEventListener('click', () => {
    settings = { ...defaults };
    restoreProStates();
    clearDownload();
    renderControls();
    renderStyleList();
    flushSettings();
    void selectStyle();
  });
  $('exportSize').addEventListener('change', () => { clearDownload(); configureOutputWidgets(); });
  for (const key of ['exportLongEdge','exportNaming','exportJpegQuality']) $(key).addEventListener('input', () => {
    clearDownload(); configureOutputWidgets();
  });
  $('exportCameraMeta').addEventListener('click', () => {
    exportCamera=!exportCamera;
    if(!exportCamera) exportGeo=false;
    clearDownload(); configureOutputWidgets();
  });
  $('exportGps').addEventListener('click', () => {
    if (!exportCamera) return;
    exportGeo=!exportGeo;
    clearDownload(); configureOutputWidgets();
  });
  configureOutputWidgets();
  $('exportPng').addEventListener('click', () => void exportPhoto('image/png'));
  $('exportJpeg').addEventListener('click', () => void exportPhoto('image/jpeg'));
  const deleteDialog = $('deleteDialog');
  deleteDialog.addEventListener('click', event => {
    if (event.target === deleteDialog) deleteDialog.close('cancel');
  });
  function confirmRemoval(name) {
    $('deleteName').textContent = '「' + name + '」';
    deleteDialog.returnValue = 'cancel';
    return new Promise(resolve => {
      const done = () => resolve(deleteDialog.returnValue === 'remove');
      deleteDialog.addEventListener('close', done, { once: true });
      try {
        deleteDialog.showModal();
      } catch (error) {
        deleteDialog.removeEventListener('close', done);
        notice('当前窗口无法打开删除确认。请刷新页面后重试。', true);
        resolve(false);
      }
    });
  }
  $('deletePhoto').addEventListener('click', async () => {
    if (!current || opening || importing || exporting) return;
    const id = current.id;
    if (!(await confirmRemoval(current.name)) || current?.id !== id) return;
    opening = true;
    syncDisabled();
    try {
      await db.remove(id);
      try { await workflow?.remove?.(id); } catch (error) { console.warn("[Workflow history cleanup]",error); }
      rows = await db.list();
      blank();
      if (rows.length) await openPhoto(rows[0].id);
      notice('已从本机照片库移除。');
    } catch (error) {
      notice('未能移除照片，请重试。', true);
    } finally {
      opening = false;
      syncDisabled();
    }
  });
  $('previewCanvas').addEventListener('webglcontextlost', () => {
    styleOK = false;
    syncDisabled();
    notice('设备释放了图形资源。刷新页面可从本机照片库继续。', true);
  });
  (async () => {
    syncDisabled();
    try {
      rows = await db.list();
      const last = await db.getActive();
      if (importing || requestId) return;
      notice();
      if (rows.length) {
        for (const row of [rows.find(record => record.id === last), ...rows.filter(record => record.id !== last)].filter(Boolean)) {
          const restoration = openPhoto(row.id);
          const restoringId = requestId;
          if (await restoration || requestId !== restoringId || importing) return;
        }
        $('workspace').hidden = false;
        $('emptyState').hidden = true;
        renderLibrary();
      }
    } catch (error) {
      notice('无法访问本机照片库。请确认此浏览器允许网站存储。', true);
      console.warn('[Photo library]', error);
    }
  })();
})();
