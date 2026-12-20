/* One thumbnail engine shared by all visible styles. No network image input. */
(() => {
  'use strict';
  const PAGE = 36;
  const CONCURRENT = 5;
  const TEXTURES = 64;
  const ORIGINAL = { id: '', name: '原色 · 不套风格' };
  const norm = value => String(value || '').toLocaleLowerCase().normalize('NFKC');
  window.createStyleGrid = function createStyleGrid({ cards, search, category, more, count, notice, presets, assetUrl, onPick, extraFor = () => ({}) }) {
    const catalogs = new Map();
    for (const p of presets) catalogs.set(p.cat, p.catLabel);
    category.replaceChildren(new Option('全部分类', ''), ...Array.from(catalogs, pair => new Option(pair[1], pair[0])));
    const options = [ORIGINAL, ...presets].map(p => ({ p, text: norm([p.name, p.originalName, p.catLabel, p.author].join(' ')) }));
    let engine, source, config, photo;
    let revision = 0, photoRevision = 0, exposed = false, running = 0, pendingFrame = 0;
    let filtered = [], rendered = 0;
    let imageW = 1, imageH = 1;
    const items = new Map(), queue = new Set();
    const observer = window.IntersectionObserver ? new IntersectionObserver(entries => {
      if (!exposed) return;
      for (const entry of entries) {
        const task = items.get(entry.target);
        if (!task) continue;
        task.inView = entry.isIntersecting;
        if (task.inView) {
          if (!task.running && task.state !== 'ready' && task.state !== 'error') enqueue(task);
        } else {
          queue.delete(task);
          if (task.state === 'ready') {
            task.canvas.width = task.canvas.height = 1;
            showState(task, 'waiting');
          }
        }
      }
    }, { rootMargin: '250px 0px' }) : null;
    const moreObserver = window.IntersectionObserver ? new IntersectionObserver(entries => {
      if (exposed && entries.some(entry => entry.isIntersecting) && rendered < filtered.length) appendBatch();
    }, { rootMargin: '170px 0px' }) : null;

    function showState(task, state) {
      task.state = state;
      task.btn.dataset.status = state;
      task.label.textContent = state === 'error' ? '无法预览' : '等待预览';
    }

    function makeThumb(image) {
      const w = image.naturalWidth || image.width;
      const h = image.naturalHeight || image.height;
      const ratio = Math.min(1, 256 / Math.max(w, h));
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(w * ratio));
      small.height = Math.max(1, Math.round(h * ratio));
      const ctx = small.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, small.width, small.height);
      return small;
    }

    function clear() {
      revision++;
      queue.clear();
      items.clear();
      observer?.disconnect();
      moreObserver?.disconnect();
      cards.replaceChildren();
      notice.hidden = true;
      rendered = 0;
    }

    function ensureEngine() {
      if (!engine) {
        engine = new window.LutEngine();
        engine.canvas.addEventListener('webglcontextlost', () => {
          notice.textContent = '多图预览的图形资源已释放，刷新页面可恢复。';
          notice.hidden = false;
          queue.clear();
        });
      }
      if (!engine.isSupported || !engine.program || engine.gl.isContextLost()) {
        notice.textContent = '暂时无法显示多图预览，可切换到大图精调。';
        notice.hidden = false;
        return false;
      }
      if (engine.thumbVersion !== photoRevision) {
        const image = makeThumb(source);
        imageW = image.width;
        imageH = image.height;
        engine.setImage(image);
        engine.thumbVersion = photoRevision;
      }
      return true;
    }

    function enqueue(task) {
      queue.add(task);
      if (!pendingFrame) pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        pump();
      });
    }

    function pump() {
      if (!exposed || !queue.size || !source) return;
      if (!ensureEngine()) {
        for (const task of queue) showState(task, 'error');
        queue.clear();
        return;
      }
      while (running < CONCURRENT && queue.size) {
        const task = queue.values().next().value;
        queue.delete(task);
        if (!task.inView || task.revision !== revision) continue;
        task.running = true;
        running++;
        void renderTask(task);
      }
    }

    async function renderTask(task) {
      try {
        let tex = engine.identityLutTexture;
        const path = task.p.lut ? assetUrl(task.p.lut) : null;
        if (task.p.id) {
          if (!path) throw new Error('Invalid preset path');
          tex = await engine.getLutTexture(path);
          if (!tex || tex === engine.identityLutTexture) throw new Error('Invalid preset LUT');
          // Bound the GPU cache as the user scrolls through the catalog.
          engine.lutCache.delete(path);
          engine.lutCache.set(path, tex);
          while (engine.lutCache.size > TEXTURES) {
            const [key, old] = engine.lutCache.entries().next().value;
            engine.lutCache.delete(key);
            engine.gl.deleteTexture(old);
          }
        }
        if (!exposed || !task.inView || task.revision !== revision) return;
        task.canvas.width = imageW;
        task.canvas.height = imageH;
        engine.adjustments = [config.exposure, config.warmth / 50, config.contrast / 50];
        engine.extraAdjustments = extraFor(config);
        if (!engine.renderTo2DCanvas(task.canvas, tex, { intensity: task.p.id ? 1 : 0 })) {
          throw new Error('Could not render preview');
        }
        showState(task, 'ready');
      } catch (error) {
        if (task.revision === revision && task.inView) showState(task, 'error');
      } finally {
        task.running = false;
        running--;
        if (exposed && task.revision === revision && task.inView && task.state === 'waiting') enqueue(task);
        else if (queue.size && !pendingFrame) pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0;
          pump();
        });
      }
    }

    function createCard(p) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'grid-card';
      btn.dataset.styleId = p.id;
      btn.setAttribute('aria-current', String(config.styleId === p.id));
      btn.setAttribute('aria-label', p.name);
      btn.title = p.name;
      const picture = document.createElement('span');
      picture.className = 'grid-card-image';
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      canvas.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'grid-card-placeholder';
      label.setAttribute('aria-hidden', 'true');
      picture.append(canvas, label);
      const name = document.createElement('span');
      name.className = 'grid-card-label';
      name.textContent = p.name;
      btn.append(picture, name);
      btn.addEventListener('click', () => onPick(p.id));
      const task = { p, btn, canvas, label, revision, inView: false, running: false };
      showState(task, 'waiting');
      items.set(btn, task);
      return btn;
    }

    function observeMore() {
      moreObserver?.unobserve(more);
      more.hidden = rendered >= filtered.length;
      if (!more.hidden && exposed) moreObserver?.observe(more);
    }

    function appendBatch() {
      if (!source) return;
      const next = filtered.slice(rendered, rendered + PAGE).map(entry => createCard(entry.p));
      rendered += next.length;
      cards.append(...next);
      if (exposed) for (const node of next) {
        if (observer) observer.observe(node);
        else {
          const task = items.get(node);
          task.inView = true;
          enqueue(task);
        }
      }
      observeMore();
    }

    function refilter(keepLoaded = false) {
      const previousCount = keepLoaded === true ? rendered : 0;
      clear();
      if (!source) {
        more.hidden = true;
        count.textContent = '';
        return;
      }
      const q = norm(search.value.trim());
      const cat = category.value;
      filtered = options.filter(({ p, text }) => (!cat || p.cat === cat) && (!q || text.includes(q)));
      count.textContent = filtered.length + ' 项';
      if (!filtered.length) {
        notice.textContent = '没找到匹配的风格，试试其他关键词。';
        notice.hidden = false;
      }
      appendBatch();
      while (rendered < Math.min(previousCount, filtered.length)) appendBatch();
    }

    function setPhoto(id, image, settings) {
      const changed = id !== photo || image !== source;
      if (changed) photoRevision++;
      const rerender = changed || !config || ['exposure', 'warmth', 'contrast', ...Object.keys(extraFor(settings))].some(key => config[key] !== settings[key]);
      photo = id;
      source = image;
      config = { ...settings };
      if (rerender) refilter(!changed);
      else {
        for (const task of items.values()) task.btn.setAttribute('aria-current', String(config.styleId === task.p.id));
      }
    }

    function setVisible(visible) {
      if (visible === exposed) return;
      exposed = visible;
      observer?.disconnect();
      moreObserver?.disconnect();
      if (!exposed) {
        queue.clear();
        return;
      }
      for (const [btn, task] of items) {
        if (observer) observer.observe(btn);
        else if (task.state === 'waiting') { task.inView = true; enqueue(task); }
      }
      observeMore();
    }

    search.addEventListener('input', refilter);
    category.addEventListener('change', refilter);
    more.addEventListener('click', appendBatch);
    return { setPhoto, setVisible };
  };
})();
