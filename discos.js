import {globalEventBus} from '/paje-ui/js/core/EventBus.js';
import '/paje-ui/js/components/PajeSymbol.js';
import {translations} from './translations.js';
const ORIGIN='http://127.0.0.1:8000', API=ORIGIN+'/api/apps/service-storage.manager';
let language='pt-BR', systemLang='pt-BR', override='', disks=[], selected='', selectedDisk='', tab='partitions', state='loading', backend=true, scan=null, clean=null, busy=false, scanPath='', scanError=false, personalMode=false, notice='', fileQuery='', editMode=false, writeCap=null, resizePreview=null;
const t=k=>translations[language][k]||k;
const el=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formats={msdosfs:'FAT / FAT32',ntfs:'NTFS',exfat:'exFAT',ufs:'UFS',ext2fs:'EXT2 / EXT3 / EXT4',ext2:'EXT2',ext3:'EXT3',ext4:'EXT4',hfs:'HFS+',apfs:'APFS',xfs:'XFS',btrfs:'Btrfs',befs:'BeFS',zfs:'ZFS',cd9660:'ISO 9660',udf:'UDF',boot:'Boot',swap:'Swap'};
function format(v){return v==='free'?t('free'):v==='boot'?t('boot'):formats[v]||v?.toUpperCase()||t('unknown')}
const kind=v=>Object.hasOwn(formats,v)||v==='free'?v:'unknown';
function size(v){if(v==null||Number.isNaN(Number(v)))return t('unknown');const units=['B','KiB','MiB','GiB','TiB'];let n=Number(v),i=0;while(n>=1024&&i<4){n/=1024;i++}return new Intl.NumberFormat(language,{maximumFractionDigits:i?1:0}).format(n)+' '+units[i]}
function requested(){try{return JSON.parse(sessionStorage.getItem('paje.discos.selection')||'{}').device||''}catch{return ''}}
selected=requested();
function current(){return disks.find(d=>d.device===selectedDisk)||disks.find(d=>d.partitions.some(p=>p.device===selected))}
function part(){return current()?.partitions.find(p=>p.device===selected)}
function chooseDisk(d){resizePreview=null;if(d.system)editMode=false;selectedDisk=d.device;selected=d.partitions.find(p=>p.mount)?.device||d.partitions[0]?.device||'';scan=null;scanPath='';scanError=false;personalMode=false;render()}
function choosePart(p){resizePreview=null;selected=p.device;selectedDisk=p.disk;scan=null;scanPath='';scanError=false;personalMode=false;render()}
function merge(externals){for(const v of externals){let d=disks.find(d=>d.device===v.disk);if(!d){d={device:v.disk,description:'',size:0,scheme:'',system:false,partitions:[]};disks.push(d)}let p=d.partitions.find(p=>p.device===v.device);if(!p){p={};d.partitions.push(p)}const info={...v};if(info.format)info.filesystem=info.format;if(!info.filesystem||p.filesystem&&info.filesystem==='ext2fs'&&['ext2','ext3','ext4'].includes(p.filesystem))delete info.filesystem;if(!info.size)delete info.size;Object.assign(p,info);if(v.mount&&v.free!=null&&!p.usage)p.usage={total:v.size,free:v.free,used:v.size-v.free};if(!d.size)d.size=d.partitions.reduce((s,p)=>s+(p.size||0),0)}}
function diskTitle(d){const label=d.partitions.find(p=>p.filesystem!=='free'&&p.label&&p.label!==p.device)?.label;return label||d.serial&&d.serial!=='(null)'&&d.serial||d.description||d.device}
function translate(){document.documentElement.lang=language;document.title=t('title');document.querySelectorAll('[data-i]').forEach(n=>n.textContent=t(n.dataset.i));el('refresh').title=el('refresh').ariaLabel=t('refresh');el('language').value=override;}
function renderSidebar(){const nav=el('volumes'),scroll=nav.scrollTop;nav.replaceChildren();for(const d of disks){const button=document.createElement('button');button.className='disk-row'+(d.device===current()?.device?' selected':'');button.setAttribute('aria-pressed',String(d.device===current()?.device));const fs=[...new Set(d.partitions.map(p=>kind(p.filesystem)).filter(f=>!['free','boot','unknown'].includes(f)))];button.classList.add('fs-'+(fs.length===1?fs[0]:'unknown'));button.innerHTML='<paje-symbol name="disk" size="23"></paje-symbol><div><strong>'+esc(diskTitle(d))+'</strong><small>'+esc(d.device+' · '+(d.system?t('system'):d.partitions.length===1&&d.partitions[0].filesystem?format(d.partitions[0].filesystem)+' · '+size(d.size):d.size?size(d.size):t('external')) )+'</small></div>'+(fs.length>1?'<span class="disk-format-dots" aria-label="'+esc(fs.map(format).join(', '))+'">'+fs.map(f=>'<i class="fs-'+f+'" title="'+esc(format(f))+'"></i>').join('')+'</span>':'');button.onclick=()=>chooseDisk(d);nav.append(button)}if(!disks.length)nav.textContent=t(state==='loading'?'loading':state==='error'?'error':'empty');el('count').textContent=disks.length+' '+t('volumes');nav.scrollTop=scroll}
function props(rows){return '<dl>'+rows.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'}
function volumeUsage(p){const v=p?.usage;if(!v?.total)return '';const percent=Math.max(0,Math.min(100,100*v.used/v.total));const free=Math.max(0,Math.min(100,100*v.free/v.total));return '<div class="usagebar"><i style="width:'+percent+'%"></i><b style="width:'+free+'%"></b></div><div class="usagelegend"><span>'+esc(t('used')+' '+size(v.used))+'</span><span>'+esc(t('available')+' '+size(v.free))+'</span></div>'}
function resizeContext(d,p){
 if(!d||!p||d.system||!editMode||p.mount||p.filesystem==='free'||p.start==null||!p.length||p.device===d.device)return null;
 const adjacent=d.partitions.find(v=>v.filesystem==='free'&&v.start===p.start+p.length);
 return adjacent?.length?{disk:d,part:p,free:adjacent,sector:d.sector||512,max:p.length+adjacent.length}:null;
}
function diskMap(d){
 const p=part(),ctx=resizeContext(d,p);
 const proposed=ctx&&resizePreview?.device===p.device?resizePreview.length:p?.length;
 const total=d.partitions.reduce((a,p)=>a+(p.size||0),0)||d.partitions.length||1;
 const hasPreview=!!(ctx&&proposed!==p.length);
 const segments=d.partitions.map(v=>{
  const target=ctx&&v.device===p.device,free=ctx&&v.device===ctx.free.device;
  const bytes=target&&hasPreview?proposed*ctx.sector:free&&hasPreview?Math.max(0,(ctx.max-proposed)*ctx.sector):v.size;
  const grow=Math.max(.0001,(bytes||1)/total);
  return '<div class="segment fs-'+kind(v.filesystem)+(v.device===selected?' active':'')+(target?' resizable':'')+'" data-segment="'+esc(v.device)+'" data-grow="'+grow+'" style="flex-grow:'+grow+'" title="'+esc((v.label||format(v.filesystem))+' · '+size(bytes))+'"><button type="button" class="segment-main" data-part="'+esc(v.device)+'"><span>'+esc(v.label||format(v.filesystem))+'</span><small data-segment-size>'+esc(size(bytes))+'</small></button>'+(target?'<button type="button" class="resize-grip" data-resize role="slider" aria-valuemin="'+p.length+'" aria-valuemax="'+ctx.max+'" aria-valuenow="'+proposed+'" aria-label="'+esc(t('dragResize'))+'" title="'+esc(t('dragResize'))+'"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg></button>':'')+'</div>'
 }).join('');
 return '<div class="disk-map" data-map>'+segments+'</div><div class="map-legend">'+[...new Set(d.partitions.map(p=>p.filesystem||''))].map(f=>'<span><i class="fs-'+kind(f)+'"></i>'+esc(format(f))+'</span>').join('')+'</div>'+(ctx?'<div class="resize-preview"><span id="resize-preview-text">'+esc(hasPreview?t('resizePreview')+' · '+size(proposed*ctx.sector):t('dragResize'))+'</span><div><button id="reset-resize" class="paje-btn paje-btn-ghost" '+(hasPreview?'':'disabled')+'>'+esc(t('resetPreview'))+'</button><button id="review-resize" class="paje-btn paje-btn-primary" '+(hasPreview?'':'disabled')+'>'+esc(t('reviewResize'))+'</button></div></div>':editMode&&!d.system&&p?.device!==d.device&&p?.filesystem!=='free'?'<p class="resize-hint">'+esc(p.mount?t('resizeReadOnly'):t('resizeNoSpace'))+'</p>':'');
}
function bindResize(){
 const d=current(),p=part(),ctx=resizeContext(d,p),grip=document.querySelector('[data-resize]');if(!ctx||!grip)return;
 const find=dev=>[...document.querySelectorAll('[data-segment]')].find(e=>e.dataset.segment===dev);
 const target=find(p.device),free=find(ctx.free.device);
 const total=d.partitions.reduce((s,v)=>s+(v.size||0),0)||1;
 const writePreview=length=>{
   const aligned=Math.round(length/(1024**2/ctx.sector))*(1024**2/ctx.sector);
   const value=Math.max(p.length,Math.min(ctx.max,aligned));
   resizePreview={device:p.device,length:value};
   target.style.flexGrow=Math.max(.0001,value*ctx.sector/total);
   free.style.flexGrow=Math.max(.0001,(ctx.max-value)*ctx.sector/total);
   target.querySelector('[data-segment-size]').textContent=size(value*ctx.sector);
   free.querySelector('[data-segment-size]').textContent=size((ctx.max-value)*ctx.sector);
   grip.setAttribute('aria-valuenow',String(value));grip.setAttribute('aria-valuetext',size(value*ctx.sector));
   el('resize-preview-text').textContent=t('resizePreview')+' · '+size(value*ctx.sector);
   el('review-resize').disabled=el('reset-resize').disabled=value===p.length;
 };
 grip.onpointerdown=e=>{e.preventDefault();e.stopPropagation();grip.setPointerCapture(e.pointerId);
  const origin=e.clientX,initial=resizePreview?.device===p.device?resizePreview.length:p.length;
  const width=target.getBoundingClientRect().width+free.getBoundingClientRect().width;
  grip.onpointermove=ev=>writePreview(initial+(ev.clientX-origin)*ctx.max/Math.max(1,width));
  const done=()=>{grip.onpointermove=null;grip.onpointerup=null;grip.onpointercancel=null;document.body.classList.remove('dragging-resize')};
  document.body.classList.add('dragging-resize');grip.onpointerup=done;grip.onpointercancel=done;
 };
 grip.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const current=resizePreview?.length||p.length;writePreview(e.key==='Home'?p.length:e.key==='End'?ctx.max:current+(e.key==='ArrowRight'?1:-1)*1024**2/ctx.sector)};
 el('reset-resize').onclick=()=>{resizePreview=null;render()};
 el('review-resize').onclick=()=>operationDialog('resize',resizePreview?.length);
}
function partitions(){const d=current(),p=part();if(!d)return '<div class="card">'+esc(t('select'))+'</div>';const rows=d.partitions.map(p=>'<button class="part-row '+(p.device===selected?'selected':'')+'" data-part="'+esc(p.device)+'"><i class="fs-'+kind(p.filesystem)+'"></i><span><strong>'+esc(p.label||format(p.filesystem))+'</strong><small>'+esc(p.filesystem==='free'?t('free'):p.device)+'</small></span><span>'+esc(format(p.filesystem))+'</span><span>'+esc(size(p.size))+'</span><span>'+esc(p.mount||'—')+'</span></button>').join('');
return '<div class="card disk-card"><div class="detail-title"><paje-symbol name="disk" size="38"></paje-symbol><div><h2>'+esc(diskTitle(d))+'</h2><p>'+esc(d.device+' · '+(d.size?size(d.size):t('unknownSize'))+' · '+(d.scheme||t('noPartition')))+'</p></div>'+(d.system?'<span class="badge warn">'+esc(t('protected'))+'</span>':'<button id="edit-mode" class="mode-switch" role="switch" aria-checked="'+editMode+'" title="'+esc(t('toggleEdit'))+'"><span>'+esc(t(editMode?'editMode':'readMode'))+'</span><i></i></button>')+'</div><h3>'+esc(t('partitionMap'))+'</h3>'+diskMap(d)+'<div class="partition-list">'+rows+'</div></div>'+(p?'<div class="card"><h3>'+esc(t('detail'))+'</h3>'+props([[t('device'),p.device],[t('filesystem'),format(p.filesystem)],[t('size'),size(p.size)],[t('status'),p.mount?t('mounted'):t('unmounted')],[t('mount'),p.mount||'—']])+volumeUsage(p)+'</div>':'')+operationCard(d,p)}
function operationCard(d,p){
 const opts=[['disk','create_table','createTable',!d.scheme],['plus','create_partition','createPartition',p?.filesystem==='free'],['disk','format','format',p&&p.filesystem!=='free'&&p.device!==d.device],['expand','resize','resize',p&&p.filesystem!=='free'&&p.device!==d.device],['trash','delete','deletePartition',p&&p.filesystem!=='free'&&p.device!==d.device]];
 return '<div class="card"><h3>'+esc(t('operations'))+'</h3>'+(editMode?'<div class="risk">'+esc(t('powerWarning'))+'</div><p>'+esc(t('editWarning'))+'</p>':'')+'<div class="operation-list">'+opts.map(([icon,op,key,possible])=>'<button data-operation="'+op+'" '+((editMode&&!d.system&&possible)||op==='resize'?'':'disabled')+' title="'+esc(t('password'))+'"><paje-symbol name="'+icon+'" size="20"></paje-symbol><span>'+esc(t(key))+'</span><paje-symbol name="secure" size="13"></paje-symbol></button>').join('')+'</div><p>'+esc(editMode&&!writeCap?.write_enabled?t('serverLocked'):t('pending'))+'</p></div>';
}

function radial(scan){
 const total=scan.size||1, levels=3, center=250, inner=62, thickness=60, arcs=[], data=[];
 const polar=(r,a)=>[center+r*Math.cos(a),center+r*Math.sin(a)];
 function ring(r0,r1,a,b){const e=Math.min(b,a+Math.PI*2-.00001),large=e-a>Math.PI?1:0, p1=polar(r1,a),p2=polar(r1,e),p3=polar(r0,e),p4=polar(r0,a);return 'M '+p1.join(' ')+' A '+r1+' '+r1+' 0 '+large+' 1 '+p2.join(' ')+' L '+p3.join(' ')+' A '+r0+' '+r0+' 0 '+large+' 0 '+p4.join(' ')+' Z';}
 function walk(nodes,start,end,level,prefix,branch=0){
   if(level>=levels)return;const sum=nodes.reduce((n,r)=>n+(r.size||0),0)||1;let cursor=start;
   nodes.forEach((r,i)=>{const next=cursor+(end-start)*r.size/sum, path=prefix?prefix+'/'+r.name:r.name, color=level===0?i%8:branch, index=data.length;
     data.push({...r,path,share:100*r.size/total});
     if(next-cursor>=.001){const a=cursor+.0008,b=next-.0008;if(b>a){const title=(r.kind==='other'?t('other'):r.name)+' · '+size(r.size);arcs.push('<path tabindex="0" role="'+(r.kind==='directory'?'button':'img')+'" data-arc="'+index+'" class="radial-segment" d="'+ring(inner+level*thickness,inner+(level+1)*thickness-2,a,b)+'" style="fill:var(--chart-'+color+');fill-opacity:'+(level===0?1:level===1?.79:.59)+'" aria-label="'+esc(title)+'"><title>'+esc(title)+'</title></path>')}}
     if(r.children?.length&&r.kind==='directory'){const childTotal=r.children.reduce((n,x)=>n+x.size,0);walk(r.children,cursor,cursor+(next-cursor)*Math.min(1,childTotal/r.size),level+1,path,color)}
     cursor=next;
   });
 }
 walk(scan.children||[],-Math.PI/2,Math.PI*1.5,0,scan.path||'');
 window.radialItems=data;
 const crumbs=[{name:scan.root||t('root'),path:''}];let path='';for(const name of (scan.path||'').split('/').filter(Boolean)){path=path?path+'/'+name:name;crumbs.push({name,path})}
 return '<div class="sunburst-head"><nav class="scan-crumbs">'+crumbs.map(c=>'<button data-drill="'+esc(c.path)+'">'+esc(c.name)+'</button>').join('<span>›</span>')+'</nav>'+(scan.path?'<button class="icon" data-drill="'+esc(scan.path.split('/').slice(0,-1).join('/'))+'"><paje-symbol name="up" size="16"></paje-symbol> '+esc(t('back'))+'</button>':'')+'</div><div class="sunburst-layout"><div class="sunburst-visual"><div class="sunburst-wrap"><svg class="sunburst" viewBox="0 0 500 500" role="group" aria-label="'+esc(t('rings'))+'"><circle cx="250" cy="250" r="244" class="radial-track"/>'+arcs.join('')+'<circle cx="250" cy="250" r="60" class="radial-center"/><text x="250" y="238" class="sunburst-center-label">'+esc(t('scanned'))+'</text><text x="250" y="263" class="sunburst-center-value">'+esc(size(scan.size))+'</text></svg><div id="arc-tooltip" class="arc-tooltip" hidden></div></div></div><div class="sunburst-side"><div id="arc-info" class="arc-info"><p>'+esc(t('hoverHint'))+'</p></div><h3>'+esc(t('folders'))+'</h3><div class="scan-list">'+(scan.children||[]).map((r,i)=>'<button '+(r.kind==='directory'?'data-drill="'+esc(scan.path?scan.path+'/'+r.name:r.name)+'"':'disabled')+'><i style="background:var(--chart-'+i%8+')"></i><paje-symbol name="'+(r.kind==='directory'?'folder':'file')+'" size="15"></paje-symbol><span title="'+esc(r.name)+'">'+esc(r.kind==='other'?t('other'):r.name)+'</span><strong>'+esc(size(r.size))+'</strong></button>').join('')+'</div><div class="largest"><div class="largest-heading"><h3>'+esc(t('largest'))+'</h3><label class="file-search"><paje-symbol name="search" size="15"></paje-symbol><input id="file-search" type="search" placeholder="'+esc(t('searchFiles'))+'" aria-label="'+esc(t('searchFiles'))+'" value="'+esc(fileQuery)+'"></label></div><div class="largest-list">'+((scan.largest||[]).length?scan.largest.map((f,i)=>'<div data-largest="'+i+'"><paje-symbol name="file" size="16"></paje-symbol><span title="'+esc(f.path)+'">'+esc(f.path)+'</span><strong>'+esc(size(f.size))+'</strong>'+(scan.personal&&f.identity?'<button class="icon file-trash" data-trash="'+i+'" title="'+esc(t('trash'))+'" aria-label="'+esc(t('trash'))+'"><paje-symbol name="trash" size="16"></paje-symbol></button>':'')+'</div>').join(''):'<p>'+esc(t('noFiles'))+'</p>')+'<p class="search-empty" id="search-empty" hidden>'+esc(t('noMatches'))+'</p></div><small id="file-count"></small></div></div></div><p class="scan-summary">'+esc(scan.entries+' '+t('entries'))+(scan.partial?' · '+esc(t('partial')):'')+'</p>';
}
function analysis(){const d=current(),p=part();if(!d)return '<div class="card">'+esc(t('select'))+'</div>';
 const mounted=d.partitions.filter(p=>p.mount);
 return '<div class="card analysis-overview '+(scan?'has-scan':'')+'"><h3>'+esc(t('analysisTitle'))+'</h3><p>'+esc(t('scanHelp'))+'</p><div class="analysis-volumes">'+mounted.map(v=>'<button data-part="'+esc(v.device)+'" class="'+(v.device===selected&&!personalMode?'selected':'')+'"><paje-symbol name="disk" size="17"></paje-symbol>'+esc(v.label+' · '+v.mount)+'</button>').join('')+(d.system?'<button id="workspace-mode" class="'+(personalMode?'selected':'')+'"><paje-symbol name="folder" size="17"></paje-symbol>'+esc(t('workspace'))+'</button>':'')+'</div>'+(p?.mount||personalMode?'<h3>'+esc(personalMode?t('workspace'):p.label+' · '+p.mount)+'</h3>'+volumeUsage(personalMode?(scan?.usage?{usage:scan.usage}:d.partitions.find(v=>v.mount==='/home')):p)+'<button class="paje-btn paje-btn-primary" id="scan" '+(busy||!backend?'disabled':'')+'>'+esc(busy?t('analyzing'):t('scan'))+'</button>':'<p>'+esc(t('selectMounted'))+'</p>')+'</div>'+(scan?'<div class="card sunburst-card"><h3>'+esc(t('rings'))+'</h3>'+radial(scan)+'</div>':'');
}
function filterLargest(){
 const field=el('file-search');if(!field)return;
 fileQuery=field.value;const needle=fileQuery.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase();let matches=0;
 for(const row of document.querySelectorAll('[data-largest]')){const f=scan.largest[Number(row.dataset.largest)];const yes=f.path.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().includes(needle);row.hidden=!yes;if(yes)matches++}
 if(el('search-empty'))el('search-empty').hidden=matches>0||!needle;
 if(el('file-count'))el('file-count').textContent=matches+' '+t('of')+' '+(scan.largest||[]).length+' '+t('results');
}
function bindRadial(){
 const field=el('file-search');if(field){field.oninput=filterLargest;filterLargest()}
 const tooltip=el('arc-tooltip'),info=el('arc-info');
 for(const path of document.querySelectorAll('[data-arc]')){
  const entry=window.radialItems[Number(path.dataset.arc)];if(!entry)continue;
  const show=(event)=>{const label=entry.kind==='other'?t('other'):entry.name;const desc='<strong>'+esc(label)+'</strong><span>'+esc(size(entry.size))+' · '+esc(new Intl.NumberFormat(language,{maximumFractionDigits:1}).format(entry.share))+'%</span><small>'+esc(entry.path)+'</small><small>'+esc(entry.kind==='directory'?t('clickToOpen'):t('fileDetail'))+'</small>';info.innerHTML=desc;if(scan.personal&&entry.kind==='file'&&entry.identity){const b=document.createElement('button');b.className='paje-btn paje-btn-ghost arc-trash';b.textContent=t('trash');b.onclick=()=>confirmTrash(entry);info.append(b)}if(event.type==='pointerenter'||event.type==='pointermove'){tooltip.innerHTML=desc;tooltip.hidden=false;const host=tooltip.parentElement.getBoundingClientRect();tooltip.style.left=Math.max(0,Math.min(host.width-180,event.clientX-host.left+12))+'px';tooltip.style.top=Math.max(0,event.clientY-host.top+12)+'px'}};
  path.onpointerenter=show;path.onpointermove=show;path.onpointerleave=()=>tooltip.hidden=true;path.onfocus=show;path.onblur=()=>tooltip.hidden=true;
  if(entry.kind==='file'){path.onclick=show;if(scan.personal&&entry.identity)path.oncontextmenu=e=>{e.preventDefault();confirmTrash(entry)}}
  if(entry.kind==='directory'){path.onclick=()=>runScan(entry.path);path.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();runScan(entry.path)}}}
 }
 document.querySelectorAll('[data-trash]').forEach(b=>b.onclick=()=>{const f=scan.largest[Number(b.dataset.trash)];if(f)confirmTrash({...f,name:f.path.split('/').pop(),path:scan.path?scan.path+'/'+f.path:f.path})});
 document.querySelectorAll('[data-drill]').forEach(b=>b.onclick=()=>runScan(b.dataset.drill));
}
function cleanup(){return '<div class="card"><h3>'+esc(t('cleanupTitle'))+'</h3><p>'+esc(t('cleanupHelp'))+'</p><button class="paje-btn paje-btn-primary" id="clean-scan" '+(busy||!backend?'disabled':'')+'>'+esc(busy?t('analyzing'):t('cleanScan'))+'</button>'+(clean?'<div class="cleanup-list">'+clean.categories.map(c=>'<div><paje-symbol name="folder" size="20"></paje-symbol><span>'+esc(t(c.id))+'</span><strong>'+esc(c.available?size(c.size):t('unknown'))+'</strong>'+(c.partial?'<small>'+esc(t('partial'))+'</small>':'')+'</div>').join('')+'</div>':'')+'</div><div class="card"><button class="paje-btn" disabled><paje-symbol name="secure" size="16"></paje-symbol> '+esc(t('cleanupAction'))+'</button><p>'+esc(t('cleanBlocked'))+'</p></div>'}
function render(){globalEventBus.emit('discos:view');translate();renderSidebar();document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-selected',String(b.dataset.tab===tab))});el('content').innerHTML=tab==='partitions'?partitions():tab==='analysis'?analysis():cleanup();el('content').querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>{const p=current()?.partitions.find(p=>p.device===b.dataset.part);if(p)choosePart(p)});if(el('scan'))el('scan').onclick=()=>runScan('');if(el('workspace-mode'))el('workspace-mode').onclick=()=>{personalMode=true;scan=null;runScan('')};if(el('edit-mode'))el('edit-mode').onclick=()=>{editMode=!editMode;resizePreview=null;render()};if(tab==='partitions')bindResize();document.querySelectorAll('[data-operation]').forEach(b=>b.onclick=()=>b.dataset.operation==='resize'&&!editMode?showResize():operationDialog(b.dataset.operation,b.dataset.operation==='resize'?resizePreview?.length:null));if(tab==='analysis'&&scan)bindRadial();if(el('clean-scan'))el('clean-scan').onclick=runClean;el('status').textContent=state==='loading'?t('loading'):state==='error'?t('error'):!backend?t('limited'):scanError?t('scanError'):notice}
async function json(url){const r=await fetch(url,{credentials:'include',cache:'no-store'});if(!r.ok)throw Error(String(r.status));return r.json()}
async function load(){state='loading';try{const results=await Promise.allSettled([json(API+'/inventory'),json(ORIGIN+'/api/volumes'),json(ORIGIN+'/api/partition-admin/capabilities')]);writeCap=results[2].status==='fulfilled'?results[2].value:null;backend=results[0].status==='fulfilled';disks=backend?results[0].value.disks:[];if(results[1].status==='fulfilled')merge(results[1].value);if(!backend&&results[1].status!=='fulfilled')throw Error();const match=disks.find(d=>d.partitions.some(p=>p.device===selected));if(match)selectedDisk=match.device;else if(disks.length){const d=disks.find(d=>d.system)||disks[0];selectedDisk=d.device;selected=d.partitions.find(p=>p.mount)?.device||d.partitions[0]?.device||''}state='ready'}catch{state='error'}render()}
async function runScan(path=''){if(busy)return;const device=selected;busy=true;scanError=false;fileQuery='';render();try{const result=await json((personalMode?ORIGIN+'/api/apps/service-workspace.files/analysis':API+'/analysis/'+encodeURIComponent(device))+'?'+new URLSearchParams({path}));if(device===selected){scan=result;scanPath=path}}catch{scanError=true}finally{busy=false;render()}}
function modal(title,body,action,onConfirm){
 const d=document.createElement('dialog');d.className='disk-modal';
 d.innerHTML='<header><paje-symbol name="info" size="24"></paje-symbol><h3>'+esc(title)+'</h3></header><div class="modal-body">'+body+'</div><footer><button class="paje-btn paje-btn-ghost" data-cancel>'+esc(t('cancel'))+'</button>'+(action?'<button class="paje-btn paje-btn-primary" data-confirm>'+esc(action)+'</button>':'')+'</footer>';
 document.body.append(d);d.querySelector('[data-cancel]').onclick=()=>d.close();d.addEventListener('close',()=>d.remove(),{once:true});
 if(action)d.querySelector('[data-confirm]').onclick=async()=>{d.querySelector('[data-confirm]').disabled=true;await onConfirm(d)};
 d.showModal();return d;
}
function confirmTrash(entry){
 if(!scan?.personal||!entry.identity)return;
 modal(t('trashTitle'),'<p>'+esc(t('trashMessage'))+'</p><dl><dt>'+esc(t('file'))+'</dt><dd>'+esc(entry.path)+'</dd><dt>'+esc(t('size'))+'</dt><dd>'+esc(size(entry.size))+'</dd></dl><p class="modal-error" role="alert"></p>',t('confirmTrash'),async d=>{
  try{const r=await fetch(ORIGIN+'/api/apps/service-workspace.files/analysis/trash',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:entry.path,identity:entry.identity})});if(!r.ok)throw Error();d.close();notice=t('trashDone');await runScan(scan.path||'')}
  catch{d.querySelector('.modal-error').textContent=t('trashFailed');d.querySelector('[data-confirm]').disabled=false}
 });
}
function operationDialog(op, desired=null){
 const d=current(),p=part();if(!d||d.system)return;
 const labels={create_table:'createTable',create_partition:'createPartition',format:'format',resize:'resizeTitle',delete:'deletePartition'};
 const sector=d.sector||512,align=1024**2/sector;
 const next=op==='resize'?d.partitions.find(v=>v.filesystem==='free'&&v.start===p?.start+p?.length):null;
 const start=op==='create_partition'?Math.ceil(p.start/align)*align:0;
 const max=op==='resize'?(p.length+(next?.length||0))*sector/1024**2:op==='create_partition'?(p.start+p.length-start)*sector/1024**2:0;
 const fields=op==='create_table'?'<label>'+esc(t('table'))+'<select id="op-scheme" class="paje-input"><option>GPT</option><option>MBR</option></select></label><p>'+esc(t('newTableNote'))+'</p>':
 op==='create_partition'||op==='format'?'<label>'+esc(t('formatType'))+'<select id="op-format" class="paje-input"><option>UFS</option><option>FAT32</option><option>NTFS</option></select></label>':'';
 const sized=op==='resize'||op==='create_partition'?'<label>'+esc(t('requestedSize'))+'<input id="op-size" class="paje-input" type="number" min="16" max="'+Math.floor(max)+'" value="'+Math.floor(desired?desired*sector/1024**2:max)+'"></label>':'';
 const detail=props([[t('disk'),d.device],[t('partitionName'),p?.device||'—'],[t('scheme'),d.scheme||'—']]);
 const dlog=modal(t(labels[op]),detail+fields+sized+(op==='create_partition'?'<p>'+esc(t('freeSpaceNote'))+'</p>':'')+((op==='format'||op==='delete')?'<div class="risk">'+esc(t('formatNote'))+'</div>':'')+'<div class="risk">'+esc(t('powerWarning'))+'</div><p>'+esc(t('backupWarning'))+'</p><div id="plan-result"></div>',t('plan'),async dlg=>{
  const spec={disk:d.device,operation:op,partition:p?.device||'',start,scheme:dlg.querySelector('#op-scheme')?.value||d.scheme||'GPT',format:dlg.querySelector('#op-format')?.value||'UFS',size:Math.floor(Number(dlg.querySelector('#op-size')?.value||0)*1024**2/sector)};
  const result=dlg.querySelector('#plan-result');const button=dlg.querySelector('[data-confirm]');
  if((op==='create_partition'||op==='resize')&&(!spec.size||spec.size*sector/1024**2>max)){result.textContent=t('operationFailed');button.disabled=false;return}
  if(!writeCap){result.textContent=t('planLocal');button.disabled=false;return}
  try{
   const r=await fetch(ORIGIN+'/api/partition-admin/plan',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(spec)});const data=await r.json();if(!r.ok)throw Error(data.detail||t('operationFailed'));
   result.innerHTML='<p>'+esc(data.write_enabled?t('planReady'):t('planLocal'))+'</p>';
   if(!data.write_enabled){button.disabled=false;return}
   const auth=document.createElement('div');auth.className='auth-fields';auth.innerHTML='<label>'+esc(t('confirmDisk'))+'<input id="confirm-disk" class="paje-input" autocomplete="off"></label><label>'+esc(t('adminPassword'))+'<input id="admin-password" class="paje-input" type="password" autocomplete="current-password"></label><p class="modal-error" role="alert"></p>';result.append(auth);
   button.textContent=t('apply');button.disabled=false;button.onclick=async()=>{if(auth.querySelector('#confirm-disk').value!==d.device){auth.querySelector('.modal-error').textContent=t('confirmDisk');return}button.disabled=true;const password=auth.querySelector('#admin-password').value;auth.querySelector('#admin-password').value='';
    try{const r=await fetch(ORIGIN+'/api/partition-admin/apply',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:data.plan,confirm:d.device,password})});const answer=await r.json();if(!r.ok)throw Error(answer.detail||t('operationFailed'));dlg.close();editMode=false;notice=t('operationDone');await load()}catch(e){auth.querySelector('.modal-error').textContent=e.message;button.disabled=true}
   };
  }catch(e){result.textContent=e.message;button.disabled=false}
 });
}
function showResize(){
 const d=current(),p=part();
 const real=Boolean(p&&p.filesystem!=='free'&&p.start!=null&&p.length&&p.device!==d?.device);
 const next=real?d.partitions.find(v=>v.filesystem==='free'&&v.start===p.start+p.length):null;
 const checks=[[t('checkPartition'),real],[t('checkSystem'),!d?.system],[t('checkMounted'),real&&!p.mount],[t('checkSpace'),Boolean(next?.size)],[t('checkFS'),real&&p.filesystem==='ufs']];
 modal(t('resizeTitle'),'<p>'+esc(t('resizeIntro'))+'</p><div class="risk">'+esc(t('powerWarning'))+'</div><p>'+esc(t('backupWarning'))+'</p><h4>'+esc(t('checkResult'))+'</h4><div class="preflight">'+checks.map(([label,ok])=>'<div><paje-symbol name="'+(ok?'check':'secure')+'" size="16"></paje-symbol><span>'+esc(label)+'</span><strong class="'+(ok?'ok':'fail')+'">'+esc(t(ok?'checkOK':'checkFail'))+'</strong></div>').join('')+'</div>'+props([[t('maxGrow'),next?size(next.size):'—']])+'<p>'+esc(t('resizeUnavailable'))+'</p>',null,()=>{});
}
async function runClean(){busy=true;render();try{clean=await json(API+'/cleanup')}catch{el('status').textContent=t('scanError')}finally{busy=false;render()}}
el('refresh').onclick=load;document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});
el('language').onchange=()=>{override=el('language').value;language=override||systemLang;parent.postMessage({type:'paje:locale-override',locale:override},ORIGIN);render()};
window.addEventListener('storage',e=>{if(e.key==='paje.discos.selection'){selected=requested();tab='partitions';load()}});
window.addEventListener('message',e=>{if(e.source!==parent||e.origin!==ORIGIN)return;if(e.data?.type==='paje:tema'&&['dark','light'].includes(e.data.theme)){document.documentElement.dataset.theme=e.data.theme;return}if(e.data?.type==='paje:locale'){systemLang=translations[e.data.locale]?e.data.locale:'pt-BR';override=translations[e.data.override]?e.data.override:'';language=override||systemLang;render()}});
parent.postMessage({type:'paje:locale-request'},ORIGIN);render();load().then(()=>{
  globalEventBus.shareView?.({
    changed:'discos:view',
    read:()=>({tab,device:current()?.device||'',partition:selected||''}),
    apply:view=>{
      if(!['partitions','analysis','cleanup'].includes(view.tab)||busy)return;
      const disk=disks.find(d=>d.device===view.device);
      if(disk&&disk!==current())chooseDisk(disk);
      if(disk?.partitions.some(p=>p.device===view.partition))selected=view.partition;
      tab=view.tab;
      render();
    }
  });
});

window.addEventListener('message',event=>{
 if(event.source!==parent||event.origin!=='http://127.0.0.1:8000'||event.data?.type!=='paje:menu-action')return;
 if(['partitions','analysis','cleanup'].includes(event.data.action))document.querySelector('[data-tab="'+event.data.action+'"]')?.click();
});

// Global launcher shortcut, delegated only to the registered shell.
window.addEventListener('keydown',event=>{
 if(parent!==window&&(event.ctrlKey||event.metaKey)&&event.code==='Space'){
   event.preventDefault();event.stopPropagation();parent.postMessage({type:'paje:search-toggle'},'http://127.0.0.1:8000');
 }
},true);
