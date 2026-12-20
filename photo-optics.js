/* Manual optical correction, rendered in the browser before the final crop. */
(() => {
  'use strict';

  const ITEMS = [
    ['distortion', '镜头畸变', -100, 100, '调整直线向外鼓或向内收的程度，适合手动校正桶形、枕形畸变。'],
    ['vertical', '垂直透视', -100, 100, '矫正仰拍或俯拍时建筑垂直线的汇聚。'],
    ['horizontal', '水平透视', -100, 100, '矫正从侧面拍摄造成的梯形。'],
    ['defringe', '去紫边', 0, 100, '重点压低较强边缘附近的紫色或洋红色晕。强度过高也可能影响真实紫色。'],
    ['peripheral', '边缘亮度校正', 0, 100, '提亮靠近画面边角的区域，缓解镜头失光，不等同于创意暗角。']
  ];
  const DEFAULTS = Object.freeze(Object.fromEntries(ITEMS.map(([key]) => [key, 0])));
  const shaders = {
    vertex: [
      '#version 300 es',
      'out vec2 vUV;',
      'void main(){',
      '  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));',
      '  vUV = vec2(p.x, 1.0-p.y);',
      '  gl_Position = vec4(2.0*p-1.0,0.0,1.0);',
      '}'
    ].join('\n'),
    fragment: [
      '#version 300 es',
      'precision highp float;',
      'in vec2 vUV;',
      'out vec4 outColor;',
      'uniform sampler2D uSource;',
      'uniform vec3 uGeometry;', // inverse radial coefficient, horizontal/vertical projective terms
      'uniform vec2 uAspect;',
      'uniform vec2 uTexel;',
      'uniform vec2 uColor;', // defringe strength, peripheral EV
      'uniform float uScale;',
      'const vec3 LUMA = vec3(0.2126,0.7152,0.0722);',
      'vec3 unpremul(vec4 c) { return c.a>1e-5?c.rgb/c.a:vec3(0.0); }',
      'vec3 linearize(vec3 c) { return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),c)); }',
      'vec3 encode(vec3 c) { return mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c)); }',
      'void main(){',
      '  vec2 p = (vUV*2.0-1.0)*uScale;',
      '  p /= 1.0 + dot(p,uGeometry.yz);',
      '  vec2 physical = p*uAspect;',
      '  float r2 = dot(physical,physical);',
      '  p *= 1.0 + uGeometry.x*r2;',
      '  vec2 uv = clamp(p*0.5+0.5,uTexel*0.5,vec2(1.0)-uTexel*0.5);',
      '  vec4 center = texture(uSource,uv);',
      '  vec3 rgb = unpremul(center);',
      '  if(uColor.x>0.0){',
      '    float purp = min(rgb.r,rgb.b)-rgb.g;',
      '    float hue = 1.0-smoothstep(0.17,0.49,abs(rgb.r-rgb.b));',
      '    float chroma = smoothstep(0.035,0.24,purp)*hue;',
      '    if(chroma>0.0){',
      '      float y = dot(rgb,LUMA);',
      '      vec2 stepUV = uTexel*2.0;',
      '      float edge = max(abs(dot(unpremul(texture(uSource,uv+vec2(stepUV.x,0.0))),LUMA)-y),',
      '                       abs(dot(unpremul(texture(uSource,uv-vec2(stepUV.x,0.0))),LUMA)-y));',
      '      edge = max(edge,max(abs(dot(unpremul(texture(uSource,uv+vec2(0.0,stepUV.y))),LUMA)-y),',
      '                          abs(dot(unpremul(texture(uSource,uv-vec2(0.0,stepUV.y))),LUMA)-y)));',
      '      if(edge < 0.28){',
      '        stepUV *= 2.0;',
      '        edge = max(edge,max(abs(dot(unpremul(texture(uSource,uv+vec2(stepUV.x,0.0))),LUMA)-y),',
      '                            abs(dot(unpremul(texture(uSource,uv-vec2(stepUV.x,0.0))),LUMA)-y)));',
      '        edge = max(edge,max(abs(dot(unpremul(texture(uSource,uv+vec2(0.0,stepUV.y))),LUMA)-y),',
      '                            abs(dot(unpremul(texture(uSource,uv-vec2(0.0,stepUV.y))),LUMA)-y)));',
      '      }',
      '      rgb = mix(rgb,vec3(y), uColor.x * chroma * smoothstep(0.055,0.28,edge)*0.9);',
      '    }',
      '  }',
      '  if(uColor.y>0.0){',
      '    vec2 edge = (uv*2.0-1.0)*uAspect;',
      '    float fade = pow(clamp(dot(edge,edge),0.0,1.0),1.25);',
      '    rgb = encode(clamp(linearize(rgb)*exp2(uColor.y*fade),0.0,1.0));',
      '  }',
      '  outColor = vec4(clamp(rgb,0.0,1.0)*center.a,center.a);',
      '}'
    ].join('\n')
  };

  function normalize(values) {
    return Object.fromEntries(ITEMS.map(([key,,min,max]) => {
      const n = Number(values?.[key]);
      return [key, Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n))) : 0];
    }));
  }

  let renderer;
  function gpu() {
    if (renderer && !renderer.gl.isContextLost()) return renderer;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha:true, premultipliedAlpha:true, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:false
    });
    if (!gl) throw new Error('镜头校正需要 WebGL 2。');
    if ('drawingBufferColorSpace' in gl) gl.drawingBufferColorSpace = 'srgb';
    if ('unpackColorSpace' in gl) gl.unpackColorSpace = 'srgb';
    function shader(type, code) {
      const programShader = gl.createShader(type);
      gl.shaderSource(programShader, code);
      gl.compileShader(programShader);
      if (!gl.getShaderParameter(programShader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(programShader);
        gl.deleteShader(programShader);
        throw new Error(log || '镜头校正着色器编译失败。');
      }
      return programShader;
    }
    const vertex = shader(gl.VERTEX_SHADER, shaders.vertex);
    const fragment = shader(gl.FRAGMENT_SHADER, shaders.fragment);
    const program = gl.createProgram();
    gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
    gl.deleteShader(vertex); gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(log || '镜头校正着色器链接失败。');
    }
    const tex = gl.createTexture();
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const location = Object.fromEntries(['uSource','uGeometry','uAspect','uTexel','uColor','uScale'].map(n => [n,gl.getUniformLocation(program,n)]));
    gl.uniform1i(location.uSource, 0);
    renderer = {canvas,gl,program,tex,location,width:0,height:0};
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      if (renderer?.canvas === canvas) renderer = undefined;
    });
    return renderer;
  }

  function output(source, values, options = {}) {
    const v = normalize(values);
    if (!Object.values(v).some(Boolean)) return source;
    const w = source?.width, h = source?.height;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error('未找到可校正的图像。');
    const state = gpu();
    const {canvas, gl, tex, location} = state;
    if (w > gl.getParameter(gl.MAX_TEXTURE_SIZE) || h > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('镜头校正图像超出设备的纹理尺寸限制。');
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const geometry = [v.distortion / 100 * 0.33, v.horizontal / 100 * 0.27, v.vertical / 100 * 0.27];
    // For p in [-s,s]^2, each denominator is >= 1-s*(|hx|+|vy|).
    // Bound positive radial expansion by 1+k after projective normalization.
    // This conservative auto-fit prevents transparent wedges in opaque photos.
    const scale = 1 / (1 + Math.max(0, geometry[0]) + Math.abs(geometry[1]) + Math.abs(geometry[2]));
    const diagonal = Math.hypot(w,h);
    gl.viewport(0,0,w,h);
    gl.useProgram(state.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (state.width !== w || state.height !== h) {
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      state.width = w; state.height = h;
    } else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
    const uploadError = gl.getError();
    if (uploadError !== gl.NO_ERROR || gl.isContextLost() || gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) {
      state.width = 0; state.height = 0;
      throw new Error('设备未能分配镜头校正图像。请尝试较小尺寸。');
    }
    gl.uniform3fv(location.uGeometry, geometry);
    gl.uniform2f(location.uAspect, w/diagonal,h/diagonal);
    gl.uniform2f(location.uTexel, 1/w,1/h);
    gl.uniform2f(location.uColor,v.defringe/100,v.peripheral/100*1.5);
    gl.uniform1f(location.uScale,scale);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('镜头校正绘制失败。');
    const target = options.canvas instanceof HTMLCanvasElement && options.canvas !== source
      ? options.canvas : document.createElement('canvas');
    if (target.width !== w) target.width = w;
    if (target.height !== h) target.height = h;
    const context = target.getContext('2d',{colorSpace:'srgb'});
    if (!context) throw new Error('无法创建镜头校正画布。');
    context.save();
    context.setTransform(1,0,0,1,0,0);
    context.globalCompositeOperation = 'copy';
    context.globalAlpha = 1;
    context.drawImage(canvas,0,0);
    context.restore();
    return target;
  }

  function create({mount, change}) {
    let state = {...DEFAULTS};
    const root = document.createElement('section');
    root.className = 'photo-optics';
    root.setAttribute('aria-label', '镜头与透视');
    const title = document.createElement('h2');
    title.textContent = '镜头与透视';
    const intro = document.createElement('p');
    intro.className = 'fine';
    intro.textContent = '手动校正，不读取镜头配置。几何调整会自动收进画框，避免出现空白边缘。';
    root.append(title, intro);
    const rows = new Map();
    for (const [key,label,min,max,help] of ITEMS) {
      const row = document.createElement('div');
      row.className = 'photo-optics-row';
      const caption = document.createElement('label');
      caption.textContent = label;
      caption.htmlFor = 'photo-optics-' + key;
      caption.title = help;
      const readout = document.createElement('output');
      readout.setAttribute('for', caption.htmlFor);
      readout.setAttribute('aria-hidden','true');
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'quiet photo-optics-reset';
      reset.textContent = '恢复';
      reset.setAttribute('aria-label','恢复' + label + '默认值');
      const input = document.createElement('input');
      input.id = caption.htmlFor;
      input.type = 'range';
      input.min = String(min); input.max = String(max); input.step = '1';
      input.title = help;
      row.append(caption,readout,reset,input);
      root.append(row);
      rows.set(key,{input,readout,reset,min,max});
      input.addEventListener('input', () => {
        state = {...state,[key]:Number(input.value)};
        sync();
        change?.({...state});
      });
      reset.addEventListener('click', () => {
        if (!state[key]) return;
        state = {...state,[key]:0};
        sync();
        change?.({...state});
      });
    }
    const resetAll = document.createElement('button');
    resetAll.className = 'quiet photo-optics-reset-all';
    resetAll.type = 'button';
    resetAll.textContent = '恢复全部校正';
    resetAll.addEventListener('click',() => {
      state = {...DEFAULTS};
      sync();
      change?.({...state});
    });
    root.append(resetAll);
    function sync() {
      for (const [key,{input,readout,reset,min,max}] of rows) {
        const value = state[key];
        input.value = String(value);
        input.style.setProperty('--range-progress', (value-min)/(max-min)*100 + '%');
        readout.textContent = (value>0 && min<0 ? '+' : '') + value;
        reset.setAttribute('aria-disabled',String(value===0));
      }
      resetAll.setAttribute('aria-disabled',String(!Object.values(state).some(Boolean)));
    }
    mount.replaceChildren(root);
    sync();
    return {load(next){state=normalize(next);sync();}};
  }

  window.PhotoOptics = Object.freeze({normalize,output});
  window.createPhotoOptics = create;
})();
