/* Local output options, selective JPEG EXIF and bounded ZIP packaging. */
(() => {
  'use strict';
  const enc = new TextEncoder();
  const sizes = {1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8};
  const CAMERA = new Set([0x010f,0x0110,0x0132]);
  const SHOOTING = new Set([0x829a,0x829d,0x8827,0x9000,0x9003,0x9004,0x9204,0x9209,0x920a,0xa434]);
  function jpgTiff(data) {
    if (data[0]!==255 || data[1]!==216) return null;
    for (let i=2;i+4<data.length;) {
      if (data[i++]!==255) return null;
      while(data[i]===255) i++;
      const marker=data[i++];
      if (marker===0xda || marker===0xd9) return null;
      if (i+2>data.length) return null;
      const length=data[i]*256+data[i+1];
      if(length<2 || i+length>data.length) return null;
      if(marker===0xe1 && data[i+2]===69 && data[i+3]===120 && data[i+4]===105 && data[i+5]===102 &&
          data[i+6]===0 && data[i+7]===0) return data.subarray(i+8,i+length);
      i+=length;
    }
    return null;
  }
  function extract(tiff, gpsAllowed) {
    const max=tiff.length, dv=new DataView(tiff.buffer,tiff.byteOffset,max);
    if(max<8) throw new Error('Invalid TIFF header');
    const le=tiff[0]===73&&tiff[1]===73;
    if(!le && (tiff[0]!==77||tiff[1]!==77)) throw new Error('Invalid TIFF byte order');
    const u16=i=>dv.getUint16(i,le), u32=i=>dv.getUint32(i,le);
    if(u16(2)!==42) throw new Error('Invalid TIFF marker');
    function fields(offset, keep, pointers=[]) {
      if(!offset||offset+2>max) return [];
      const result=[];
      for(let i=0,count=Math.min(512,u16(offset));i<count;i++) {
        const row=offset+2+i*12;
        if(row+12>max) break;
        const tag=u16(row), type=u16(row+2), n=u32(row+4);
        if(pointers.includes(tag) && type===4 && n===1) {
          result.push({tag,pointer:u32(row+8)}); continue;
        }
        const len=(sizes[type]||0)*n;
        if(!keep(tag)||!len||len>4096) continue;
        const pos=len<=4?row+8:u32(row+8);
        if(pos+len>max) continue;
        result.push({tag,type,n,data:tiff.slice(pos,pos+len)});
      }
      return result;
    }
    const main=fields(u32(4),tag=>CAMERA.has(tag),[0x8769,0x8825]);
    return {le,main:main.filter(m=>!m.pointer),exif:fields(main.find(m=>m.tag===0x8769)?.pointer,tag=>SHOOTING.has(tag)),
      gps:gpsAllowed?fields(main.find(m=>m.tag===0x8825)?.pointer,tag=>tag>=0&&tag<=31):[]};
  }
  function makeTiff({le,main,exif,gps},width,height) {
    function value(tag,type,val) {
      const data=new Uint8Array(type===3?2:4), d=new DataView(data.buffer);
      if(type===3)d.setUint16(0,val,le);else d.setUint32(0,val,le);
      return {tag,type,n:1,data};
    }
    main=[...main,value(0x0112,3,1)];
    exif=[...exif,value(0xa001,3,1),value(0xa002,4,width),value(0xa003,4,height)];
    const length=entries=>6+entries.length*12;
    const exifAt=8+length(main)+12+(gps.length?12:0);
    const gpsAt=exifAt+length(exif);
    main.push(value(0x8769,4,exifAt));
    if(gps.length)main.push(value(0x8825,4,gpsAt));
    let tail=gpsAt+(gps.length?length(gps):0);
    const groups=[[8,main],[exifAt,exif],...(gps.length?[[gpsAt,gps]]:[])];
    const extra=groups.flatMap(g=>g[1]).reduce((n,e)=>n+(e.data.length>4?e.data.length+(e.data.length%2):0),0);
    const bytes=new Uint8Array(tail+extra), d=new DataView(bytes.buffer);
    const w16=(i,v)=>d.setUint16(i,v,le),w32=(i,v)=>d.setUint32(i,v,le);
    bytes[0]=bytes[1]=le?73:77; w16(2,42);w32(4,8);
    for(const [offset,fields] of groups) {
      fields.sort((a,b)=>a.tag-b.tag);
      w16(offset,fields.length);
      fields.forEach((field,i)=>{
        const p=offset+2+i*12;
        w16(p,field.tag);w16(p+2,field.type);w32(p+4,field.n);
        if(field.data.length<=4) bytes.set(field.data,p+8);
        else {
          w32(p+8,tail);bytes.set(field.data,tail);
          tail+=field.data.length+(field.data.length%2);
        }
      });
    }
    return bytes;
  }
  async function withExif(encoded, original, width, height, {camera=false,gps=false}={}) {
    if(!camera || encoded.type!=='image/jpeg' || !original) return {blob:encoded,retained:false};
    try {
      const raw=new Uint8Array(await original.slice(0,512*1024).arrayBuffer());
      const tiff=jpgTiff(raw);
      if(!tiff) return {blob:encoded,retained:false};
      const info=extract(tiff,gps);
      if(!info.main.length&&!info.exif.length&&!info.gps.length) return {blob:encoded,retained:false};
      const output=makeTiff(info,width,height), segLen=output.length+8;
      if(segLen>65535) return {blob:encoded,retained:false};
      const segment=new Uint8Array([255,225,segLen>>8,segLen&255,69,120,105,102,0,0]);
      return {blob:new Blob([encoded.slice(0,2),segment,output,encoded.slice(2)],{type:encoded.type}),retained:true,gps:!!info.gps.length};
    } catch (_) { return {blob:encoded,retained:false}; }
  }

  function encode(canvas,type,quality) {
    return new Promise((resolve,reject)=>{
      canvas.toBlob(blob=>blob?.type===type?resolve(blob):reject(new Error('浏览器未能编码此格式')),type,quality);
    });
  }
  const table=Uint32Array.from({length:256},(_,i)=>{
    let v=i;for(let bit=0;bit<8;bit++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0;
  });
  function crc(bytes) {
    let v=0xffffffff;
    for(const b of bytes)v=(v>>>8)^table[(v^b)&255];
    return (v^0xffffffff)>>>0;
  }
  const safe=(str)=>String(str||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().replace(/[. ]+$/,'').slice(0,92)||'photo';
  function fileName(source, index, type, pattern = '{name} - 调色') {
    const name=safe(String(source||'').replace(/\.[a-z0-9]+$/i,''));
    const raw=String(pattern||'{name} - 调色').replaceAll('{name}',name).replaceAll('{index}',String(index).padStart(2,'0'));
    return safe(raw)+ (type==='image/png'?'.png':'.jpg');
  }
  const fields=(length,fn)=>{
    const buf=new Uint8Array(length),v=new DataView(buf.buffer);
    fn((p,value)=>v.setUint16(p,value,true),(p,value)=>v.setUint32(p,value,true));
    return buf;
  };
  async function zip(entries,max=190*1024*1024) {
    const files=[],dir=[],names=new Set();
    let start=0,dirSize=0;
    for(const entry of entries) {
      let name=entry.name, i=2;
      while(names.has(name.toLowerCase())) name=entry.name.replace(/(\.[a-z0-9]+)$/i,' - '+(i++)+'$1');
      names.add(name.toLowerCase());
      const label=enc.encode(name), size=entry.blob.size;
      if(start+size>max) throw new Error('批量文件过大，请减少照片数量或输出尺寸。');
      const check=crc(new Uint8Array(await entry.blob.arrayBuffer()));
      const local=fields(30,(h,w)=>{
        w(0,0x04034b50); h(4,20); h(6,0x0800); h(12,33); w(14,check); w(18,size); w(22,size); h(26,label.length);
      });
      const central=fields(46,(h,w)=>{
        w(0,0x02014b50); h(4,20); h(6,20); h(8,0x0800); h(14,33); w(16,check); w(20,size); w(24,size); h(28,label.length); w(42,start);
      });
      files.push(local,label,entry.blob); dir.push(central,label);
      start+=local.length+label.length+size; dirSize+=central.length+label.length;
    }
    const trailer=fields(22,(h,w)=>{
      w(0,0x06054b50); h(8,entries.length);h(10,entries.length);w(12,dirSize);w(16,start);
    });
    return new Blob([...files,...dir,trailer],{type:'application/zip'});
  }
  window.PhotoOutput={withExif,encode,fileName,zip};
})();
