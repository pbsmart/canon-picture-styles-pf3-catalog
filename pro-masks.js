/* Local-mask editor and WebGL stage. All geometry is in full-frame UV coordinates. */
(() => {
  'use strict';
  const LIMIT = 6, STROKES = 20, POINTS = 192, SIZE = 384, UNIT = 5;
  const TYPES = { linear: '线性渐变', radial: '径向渐变', brush: '画笔',
    person: '自动人物', sky: '天空选区', subject: '主体选区' };
  const smartTypes = new Set(['person','sky','subject']);
  const RASTER_LIMIT = 192;
  const clip = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const num = (v, fallback, a = 0, b = 1) => Number.isFinite(v) ? clip(v, a, b) : fallback;
  const point = (p, fallback) => Array.isArray(p) ? [num(p[0], fallback[0]), num(p[1], fallback[1])] : [...fallback];
  const ease = t => (t = clip(t), t * t * (3 - 2 * t));
  const node = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  function fresh(type) {
    return {
      type,
      enabled: true,
      invert: false,
      feather: 50,
      exposure: 0,
      saturation: 0,
      brushSize: 7,
      shape: { a: [0.35, 0.32], b: [0.65, 0.68], strokes: [] }
    };
  }

  function sanitizeRaster(value) {
    const w = value?.w, h = value?.h, data = value?.data;
    if (!Number.isInteger(w) || !Number.isInteger(h) || Math.min(w,h)<1 || Math.max(w,h)>RASTER_LIMIT ||
        typeof data !== 'string' || data.length !== 4 * Math.ceil(w*h/3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    return { w,h,data,method:String(value.method||'').slice(0,45) };
  }

  function pack(result) {
    if (!result?.width || !result.height || !(result.data instanceof Uint8Array) ||
        result.data.length!==result.width*result.height) return null;
    const w=Math.min(RASTER_LIMIT,result.width),h=Math.min(RASTER_LIMIT,result.height);
    const rows = new Array(w*h);
    let selected=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const value=result.data[Math.min(result.height-1,Math.floor((y+.5)*result.height/h))*result.width+
        Math.min(result.width-1,Math.floor((x+.5)*result.width/w))];
      rows[y*w+x]=String.fromCharCode(value); if(value>58)selected++;
    }
    if(selected < Math.max(4,w*h*.002) || selected===w*h) return null;
    return {w,h,data:btoa(rows.join('')),method:result.method||''};
  }

  function smartCoverage(mask) {
    const result = new Uint8Array(SIZE*SIZE);
    const raster = sanitizeRaster(mask.shape.raster);
    if(!raster) return result;
    let bytes;
    try { bytes=Uint8Array.from(atob(raster.data),c=>c.charCodeAt(0)); }
    catch { return result; }
    if(bytes.length!==raster.w*raster.h) return result;
    const buffer=new Float32Array(raster.w*raster.h);
    const r=Math.floor(mask.feather/20);
    for(let y=0;y<raster.h;y++)for(let x=0;x<raster.w;x++){
      let sum=0,n=0;
      for(let yy=Math.max(0,y-r);yy<=Math.min(raster.h-1,y+r);yy++)
        for(let xx=Math.max(0,x-r);xx<=Math.min(raster.w-1,x+r);xx++){sum+=bytes[yy*raster.w+xx];n++;}
      buffer[y*raster.w+x]=sum/n;
    }
    const {w,h}=raster;
    for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){
      const u=clip((x+.5)*w/SIZE-.5,0,w-1),v=clip((y+.5)*h/SIZE-.5,0,h-1);
      const x0=Math.floor(u),y0=Math.floor(v),x1=Math.min(x0+1,w-1),y1=Math.min(y0+1,h-1),a=u-x0,b=v-y0;
      const value=(1-b)*((1-a)*buffer[y0*w+x0]+a*buffer[y0*w+x1])+b*((1-a)*buffer[y1*w+x0]+a*buffer[y1*w+x1]);
      result[y*SIZE+x]=Math.round(mask.invert?255-value:value);
    }
    return result;
  }

  function sanitize(value) {
    return (Array.isArray(value) ? value : []).filter(m => m && Object.hasOwn(TYPES, m.type)).slice(0, LIMIT).map(m => ({
      type: m.type, enabled: m.enabled !== false, invert: m.invert === true,
      feather: num(m.feather, 50, 0, 100), exposure: num(m.exposure, 0, -2, 2),
      saturation: num(m.saturation, 0, -100, 100), brushSize: num(m.brushSize, 7, 1, 35),
      shape: {
        raster: sanitizeRaster(m.shape?.raster),
        a: point(m.shape?.a, [0.35, 0.32]), b: point(m.shape?.b, [0.65, 0.68]),
        strokes: (Array.isArray(m.shape?.strokes) ? m.shape.strokes : []).slice(-STROKES).map(s => ({
          radius: num(s?.radius, .07, .01, .35),
          points: (Array.isArray(s?.points) ? s.points : []).slice(0, POINTS).map(p => point(p, [0.5, 0.5]))
        })).filter(s => s.points.length)
      }
    }));
  }

  let brushSurface;
  function brushCoverage(mask, aspect) {
    if (!brushSurface) {
      brushSurface = node('canvas');
      brushSurface.width = brushSurface.height = SIZE;
    }
    const ctx = brushSurface.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'lighten';
    // In this transformed grid one local pixel has the same displayed size on both axes.
    const sx = Math.min(1, 1 / aspect), sy = Math.min(1, aspect);
    ctx.scale(sx, sy);
    for (const stroke of mask.shape.strokes) {
      const radius = stroke.radius * SIZE;
      const inner = radius * (1 - .96 * (mask.feather / 100));
      function stamp(x, y) {
        if (radius <= 0) return;
        if (inner >= radius - .1) {
          ctx.fillStyle = '#fff';
        } else {
          const gradient = ctx.createRadialGradient(x, y, inner, x, y, radius);
          gradient.addColorStop(0, '#fff');
          gradient.addColorStop(1, '#000');
          ctx.fillStyle = gradient;
        }
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      const at = p => [p[0] * SIZE / sx, p[1] * SIZE / sy];
      let [px, py] = at(stroke.points[0]);
      stamp(px, py);
      for (let i = 1; i < stroke.points.length; i++) {
        const [x, y] = at(stroke.points[i]);
        const step = Math.ceil(Math.hypot(x - px, y - py) / Math.max(1, radius * .32));
        for (let j = 1; j <= step; j++) stamp(px + (x - px) * j / step, py + (y - py) * j / step);
        px = x; py = y;
      }
    }
    const pixels = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const result = new Uint8Array(SIZE * SIZE);
    for (let i = 0; i < result.length; i++) result[i] = mask.invert ? 255 - pixels[i * 4] : pixels[i * 4];
    return result;
  }

  const rasters = new WeakMap();
  function coverage(mask, aspect) {
    // Color controls don't invalidate a mask raster; geometry, feather, invert and brush aspect do.
    const key = [mask.type, mask.feather, mask.invert, mask.type === 'brush' ? Math.round(aspect * 1000) : 0].join(':');
    const existing = rasters.get(mask.shape);
    if (existing?.key === key) return existing.bytes;
    const bytes = mask.type === 'brush' ? brushCoverage(mask, aspect) : smartTypes.has(mask.type) ? smartCoverage(mask) : gradientCoverage(mask);
    rasters.set(mask.shape, { key, bytes });
    return bytes;
  }

  function gradientCoverage(mask) {
    const result = new Uint8Array(SIZE * SIZE);
    const [ax, ay] = mask.shape.a, [bx, by] = mask.shape.b;
    const dx = bx - ax, dy = by - ay;
    const length2 = Math.max(1e-6, dx * dx + dy * dy);
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    const rx = Math.max(.009, Math.abs(dx) / 2), ry = Math.max(.009, Math.abs(dy) / 2);
    const f = Math.max(.025, mask.feather / 100);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const u = (x + .5) / SIZE, v = (y + .5) / SIZE;
      const t = mask.type === 'linear'
        ? (((u - ax) * dx + (v - ay) * dy) / length2 - (.5 - f / 2)) / f
        : (Math.hypot((u - cx) / rx, (v - cy) / ry) - (1 - f)) / f;
      const amount = ease(t);
      result[y * SIZE + x] = Math.round((mask.invert ? amount : (1 - amount)) * 255);
    }
    return result;
  }

  const modules = new WeakMap();
  window.PhotoMaskShader = {
    declarations: [
      'uniform highp sampler2DArray u_photoMasks;',
      'uniform vec2 u_photoMaskAdjust[6];',
      'uniform int u_photoMaskCount;'
    ].join('\n'),
    functions: [
      'vec3 photoApplyMasks(vec3 encoded, vec2 fullUV) {',
      '  if (u_photoMaskCount == 0) return encoded;',
      '  vec2 amount = vec2(0.0);',
      '  for (int i = 0; i < 6; i++) {',
      '    if (i >= u_photoMaskCount) break;',
      '    amount += texture(u_photoMasks, vec3(fullUV, float(i))).r * u_photoMaskAdjust[i];',
      '  }',
      '  if (all(equal(amount, vec2(0.0)))) return encoded;',
      '  vec3 c = clamp(encoded, 0.0, 1.0);',
      '  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));',
      '  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));',
      '  c = mix(vec3(y), c, 1.0 + clamp(amount.y, -1.0, 1.0));',
      '  c = clamp(c * exp2(clamp(amount.x, -4.0, 4.0)), 0.0, 1.0);',
      '  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));',
      '}'
    ].join('\n'),
    applyGLSL: 'result = photoApplyMasks(result, photoSourceUV());',
    setup(engine) {
      const gl = engine.gl;
      modules.set(engine, {
        sampler: gl.getUniformLocation(engine.program, 'u_photoMasks'),
        adjust: gl.getUniformLocation(engine.program, 'u_photoMaskAdjust[0]'),
        count: gl.getUniformLocation(engine.program, 'u_photoMaskCount'),
        texture: null, layers: Array(LIMIT).fill(null), uniforms: new Float32Array(LIMIT * 2)
      });
    },
    upload(engine) {
      const gl = engine.gl, state = modules.get(engine);
      if (!state) return;
      const input = Array.isArray(engine.maskSettings) ? engine.maskSettings : [];
      // A plain preview has no texture upload or per-pixel mask sampling.
      const masks = input.filter(m => m?.enabled && m.shape && (m.exposure || m.saturation)).slice(0, LIMIT);
      gl.uniform1i(state.sampler, UNIT);
      gl.uniform1i(state.count, masks.length);
      if (!masks.length) return;
      const source = engine.currentImage;
      const aspect = (source?.naturalWidth || source?.width || 1) / (source?.naturalHeight || source?.height || 1);
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      if (!state.texture) {
        state.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, state.texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, SIZE, SIZE, LIMIT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      } else {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, state.texture);
      }
      state.uniforms.fill(0);
      for (let i = 0; i < masks.length; i++) {
        const mask = masks[i], bytes = coverage(mask, aspect);
        if (state.layers[i] !== bytes) {
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, SIZE, SIZE, 1, gl.RED, gl.UNSIGNED_BYTE, bytes);
          state.layers[i] = bytes;
        }
        state.uniforms[i * 2] = mask.exposure;
        state.uniforms[i * 2 + 1] = mask.saturation / 100;
      }
      gl.uniform2fv(state.adjust, state.uniforms);
      gl.activeTexture(gl.TEXTURE1);
    }
  };

  window.createPhotoMasks = ({ mount, overlay, canvas, change, getSource }) => {
    let masks = [], selected = -1, active = false, showOverlay = true, gesture = null;
    let selecting = false, generation = 0;
    let lastMask, lastWidth = 0, lastHeight = 0, lastBytes, lastShape;
    const parent = overlay.parentElement;
    const root = node('div', 'pro-mask-panel');
    const controls = node('div', 'pro-mask-create');
    const list = node('div', 'pro-mask-list');
    const detail = node('div', 'pro-mask-edits');
    const hint = node('p', 'fine pro-mask-hint', '在照片上拖画渐变或画笔区域，改变下面的局部参数。');
    const overlayToggle = button('遮罩显示', () => {
      showOverlay = !showOverlay;
      overlayToggle.setAttribute('aria-pressed', String(showOverlay));
      refresh(true);
    });
    overlayToggle.setAttribute('aria-pressed', 'true');
    const autoStatus = node('p', 'fine');
    autoStatus.setAttribute('role', 'status');
    const create = Object.keys(TYPES).map(type => {
      const btn = button('＋ ' + TYPES[type], async () => {
        if (masks.length >= LIMIT || selecting) return;
        let autoRaster;
        if (smartTypes.has(type)) {
          const source = getSource?.();
          if (!source || !window.PhotoVision?.selectRegion) { autoStatus.textContent = '智能选区暂不可用，请使用画笔或渐变。'; return; }
          const ticket=++generation;
          selecting=true;
          autoStatus.textContent='正在本机分析照片…';
          updatePanel();
          try {
            const result=await window.PhotoVision.selectRegion(source,type);
            if(ticket!==generation || source!==getSource?.() || !active) return;
            autoRaster=pack(result);
            if(!autoRaster){ autoStatus.textContent='没有找到可靠选区，可用画笔手动选取。'; return; }
            autoStatus.textContent=type==='person' ? '人物选区已生成。' : '近似选区已生成，请检查边界。';
          } catch(error) {
            if(ticket===generation) autoStatus.textContent='本机识别失败，可用画笔手动选取。';
            return;
          } finally {
            if(ticket===generation){ selecting=false; updatePanel(); }
          }
        }
        if (masks.length >= LIMIT) return;
        selected = masks.length;
        const mask=fresh(type);
        if(autoRaster)mask.shape.raster=autoRaster;
        masks = [...masks, mask];
        showOverlay = true;
        overlayToggle.setAttribute('aria-pressed', 'true');
        updatePanel();
        commit();
      });
      controls.append(btn);
      return btn;
    });
    root.append(controls, autoStatus, list, overlayToggle, hint, detail);
    mount.append(root);
    overlay.classList.add('pro-mask-overlay');
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');

    function button(label, onClick) {
      const btn = node('button', null, label);
      btn.type = 'button';
      btn.addEventListener('click', onClick);
      return btn;
    }
    function current() { return masks[selected]; }
    function replace(updates, doCommit = true) {
      if (!current()) return;
      masks = masks.map((m, i) => i === selected ? { ...m, ...updates } : m);
      if (doCommit) commit();
    }
    function commit() {
      change(masks);
      refresh();
    }
    function slider(name, key, min, max, step) {
      const row = node('div', 'pro-mask-slider');
      const title = node('label', null, name), value = node('output');
      const input = node('input'), defaultValue = fresh(current().type)[key];
      input.type = 'range'; input.min = min; input.max = max; input.step = step;
      input.id = 'photo-mask-' + key;
      title.htmlFor = input.id;
      value.setAttribute('for', input.id);
      input.value = current()[key]; value.textContent = input.value;
      const reset = button('恢复', () => {
        if (Number(input.value) === defaultValue) return;
        input.value = defaultValue;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      reset.className = 'quiet';
      reset.setAttribute('aria-label', '恢复局部' + name + '默认值');
      const sync = () => {
        input.style.setProperty('--range-progress', (100 * (Number(input.value) - min) / (max - min)) + '%');
        reset.setAttribute('aria-disabled', String(Number(input.value) === defaultValue));
      };
      sync();
      input.addEventListener('input', () => {
        value.textContent = input.value;
        sync();
        replace({ [key]: Number(input.value) });
      });
      row.append(title, value, reset, input);
      return row;
    }
    function toggle(label, initial, apply) {
      const t = button(label, () => {
        const value = t.getAttribute('aria-pressed') !== 'true';
        t.setAttribute('aria-pressed', String(value));
        apply(value);
      });
      t.setAttribute('aria-pressed', String(initial));
      return t;
    }

    function updatePanel() {
      for (const btn of create) btn.disabled = masks.length >= LIMIT || selecting;
      list.replaceChildren(...masks.map((m, i) => {
        const select = button(TYPES[m.type] + ' ' + (i + 1), () => {
          selected = i;
          updatePanel();
          refresh(true);
        });
        select.setAttribute('aria-pressed', String(i === selected));
        return select;
      }));
      const m = current();
      overlayToggle.disabled = !m;
      if (!m) {
        detail.replaceChildren();
        hint.textContent = '添加一个蒙版，只修改照片的局部。';
        return;
      }
      hint.textContent = smartTypes.has(m.type) ? '智能选区可羽化或反选，也可另加一个手动画笔蒙版。'
        : m.type === 'brush' ? '在照片上画入选区。可叠加多笔；删除最后一笔可以重新画。'
        : '在照片上拖动重新划定选区。' + (m.type === 'linear' ? '起点是效果最强的一侧。' : '拖动区域是椭圆的外边界。');
      const toggles = node('div', 'pro-mask-toggles');
      toggles.append(toggle('启用调整', m.enabled, enabled => replace({ enabled })), toggle('反选', m.invert, invert => replace({ invert })));
      const actions = node('div', 'pro-mask-actions');
      if (m.type === 'brush') {
        const undo = button('删除最后一笔', () => {
          const shape = current().shape;
          if (!shape.strokes.length) return;
          replace({ shape: { ...shape, strokes: shape.strokes.slice(0, -1) } });
        });
        actions.append(undo);
      }
      actions.append(button('移除蒙版', () => {
        masks = masks.filter((_, i) => i !== selected);
        selected = Math.min(selected, masks.length - 1);
        updatePanel();
        commit();
      }));
      detail.replaceChildren(toggles, slider('曝光', 'exposure', -2, 2, .1),
        slider('饱和度', 'saturation', -100, 100, 1), slider('羽化', 'feather', 0, 100, 1),
        ...(m.type === 'brush' ? [slider('画笔大小', 'brushSize', 1, 35, 1)] : []), actions);
    }

    const overlayImage = node('canvas');
    overlayImage.width = overlayImage.height = SIZE;
    const tint = overlayImage.getContext('2d');
    const tinted = tint.createImageData(SIZE, SIZE);
    const ctx = overlay.getContext('2d');
    function refresh(force = false) {
      const m = current();
      overlay.hidden = !active || !m;
      if (overlay.hidden) {
        lastMask = null; lastWidth = lastHeight = 0;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const frame = (overlay.offsetParent || parent).getBoundingClientRect();
      const positioned = overlay.offsetParent || parent;
      overlay.style.left = (rect.left - frame.left - positioned.clientLeft + positioned.scrollLeft) + 'px';
      overlay.style.top = (rect.top - frame.top - positioned.clientTop + positioned.scrollTop) + 'px';
      overlay.style.width = rect.width + 'px';
      overlay.style.height = rect.height + 'px';
      const ratio = Math.min(2, devicePixelRatio || 1, 1024 / Math.max(rect.width, rect.height));
      const w = Math.max(1, Math.round(rect.width * ratio)), h = Math.max(1, Math.round(rect.height * ratio));
      if (!force && lastMask === m && lastWidth === w && lastHeight === h) return;
      if (overlay.width !== w) overlay.width = w;
      if (overlay.height !== h) overlay.height = h;
      ctx.clearRect(0, 0, w, h);
      lastMask = m; lastWidth = w; lastHeight = h;
      if (!showOverlay) return;
      const bytes = coverage(m, canvas.width / Math.max(1, canvas.height));
      if (lastBytes !== bytes || lastShape !== m.shape) {
        for (let i = 0; i < bytes.length; i++) {
          const j = i * 4;
          tinted.data[j] = 255; tinted.data[j + 1] = 67; tinted.data[j + 2] = 100;
          tinted.data[j + 3] = Math.round(bytes[i] * .48);
        }
        tint.putImageData(tinted, 0, 0);
        lastBytes = bytes; lastShape = m.shape;
      }
      ctx.drawImage(overlayImage, 0, 0, w, h);
      const [ax, ay] = m.shape.a, [bx, by] = m.shape.b;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5 * ratio;
      ctx.shadowColor = '#111';
      ctx.shadowBlur = 3 * ratio;
      if (m.type === 'linear') {
        ctx.beginPath();
        ctx.moveTo(ax * w, ay * h); ctx.lineTo(bx * w, by * h);
        ctx.stroke();
        for (const [x,y] of [[ax,ay],[bx,by]]) {
          ctx.beginPath(); ctx.arc(x*w,y*h,4*ratio,0,Math.PI*2); ctx.stroke();
        }
      } else if (m.type === 'radial') {
        ctx.beginPath();
        ctx.ellipse((ax+bx)*w/2,(ay+by)*h/2,Math.max(1,Math.abs(ax-bx)*w/2),Math.max(1,Math.abs(ay-by)*h/2),0,0,Math.PI*2);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    }

    function uv(event) {
      const rect = overlay.getBoundingClientRect();
      return [clip((event.clientX - rect.left) / Math.max(1, rect.width)), clip((event.clientY - rect.top) / Math.max(1, rect.height))];
    }
    overlay.addEventListener('pointerdown', event => {
      const m = current();
      if (!active || !m || smartTypes.has(m.type) || gesture || (event.button !== 0 && event.pointerType !== 'touch')) return;
      event.preventDefault();
      const start = uv(event);
      overlay.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, start, original: m.shape, points: [start] };
      if (m.type === 'brush') drawGesture(start);
    });
    function drawGesture(p) {
      const m = current(), g = gesture;
      if (!m || !g) return;
      if (m.type === 'brush') {
        const last = g.points[g.points.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= .004) {
          if (g.points.length < POINTS) g.points.push(p);
          else g.points[g.points.length - 1] = p;
        }
        replace({ shape: { ...g.original, strokes: [...g.original.strokes.slice(-(STROKES - 1)),
          { radius: m.brushSize / 100, points: [...g.points] }] } }, false);
      } else if (Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) >= .008) {
        replace({ shape: { ...g.original, a: g.start, b: p } }, false);
      }
      if (!scheduled) scheduled = requestAnimationFrame(() => { scheduled = 0; refresh(); });
    }
    let scheduled = 0;
    overlay.addEventListener('pointermove', event => { if (gesture?.id === event.pointerId) drawGesture(uv(event)); });
    overlay.addEventListener('pointerup', event => {
      if (gesture?.id !== event.pointerId) return;
      drawGesture(uv(event));
      gesture = null;
      commit();
    });
    overlay.addEventListener('pointercancel', event => {
      if (gesture?.id !== event.pointerId) return;
      const shape = gesture.original;
      gesture = null;
      replace({ shape }, false);
      refresh();
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => refresh()).observe(canvas);
    updatePanel();
    return {
      load(stored) {
        generation++; selecting=false; autoStatus.textContent='';
        masks = sanitize(stored);
        selected = masks.length ? 0 : -1;
        gesture = null;
        updatePanel();
        refresh(true);
      },
      setActive(next) {
        if (active === !!next) return;
        active = !!next;
        if (!active && selecting) { generation++; selecting=false; autoStatus.textContent=''; updatePanel(); }
        if (!active && gesture) {
          replace({ shape: gesture.original }, false);
          gesture = null;
        }
        refresh(true);
      },
      refresh
    };
  };
})();
