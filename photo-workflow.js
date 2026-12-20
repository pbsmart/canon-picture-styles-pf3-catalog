/* Persistent nondestructive history, snapshots, portable presets, and batch actions. */
(() => {
  'use strict';
  const GROUPS = [
    ['look', '风格与强度', ['styleId','strength','cube','customLutId']],
    ['light', '基础光线与色彩', ['exposure','contrast','highlights','shadows','whites','blacks','warmth','tint','saturation','vibrance']],
    ['tonal', '曲线与 HSL', ['tonal']],
    ['detail', '效果与细节', ['clarity','dehaze','vignette','grain','sharpness','denoiseColor','denoiseLuma']],
    ['frame', '裁剪和构图', ['framing']],
    ['masks', '局部蒙版', ['masks']],
    ['portrait', '人像与修瑕疵', ['portrait']],
    ['optics', '镜头与透视', ['optics']]
  ];
  const DEFAULT_GROUPS = ['look','light','tonal','detail'];
  const MAX_BATCH = 120, MAX_HISTORY = 45, MAX_SNAPSHOTS = 12, MAX_PRESETS = 50, MAX_RECORD = 4000000;
  const clone = x => JSON.parse(JSON.stringify(x ?? {}));
  const signature = x => JSON.stringify(x);
  const canonical = x => JSON.stringify(x, (_,value)=>isObject(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
  const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
  const REMOVE = Symbol('delete workflow record');
  let opening;
  function database() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const req = indexedDB.open('canon-photo-workflow-v1', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('history');
          req.result.createObjectStore('presets');
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Photo workflow storage is blocked'));
      });
      opening.catch(() => { opening = null; });
    }
    return opening;
  }

  async function dbCall(store, key, state) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, state === undefined ? 'readonly' : 'readwrite');
      const table = tx.objectStore(store);
      const req = state === undefined ? table.get(key) : state === REMOVE ? table.delete(key) : table.put(state, key);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error || req.error || new Error('Workflow transaction aborted'));
      tx.onerror = () => reject(tx.error || req.error || new Error('Workflow storage unavailable'));
    });
  }

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function button(text, action, cls='quiet') {
    const node = el('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  const formatTime = n => new Intl.DateTimeFormat('zh-CN', { month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit' }).format(n);
  const isKey = id => ['string','number'].includes(typeof id) && String(id).length > 0;
  const rowId = value => typeof value === 'object' ? value?.id : value;
  const labelFor = key => ({shadows:'阴影',exposure:'曝光',strength:'风格强度',color:'色彩',framing:'构图',masks:'局部蒙版',portrait:'人像精修',tonal:'专业色彩',optics:'镜头修正'}[key] || key);
  function sliceSettings(settings, groupKeys) {
    const keys = new Set(GROUPS.filter(([group]) => groupKeys.includes(group)).flatMap(x => x[2]));
    const data = {};
    for (const key of keys) if (Object.prototype.hasOwnProperty.call(settings, key)) data[key] = settings[key];
    return clone(data);
  }

  function recordShape(stored) {
    if (!stored || !Array.isArray(stored.entries) || !stored.entries.length) return null;
    return {
      entries: stored.entries.filter(x=>isObject(x.state)).slice(-MAX_HISTORY),
      pointer: Number.isInteger(stored.pointer) ? stored.pointer : stored.entries.length-1,
      snapshots: Array.isArray(stored.snapshots) ? stored.snapshots.filter(x=>isObject(x.state)).slice(0,MAX_SNAPSHOTS) : []
    };
  }

  function createPhotoWorkflow({ mount, getCurrent = () => null, getSettings = () => ({}), applySettings, getRows = () => [], applyBatch, exportBatch } = {}) {
    if (!mount) return { load(){}, capture(){}, flush(){}, refresh(){}, setActive(){}, captureFor(){} };
    const panel = el('section','photo-workflow');
    const h2 = el('h2','','修图工作流');
    const tabs = el('nav','workflow-tabs');
    tabs.setAttribute('aria-label','工作流工具');
    const historyPanel = el('div','workflow-panel');
    const presetPanel = el('div','workflow-panel');
    const batchPanel = el('div','workflow-panel');
    const tabPanels = {history:historyPanel,preset:presetPanel,batch:batchPanel};
    const tabNames = {history:'历史与快照',preset:'我的预设',batch:'批量处理'};
    let activeTab = 'history', enabled = false, busy = false, suppress = false, generation = 0, currentId = null;
    let presets = [], clipboard = null, staged = null, stageTimer = 0, stateWrite = Promise.resolve();
    const inMemory = new Map(), reads = new Map(), selected = new Set();
    const status = el('p','fine workflow-status');
    status.setAttribute('role','status');

    const say = value => {
      status.textContent = value || '';
      status.hidden = !value;
    };
    say('');
    const tabsByName = Object.fromEntries(Object.keys(tabNames).map(key => {
      const b=button(tabNames[key],()=>{activeTab=key;render();});
      b.dataset.workflowTab=key;
      tabs.append(b);
      return [key,b];
    }));
    panel.append(h2, tabs, status, historyPanel, presetPanel, batchPanel);
    mount.append(panel);

    function prune(record) {
      let over = () => signature(record).length > MAX_RECORD;
      while (record.entries.length > MAX_HISTORY || (over() && record.entries.length > 2)) {
        if (record.pointer > 0) { record.entries.shift();record.pointer--; }
        else record.entries.pop();
      }
      while (over() && record.snapshots.length > 1) record.snapshots.pop();
      return record;
    }

    function serializeWrite(store,key,value) {
      const data = clone(value);
      stateWrite = stateWrite.catch(()=>{}).then(()=>dbCall(store,key,data)).catch(error=>{
        console.warn('[Photo Workflow storage]',error);
        say('浏览器没有保存这次的历史或预设；本页尚可继续使用。');
      });
      return stateWrite;
    }

    function historyFor(id, initial) {
      if (inMemory.has(id)) return Promise.resolve(inMemory.get(id));
      if (reads.has(id)) return reads.get(id);
      const job = (async()=>{
        let result = null;
        try { result = recordShape(await dbCall('history',id)); }
        catch (error) { console.warn('[Photo Workflow load]',error); }
        if (!result?.entries.length) result={ entries:[{ state:clone(initial),label:'打开照片',at:Date.now() }],pointer:0,snapshots:[] };
        result.pointer = Math.max(0, Math.min(result.entries.length-1,result.pointer));
        inMemory.set(id,result);
        return result;
      })();
      reads.set(id,job);
      job.finally(()=>reads.delete(id));
      return job;
    }

    function append(record,value,label) {
      if (canonical(record.entries[record.pointer]?.state) === canonical(value)) return false;
      record.entries.splice(record.pointer + 1);
      record.entries.push({state:clone(value),label:String(label || '调整参数').slice(0,100), at:Date.now()});
      record.pointer = record.entries.length - 1;
      prune(record);
      return true;
    }

    function captureFor(id,value,label='批量同步',prior) {
      if (!isKey(id)) return Promise.resolve(false);
      const key=String(id), snapshot=clone(value);
      return historyFor(key,prior ?? snapshot).then(record=>{
        if (prior && canonical(record.entries[record.pointer]?.state)!==canonical(prior)) append(record,prior,'同步前状态');
        if (!append(record,snapshot,label)) return false;
        if (key===currentId && enabled) render();
        return serializeWrite('history',key,record).then(()=>true);
      });
    }

    function flush() {
      clearTimeout(stageTimer);
      stageTimer=0;
      const write=staged;
      staged=null;
      if (!write) return stateWrite;
      return captureFor(write.id,write.state,write.label);
    }

    async function load(id,settings) {
      const job = ++generation;
      await flush();
      if(job!==generation)return;
      currentId=isKey(id)?String(id):null;
      if (!currentId) { render(); return; }
      const key=currentId, snapshot=clone(settings);
      const record=await historyFor(key,snapshot);
      if (job!==generation || key!==currentId) return;
      // If saving the photo completed before the browser quit but history did not,
      // never overwrite that saved edit on reopen.
      if (append(record,snapshot,'最近保存的调整')) void serializeWrite('history',key,record);
      render();
    }

    // Coalesce repeated slider events, but commit the last value of a different tool before switching.
    function capture(settings,label='调整参数') {
      const id = rowId(getCurrent()) ?? currentId;
      if (suppress || busy || !isKey(id)) return;
      const key=String(id), name=labelFor(String(label || '调整参数'));
      if(staged&&(staged.id!==key || staged.label!==name)) void flush();
      staged={id:key,state:clone(settings),label:name};
      clearTimeout(stageTimer);
      stageTimer=setTimeout(()=>void flush(),440);
      if (enabled && activeTab==='history') syncHistoryActions();
    }

    async function goTo(value,relative=false) {
      if (busy || !currentId) return;
      const key=currentId;
      busy=true;
      try {
        await flush();
        const record=inMemory.get(key), index=relative&&record ? record.pointer+value : value;
        if (key!==currentId || !record || index<0 || index>=record.entries.length || index===record.pointer) return;
        suppress=true;
        await applySettings?.(clone(record.entries[index].state));
        record.pointer=index;
        await serializeWrite('history',key,record);
      } catch (error) { say('无法恢复该步骤：'+(error?.message||'请重试')); }
      finally { suppress=busy=false;render(); }
    }

    const step=offset=>goTo(offset,true);

    const undo=button('撤销',()=>void step(-1));
    const redo=button('重做',()=>void step(1));
    const historyList=el('ol','workflow-list workflow-history');
    historyList.setAttribute('aria-label','修图历史（最近在上）');
    const snapList=el('ul','workflow-list');
    const snapName=el('input','workflow-field');
    snapName.type='text';snapName.maxLength=45;snapName.placeholder='快照名称，如自然版';snapName.setAttribute('aria-label','快照名称');
    const saveSnap=button('保存快照',()=>void makeSnapshot());
    const actionBar=el('div','workflow-actions');actionBar.append(undo,redo);
    const snapBar=el('div','workflow-actions');snapBar.append(snapName,saveSnap);
    historyPanel.append(actionBar, historyList, el('h3','','同一照片的修图快照'), snapBar, snapList);
    snapName.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void makeSnapshot();}});
    async function makeSnapshot(){
      if(busy||!currentId)return;
      await flush();
      const key=currentId, record=inMemory.get(key);
      if(!record)return;
      const name=snapName.value.trim()||'快照 '+formatTime(Date.now());
      const mark={name,state:clone(getSettings()),at:Date.now(),id:String(Date.now())+Math.random().toString(36).slice(2,7)};
      const proposed=[mark,...record.snapshots].slice(0,MAX_SNAPSHOTS);
      if (signature(proposed).length > MAX_RECORD) { say('现有快照占用较多，请先删除不用的快照。'); return; }
      record.snapshots=proposed;prune(record);
      await serializeWrite('history',key,record);
      snapName.value='';say('已保存快照：'+name);render();
    }

    async function applyRecord(state,name,merge=false) {
      if(busy||!currentId)return;
      await flush();
      const id=currentId, from=getSettings(), next=merge?{...from,...clone(state)}:clone(state);
      busy=true;suppress=true;
      try {
        await applySettings?.(next);
        await captureFor(id,getSettings(),name,from);
        say(name);
      } catch (error) { say('未能应用：'+(error?.message||'请重试')); }
      finally { suppress=busy=false;render(); }
    }

    function syncHistoryActions() {
      const rec=inMemory.get(currentId);
      undo.disabled=busy||!rec||(!staged&&rec.pointer<1);
      redo.disabled=busy||!rec||!!staged||rec.pointer>=rec.entries.length-1;
      saveSnap.disabled=busy||!rec;
    }

    function fillHistory() {
      const rec=inMemory.get(currentId);
      syncHistoryActions();
      if(!rec){historyList.replaceChildren(el('li','fine','还没有打开的照片。'));snapList.replaceChildren();return;}
      const entries=rec.entries.map((item,index)=>{
        const row=el('li','workflow-item');
        const go=button(item.label+' · '+formatTime(item.at),()=>void goTo(index),'quiet workflow-link');
        go.disabled=busy;
        if(index===rec.pointer)go.setAttribute('aria-current','step');
        row.append(go);
        return row;
      });
      historyList.replaceChildren(...entries.reverse());
      snapList.replaceChildren(...rec.snapshots.map(item=>{
        const row=el('li','workflow-item');
        const restore=button(item.name,()=>void applyRecord(item.state,'恢复快照：'+item.name),'quiet workflow-link');
        const remove=button('移除',async()=>{
          if(busy || !currentId)return;
          const id=currentId;
          rec.snapshots=rec.snapshots.filter(x=>x.id!==item.id);
          await serializeWrite('history',id,rec);render();
        });
        remove.setAttribute('aria-label','移除快照 '+item.name);
        restore.disabled=remove.disabled=busy;
        row.append(restore,remove);return row;
      }));
    }

    function checks(className) {
      const box=el('fieldset','workflow-choices '+className);
      box.append(el('legend','','包含的参数'));
      for(const [key,name] of GROUPS){
        const row=el('label','workflow-check'),check=el('input');
        check.type='checkbox';check.value=key;check.checked=DEFAULT_GROUPS.includes(key);
        row.append(check,el('span','',name));box.append(row);
      }
      return box;
    }
    const chosen = fieldset => [...fieldset.querySelectorAll('input:checked')].map(x=>x.value);
    const presetGroups=checks('workflow-preset-groups');
    const presetName=el('input','workflow-field');
    presetName.type='text';presetName.maxLength=45;presetName.placeholder='预设名称';presetName.setAttribute('aria-label','预设名称');
    const presetsList=el('ul','workflow-list');
    const presetBar=el('div','workflow-actions');
    const savePreset=button('保存预设',()=>void makePreset());
    presetBar.append(presetName,savePreset);
    const clipboardBar=el('div','workflow-actions');
    const copy=button('复制所选设置',()=>{
      clipboard=sliceSettings(getSettings(),chosen(presetGroups));
      say(Object.keys(clipboard).length?'已复制设置，可切换照片粘贴。':'没有可复制的设置。');
      render();
    });
    const paste=button('粘贴到当前照片',()=>{if(clipboard&&Object.keys(clipboard).length)void applyRecord(clipboard,'粘贴设置',true);});
    clipboardBar.append(copy,paste);
    presetPanel.append(el('p','fine','只保存勾选的参数，默认不复制裁剪、蒙版和人像位置。'),presetGroups,presetBar,clipboardBar,presetsList);
    presetName.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void makePreset();}});
    async function makePreset() {
      if(busy||!currentId)return;
      const name=presetName.value.trim();
      if(!name){say('请先输入预设名称。');presetName.focus();return;}
      const data=sliceSettings(getSettings(),chosen(presetGroups));
      if(!Object.keys(data).length){say('请至少选择一类参数。');return;}
      const next=[{name, data, at:Date.now(),id:String(Date.now())+Math.random().toString(36).slice(2,7)},...presets].slice(0,MAX_PRESETS);
      if(signature(next).length>MAX_RECORD){say('预设存储较满，请先删除不用的预设。');return;}
      presets=next;
      await serializeWrite('presets','all',presets);
      presetName.value='';say('已保存预设：'+name);render();
    }
    function fillPresets() {
      savePreset.disabled=copy.disabled=busy||!currentId;
      paste.disabled=busy||!currentId||!clipboard||!Object.keys(clipboard).length;
      presetsList.replaceChildren(...presets.map(row=>{
        const line=el('li','workflow-item');
        const apply=button(row.name,()=>void applyRecord(row.data,'应用预设：'+row.name,true),'quiet workflow-link');
        const remove=button('移除',async()=>{if(busy)return;presets=presets.filter(x=>x.id!==row.id);await serializeWrite('presets','all',presets);render();});
        remove.setAttribute('aria-label','移除预设 '+row.name);
        apply.disabled=busy||!currentId; remove.disabled=busy;
        line.append(apply,remove);return line;
      }));
      if(!presets.length)presetsList.append(el('li','fine','还没有自定义预设。'));
    }
    void dbCall('presets','all').then(rows=>{
      if(Array.isArray(rows))presets=rows.filter(x=>isObject(x.data)).slice(0,MAX_PRESETS);
      if(enabled)render();
    }).catch(error=>console.warn('[Photo Workflow presets]',error));

    const batchGroups=checks('workflow-batch-groups');
    const batchList=el('div','workflow-batch-list');
    batchList.setAttribute('role','group');batchList.setAttribute('aria-label','选择需要批量处理的照片');
    const progress=el('p','fine workflow-progress','');
    progress.setAttribute('role','status');
    const batchActions=el('div','workflow-actions');
    const naming=el('input','workflow-field');naming.type='text';naming.maxLength=60;naming.placeholder='可选前缀，如 旅行';naming.setAttribute('aria-label','批量文件名前缀');
    const selectLine=el('div','workflow-actions');
    const selectAll=button('选择其他照片',()=>{
      const id=String(rowId(getCurrent())??currentId??'');
      for(const row of rows())if(isKey(row.id)&&String(row.id)!==id&&selected.size<MAX_BATCH)selected.add(String(row.id));
      render();
    });
    const clear=button('取消全选',()=>{selected.clear();render();});
    selectLine.append(selectAll,clear);
    const selectedCount=el('p','fine','');
    const confirmDialog=el('dialog','ui-dialog workflow-confirm');
    const confirmForm=el('form','ui-dialog-inner');
    confirmForm.method='dialog';
    const confirmTitle=el('h3','','同步修图参数');
    const confirmText=el('p','fine','');
    const confirmationActions=el('div','ui-dialog-actions');
    const cancel=el('button','quiet','取消'); cancel.value='cancel'; cancel.autofocus=true;
    const accept=el('button','primary','确认同步');accept.value='apply';
    confirmationActions.append(cancel,accept);confirmForm.append(confirmTitle,confirmText,confirmationActions);
    confirmDialog.append(confirmForm);
    confirmDialog.addEventListener('pointerdown',e=>{if(e.target===confirmDialog)confirmDialog.close('cancel');});
    function askSync(count) {
      confirmText.textContent='将当前照片的所选参数复制到 '+count+' 张照片。不会改写原文件，可按照片撤销本次同步。';
      confirmDialog.returnValue='cancel';
      return new Promise(resolve=>{
        const done=()=>resolve(confirmDialog.returnValue==='apply');
        confirmDialog.addEventListener('close',done,{once:true});
        try{confirmDialog.showModal();}
        catch(error){confirmDialog.removeEventListener('close',done);say('同步确认未能打开。');resolve(false);}
      });
    }
    const sync=button('同步到所选照片',()=>void doSync(),'primary');
    const jpg=button('批量导出 JPG',()=>void doExport('image/jpeg'));
    const png=button('批量导出 PNG',()=>void doExport('image/png'));
    batchActions.append(sync,jpg,png);
    batchPanel.append(el('p','fine','以当前打开的照片为同步来源。导出使用每张照片各自保存的修图。'),
      selectLine,selectedCount,batchList,batchGroups,naming,batchActions,progress,confirmDialog);

    function rows() {
      const list=getRows();
      return Array.isArray(list)?list:[];
    }
    function targets(excludeCurrent) {
      const active=String(rowId(getCurrent())??currentId??'');
      return rows().filter(row=>selected.has(String(row.id)) && (!excludeCurrent||String(row.id)!==active)).slice(0,MAX_BATCH);
    }
    function fillBatch() {
      const list=rows(), valid=new Set(list.map(x=>String(x.id)));
      for (const key of selected) if(!valid.has(key))selected.delete(key);
      batchList.replaceChildren(...list.map(row=>{
        const item=el('label','workflow-check workflow-photo'), check=el('input');
        check.type='checkbox';check.checked=selected.has(String(row.id));check.disabled=busy;
        check.addEventListener('change',()=>{
          if(check.checked){
            if(selected.size>=MAX_BATCH){check.checked=false;say('一次最多选择 '+MAX_BATCH+' 张照片。');return;}
            selected.add(String(row.id));
          }else selected.delete(String(row.id));
          updateBatchCounts();
        });
        const text=el('span','',row.name||'未命名照片');text.title=text.textContent;
        item.append(check,text);
        if(String(row.id)===String(currentId))item.append(el('small','fine','当前'));
        return item;
      }));
      if (!list.length) batchList.append(el('p','fine','还没有可选择的照片。'));
      for(const x of batchGroups.querySelectorAll('input'))x.disabled=busy;
      naming.disabled=busy;
      updateBatchCounts();
    }
    function updateBatchCounts() {
      const count=targets(false).length, other=targets(true).length;
      selectedCount.textContent=count?'已选 '+count+' 张 · 可同步到其他 '+other+' 张':'未选照片';
      sync.disabled=busy||!currentId||!other||typeof applyBatch!=='function'||!chosen(batchGroups).length;
      jpg.disabled=png.disabled=busy||!count||typeof exportBatch!=='function';
      selectAll.disabled=busy;clear.disabled=busy||!count;
    }
    batchGroups.addEventListener('change',updateBatchCounts);

    function showProgress(p,total) {
      if(typeof p==='number')progress.textContent='已处理 '+p+' / '+(total||targets(false).length)+' 张';
      else if(p?.message)progress.textContent=p.message;
      else if (p)progress.textContent='已处理 '+(p.done??p.completed??0)+' / '+(p.total??total??targets(false).length)+' 张';
    }
    function successfulRows(result,list){
      if (result===false) return [];
      const ids=result?.appliedIds||result?.succeededIds||result?.successIds;
      if(Array.isArray(ids)){
        const ok=new Set(ids.map(x=>String(rowId(x))));
        return list.filter(x=>ok.has(String(x.id)));
      }
      const failed=result?.failedIds||result?.failed;
      if(Array.isArray(failed)){
        const bad=new Set(failed.map(x=>String(rowId(x))));
        return list.filter(x=>!bad.has(String(x.id)));
      }
      return list;
    }

    async function doSync() {
      if(busy||!applyBatch||!currentId)return;
      const planned=targets(true);
      if(!planned.length)return;
      const patch=sliceSettings(getSettings(),chosen(batchGroups));
      if(!Object.keys(patch).length){say('请至少选择一类参数。');return;}
      if(!await askSync(planned.length))return;
      await flush();
      busy=true;progress.textContent='正在同步…';render();
      try{
        const priors=new Map(planned.map(row=>[row.id,clone(row.settings)]));
        const result=await applyBatch(planned.map(x=>x.id),patch,{onProgress:showProgress});
        const ok=successfulRows(result,planned);
        for(const row of ok) {
          const before=result?.priorSettingsById?.[row.id] ?? priors.get(row.id);
          const after=result?.nextSettingsById?.[row.id] ?? {...before,...patch};
          await captureFor(row.id,after,'批量同步',before);
        }
        progress.textContent='已同步 '+ok.length+' / '+planned.length+' 张；原图没有改动。';
      }catch(error){progress.textContent='同步未全部完成：'+(error?.message||'请重试');}
      finally{busy=false;render();}
    }

    async function doExport(type) {
      if(busy||typeof exportBatch!=='function')return;
      const planned=targets(false);
      if(!planned.length)return;
      await flush();
      busy=true;progress.textContent='正在准备导出…';render();
      try{
        const result=await exportBatch(planned.map(x=>x.id),{type,naming:naming.value.trim(),onProgress:showProgress});
        if(result===false)progress.textContent='未生成可下载文件。';
        else if(result?.message)progress.textContent=result.message;
        else{const count=Number.isInteger(result?.count)?result.count:planned.length;progress.textContent='已处理 '+count+' / '+planned.length+' 张，请查看浏览器的下载。';}
      }catch(error){progress.textContent='导出未完成：'+(error?.message||'请重试');}
      finally{busy=false;render();}
    }

    function render() {
      for(const [key,view] of Object.entries(tabPanels)){
        view.hidden=key!==activeTab;
        tabsByName[key].setAttribute('aria-pressed',String(key===activeTab));
      }
      if(activeTab==='history')fillHistory();
      else if(activeTab==='preset')fillPresets();
      else fillBatch();
    }
    window.addEventListener('keydown',event=>{
      if(!enabled||!event.isTrusted||event.defaultPrevented||event.altKey||!(event.ctrlKey||event.metaKey))return;
      const target=event.target;
      if(target?.isContentEditable||target?.closest?.('textarea,input,select,[contenteditable=true],dialog[open]'))return;
      const key=event.key.toLocaleLowerCase();
      if(key!=='z'&&key!=='y')return;
      if(!currentId||busy)return;
      event.preventDefault();
      void step(key==='y'||event.shiftKey?1:-1);
    });
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')void flush();});
    async function remove(id) {
      if (!isKey(id)) return;
      const key=String(id);
      if(staged?.id===key){clearTimeout(stageTimer);stageTimer=0;staged=null;}
      await reads.get(key);
      await stateWrite;
      inMemory.delete(key);
      selected.delete(key);
      if(currentId===key)currentId=null;
      try { await dbCall('history',key,REMOVE); }
      catch(error){console.warn('[Remove photo history]',error);}
      render();
    }
    render();
    return {load,capture,captureFor,flush,remove,refresh:render,setActive(value){enabled=Boolean(value);if(enabled)render();}};
  }
  window.createPhotoWorkflow=createPhotoWorkflow;
})();
