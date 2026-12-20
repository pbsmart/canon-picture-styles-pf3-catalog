/* On-device landmarks and selection helpers. Vision models load only on demand. */
(() => {
  'use strict';
  const base = new URL('vendor/mediapipe-vision-0.10.21/', document.currentScript?.src || document.baseURI);
  const url = path => new URL(path, base).href;
  let runtimePromise;
  let facesPromise;
  let personPromise;
  let initQueue = Promise.resolve();
  // The Emscripten glue uses a shared entry point; initialize the tasks serially.
  function initialize(task) {
    const next = initQueue.then(task);
    initQueue = next.catch(() => {});
    return next;
  }
  const unit = x => Math.max(0, Math.min(1, x));
  const boxSize = (image, maxEdge) => {
    const width = image?.naturalWidth || image?.videoWidth || image?.width;
    const height = image?.naturalHeight || image?.videoHeight || image?.height;
    if (!(width > 0 && height > 0)) throw new TypeError('请先打开一张照片。');
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  };
  function raster(image, maxEdge) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = boxSize(image, maxEdge);
    const ctx = canvas.getContext('2d', { willReadFrequently: maxEdge <= 320 });
    if (!ctx) throw new Error('浏览器无法读取照片像素。');
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  const yieldToPaint = () => new Promise(resolve => setTimeout(resolve, 0));
  async function loadRuntime() {
    if (runtimePromise) return runtimePromise;
    runtimePromise = (async () => {
      if (!globalThis.WebAssembly || !globalThis.DecompressionStream) {
        throw new Error('此浏览器不支持本机识别，请使用手动选区。');
      }
      const vision = await import(url('vision_bundle.js'));
      const simd = await vision.FilesetResolver.isSimdSupported();
      const stem = simd ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
      const response = await fetch(url('wasm/' + stem + '.wasm.gz'), { credentials: 'same-origin' });
      if (!response.ok || !response.body) throw new Error('本机识别组件暂未加载成功。');
      // A static host can deliver .gz as a file, or decode it as an HTTP content encoding.
      const downloaded = new Uint8Array(await response.arrayBuffer());
      const packed = downloaded[0] === 31 && downloaded[1] === 139;
      const wasm = packed ? await new Response(
        new Blob([downloaded]).stream().pipeThrough(new DecompressionStream('gzip'))
      ).arrayBuffer() : downloaded.buffer;
      const magic = new Uint8Array(wasm, 0, Math.min(4, wasm.byteLength));
      if (magic.length !== 4 || magic[0] !== 0 || magic[1] !== 97 || magic[2] !== 115 || magic[3] !== 109) {
        throw new Error('本机识别组件格式无效。');
      }
      const wasmURL = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      return { vision, fileset: { wasmLoaderPath: url('wasm/' + stem + '.js'), wasmBinaryPath: wasmURL } };
    })();
    runtimePromise.catch(() => { runtimePromise = null; });
    return runtimePromise;
  }
  async function loadFaces() {
    if (!facesPromise) {
      facesPromise = initialize(async () => {
        const { vision, fileset } = await loadRuntime();
        return vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { delegate: 'CPU', modelAssetPath: url('face_landmarker.task') },
          runningMode: 'IMAGE', numFaces: 6,
          minFaceDetectionConfidence: 0.54, minFacePresenceConfidence: 0.55,
          outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false
        });
      });
      facesPromise.catch(() => { facesPromise = null; });
    }
    return facesPromise;
  }
  async function loadPerson() {
    if (!personPromise) {
      personPromise = initialize(async () => {
        const { vision, fileset } = await loadRuntime();
        return vision.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { delegate: 'CPU', modelAssetPath: url('selfie_segmenter.tflite') },
          runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true
        });
      });
      personPromise.catch(() => { personPromise = null; });
    }
    return personPromise;
  }
  async function detectFaces(image) {
    const runner = await loadFaces();
    await yieldToPaint();
    const sample = raster(image, 1152);
    const sw = sample.width, sh = sample.height;
    const results = [];
    function scan(tile, x, y, w, h) {
      const detected = runner.detect(tile).faceLandmarks || [];
      for (const raw of detected) {
        if (results.length === 6) break;
        if (raw.length !== 478 || !raw.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
        const points = raw.map(p => [unit((x + p.x * w) / sw), unit((y + p.y * h) / sh)]);
        const dimensions = [Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0])),
          Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1]))];
        const center = points[1];
        if (!results.some(prev => Math.abs(prev.center[0] - center[0]) < 0.34 * Math.max(dimensions[0], prev.dimensions[0])
          && Math.abs(prev.center[1] - center[1]) < 0.34 * Math.max(dimensions[1], prev.dimensions[1]))) {
          results.push({ points, center, dimensions });
        }
      }
    }
    scan(sample, 0, 0, sw, sh);
    // The short-range model can miss small faces in wide group photos after resize.
    // A bounded second pass uses overlapping near-square tiles with full-image coordinates.
    if (results.length < 6 && sw >= 560 && sw > sh * 1.38) {
      const tile = document.createElement('canvas');
      tile.width = Math.min(sw - 1, Math.max(Math.ceil(sw * 0.50), Math.round(sh * 1.04)));
      tile.height = sh;
      const ctx = tile.getContext('2d');
      for (const f of [0, 0.5, 1]) {
        if (results.length === 6) break;
        await yieldToPaint();
        const x = Math.round((sw - tile.width) * f);
        ctx.drawImage(sample, x, 0, tile.width, sh, 0, 0, tile.width, sh);
        scan(tile, x, 0, tile.width, sh);
      }
    }
    return results.sort((a, b) => a.center[0] - b.center[0] || a.center[1] - b.center[1]).map(p => p.points);
  }
  function pack(width, height, data, method) {
    // No confidence score is fabricated for heuristic outputs or resized masks.
    return { width, height, data, method, confidence: null };
  }
  async function personMask(image) {
    const runner = await loadPerson();
    await yieldToPaint();
    const input = raster(image, 256);
    return new Promise((resolve, reject) => {
      try {
        runner.segment(input, result => {
          try {
            const masks = result.confidenceMasks || [];
            // The pinned segmenter exposes the foreground tensor as its final confidence mask.
            const m = masks[masks.length - 1];
            if (!m) throw new Error('未取得人物选区。');
            const floats = m.getAsFloat32Array();
            const data = Uint8Array.from(floats, x => Math.round(255 * unit((x - 0.23) / 0.57)));
            resolve(pack(m.width, m.height, data, 'mediapipe-person'));
          } catch (error) { reject(error); }
        });
      } catch (error) { reject(error); }
    });
  }

  function softMask(mask, width, height) {
    const result = new Uint8Array(mask.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let sum = 0, total = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || yy >= height || xx < 0 || xx >= width) continue;
        const w = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
        sum += mask[yy * width + xx] * w;
        total += w;
      }
      result[y * width + x] = Math.round(sum / total);
    }
    return result;
  }

  function regionInputs(image) {
    const canvas = raster(image, 192);
    const width = canvas.width, height = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
  }

  function flood(width, height, start, accept) {
    const mask = new Uint8Array(width * height);
    const queue = new Int32Array(mask.length);
    let read = 0, write = 0;
    const add = (p, prev) => {
      if (!mask[p] && accept(p, prev)) {
        mask[p] = 255;
        queue[write++] = p;
      }
    };
    for (const p of start) if (p >= 0 && p < mask.length) add(p, p);
    while (read < write) {
      const p = queue[read++];
      const y = Math.floor(p / width), x = p - y * width;
      if (x > 0) add(p - 1, p);
      if (y > 0) add(p - width, p);
      if (x + 1 < width) add(p + 1, p);
      if (y + 1 < height) add(p + width, p);
    }
    return { mask, area: write };
  }

  function selectSky(image) {
    const { width, height, rgba } = regionInputs(image);
    const n = width * height;
    const strong = new Uint8Array(n), weak = new Uint8Array(n);
    // Deliberately conservative and color-based rather than semantic segmentation.
    for (let p = 0; p < n; p++) {
      const o = p * 4, r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      if (Math.floor(p / width) > height * 0.57) continue;
      const high = Math.max(r, g, b), min = Math.min(r, g, b), luma = 0.213 * r + 0.715 * g + 0.072 * b;
      const blue = b > r + 15 && b > g - 2 && g > r + 4 && luma > 70;
      if (blue) { strong[p] = 1; weak[p] = 1; }
      else if (luma > 157 && high - min < 32 && b >= r - 6) weak[p] = 1;
    }
    const hits = flood(width, height, Array.from({ length: width }, (_, x) => x), p => weak[p] > 0);
    let skyPixels = 0;
    for (let p = 0; p < n; p++) if (hits.mask[p] && strong[p]) skyPixels++;
    if (skyPixels < Math.max(3, hits.area * 0.055)) {
      return pack(width, height, new Uint8Array(n), 'sky-color-approx');
    }
    return pack(width, height, softMask(hits.mask, width, height), 'sky-color-approx');
  }

  function subjectByColor(image, seed) {
    const { width, height, rgba } = regionInputs(image);
    const explicit = Array.isArray(seed) && seed.length >= 2 && seed.every(Number.isFinite);
    const x = Math.min(width - 1, Math.max(0, Math.round((explicit ? unit(seed[0]) : 0.5) * (width - 1))));
    const y = Math.min(height - 1, Math.max(0, Math.round((explicit ? unit(seed[1]) : 0.5) * (height - 1))));
    const p0 = y * width + x;
    const rgb = [0, 0, 0];
    let total = 0;
    for (let qy = Math.max(0, y - 1); qy <= Math.min(height - 1, y + 1); qy++)
      for (let qx = Math.max(0, x - 1); qx <= Math.min(width - 1, x + 1); qx++) {
        const p = (qy * width + qx) * 4;
        for (let k = 0; k < 3; k++) rgb[k] += rgba[p + k];
        total++;
      }
    for (let k = 0; k < 3; k++) rgb[k] /= total;
    const dist = (r, g, b) => Math.sqrt(0.29 * r * r + 0.50 * g * g + 0.21 * b * b);
    const hits = flood(width, height, [p0], (p, prev) => {
      if (p === p0) return true;
      const i = p * 4, j = prev * 4;
      return dist(rgba[i] - rgb[0], rgba[i + 1] - rgb[1], rgba[i + 2] - rgb[2]) < (explicit ? 42 : 30) &&
        dist(rgba[i] - rgba[j], rgba[i + 1] - rgba[j + 1], rgba[i + 2] - rgba[j + 2]) < 23;
    });
    if (!explicit && (hits.area < width * height * 0.007 || hits.area > width * height * 0.78)) {
      return pack(width, height, new Uint8Array(width * height), 'subject-color-approx');
    }
    return pack(width, height, softMask(hits.mask, width, height), 'subject-color-approx');
  }

  async function selectRegion(image, kind, seed) {
    if (kind === 'person') return personMask(image);
    if (kind === 'sky') return selectSky(image);
    if (kind !== 'subject') throw new TypeError('无法识别该选区类型。');
    if (!seed) {
      try {
        const result = await personMask(image);
        let area = 0;
        for (const x of result.data) if (x > 160) area++;
        const f = area / result.data.length;
        if (f >= 0.025 && f <= 0.84) return result;
      } catch (_) { /* Preserve a bounded local fallback without model access. */ }
    }
    return subjectByColor(image, seed);
  }
  window.PhotoVision = Object.freeze({ detectFaces, selectRegion });
})();
