/* Independent, nondestructive color mixer, tone curves, and scopes. */
(() => {
  'use strict';
  const colors = [
    ['red','红','#e2605a'], ['orange','橙','#f09554'], ['yellow','黄','#e9cd65'], ['green','绿','#79c478'],
    ['aqua','青','#63c5b3'], ['blue','蓝','#7195ed'], ['purple','紫','#a38deb'], ['magenta','洋红','#da78ba']
  ];
  const channels = [['rgb','RGB'],['r','红'],['g','绿'],['b','蓝']];
  const identity = () => [[0,0],[1,1]];
  const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
  const bounded = (x,min,max,fallback=0) => Number.isFinite(x) ? clamp(x,min,max) : fallback;
  const EPS = 1/256;
  const MAX_POINTS = 12;
  const CURVE_SIZE = 512;

  function normalize(raw) {
    const hsl = Object.fromEntries(colors.map(([key]) => [key,[0,1,2].map(i=>bounded(raw?.hsl?.[key]?.[i],-100,100))]));
    const curve = Object.fromEntries(channels.map(([key]) => {
      const source = raw?.curve?.[key];
      if (!Array.isArray(source) || source.length < 2) return [key,identity()];
      const sorted = source.filter(p=>Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(p=>[bounded(p[0],0,1),bounded(p[1],0,1)]).sort((a,b)=>a[0]-b[0]);
      if (sorted.length<2) return [key,identity()];
      const result = [[0,sorted[0][0]===0 ? sorted[0][1] : 0]];
      for (const [x,y] of sorted) if (x-result.at(-1)[0]>=EPS && x<1-EPS && result.length<MAX_POINTS-1) result.push([x,y]);
      result.push([1,sorted.at(-1)[0]===1 ? sorted.at(-1)[1] : 1]);
      return [key,result];
    }));
    return {hsl,curve};
  }

  // Shape-preserving interpolation: no overshoot between the control points.
  function curveFn(points) {
    const widths = points.slice(1).map((p,i)=>p[0]-points[i][0]);
    const slopes = points.slice(1).map((p,i)=>(p[1]-points[i][1])/widths[i]);
    const tangent = points.map((_,i)=>{
      if (i===0) return slopes[0];
      if (i===points.length-1) return slopes.at(-1);
      const a=slopes[i-1],b=slopes[i];
      if (a*b<=0) return 0;
      const wa=2*widths[i]+widths[i-1],wb=widths[i]+2*widths[i-1];
      return (wa+wb)/(wa/a+wb/b);
    });
    return x=>{
      x=clamp(x,0,1);
      let i=points.findIndex(p=>p[0]>x)-1;
      if (i<0) i=points.length-2;
      const t=(x-points[i][0])/widths[i],t2=t*t,t3=t2*t;
      return clamp((2*t3-3*t2+1)*points[i][1]+(t3-2*t2+t)*widths[i]*tangent[i]+
        (-2*t3+3*t2)*points[i+1][1]+(t3-t2)*widths[i]*tangent[i+1],0,1);
    };
  }

  const engineStates = new WeakMap();
  window.PhotoTonalShader = {
    declarations: 'uniform int u_pro_hsl_on; uniform vec3 u_pro_hsl[8]; uniform int u_pro_curve_on; uniform sampler2D u_pro_curve;',
    functions: '\nvec3 photoHue(float h){return clamp(abs(fract(h + vec3(0.,.6666667,.3333333))*6.-3.)-1.,0.,1.);}\n'
      + 'vec3 photoMixer(vec3 rgb){\n'
      + '  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b)),d=hi-lo;\n'
      + '  if(d<.000001)return rgb;\n'
      + '  float h=hi==rgb.r?(rgb.g-rgb.b)/d:hi==rgb.g?2.+(rgb.b-rgb.r)/d:4.+(rgb.r-rgb.g)/d;\n'
      + '  h=fract(h/6.); float l=(hi+lo)*.5; float s=d/max(.0001,1.-abs(2.*l-1.));\n'
      + '  const float a[9]=float[9](0.,.0833333,.1666667,.3333333,.5,.6666667,.7777778,.8888889,1.);\n'
      + '  vec3 cfg=vec3(0.); for(int i=0;i<8;i++){if(h>=a[i]&&h<a[i+1]){\n'
      + '    cfg=mix(u_pro_hsl[i],u_pro_hsl[(i+1)%8],smoothstep(a[i],a[i+1],h));break;}}\n'
      + '  if(all(equal(cfg,vec3(0.))))return rgb;\n'
      + '  cfg*=smoothstep(.012,.18,d); h=fract(h+cfg.x*.125);\n'
      + '  s=clamp(s+cfg.y*(cfg.y<0.?s:1.-s),0.,1.);\n'
      + '  l=clamp(l+cfg.z*.56*(cfg.z<0.?l:1.-l),0.,1.);\n'
      + '  return clamp((photoHue(h)-.5)*(1.-abs(2.*l-1.))*s+l,0.,1.);\n'
      + '}\nvec3 photoApplyTone(vec3 rgb){\n'
      + '  if(u_pro_hsl_on==1)rgb=photoMixer(rgb);\n'
      + '  if(u_pro_curve_on==1){const float p=511./512.; const float q=.5/512.;\n'
      + '    rgb=vec3(texture(u_pro_curve,vec2(rgb.r*p+q,.5)).r,texture(u_pro_curve,vec2(rgb.g*p+q,.5)).g,texture(u_pro_curve,vec2(rgb.b*p+q,.5)).b);}\n'
      + '  return rgb;\n}\n',
    applyGLSL: 'result = photoApplyTone(result);',
    setup(engine) {
      const gl=engine.gl,p=engine.program;
      const bound=gl.getParameter(gl.ACTIVE_TEXTURE), texture=gl.createTexture();
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,2,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255,255,255,255,255]));
      gl.activeTexture(bound);
      engineStates.set(engine,{texture,
        hslOn:gl.getUniformLocation(p,'u_pro_hsl_on'),values:gl.getUniformLocation(p,'u_pro_hsl[0]'),
        curveOn:gl.getUniformLocation(p,'u_pro_curve_on'),sampler:gl.getUniformLocation(p,'u_pro_curve'),loaded:null
      });
    },
    upload(engine) {
      const state=engineStates.get(engine);
      if(!state)return;
      const gl=engine.gl;
      // Different sampler type than LUT, independent unit even on the neutral path.
      gl.uniform1i(state.sampler,4);
      const raw=engine.tonalSettings;
      if(!raw) {
        gl.uniform1i(state.hslOn,0);gl.uniform1i(state.curveOn,0);return;
      }
      if(state.loaded!==raw) {
        const parsed=normalize(raw);
        state.loaded=raw;
        state.hsl=new Float32Array(colors.flatMap(([key])=>parsed.hsl[key].map(v=>v/100)));
        state.hslEnabled=state.hsl.some(v=>v!==0);
        state.curveEnabled=Object.values(parsed.curve).some(points=>points.some(p=>p[0]!==p[1]));
        state.dirty=state.curveEnabled;
        state.curves=parsed.curve;
      }
      gl.uniform1i(state.hslOn,state.hslEnabled?1:0);
      if(state.hslEnabled)gl.uniform3fv(state.values,state.hsl);
      gl.uniform1i(state.curveOn,state.curveEnabled?1:0);
      if(!state.curveEnabled)return;
      const bound=gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE4);
      if(!state.texture){
        state.texture=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,state.texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      }else gl.bindTexture(gl.TEXTURE_2D,state.texture);
      if(state.dirty){
        const bytes=new Uint8Array(CURVE_SIZE*4);
        const composite=curveFn(state.curves.rgb);
        const filter=['r','g','b'].map(k=>curveFn(state.curves[k]));
        for(let i=0;i<CURVE_SIZE;i++){
          const v=composite(i/(CURVE_SIZE-1)),j=4*i;
          for(let c=0;c<3;c++)bytes[j+c]=Math.round(filter[c](v)*255);
          bytes[j+3]=255;
        }
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,CURVE_SIZE,1,0,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
        state.dirty=false;
      }
      gl.activeTexture(bound);
    }
  };

  const svgNS='http://www.w3.org/2000/svg';
  function plain(tag,className,text) {
    const n=document.createElement(tag);
    if(className)n.className=className;
    if(text!==undefined)n.textContent=text;
    return n;
  }
  function action(text,fn,className='quiet') {
    const node=plain('button',className,text);
    node.type='button';node.addEventListener('click',fn);return node;
  }
  function toggle(btn,state) { btn.setAttribute('aria-pressed',String(state)); }
  function svgNode(name,attrs={}) {
    const node=document.createElementNS(svgNS,name);
    Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,v));return node;
  }
  let fieldId = 0;
  function slider(label,lo,hi,fn,onReset) {
    const row=plain('div','pro-tonal-slider'),name=plain('label','',label),value=plain('output'),input=plain('input');
    input.type='range';input.min=lo;input.max=hi;input.step='1';
    input.id='pro-tonal-field-'+(++fieldId);name.htmlFor=input.id;input.setAttribute('aria-label',label);
    value.htmlFor.add(input.id);
    value.textContent='0';row.append(name,value);
    let reset;
    if(onReset){
      row.classList.add('has-reset');
      reset=action('恢复',()=>{
        if(Number(input.value)!==0)onReset();
      },'quiet pro-tonal-reset');
      reset.setAttribute('aria-label','恢复'+label+'默认值');
      row.append(reset);
    }
    row.append(input);
    const display=v=>{
      input.value=v;value.textContent=String(v);
      reset?.setAttribute('aria-disabled',String(v===0));
      input.style.setProperty('--range-progress',((v-lo)/(hi-lo)*100)+'%');
    };
    input.addEventListener('input',()=>{const v=Number(input.value);display(v);fn(v);});
    return {row,input,display};
  }

  window.createPhotoTonal=({mount,canvas,overlay,change})=>{
    if(!mount||!canvas) return {load(){},refresh(){}};
    let state=normalize(),selectedColor='red',channel='rgb',selected=0,drag=null;
    let shadow=false,highlight=false,frame=0,timer=0,pending=false,last=0;
    const send=()=>change(normalize(state));
    const section=plain('section','pro-tonal');
    section.setAttribute('aria-label','专业色调');
    const tabRow=plain('div','pro-tonal-tabs');
    const scope=plain('section','pro-tonal-panel'),mixer=plain('section','pro-tonal-panel'),curves=plain('section','pro-tonal-panel');
    const panels=[['RGB 直方图',scope],['HSL 调色',mixer],['曲线',curves]];
    let activePanel=0;
    function activate(i){
      activePanel=i;
      panels.forEach(([,p],j)=>{p.hidden=j!==i;toggle(tabRow.children[j],i===j);});
      if(i===0)refresh();
    }
    panels.forEach(([title],i)=>tabRow.append(action(title,()=>activate(i),'pro-tonal-tab')));
    section.append(tabRow,scope,mixer,curves);mount.append(section);

    const hist=plain('canvas','pro-tonal-hist'),map=plain('canvas','pro-tonal-clip-map'),info=plain('p','fine');
    hist.width=256;hist.height=112;hist.setAttribute('role','img');hist.setAttribute('aria-label','RGB 直方图');
    map.setAttribute('role','img');map.setAttribute('aria-label','阴影和高光剪切位置');
    const clipTools=plain('div','pro-tonal-actions');
    const shadowsBtn=action('死黑提示',()=>{shadow=!shadow;toggle(shadowsBtn,shadow);refresh();});
    const highlightsBtn=action('高光剪切',()=>{highlight=!highlight;toggle(highlightsBtn,highlight);refresh();});
    toggle(shadowsBtn,false);toggle(highlightsBtn,false);
    clipTools.append(shadowsBtn,highlightsBtn);
    scope.append(hist,clipTools,info,map);
    map.hidden=true;

    const swatches=plain('div','pro-tonal-swatches'),swatchButtons=new Map();
    for(const [key,name,color] of colors){
      const btn=action(name,()=>{selectedColor=key;syncHSL();},'pro-tonal-swatch');
      btn.style.setProperty('--swatch',color);
      swatchButtons.set(key,btn);swatches.append(btn);
    }
    const hslSliders=['色相','饱和度','明度'].map((label,i)=>slider(label,-100,100,v=>{
      state.hsl[selectedColor][i]=v;send();
    },()=>{
      state.hsl[selectedColor][i]=0;syncHSL();send();
    }));
    const resetHSL=action('重置当前颜色',()=>{state.hsl[selectedColor]=[0,0,0];syncHSL();send();});
    mixer.append(swatches,...hslSliders.map(x=>x.row),resetHSL,
      plain('p','fine','相邻颜色柔和过渡；低饱和的灰色不会被强行变色。'));

    function syncHSL(){
      for(const [key,button] of swatchButtons)toggle(button,key===selectedColor);
      state.hsl[selectedColor].forEach((v,i)=>hslSliders[i].display(v));
    }

    const channelRow=plain('div','pro-tonal-actions');
    const channelButtons=new Map();
    for(const[key,title] of channels){
      const btn=action(title,()=>{channel=key;selected=0;syncCurve();});
      channelButtons.set(key,btn);channelRow.append(btn);
    }
    const chart=svgNode('svg',{viewBox:'0 0 240 160',class:'pro-tonal-curve',tabindex:'0',role:'img','aria-label':'色调曲线。点击空白添加控制点，可以拖动。'});
    const xTo=x=>10+220*x,yTo=y=>150-140*y;
    for(let i=0;i<=4;i++){
      chart.append(svgNode('line',{x1:xTo(i/4),y1:10,x2:xTo(i/4),y2:150,class:'curve-grid'}));
      chart.append(svgNode('line',{x1:10,y1:yTo(i/4),x2:230,y2:yTo(i/4),class:'curve-grid'}));
    }
    chart.append(svgNode('line',{x1:10,y1:150,x2:230,y2:10,class:'curve-reference'}));
    const path=svgNode('path',{class:'curve-line',fill:'none'});
    const nodes=svgNode('g');chart.append(path,nodes);
    const pointInfo=plain('span','fine');
    const xSlider=slider('输入',0,255,v=>movePoint(v/255,null));
    const ySlider=slider('输出',0,255,v=>movePoint(null,v/255));
    const pointRow=plain('div','pro-tonal-actions');
    const prev=action('上一点',()=>{selected=Math.max(0,selected-1);syncCurve();});
    const next=action('下一点',()=>{selected=Math.min(state.curve[channel].length-1,selected+1);syncCurve();});
    const add=action('添加点',()=>{
      const points=state.curve[channel];
      let best=0;
      for(let i=1;i<points.length-1;i++)if(points[i+1][0]-points[i][0]>points[best+1][0]-points[best][0])best=i;
      const x=(points[best][0]+points[best+1][0])*.5;
      insertPoint(x,curveFn(points)(x));syncCurve();send();
    });
    const remove=action('删除点',()=>deletePoint());
    const resetCurve=action('重置当前曲线',()=>{state.curve[channel]=identity();selected=0;syncCurve();send();});
    pointRow.append(prev,next,add,remove,resetCurve);
    curves.append(channelRow,chart,pointInfo,xSlider.row,ySlider.row,pointRow,
      plain('p','fine','点击或拖动控制点，也可用输入／输出滑块微调。RGB 曲线先应用，再应用独立通道。'));

    function insertPoint(x,y){
      const points=state.curve[channel];
      if(points.length>=MAX_POINTS)return false;
      const idx=points.findIndex(p=>p[0]>x);
      if(idx<1||x-points[idx-1][0]<EPS||points[idx][0]-x<EPS)return false;
      points.splice(idx,0,[x,y]);selected=idx;return true;
    }
    function deletePoint(){
      const points=state.curve[channel];
      if(selected<1||selected>=points.length-1)return;
      points.splice(selected,1);selected=Math.min(selected,points.length-1);syncCurve();send();
    }
    function movePoint(x,y){
      const points=state.curve[channel],p=points[selected];
      if(!p)return;
      if(x!==null&&selected>0&&selected<points.length-1)p[0]=clamp(x,points[selected-1][0]+EPS,points[selected+1][0]-EPS);
      if(y!==null)p[1]=clamp(y,0,1);
      syncCurve();send();
    }
    function syncCurve() {
      const points=state.curve[channel];
      selected=clamp(selected,0,points.length-1);
      const fn=curveFn(points);
      chart.dataset.channel=channel;
      path.setAttribute('d',Array.from({length:65},(_,i)=> (i?'L':'M')+xTo(i/64)+' '+yTo(fn(i/64))).join(' '));
      nodes.replaceChildren(...points.map(([x,y],i)=>svgNode('circle',{
        cx:xTo(x),cy:yTo(y),r:i===selected?4.8:3.8,class:i===selected?'curve-point selected':'curve-point'
      })));
      for(const[key,button] of channelButtons)toggle(button,key===channel);
      pointInfo.textContent='控制点 '+(selected+1)+' / '+points.length;
      xSlider.display(Math.round(points[selected][0]*255));
      ySlider.display(Math.round(points[selected][1]*255));
      xSlider.input.disabled=selected===0||selected===points.length-1;
      prev.disabled=selected===0;next.disabled=selected===points.length-1;remove.disabled=xSlider.input.disabled;
      add.disabled=points.length>=MAX_POINTS;
    }
    function coord(e){
      const inv=chart.getScreenCTM()?.inverse();
      if(!inv)return null;
      const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(inv);
      return [clamp((pos.x-10)/220,0,1),clamp((150-pos.y)/140,0,1)];
    }
    chart.addEventListener('pointerdown',e=>{
      if(drag!==null||e.button!==0)return;
      const coordXY=coord(e);
      if(!coordXY)return;
      const [x,y]=coordXY;
      const points=state.curve[channel];
      let near=-1,best=15;
      points.forEach(([px,py],i)=>{const d=Math.hypot((x-px)*220,(y-py)*140);if(d<best){near=i;best=d;}});
      if(near>=0)selected=near;
      else if(insertPoint(x,y))send();
      else return;
      drag=e.pointerId;
      chart.setPointerCapture(drag);
      chart.focus({preventScroll:true});
      e.preventDefault();
      syncCurve();
    });
    chart.addEventListener('pointermove',e=>{if(e.pointerId===drag){const xy=coord(e);if(xy)movePoint(...xy);}});
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])chart.addEventListener(ev,e=>{if(e.pointerId===drag)drag=null;});
    chart.addEventListener('keydown',e=>{
      const p=state.curve[channel][selected];
      const delta=(e.shiftKey?8:1)/255;
      if(e.key==='ArrowLeft')movePoint(p[0]-delta,null);
      else if(e.key==='ArrowRight')movePoint(p[0]+delta,null);
      else if(e.key==='ArrowUp')movePoint(null,p[1]+delta);
      else if(e.key==='ArrowDown')movePoint(null,p[1]-delta);
      else if(e.key==='Delete'||e.key==='Backspace')deletePoint();
      else return;
      e.preventDefault();
    });

    const sample=document.createElement('canvas'),ctx=sample.getContext('2d',{willReadFrequently:true});
    function drawScope(){
      if(!ctx||!canvas.width||!canvas.height)return;
      const s=Math.min(1,192/Math.max(canvas.width,canvas.height));
      const w=Math.max(1,Math.round(canvas.width*s)),h=Math.max(1,Math.round(canvas.height*s));
      if(sample.width!==w||sample.height!==h){sample.width=w;sample.height=h;}
      ctx.clearRect(0,0,w,h);
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(canvas,0,0,w,h);
      const data=ctx.getImageData(0,0,w,h);
      const pixels=data.data,bins=Array.from({length:3},()=>new Uint32Array(64));
      let low=0,high=0,count=0;
      const mask=overlay&&(shadow||highlight)?new ImageData(w,h):null;
      for(let i=0;i<pixels.length;i+=4){
        if(!pixels[i+3])continue;
        count++;
        for(let c=0;c<3;c++)bins[c][pixels[i+c]>>2]++;
        const black=Math.max(pixels[i],pixels[i+1],pixels[i+2])<=1;
        const white=Math.max(pixels[i],pixels[i+1],pixels[i+2])>=254;
        if(black)low++;
        if(white)high++;
        if((black&&shadow)||(white&&highlight)){
          const color=black?[72,151,255]:[255,73,69];
          pixels.set(color,i);
          if(mask)mask.data.set([...color,194],i);
        }
      }
      const hs=hist.getContext('2d'),hw=hist.width,hh=hist.height;
      hs.clearRect(0,0,hw,hh);
      hs.strokeStyle='#434448';
      for(let i=0;i<=4;i++){
        const x=1+(hw-2)*i/4;hs.beginPath();hs.moveTo(x,3);hs.lineTo(x,hh-2);hs.stroke();
      }
      const peak=Math.max(1,...bins.flatMap(a=>Array.from(a))),tones=['#fa7471','#79e3a2','#79a5fa'];
      const norm=Math.log1p(peak);
      bins.forEach((values,c)=>{
        hs.strokeStyle=tones[c];hs.lineWidth=1.4;hs.beginPath();
        values.forEach((v,i)=>{
          const x=1+(hw-2)*i/(values.length-1),y=hh-3-(hh-9)*Math.log1p(v)/norm;
          hs[i?'lineTo':'moveTo'](x,y);
        });hs.stroke();
      });
      const pc=n=>count?(100*n/count).toFixed(1)+'%':'0%';
      info.textContent='近黑 '+pc(low)+' · 任一通道近白 '+pc(high)+'（抽样）';
      hist.setAttribute('aria-label','RGB 直方图，'+info.textContent);
      map.hidden=!shadow&&!highlight;
      if(!map.hidden){
        if(map.width!==w||map.height!==h){map.width=w;map.height=h;}
        map.getContext('2d').putImageData(data,0,0);
      }
      if(overlay){
        overlay.hidden=!mask;
        if(mask){
          if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;}
          overlay.getContext('2d').putImageData(mask,0,0);
        }
      }
    }
    function refresh(){
      if(!section.getClientRects().length||activePanel!==0){
        if(overlay)overlay.hidden=true;
        return;
      }
      pending=true;
      if(frame||timer)return;
      const wait=Math.max(0,110-(performance.now()-last));
      timer=setTimeout(()=>{
        timer=0;
        frame=requestAnimationFrame(()=>{
          frame=0;
          if(!pending)return;
          pending=false;last=performance.now();
          if(activePanel===0&&section.getClientRects().length)try{drawScope();}catch(_){}
        });
      },wait);
    }
    syncHSL();syncCurve();activate(0);
    return {load(settings){state=normalize(settings);selected=0;syncHSL();syncCurve();refresh();},refresh};
  };
})();
