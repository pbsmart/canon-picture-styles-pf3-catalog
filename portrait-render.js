/* Local, non-geometric portrait adjustment and point repair. */
(() => {
  'use strict';
  const MAX_FACES = 6, MAX_SPOTS = 24, SIZE = 512, UNIT = 6;
  const states = new WeakMap();
  const num = (v, fallback, min, max) => Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  const unit = v => num(v, 0, 0, 1);
  function polygon(v) {
    return (Array.isArray(v) ? v : []).slice(0,128)
      .filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(p => [unit(p[0]),unit(p[1])]);
  }
  function polys(v) {
    return (Array.isArray(v) ? v : []).slice(0,4).map(polygon).filter(p => p.length >= 3);
  }
  function parseFaces(v) {
    return (Array.isArray(v) ? v : []).slice(0,MAX_FACES).map(f => ({
      contour:polygon(f?.contour), eyes:polys(f?.eyes), brows:polys(f?.brows),
      mouth:polygon(f?.mouth), underEyes:polys(f?.underEyes),
      values:['smooth','redness','warmth','brightness','underEye','eyeLight'].map(k =>
        num(f?.controls?.[k],0,k==='warmth'?-100:0,100)/100)
    })).filter(f => f.contour.length >= 3);
  }
  function path(ctx, points) {
    if (points.length < 3) return false;
    ctx.beginPath();
    for (const [i,[x,y]] of points.entries()) {
      if (!i) ctx.moveTo(x*SIZE,y*SIZE); else ctx.lineTo(x*SIZE,y*SIZE);
    }
    ctx.closePath();
    return true;
  }
  // Feather inside the contour, so skin adjustment never reaches the background.
  function featherFill(ctx, poly, width) {
    if (!path(ctx,poly)) return;
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#fff';
    ctx.lineJoin = 'round';
    for (const [scale,alpha] of [[2,.18],[1.4,.29],[.9,.42],[.45,.65]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width*scale;
      ctx.stroke();
    }
    ctx.restore();
  }
  function cut(ctx, poly, width) {
    if (!path(ctx,poly)) return;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineJoin = 'round';
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    for (const [scale,alpha] of [[2.2,.24],[1.6,.35],[.9,.60]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width*scale;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = width*.55;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
  function rasters(ctx, faces) {
    const stride=SIZE*SIZE*4, data=new Uint8Array(stride*faces.length);
    const copy=(channel, start)=>{
      const alpha=ctx.getImageData(0,0,SIZE,SIZE).data;
      for(let i=0;i<stride;i+=4) data[start+channel+i]=alpha[i+3];
    };
    faces.forEach((f,i)=>{
      const start=i*stride;
      const xs=f.contour.map(p=>p[0]),ys=f.contour.map(p=>p[1]);
      const span=Math.min(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));
      const w=Math.min(14,Math.max(2,SIZE*span*.08));
      ctx.clearRect(0,0,SIZE,SIZE);
      featherFill(ctx,f.contour,w);
      for(const p of [...f.eyes,...f.brows,f.mouth]) cut(ctx,p,w*.44);
      copy(0,start);
      ctx.clearRect(0,0,SIZE,SIZE);
      for(const p of f.eyes) featherFill(ctx,p,w*.21);
      copy(1,start);
      ctx.clearRect(0,0,SIZE,SIZE);
      for(const p of f.underEyes) featherFill(ctx,p,w*.32);
      for(const p of f.eyes) cut(ctx,p,w*.22);
      copy(2,start);
    });
    return data;
  }
  function storeFaces(engine,state,faces) {
    const gl=engine.gl;
    const key=JSON.stringify(faces.map(({values,...f})=>f));
    if (state.key===key) return;
    const c=state.surface || (state.surface=document.createElement('canvas'));
    c.width=c.height=SIZE;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    if (!ctx) return;
    const data=rasters(ctx,faces);
    const previous=gl.getParameter(gl.ACTIVE_TEXTURE);
    gl.activeTexture(gl.TEXTURE0+UNIT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,state.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,SIZE,SIZE,faces.length,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.activeTexture(previous);
    state.key=key;
  }

  window.PhotoPortraitShader = {
    declarations: `precision highp sampler2DArray;
      uniform sampler2DArray u_portraitRegions;
      uniform int u_portraitCount;
      uniform vec4 u_portraitBounds[6];
      uniform vec4 u_portraitBasic[6];
      uniform vec2 u_portraitDetail[6];
      uniform int u_healCount;
      uniform vec3 u_healPoints[24];
      uniform vec2 u_healDonor[24];`,
    functions: `
      vec2 portraitLocalUV(vec2 uv) { return (uv-u_source_region.xy)/u_source_region.zw; }
      bool portraitInsideCrop(vec2 uv) {
        vec2 local = portraitLocalUV(uv);
        return all(greaterThanEqual(local,vec2(0.0))) && all(lessThanEqual(local,vec2(1.0)));
      }
      vec3 portraitSource(vec2 uv) { return texture(u_image,clamp(portraitLocalUV(uv),0.0,1.0)).rgb; }

      vec3 portraitHeal(vec3 rgb) {
        if(u_healCount<1) return rgb;
        vec2 uv=photoSourceUV(), dims=photoTextureSize(), scale=min(dims.x,dims.y)/dims;
        for(int i=0;i<24;++i) {
          if(i>=u_healCount) break;
          vec3 spot=u_healPoints[i];
          vec2 d=uv-spot.xy;
          float amount=1.0-smoothstep(0.44,1.0,length(d/scale)/spot.z);
          if(amount<=0.0) continue;
          vec2 donor=u_healDonor[i], ring=1.16*spot.z*scale;
          if(donor.x<0.0) {
            float direction=spot.x+ring.x*3.8<0.99?1.0:-1.0;
            donor=spot.xy+vec2(direction*ring.x*2.45,0.0);
          }
          vec3 targetMean=vec3(0.0),donorMean=vec3(0.0);
          float n=0.0,dn=0.0;
          for(int j=0;j<4;++j) {
            vec2 stepUV=j==0?vec2(ring.x,0.0):(j==1?vec2(-ring.x,0.0):(j==2?vec2(0.0,ring.y):vec2(0.0,-ring.y)));
            vec2 t=spot.xy+stepUV,a=donor+stepUV;
            if(portraitInsideCrop(t)){targetMean+=portraitSource(t);n+=1.0;}
            if(portraitInsideCrop(a)){donorMean+=portraitSource(a);dn+=1.0;}
          }
          targetMean=n>0.0?targetMean/n:rgb;
          vec3 value=targetMean;
          if(portraitInsideCrop(donor+d)&&dn>0.0) {
            value=portraitSource(donor+d)+clamp(targetMean-donorMean/dn,vec3(-0.16),vec3(0.16));
          }
          rgb=mix(rgb,clamp(value,0.0,1.0),amount);
        }
        return rgb;
      }

      vec3 portraitSoften(vec3 rgb,vec3 original,vec2 uv,int face,float amount,float skin) {
        if(amount<=0.0||skin<=0.0) return rgb;
        vec2 dims=photoTextureSize();
        vec2 span=max(vec2(3.0)/dims,min(dims.x,dims.y)*0.007/dims);
        float y0=luma(original);
        vec3 c0=original-y0,sum=original;
        float divisor=1.0;
        for(int iy=-1;iy<=1;++iy) for(int ix=-1;ix<=1;++ix) {
          if(ix==0&&iy==0) continue;
          vec2 p=uv+vec2(float(ix),float(iy))*span;
          if(!portraitInsideCrop(p)) continue;
          vec3 c=portraitSource(p);
          float y=luma(c);
          float edgeY=abs(y0-y)/0.18,edgeC=length(c-y-c0)/0.18;
          float nearSkin=texture(u_portraitRegions,vec3(p,float(face))).r;
          float weight=nearSkin*exp2(-3.2*edgeY*edgeY-2.8*edgeC*edgeC);
          sum+=weight*c;
          divisor+=weight;
        }
        vec3 d=sum/divisor-original;
        float y=luma(d);
        // Do not replace the skin with a blur: retain most luminance texture.
        vec3 correction=vec3(y*0.42)+(d-y)*0.64;
        return clamp(rgb+clamp(correction,vec3(-0.058),vec3(0.058))*amount*skin,0.0,1.0);
      }
      vec3 photoApplyPortrait(vec3 rgb,vec3 original) {
        if(u_portraitCount<1) return rgb;
        vec2 uv=photoSourceUV();
        int face=-1;
        float greatest=0.0;
        vec3 m=vec3(0.0);
        for(int i=0;i<6;++i) {
          if(i>=u_portraitCount) break;
          vec4 box=u_portraitBounds[i], basic=u_portraitBasic[i];
          if(any(lessThan(uv,box.xy))||any(greaterThan(uv,box.zw))) continue;
          vec2 detail=u_portraitDetail[i];
          bool skinEnabled=any(notEqual(basic,vec4(0.0)));
          if(!skinEnabled&&!any(greaterThan(detail,vec2(0.0)))) continue;
          vec3 activeMask=texture(u_portraitRegions,vec3(uv,float(i))).rgb;
          float weight=max(skinEnabled?activeMask.r:0.0,max(detail.x>0.0?activeMask.b:0.0,detail.y>0.0?activeMask.g:0.0));
          if(weight>greatest){face=i;m=activeMask;greatest=weight;}
        }
        if(face<0) return rgb;
        vec4 basic=u_portraitBasic[face];
        vec2 detail=u_portraitDetail[face];
        rgb=portraitSoften(rgb,original,uv,face,basic.x,m.r);
        float y=luma(rgb);
        float mid=0.52+0.48*(1.0-abs(2.0*y-1.0));
        float red=clamp(rgb.r-max(rgb.g,rgb.b)-0.025,0.0,0.34)*basic.y*m.r;
        rgb=clamp(rgb+vec3(-0.44,0.145,0.034)*red+vec3(0.044,0.010,-0.052)*basic.z*m.r*mid,0.0,1.0);
        rgb=shiftLuma(rgb,luma(rgb),basic.w*m.r*mid*0.085);
        y=luma(rgb);
        float under=detail.x*m.b*(1.0-smoothstep(0.38,0.86,y));
        rgb=mix(rgb,vec3(y),under*0.17);
        rgb=shiftLuma(rgb,luma(rgb),under*0.10);
        y=luma(rgb);
        float eye=detail.y*m.g*smoothstep(0.13,0.42,y)*(1.0-smoothstep(0.71,1.0,y));
        return shiftLuma(rgb,y,eye*0.074);
      }`,
    applySourceGLSL:'sourceColor = portraitHeal(sourceColor);',
    applyGLSL:'result = photoApplyPortrait(result, sourceColor);',

    setup(engine) {
      const gl=engine.gl,t=gl.createTexture(),props={};
      const names=['u_portraitRegions','u_portraitCount','u_portraitBounds[0]','u_portraitBasic[0]','u_portraitDetail[0]',
                   'u_healCount','u_healPoints[0]','u_healDonor[0]'];
      for(const name of names) props[name.replace('[0]','')]=gl.getUniformLocation(engine.program,name);
      const previous=gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE0+UNIT);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,t);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
      gl.activeTexture(previous);
      states.set(engine,{texture:t,props,raw:undefined,faceCount:0,spotCount:0,
        bounds:new Float32Array(MAX_FACES*4),basic:new Float32Array(MAX_FACES*4),detail:new Float32Array(MAX_FACES*2),
        points:new Float32Array(MAX_SPOTS*3),donors:new Float32Array(MAX_SPOTS*2)});
    },
    upload(engine) {
      const gl=engine.gl,s=states.get(engine);
      if(!s) return;
      const p=s.props,r=engine.portraitSettings||null;
      if(s.raw!==r) {
        s.raw=r;
        const faces=parseFaces(r?.faces);
        // Retain stable indices even for inactive people to avoid rerasterizing on a slider change.
        s.faceCount=faces.some(f=>f.values.some(v=>v!==0))?faces.length:0;
        faces.forEach((f,i)=>{
          s.basic.set(f.values.slice(0,4),i*4);s.detail.set(f.values.slice(4),i*2);
          const all=f.contour.concat(f.eyes.flat(),f.underEyes.flat());
          const xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
          s.bounds.set([Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],i*4);
        });
        const spots=(Array.isArray(r?.spots)?r.spots:[]).slice(0,MAX_SPOTS)
          .filter(k=>Number.isFinite(k?.x)&&Number.isFinite(k?.y)&&Number.isFinite(k?.r)&&k.r>0);
        s.spotCount=spots.length;
        spots.forEach((spot,i)=>{
          s.points.set([unit(spot.x),unit(spot.y),num(spot.r,.018,.001,.08)],i*3);
          const donor=Number.isFinite(spot.sourceX)&&Number.isFinite(spot.sourceY);
          s.donors.set(donor?[unit(spot.sourceX),unit(spot.sourceY)]:[-1,-1],i*2);
        });
        if(s.faceCount) storeFaces(engine,s,faces);
      }
      // A distinct unit is required even when the corresponding shader branch is disabled.
      gl.uniform1i(p.u_portraitRegions,UNIT);
      gl.uniform1i(p.u_portraitCount,s.faceCount);
      gl.uniform1i(p.u_healCount,s.spotCount);
      if(s.faceCount) {
        gl.uniform4fv(p.u_portraitBounds,s.bounds);gl.uniform4fv(p.u_portraitBasic,s.basic);gl.uniform2fv(p.u_portraitDetail,s.detail);
      }
      if(s.spotCount) {
        gl.uniform3fv(p.u_healPoints,s.points);gl.uniform2fv(p.u_healDonor,s.donors);
      }
    }
  };
})();
