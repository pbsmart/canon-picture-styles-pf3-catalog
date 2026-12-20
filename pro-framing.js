(() => {
  'use strict';
  const RATIOS = {'1:1': 1, '4:5': .8, '16:9': 16/9};
  const RATIO_UNITS = {'1:1':[1,1], '4:5':[4,5], '16:9':[16,9]};
  const DEFAULT = Object.freeze({ratio:'original', centerX:.5, centerY:.5, width:1, angle:0, turns:0, customRatio:0});
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const number=(v,f,a,b)=>typeof v==='number'&&Number.isFinite(v)?clamp(v,a,b):f;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  function sanitize(v) {
    v=v||{};
    return {ratio:['original','1:1','4:5','16:9','free'].includes(v.ratio)?v.ratio:DEFAULT.ratio,
      centerX:number(v.centerX,.5,0,1), centerY:number(v.centerY,.5,0,1),
      width:number(v.width,1,.05,1),angle:number(v.angle,0,-45,45),
      turns:(Math.round(number(v.turns,0,-1e5,1e5))%4+4)%4,customRatio:number(v.customRatio,0,0,20)};
  }
  function geometry(sourceW,sourceH,settings,options={}) {
    sourceW=Math.max(1,sourceW); sourceH=Math.max(1,sourceH);
    const s=sanitize(settings);
    const rotation=(s.turns*90+s.angle)*Math.PI/180;
    const co=Math.cos(rotation), si=Math.sin(rotation);
    const absC=Math.abs(co)<1e-12?0:Math.abs(co), absS=Math.abs(si)<1e-12?0:Math.abs(si);
    const bboxW=sourceW*absC+sourceH*absS, bboxH=sourceW*absS+sourceH*absC;
    const nativeRatio=s.turns%2?sourceH/sourceW:sourceW/sourceH;
    const ratio=own(RATIOS,s.ratio)?RATIOS[s.ratio]:(s.ratio==='free'&&s.customRatio>0?clamp(s.customRatio,.05,20):nativeRatio);
    const projectionX=absC+absS/ratio, projectionY=absS+absC/ratio;
    const maxW=Math.min(sourceW/projectionX,sourceH/projectionY);
    const cropW=maxW*s.width, cropH=cropW/ratio;
    const reachX=Math.max(0,(sourceW-projectionX*cropW)/2), reachY=Math.max(0,(sourceH-projectionY*cropW)/2);
    const wantX=(s.centerX-.5)*bboxW, wantY=(s.centerY-.5)*bboxH;
    const x=clamp(co*wantX+si*wantY,-reachX,reachX), y=clamp(-si*wantX+co*wantY,-reachY,reachY);
    const centerX=co*x-si*y, centerY=si*x+co*y;
    const maxEdge=number(options.maxEdge,Infinity,1,Infinity);
    const scale=Math.min(1,maxEdge/Math.max(cropW,cropH));
    // Flooring by at most one pixel avoids sampling past the accepted boundary.
    const dim=n=>Math.max(1,Math.floor(n+1e-7));
    let width=dim(cropW*scale),height=dim(cropH*scale);
    const units=RATIO_UNITS[s.ratio];
    if(units){
      const n=Math.min(Math.floor(width/units[0]),Math.floor(height/units[1]));
      if(n>0){width=n*units[0];height=n*units[1];}
    }
    return {width,height,cropW,cropH,maxW,centerX,centerY,bboxW,bboxH,rotation,ratio,sourceW,sourceH};
  }
  function output(canvas,state,options={}) {
    const g=geometry(canvas.width,canvas.height,state,options);
    if (g.width===canvas.width && g.height===canvas.height && g.rotation===0 &&
        Math.abs(g.cropW-canvas.width)<1e-7 && Math.abs(g.cropH-canvas.height)<1e-7) return canvas;
    const target=options.canvas instanceof HTMLCanvasElement && options.canvas!==canvas?options.canvas:document.createElement('canvas');
    if(target.width!==g.width)target.width=g.width;
    if(target.height!==g.height)target.height=g.height;
    const ctx=target.getContext('2d');
    if (!ctx) throw new Error('Cannot create crop output canvas');
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,g.width,g.height);
    ctx.imageSmoothingQuality='high';
    // Draw the interior rectangle, independent of the displayed crop guide/DOM geometry.
    ctx.translate(g.width/2,g.height/2);
    const drawScale=Math.max(g.width/g.cropW,g.height/g.cropH);
    ctx.scale(drawScale,drawScale);
    ctx.translate(-g.centerX,-g.centerY);
    ctx.rotate(g.rotation);
    ctx.drawImage(canvas,-canvas.width/2,-canvas.height/2);
    return target;
  }
  const el=(tag,cls)=>{const n=document.createElement(tag); if(cls)n.className=cls; return n;};
  const button=(caption,fn)=>{const n=el('button','quiet'); n.type='button'; n.textContent=caption; n.addEventListener('click',fn); return n;};
  function create({mount,overlay,canvas,area,change}) {
    let settings=sanitize(), active=false, drag=null, layout=null;
    let geometryW=0,geometryH=0;
    const panel=el('div','pro-frame-tools');
    const heading=el('h2'); heading.textContent='裁剪与拉直';
    const help=el('p','fine'); help.textContent='拖动框内移动，拖四角改变大小。框外变暗的部分不会导出。';
    const ratios=el('div','pro-frame-ratios'); ratios.setAttribute('role','group'); ratios.setAttribute('aria-label','裁剪比例');
    const ratioButtons=new Map();
    for(const [key,label] of [['original','原比例'],['1:1','1:1'],['4:5','4:5'],['16:9','16:9'],['free','自由']]) {
      const item=button(label,()=>{
        if(settings.ratio===key)return;
        const old=geometry(canvas.width,canvas.height,settings);
        set({ratio:key,centerX:.5,centerY:.5,width:1,customRatio:key==='free'?old.ratio:0});
      });
      ratioButtons.set(key,item); ratios.append(item);
    }
    function buildRange(key,label,min,max,step,defaultValue,callback) {
      const row=el('div','pro-frame-range');
      const title=el('label');title.htmlFor=key;title.textContent=label;
      const value=el('output');value.setAttribute('for',key);
      const input=el('input');input.id=key;input.type='range';input.min=min;input.max=max;input.step=step;
      const reset=button('恢复',()=>{if(reset.getAttribute('aria-disabled')!=='true')callback(defaultValue);});
      reset.classList.add('pro-frame-reset');
      reset.setAttribute('aria-label','恢复'+label+'默认值');
      input.addEventListener('input',()=>callback(Number(input.value)));
      row.append(title,value,reset,input);
      return {row,value,input,reset,defaultValue};
    }
    const manual=el('label','pro-frame-custom');
    const manualText=el('span');manualText.textContent='自定义比例';
    const manualInput=el('input');manualInput.type='text';manualInput.inputMode='decimal';manualInput.placeholder='例如 3:2';
    manual.append(manualText,manualInput);
    manualInput.addEventListener('change',()=>{
      const parts=manualInput.value.trim().replace('：',':').split(':');
      const ratio=Number(parts[0])/(parts.length===2?Number(parts[1]):1);
      if(parts.length>2||!Number.isFinite(ratio)||ratio<.05||ratio>20){
        manualInput.setCustomValidity('请输入 0.05 至 20 之间的宽高比，例如 3:2。');
        manualInput.reportValidity();
        return;
      }
      manualInput.setCustomValidity('');
      set({ratio:'free',customRatio:ratio,centerX:.5,centerY:.5});
    });
    manualInput.addEventListener('input',()=>manualInput.setCustomValidity(''));
    const size=buildRange('proFrameSize','裁剪大小',5,100,1,100,n=>set({width:n/100}));
    const angle=buildRange('proFrameAngle','拉直角度',-45,45,.1,0,n=>set({angle:n}));
    const actions=el('div','pro-frame-actions');
    const summary=el('p','fine'); summary.setAttribute('role','status');
    actions.append(button('逆时针 90°',()=>set({turns:(settings.turns+3)%4,centerX:.5,centerY:.5},true)),
      button('顺时针 90°',()=>set({turns:(settings.turns+1)%4,centerX:.5,centerY:.5},true)),
      button('恢复构图',()=>set(DEFAULT,true)));
    panel.append(heading,help,ratios,manual,size.row,angle.row,actions,summary); mount.replaceChildren(panel);
    overlay.tabIndex=0;
    overlay.setAttribute('aria-label','裁剪框，可用方向键移动，Shift 加速');
    overlay.setAttribute('aria-describedby',help.id='pro-frame-instructions');
    function resetRange(control,value,min,max,formatted) {
      control.input.value=value;control.value.textContent=formatted;
      control.input.style.setProperty('--range-progress',100*(value-min)/(max-min)+'%');
      control.reset.setAttribute('aria-disabled',String(value===control.defaultValue));
    }
    function updateControlValues() {
      for (const [key,node] of ratioButtons) node.setAttribute('aria-pressed',String(settings.ratio===key));
      resetRange(size,Math.round(settings.width*100),5,100,Math.round(settings.width*100)+'%');
      resetRange(angle,settings.angle,-45,45,(settings.angle>0?'+':'')+settings.angle.toFixed(1)+'°');
      const w=geometryW||canvas.width, h=geometryH||canvas.height;
      const g=geometry(w,h,settings);
      manual.hidden=settings.ratio!=='free';
      if(document.activeElement!==manualInput){
        const logicalRatio=String(Number(g.ratio.toFixed(4)));
        if(manualInput.value!==logicalRatio)manualInput.value=logicalRatio;
      }
      const message='裁剪尺寸 '+g.width+' × '+g.height+' 像素'+(geometryW?'':'（当前画布）');
      if(summary.textContent!==message)summary.textContent=message;
    }
    function set(delta,replace=false) {
      settings=sanitize(replace?delta:{...settings,...delta});
      updateControlValues();
      refresh();
      change({...settings});
    }
    function refresh() {
      overlay.hidden=!active;
      if(!active)return;
      const ar=area.getBoundingClientRect(), base=canvas.getBoundingClientRect();
      if(!base.width||!base.height||!canvas.width||!canvas.height)return;
      const w=base.width,h=base.height,dpr=Math.min(2,window.devicePixelRatio||1);
      overlay.style.left=(base.left-ar.left-area.clientLeft+area.scrollLeft)+'px';
      overlay.style.top=(base.top-ar.top-area.clientTop+area.scrollTop)+'px';
      overlay.style.width=w+'px'; overlay.style.height=h+'px';
      const dW=Math.max(1,Math.round(w*dpr)),dH=Math.max(1,Math.round(h*dpr));
      if(overlay.width!==dW)overlay.width=dW;
      if(overlay.height!==dH)overlay.height=dH;
      const ctx=overlay.getContext('2d'), g=geometry(canvas.width,canvas.height,settings);
      if(!ctx)return;
      const k=Math.min(w/g.bboxW,h/g.bboxH), ox=w/2, oy=h/2;
      const l=ox+(g.centerX-g.cropW/2)*k, t=oy+(g.centerY-g.cropH/2)*k;
      const cw=g.cropW*k,ch=g.cropH*k;
      layout={w,h,k,ox,oy,l,t,cw,ch,g};
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle='#0e0f10';ctx.fillRect(0,0,w,h);
      ctx.save();
      ctx.translate(ox,oy);ctx.scale(k,k);ctx.rotate(g.rotation);
      ctx.drawImage(canvas,-canvas.width/2,-canvas.height/2);
      ctx.restore();
      ctx.fillStyle='rgba(12,13,15,.62)';
      ctx.beginPath();ctx.rect(0,0,w,h);ctx.rect(l,t,cw,ch);ctx.fill('evenodd');
      ctx.strokeStyle='rgba(255,255,255,.72)';ctx.lineWidth=1;ctx.strokeRect(l,t,cw,ch);
      ctx.strokeStyle='rgba(255,255,255,.55)';
      ctx.beginPath();
      for(const fraction of [1/3,2/3]) {
        ctx.moveTo(l+cw*fraction,t);ctx.lineTo(l+cw*fraction,t+ch);
        ctx.moveTo(l,t+ch*fraction);ctx.lineTo(l+cw,t+ch*fraction);
      }
      ctx.stroke();
      ctx.strokeStyle='#f0c88e';ctx.fillStyle='#f0c88e';
      for (const [x,y] of [[l,t],[l+cw,t],[l,t+ch],[l+cw,t+ch]]) ctx.fillRect(x-3,y-3,6,6);
      updateControlValues();
    }
    function normalizedCenter(g,x,y) {
      return {centerX:.5+x/g.bboxW,centerY:.5+y/g.bboxH};
    }
    function location(event) {
      const r=overlay.getBoundingClientRect();
      return [event.clientX-r.left,event.clientY-r.top];
    }
    overlay.addEventListener('pointerdown',event=>{
      if(!layout||event.button>0)return;
      const [x,y]=location(event), a=layout;
      const corners=[[-1,-1],[1,-1],[-1,1],[1,1]];
      const radius=event.pointerType==='touch'?21:12;
      const hit=corners.find(([sx,sy])=>Math.hypot(x-a.l-(sx===1?a.cw:0),y-a.t-(sy===1?a.ch:0))<=radius);
      if(!hit && (x<a.l||x>a.l+a.cw||y<a.t||y>a.t+a.ch))return;
      event.preventDefault();
      overlay.setPointerCapture(event.pointerId);
      drag={x,y,a,hit,pointer:event.pointerId};
      overlay.classList.add('dragging');
    });
    overlay.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.pointer)return;
      const [x,y]=location(event),{a,hit}=drag;
      const dx=(x-drag.x)/a.k,dy=(y-drag.y)/a.k, g=a.g;
      if(!hit){set(normalizedCenter(g,g.centerX+dx,g.centerY+dy));return;}
      const [sx,sy]=hit;
      let ratio=g.ratio,newW;
      if(settings.ratio==='free') {
        newW=Math.max(4,g.cropW+sx*dx);
        ratio=clamp(newW/Math.max(4,g.cropH+sy*dy),.05,20);
      } else {
        newW=g.cropW+(sx*dx+sy*dy/ratio)/(1+1/(ratio*ratio));
      }
      const shape=geometry(g.sourceW,g.sourceH,{...settings,customRatio:ratio,width:1});
      newW=clamp(newW,shape.maxW*.05,shape.maxW);
      const newH=newW/ratio;
      set({...normalizedCenter(g,g.centerX+sx*(newW-g.cropW)/2,g.centerY+sy*(newH-g.cropH)/2),width:newW/shape.maxW,customRatio:settings.ratio==='free'?ratio:0});
    });
    function release(){drag=null;overlay.classList.remove('dragging');}
    overlay.addEventListener('pointerup',release);
    overlay.addEventListener('pointercancel',release);
    overlay.addEventListener('lostpointercapture',release);
    overlay.addEventListener('keydown',event=>{
      const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!move||!layout)return;
      event.preventDefault();
      const g=layout.g,d=event.shiftKey?10:1;
      set(normalizedCenter(g,g.centerX+move[0]*d/layout.k,g.centerY+move[1]*d/layout.k));
    });
    let raf=0;
    function queuedRefresh(){if(raf)return;raf=requestAnimationFrame(()=>{raf=0;refresh();});}
    if(window.ResizeObserver)new ResizeObserver(queuedRefresh).observe(area);
    window.addEventListener('resize',queuedRefresh);
    function load(value){settings=sanitize(value);updateControlValues();refresh();}
    function setActive(bool){active=Boolean(bool);overlay.hidden=!active;refresh();if(active)queuedRefresh();}
    function setSourceDimensions(width,height){geometryW=width||0;geometryH=height||0;updateControlValues();}
    load();
    return {load,refresh,setActive,setSourceDimensions};
  }
  window.PhotoFraming={geometry,output,sanitize};
  window.createPhotoFraming=create;
})();