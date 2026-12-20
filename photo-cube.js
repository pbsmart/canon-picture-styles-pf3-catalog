/* Browser-local 3D .cube I/O. File order: red index fastest. */
(() => {
  'use strict';
  const N = 33, LEN = N ** 3 * 3, LIMIT = 16 * 1024 ** 2, MAX = 65;
  const cache = new WeakMap(), decodedCache = new WeakMap();
  const bound = (x,a=0,b=1) => Math.max(a, Math.min(b, x));
  const num = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const titleOf = text => String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
  function parse(text) {
    if (typeof text !== 'string' || text.length > LIMIT) throw Error('LUT 文件不得超过 16 MB。');
    let size = 0, title = '', min = [0,0,0], max = [1,1,1], data, offset = 0, row = 0;
    const seen = new Set();
    for (const line of text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/)) {
      row++;
      const raw = line.trim();
      if (!raw || raw.startsWith('#')) continue;
      if (/^TITLE(?:\s|$)/i.test(raw)) {
        const m = /^TITLE\s+"([^"]*)"\s*(?:#.*)?$/i.exec(raw);
        if (!m || offset || seen.has('TITLE')) throw Error('第 ' + row + ' 行 TITLE 无效。');
        seen.add('TITLE'); title = titleOf(m[1]); continue;
      }
      const tokens = raw.split('#', 1)[0].trim().split(/\s+/);
      const k = tokens[0].toUpperCase();
      const nums = (parts, count) => {
        const values = parts.map(x => num.test(x) ? Number(x) : NaN);
        if (values.length !== count || !values.every(Number.isFinite)) throw Error('第 ' + row + ' 行的数字不正确。');
        return values;
      };
      if (k.startsWith('LUT_1D')) throw Error('仅支持纯 3D .cube，不支持 1D 或 1D+3D LUT。');
      if (['LUT_3D_SIZE','DOMAIN_MIN','DOMAIN_MAX','LUT_3D_INPUT_RANGE'].includes(k)) {
        if (offset || seen.has(k)) throw Error(k + ' 必须在采样数据之前，且只能出现一次。');
        seen.add(k);
        if (seen.has('LUT_3D_INPUT_RANGE') && (seen.has('DOMAIN_MIN') || seen.has('DOMAIN_MAX'))) throw Error('不能同时指定两种输入范围。');
        if (k === 'LUT_3D_SIZE') {
          [size] = nums(tokens.slice(1),1);
          if (!Number.isInteger(size) || size < 2 || size > MAX) throw Error('三维 LUT 支持 2–65 格。');
          data = new Float64Array(size ** 3 * 3);
        } else if (k === 'DOMAIN_MIN') min = nums(tokens.slice(1),3);
        else if (k === 'DOMAIN_MAX') max = nums(tokens.slice(1),3);
        else {
          const [lo,hi] = nums(tokens.slice(1),2);
          min = [lo,lo,lo]; max = [hi,hi,hi];
        }
        continue;
      }
      if (!data || offset >= data.length) throw Error('采样数不符合 LUT_3D_SIZE。');
      data.set(nums(tokens,3), offset);
      offset += 3;
    }
    if (!data || offset !== data.length) throw Error('三维 LUT 缺少采样数据。');
    if (!min.every((x,i) => Number.isFinite(max[i]-x) && max[i]>x)) throw Error('输入范围必须由小到大。');
    return {size,title,min,max,data};
  }
  function resample({size,min,max,data}) {
    const out = new Uint8Array(LEN);
    const weights = min.map((lo,a) => Array.from({length:N},(_,i) => {
      const t = bound((i/(N-1)-lo)/(max[a]-lo)) * (size-1);
      const k = Math.min(size-2, Math.floor(t));
      return [k,t-k];
    }));
    let k = 0;
    for (const [b,fb] of weights[2]) for (const [g,fg] of weights[1]) for (const [r,fr] of weights[0]) {
      const ix = (r+size*(g+size*b))*3;
      // Tetrahedral interpolation while converting sample grids.
      const order = [[fr,3],[fg,3*size],[fb,3*size*size]].sort((a,b) => b[0]-a[0]);
      let [w0,w1,w2,w3] = [1-order[0][0],order[0][0]-order[1][0],order[1][0]-order[2][0],order[2][0]];
      const i1=ix+order[0][1], i2=i1+order[1][1], i3=i2+order[2][1];
      for (let c=0;c<3;c++) out[k++] = Math.round(255*bound(data[ix+c]*w0+data[i1+c]*w1+data[i2+c]*w2+data[i3+c]*w3));
    }
    return out;
  }
  function fromText(text,fallback) {
    const parsed = parse(text), bytes = resample(parsed);
    let encoded = '';
    for (let i=0;i < bytes.length;i+=4096) encoded += String.fromCharCode(...bytes.subarray(i,i+4096));
    return {version:1,title:titleOf(parsed.title||fallback)||'自定义 LUT',data:btoa(encoded)};
  }
  function readBytes(state) {
    if (!state || state.version !== 1 || typeof state.data !== 'string' || state.data.length !== LEN/3*4) return null;
    const memo=decodedCache.get(state);
    if (memo?.data === state.data) return memo.bytes;
    try {
      const decoded=atob(state.data);
      if (decoded.length !== LEN) return null;
      const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));
      decodedCache.set(state,{data:state.data,bytes});
      return bytes;
    } catch (_) { return null; }
  }
  function texture(engine,state) {
    if (!engine?.gl || engine.gl.isContextLost() || !engine.program) return null;
    const memo=cache.get(engine);
    if (memo?.data === state?.data) return memo?.tex || null;
    const bytes=readBytes(state);
    if (!bytes) return null;
    const tex=engine._upload3DTexture(bytes,N);
    if (!tex || engine.gl.getError() !== engine.gl.NO_ERROR) {
      if (tex) engine.gl.deleteTexture(tex);
      return null;
    }
    if (memo?.tex) engine.gl.deleteTexture(memo.tex);
    cache.set(engine,{data:state.data,tex});
    return tex;
  }
  function makeInput() {
    const c=document.createElement('canvas'); c.width=N; c.height=N*N;
    const ctx=c.getContext('2d',{colorSpace:'srgb'}), pixels=ctx.createImageData(N,N*N);
    const input=Array.from({length:N},(_,i)=>Math.round(i*255/(N-1)));
    let j=0;
    for (const b of input) for (const g of input) for (const r of input) {
      pixels.data[j++]=r; pixels.data[j++]=g; pixels.data[j++]=b; pixels.data[j++]=255;
    }
    ctx.putImageData(pixels,0,0);
    return c;
  }
  async function bake(settings, base=new URL('.',location.href)) {
    if (!settings) throw Error('请先打开一张照片。');
    const value=k=>Number.isFinite(settings[k])?settings[k]:0;
    const preset=window.CANON_PRESETS?.find(p=>p.id===settings.styleId);
    const title=titleOf(settings.cube?.title||preset?.name||'EOS Photo Studio');
    const ascii=title.replace(/[^\x20-\x7e]|["\\]/g,'').trim()||'EOS Photo Studio';
    const lines=['TITLE "'+ascii+'"','# sRGB, display-encoded RGB. Global color only.',
      '# Spatial edits, noise filters, optics and portrait tools are not included.',
      'LUT_3D_SIZE '+N,'DOMAIN_MIN 0 0 0','DOMAIN_MAX 1 1 1'];
    const strength=Number.isFinite(settings.strength)?bound(settings.strength/100):1;
    const basic=[value('exposure'),value('warmth')/50,value('contrast')/50];
    const extras=Object.fromEntries(['highlights','shadows','whites','blacks','tint','saturation','vibrance','dehaze'].map(k=>[k,value(k)/100]));
    const tonal=settings.tonal;
    const hasTone=Object.values(tonal?.hsl||{}).some(v=>Array.isArray(v)&&v.some(n=>n!==0)) ||
      Object.values(tonal?.curve||{}).some(v=>Array.isArray(v)&&v.some(p=>Math.abs(p[0]-p[1])>1e-8));
    if (((!settings.cube&&!preset)||!strength) && !basic.some(Boolean) && !Object.values(extras).some(Boolean) && !hasTone) {
      const v=Array.from({length:N},(_,i)=>(i/(N-1)).toFixed(8));
      for(const b of v)for(const g of v)for(const r of v)lines.push(r+' '+g+' '+b);
      return {title,text:lines.join('\n')+'\n'};
    }
    const engine=new window.LutEngine();
    try {
      if(!engine.isSupported||!engine.program||!engine.gl||engine.gl.isContextLost()) throw Error('需要 WebGL 2 才能烘焙此风格。');
      let tex=engine.identityLutTexture;
      if(settings.cube&&strength) {
        tex=texture(engine,settings.cube);
        if(!tex)throw Error('自定义 LUT 不可读。');
      } else if(preset&&strength) {
        const uri=new URL(preset.lut,base);
        if(uri.origin!==base.origin||!uri.pathname.startsWith(base.pathname))throw Error('不支持外站风格路径。');
        tex=await engine.getLutTexture(uri.href);
        if(tex===engine.identityLutTexture)throw Error('当前风格资源未成功加载。');
      }
      engine.adjustments=basic;
      engine.extraAdjustments=extras;
      engine.tonalSettings=tonal;
      engine.setImage(makeInput());
      const c=document.createElement('canvas'); c.width=N; c.height=N*N;
      const worked=engine.renderTo2DCanvas(c,tex,{intensity:(settings.cube||preset)?strength:0,splitEnabled:false,showBefore:false});
      if (!worked || engine.gl.isContextLost() || engine.gl.getError()!==engine.gl.NO_ERROR) throw Error('当前颜色无法导出。');
      const data=c.getContext('2d').getImageData(0,0,N,N*N).data;
      const v=Array.from({length:256},(_,i)=>(i/255).toFixed(8));
      for(let i=0;i<data.length;i+=4)lines.push(v[data[i]]+' '+v[data[i+1]]+' '+v[data[i+2]]);
      return {title,text:lines.join('\n')+'\n'};
    } finally { engine.gl?.getExtension('WEBGL_lose_context')?.loseContext(); }
  }
  function create({mount,getCurrentSettings,change}) {
    if (!mount) return {load(){},refresh(){}};
    const make=(tag,text='',cls='')=>{const node=document.createElement(tag);node.textContent=text;node.className=cls;return node;};
    const button=(label,cls='')=>{const node=make('button',label,cls);node.type='button';return node;};
    const panel=make('section','','photo-cube-tools');
    const active=make('p','','photo-cube-active'), row=make('div','','photo-cube-actions');
    const pick=button('导入 .cube'), remove=button('移除','quiet'), output=button('导出全局色彩 .cube','primary');
    const input=make('input');input.type='file';input.accept='.cube';input.hidden=true;
    const link=make('a','下载已生成的 .cube','text-link');link.hidden=true;
    const status=make('p','','fine photo-cube-status');status.setAttribute('role','status');
    row.append(pick,remove);
    panel.append(make('p','STYLE / LUT','eyebrow'),make('h2','自定义 3D LUT'),
      make('p','只支持 2–65 格的纯 3D .cube。自定义 LUT 只应用于当前照片的大图和导出，不改变风格网格。','fine'),
      active,input,row,make('p','导出为 33 格 sRGB 全局色彩映射；裁剪、蒙版、美颜、降噪、锐化、清晰度、暗角和颗粒不会写入 LUT。保留遮罩等完整效果，请导出照片。','fine'),
      output,link,status);
    mount.replaceChildren(panel);
    let current=null,busy=false,ticket=0,url=null;
    function say(text,error=false) {status.textContent=text;status.classList.toggle('is-error',error);}
    function clearLink() {
      link.hidden=true;link.removeAttribute('href');
      if(url){const old=url;url=null;setTimeout(()=>URL.revokeObjectURL(old),60000);}
    }
    function refresh() {
      active.textContent=current?'当前启用：'+(titleOf(current.title)||'自定义 LUT'):'未使用自定义 LUT';
      pick.disabled=output.disabled=busy;
      remove.disabled=!current||busy;
    }
    function load(state) {
      if(current?.data===state?.data && current?.title===state?.title) return;
      ticket++; current=readBytes(state)?state:null; clearLink(); say(''); refresh();
    }
    pick.addEventListener('click',()=>input.click());
    input.addEventListener('change',async()=>{
      const file=input.files?.[0];input.value='';
      if(!file||busy)return;
      const op=++ticket;busy=true;clearLink();refresh();say('正在本机读取 LUT…');
      try {
        if(!/\.cube$/i.test(file.name)||file.size>LIMIT)throw Error('请选择不超过 16 MB 的 .cube。');
        const state=fromText(await file.text(),file.name.replace(/\.cube$/i,''));
        if(op!==ticket)return;
        current=state;change(state);say('已导入。请在大图查看变化。');
      } catch(e) {if(op===ticket)say(e.message||'无法读取 LUT。',true);}
      finally {busy=false;refresh();}
    });
    remove.addEventListener('click',()=>{ticket++;current=null;clearLink();change(null);say('已移除自定义 LUT。');refresh();});
    output.addEventListener('click',async()=>{
      if(busy)return;
      const settings=getCurrentSettings();
      if(!settings){say('请先打开照片。',true);return;}
      const op=++ticket;busy=true;clearLink();refresh();say('正在本机生成 LUT…');
      try {
        const result=await bake(typeof structuredClone==='function'?structuredClone(settings):JSON.parse(JSON.stringify(settings)));
        if(op!==ticket)return;
        url=URL.createObjectURL(new Blob([result.text],{type:'text/plain'}));
        link.href=url;
        link.download=(result.title.replace(/[<>:"/\\|?*]/g,'_').slice(0,75)||'EOS Photo Studio')+' - 全局色彩.cube';
        link.hidden=false;say('已生成。如未自动下载，可点击上方链接。');link.click();
      } catch(e) {if(op===ticket)say(e.message||'无法导出 LUT。',true);}
      finally {busy=false;refresh();}
    });
    refresh();
    return {load,refresh};
  }
  window.PhotoCube={parse,resample,fromText,texture,bake,valid:state=>!!readBytes(state)};
  window.createPhotoCube=create;
})();
