/* Local portrait tools. Geometry is normalized in the decoded source image. */
(() => {
  'use strict';
  const MAX_FACES = 6, MAX_SPOTS = 24;
  const names = {
    smooth: '轻磨皮', redness: '淡化泛红', warmth: '肤色冷暖', brightness: '肤色提亮',
    underEye: '淡化黑眼圈', eyeLight: '眼神提亮'
  };
  const keys = Object.keys(names);
  const oval = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
  const eyeA = [33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7];
  const eyeB = [362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382];
  const browA = [70,63,105,66,107,55,65,52,53,46];
  const browB = [336,296,334,293,300,276,283,282,295,285];
  const lips = [61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];

  function limit(value, low = 0, high = 1, fallback = low) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
  }
  const adjacent = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const point = (x,y) => [limit(x),limit(y)];
  const polygon = array => (Array.isArray(array) ? array.filter(adjacent).slice(0,50).map(p => point(...p)) : []);
  const polygons = array => (Array.isArray(array) ? array.slice(0,2).map(polygon).filter(p => p.length > 2) : []);
  function controls(value) {
    return Object.fromEntries(keys.map(key=>[key,limit(value?.[key],key==='warmth'?-100:0,100,0)]));
  }
  function normalize(raw) {
    const faces = (Array.isArray(raw?.faces) ? raw.faces.slice(0,MAX_FACES).filter(v => v && typeof v === 'object') : []).map(face=>({
      contour:polygon(face.contour), eyes:polygons(face.eyes), brows:polygons(face.brows),
      mouth:polygon(face.mouth), underEyes:polygons(face.underEyes), controls:controls(face.controls)
    })).filter(v=>v.contour.length>2);
    const spots = (Array.isArray(raw?.spots) ? raw.spots.slice(0,MAX_SPOTS) : []).filter(v=>v && Number.isFinite(v.x) && Number.isFinite(v.y)).map(v=>({
      x:limit(v.x), y:limit(v.y), r:limit(v.r,.004,.075,.018),
      ...(Number.isFinite(v.sourceX)&&Number.isFinite(v.sourceY) ? {sourceX:limit(v.sourceX),sourceY:limit(v.sourceY)} : {})
    }));
    return {faces,spots};
  }
  function rect(points) {
    const xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
    const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y;
    return {x,y,w,h,cx:x+w/2,cy:y+h/2};
  }
  function ellipse(x,y,rx,ry,count=20,angle=0) {
    return Array.from({length:count},(_,i)=>{
      const t=2*Math.PI*i/count, a=Math.cos(t)*rx, b=Math.sin(t)*ry;
      return point(x+a*Math.cos(angle)-b*Math.sin(angle),y+a*Math.sin(angle)+b*Math.cos(angle));
    });
  }
  function fromLandmarks(points) {
    const mapped=ids=>polygon(ids.map(i=>{
      const p=points[i];
      return Array.isArray(p)?p:p&&[p.x,p.y];
    }));
    const contour=mapped(oval), eyes=[mapped(eyeA),mapped(eyeB)].filter(v=>v.length>2), brows=[mapped(browA),mapped(browB)].filter(v=>v.length>2), mouth=mapped(lips);
    if(contour.length<28 || eyes.length!==2 || mouth.length<10)return null;
    const face=rect(contour), lip=rect(mouth);
    const underEyes=eyes.map(eye=>{
      const e=rect(eye);
      const dx=lip.cx-e.cx,dy=lip.cy-e.cy,len=Math.hypot(dx,dy)||1;
      const step=Math.max(face.h*.05,e.h*.8);
      const d=eye[Math.floor(eye.length*.49)],a=eye[0],tilt=Math.atan2(d[1]-a[1],d[0]-a[0]);
      return ellipse(e.cx+dx/len*step,e.cy+dy/len*step,Math.max(e.w*.47,face.w*.036),Math.max(e.h*.4,face.h*.028),20,tilt);
    });
    return {contour,eyes,brows,mouth,underEyes,controls:controls()};
  }
  function manualFace(a,b) {
    const w=Math.abs(a[0]-b[0]),h=Math.abs(a[1]-b[1]);
    if(w<.025 || h<.03)return null;
    const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
    const E=(dx,dy,rx,ry)=>ellipse(x+dx*w,y+dy*h,rx*w,ry*h);
    return {
      contour:E(0,0,.5,.5), eyes:[E(-.20,-.11,.135,.057), E(.20,-.11,.135,.057)], brows:[E(-.20,-.215,.149,.043), E(.20,-.215,.149,.043)],
      mouth:E(0,.23,.226,.082),underEyes:[E(-.18,-.012,.119,.048), E(.18,-.012,.119,.048)],controls:controls()
    };
  }

  const element=(tag,name,content)=>{const el=document.createElement(tag);if(name)el.className=name;if(content)el.textContent=content;return el;};
  function button(name,action,quiet=false) {
    const el=element('button',quiet?'quiet':null,name);el.type='button';el.addEventListener('click',action);return el;
  }
  function contains(poly,x,y) {
    let inside=false;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[i],b=poly[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }
    return inside;
  }
  function create({mount,overlay,canvas,getSource,change}) {
    if(!mount||!overlay||!canvas)return {load(){},setActive(){},refresh(){}};
    const panel=element('section','portrait-tools');
    panel.setAttribute('aria-label','人像精修');
    panel.append(element('h2',null,'人像精修'),element('p','fine','轻调肤色与眼周，不改变脸型。首次识别需下载模型，照片只在本机处理。'));
    const actions=element('div','portrait-actions'), faceList=element('div','portrait-people'), sliders=element('div','portrait-edits'), repairs=element('section','portrait-repair');
    faceList.setAttribute('role','group');faceList.setAttribute('aria-label','分别调整每张脸');
    const status=element('p','fine portrait-status');status.setAttribute('role','status');
    let state=normalize(), active=false, selected=-1, editMode='idle', guides=true, generation=0, busy=false;
    let box, drag=null, cursor=null, radius=.018, selectedSpot=-1;
    const detect=button('识别照片中的人脸',async()=>{
      const source=getSource();
      if(!source||busy)return;
      const ticket=++generation;
      busy=true;syncButtons();status.textContent='正在本机识别人脸…';
      try {
        if(!window.PhotoVision?.detectFaces)throw new Error('Face detection not available');
        const result=await window.PhotoVision.detectFaces(source);
        if(ticket!==generation)return;
        const faces=result.map(fromLandmarks).filter(Boolean).sort((a,b)=>rect(a.contour).cx-rect(b.contour).cx).slice(0,MAX_FACES);
        if(!faces.length){status.textContent='没识别到人脸，可以手动框选。';return;}
        // Match prior geometry by position only, not identity or across photographs.
        const previous=new Set(state.faces);
        for(const face of faces){
          const a=rect(face.contour);
          let closest=null,dist=.08;
          for(const entry of previous){
            const b=rect(entry.contour),d=Math.hypot(a.cx-b.cx,a.cy-b.cy);
            if(d<dist){closest=entry;dist=d;}
          }
          if(closest){face.controls=controls(closest.controls);previous.delete(closest);}
        }
        // Retain manually placed regions that did not have a matching detection.
        state.faces=[...faces,...previous].slice(0,MAX_FACES);
        selected=0;editMode='idle';status.textContent='已识别 '+faces.length+' 张脸。选择人物后单独调整。';
        commit(true);
      } catch(error) {
        if(ticket===generation)status.textContent='本机识别未成功，可以手动框选人脸。';
        console.warn('[Portrait]',error);
      } finally {
        if(ticket===generation){busy=false;syncButtons();}
      }
    });
    const manual=button('手动框选',()=>{
      editMode=editMode==='manual'?'idle':'manual';drag=null;cursor=null;
      status.textContent=editMode==='manual'?'在图上拖出人脸范围。键盘可用方向键移动、Enter 定两角。':'';
      syncButtons();refresh();
      if(editMode==='manual')overlay.scrollIntoView({block:'nearest'});
    });
    const overlayToggle=button('定位提示',()=>{guides=!guides;syncButtons();refresh();},true);
    const removeFace=button('移除这张脸',()=>{
      if(selected<0)return;
      state.faces.splice(selected,1);selected=Math.min(selected,state.faces.length-1);commit(true);
    },true);
    const resetFace=button('恢复此人设置',()=>{
      if(selected<0)return;
      state.faces[selected].controls=controls();commit();
    },true);
    const faceControls=element('div','portrait-actions');
    faceControls.append(resetFace,removeFace);
    actions.append(detect,manual,overlayToggle);
    panel.append(actions,status,faceList,sliders,faceControls);

    const values={};
    for(const key of keys) {
      const min=key==='warmth'?-100:0, title=names[key];
      const line=element('div','portrait-slider'),id='portrait-'+key;
      const lab=element('label',null,title);lab.htmlFor=id;
      const out=element('output');out.htmlFor=id;
      const reset=button('恢复',()=>{if(selected<0 || state.faces[selected].controls[key]===0)return;state.faces[selected].controls[key]=0;commit();},true);
      reset.setAttribute('aria-label','恢复'+title+'默认值');
      const input=element('input');
      Object.assign(input,{type:'range',id,min:String(min),max:'100',step:'1'});
      input.addEventListener('input',()=>{if(selected<0)return;state.faces[selected].controls[key]=Number(input.value);commit();});
      line.append(lab,out,reset,input);sliders.append(line);values[key]={input,out,reset,min};
    }

    const heal=button('点按修瑕疵',()=>{
      editMode=editMode==='repair'?'idle':'repair';drag=null;cursor=null;
      status.textContent=editMode==='repair'?'在图上点按瑕疵。键盘可用方向键定位，再按 Enter。':'';
      syncButtons();refresh();
      if(editMode==='repair')overlay.scrollIntoView({block:'nearest'});
    });
    const undo=button('撤销最近一点',()=>{if(!state.spots.length)return;state.spots.pop();selectedSpot=-1;commit(true);},true);
    const removeSpot=button('移除选中点',()=>{
      if(selectedSpot<0)return;state.spots.splice(selectedSpot,1);selectedSpot=-1;commit(true);
    },true);
    const clearSpots=button('清除修复点',()=>{if(state.spots.length){state.spots=[];selectedSpot=-1;commit(true);}},true);
    const spotList=element('div','portrait-people');spotList.setAttribute('aria-label','手动修复点');
    const repairActions=element('div','portrait-actions');repairActions.append(heal,undo,removeSpot,clearSpots);
    const size=element('input');Object.assign(size,{type:'range',id:'portrait-spot-size',min:'4',max:'75',step:'1',value:'18'});
    size.addEventListener('input',()=>{radius=Number(size.value)/1000;syncRadius();refresh();});
    const sizeLabel=element('label',null,'修复范围');sizeLabel.htmlFor=size.id;
    const sizeOut=element('output');sizeOut.htmlFor=size.id;
    const radiusReset=button('恢复',()=>{radius=.018;syncRadius();refresh();},true);radiusReset.setAttribute('aria-label','恢复修复范围默认值');
    const sizeLine=element('div','portrait-slider');sizeLine.append(sizeLabel,sizeOut,radiusReset,size);
    repairs.append(element('h3',null,'手动修复'),element('p','fine','适合小痘印、斑点与灰尘；不会自动抹掉痣或雀斑。'),repairActions,sizeLine,spotList);
    panel.append(repairs);
    mount.replaceChildren(panel);
    overlay.classList.add('portrait-overlay');
    overlay.setAttribute('role','group');
    overlay.setAttribute('aria-label','人像范围和修复点定位');
    overlay.setAttribute('aria-hidden','true');

    function syncRadius(){size.value=String(Math.round(radius*1000));sizeOut.textContent=(radius*100).toFixed(1)+'%';radiusReset.setAttribute('aria-disabled',String(radius===.018));}
    function syncButtons() {
      detect.disabled=busy;detect.textContent=busy?'正在识别…':'识别照片中的人脸';
      manual.disabled=state.faces.length>=MAX_FACES && editMode!=='manual';
      manual.setAttribute('aria-pressed',String(editMode==='manual'));
      heal.setAttribute('aria-pressed',String(editMode==='repair'));
      overlayToggle.setAttribute('aria-pressed',String(guides));
      undo.disabled=clearSpots.disabled=!state.spots.length;
      removeSpot.disabled=selectedSpot<0;
      const enabled=active && (editMode!=='idle'||(guides && state.faces.length>0));
      overlay.classList.toggle('interactable',enabled);
      overlay.classList.toggle('placing',active && editMode!=='idle');
      overlay.setAttribute('aria-hidden',String(!enabled));
      overlay.tabIndex=active && editMode!=='idle'?0:-1;
    }
    function syncValues() {
      sliders.hidden=faceControls.hidden=selected<0;
      const v=state.faces[selected]?.controls || controls();
      for(const key of keys){
        const d=values[key],val=v[key];d.input.value=String(val);d.out.textContent=(val>0?'+':'')+val;
        d.reset.setAttribute('aria-disabled',String(val===0));
      }
    }
    function syncLists() {
      faceList.replaceChildren(...state.faces.map((_,i)=>{
        const el=button('人物 '+(i+1),()=>{selected=i;syncLists();syncValues();refresh();});
        el.setAttribute('aria-pressed',String(i===selected));return el;
      }));
      spotList.replaceChildren(...state.spots.map((_,i)=>{
        const el=button('点 '+(i+1),()=>{selectedSpot=selectedSpot===i?-1:i;syncLists();syncButtons();refresh();},true);
        el.setAttribute('aria-pressed',String(i===selectedSpot));return el;
      }));
    }
    function commit(lists=false) {
      if(lists)syncLists();
      syncValues();syncButtons();refresh();change(normalize(state));
    }
    function path(ctx,poly){
      if(poly.length<3)return;
      ctx.beginPath();
      poly.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](p[0]*box.w,p[1]*box.h));
      ctx.closePath();
    }
    function refresh() {
      overlay.hidden=!active;
      if(!active)return;
      const base=canvas.getBoundingClientRect(),target=overlay.offsetParent || overlay.parentElement;
      if(!target||!base.width||!base.height)return;
      const root=target.getBoundingClientRect(), dpr=Math.min(2,window.devicePixelRatio||1);
      box={w:base.width,h:base.height};
      overlay.style.left=(base.left-root.left-target.clientLeft+target.scrollLeft)+'px';
      overlay.style.top=(base.top-root.top-target.clientTop+target.scrollTop)+'px';
      overlay.style.width=box.w+'px';overlay.style.height=box.h+'px';
      const w=Math.max(1,Math.round(box.w*dpr)),h=Math.max(1,Math.round(box.h*dpr));
      if(overlay.width!==w)overlay.width=w;if(overlay.height!==h)overlay.height=h;
      const ctx=overlay.getContext('2d');if(!ctx)return;
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,box.w,box.h);
      if(guides)state.faces.forEach((face,i)=>{
        const b=rect(face.contour);ctx.strokeStyle=i===selected?'#ffd197':'#ffffff9f';ctx.lineWidth=i===selected?1.7:1;path(ctx,face.contour);ctx.stroke();
        ctx.fillStyle=i===selected?'#ffd197':'#f3f3f3';ctx.fillRect(b.x*box.w,b.y*box.h-12,18,16);ctx.fillStyle='#17181a';ctx.font='bold 11px sans-serif';
        ctx.fillText(String(i+1),b.x*box.w+5,b.y*box.h);
      });
      if(guides||editMode==='repair')state.spots.forEach((spot,i)=>{
        ctx.beginPath();ctx.strokeStyle=i===selectedSpot?'#ffd197':'#ffffff9f';ctx.lineWidth=i===selectedSpot?2:1.2;
        ctx.arc(spot.x*box.w,spot.y*box.h,spot.r*Math.min(box.w,box.h),0,2*Math.PI);ctx.stroke();
      });
      if(editMode==='manual'&&drag?.a&&drag?.b){
        ctx.strokeStyle='#ffd197';ctx.setLineDash([5,4]);ctx.strokeRect(drag.a[0]*box.w,drag.a[1]*box.h,(drag.b[0]-drag.a[0])*box.w,(drag.b[1]-drag.a[1])*box.h);ctx.setLineDash([]);
      }
      if(cursor&&editMode!=='idle'){
        ctx.strokeStyle='#ffd197';ctx.lineWidth=1.2;ctx.beginPath();
        ctx.arc(cursor[0]*box.w,cursor[1]*box.h,editMode==='repair'?radius*Math.min(box.w,box.h):4,0,2*Math.PI);ctx.stroke();
      }
    }
    function eventPoint(e){const r=overlay.getBoundingClientRect();return point((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);}
    function addRepair(p){
      if(state.spots.length>=MAX_SPOTS){status.textContent='最多保留 '+MAX_SPOTS+' 个修复点。先移除不需要的点。';return;}
      state.spots.push({x:p[0],y:p[1],r:radius});selectedSpot=state.spots.length-1;commit(true);
    }
    function finishManual(a,b) {
      if(state.faces.length>=MAX_FACES)return;
      const face=manualFace(a,b);
      if(!face){status.textContent='框选范围太小，请重新框选。';return;}
      state.faces.push(face);selected=state.faces.length-1;editMode='idle';status.textContent='已添加手动人脸范围，可以单独调整。';
      commit(true);
    }
    overlay.addEventListener('pointerdown',e=>{
      if(!active||e.button!==0)return;
      const p=eventPoint(e);
      if(editMode==='repair'){addRepair(p);e.preventDefault();return;}
      if(editMode==='manual'){
        drag={a:p,b:p,id:e.pointerId};overlay.setPointerCapture(e.pointerId);refresh();e.preventDefault();return;
      }
      const index=state.faces.findIndex(face=>contains(face.contour,...p));if(index>=0){selected=index;syncLists();syncValues();refresh();}
    });
    overlay.addEventListener('pointermove',e=>{
      if(!active)return;
      if(drag?.id===e.pointerId){drag.b=eventPoint(e);refresh();}
      else if(editMode==='repair'&&e.pointerType==='mouse'){cursor=eventPoint(e);refresh();}
    });
    overlay.addEventListener('pointerleave',()=>{if(!drag&&cursor){cursor=null;refresh();}});
    overlay.addEventListener('pointerup',e=>{
      if(!drag||drag.id!==e.pointerId)return;const a=drag.a;drag=null;finishManual(a,eventPoint(e));refresh();
    });
    overlay.addEventListener('pointercancel',()=>{drag=null;refresh();});
    overlay.addEventListener('keydown',e=>{
      if(!active || editMode==='idle')return;
      cursor ||= [.5,.5];
      const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if(moves[e.key]){
        const d=moves[e.key],step=e.shiftKey?.05:.012;cursor=point(cursor[0]+d[0]*step,cursor[1]+d[1]*step);
        if(drag&&!drag.id)drag.b=cursor;refresh();e.preventDefault();return;
      }
      if(e.key==='Enter'){
        if(editMode==='repair')addRepair(cursor);
        else if(!drag)drag={a:cursor,b:cursor};
        else{const a=drag.a;drag=null;finishManual(a,cursor);}
        refresh();e.preventDefault();
      }
      if(e.key==='Escape'){drag=null;cursor=null;editMode='idle';syncButtons();refresh();e.preventDefault();}
    });
    syncRadius();syncButtons();syncLists();syncValues();refresh();
    return {
      load(value){generation++;busy=false;state=normalize(value);selected=state.faces.length?0:-1;selectedSpot=-1;editMode='idle';drag=null;cursor=null;status.textContent='';syncLists();syncValues();syncButtons();refresh();},
      setActive(value){active=Boolean(value);if(!active){editMode='idle';cursor=null;drag=null;}syncButtons();refresh();},
      refresh
    };
  }
  window.createPortraitTools=create;
})();
