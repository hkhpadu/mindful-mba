/* Google Sheets sync for Mindful MBA. Private file IDs and tokens are never bundled. */
(function(){
'use strict';
const M=window.MindfulSyncModel, CLIENT='661101118678-11tlhblu5i6ogso188cahcrbkq418m4b.apps.googleusercontent.com', PROJECT='661101118678', SCOPE='https://www.googleapis.com/auth/drive.file';
const CONFIG='mindful-mba-sync-config-v1', META='mindful-mba-sync-meta-v1', HEAD=['event_id','device_id','track_id','entity_id','field','operation','value_json','parent_event_ids_json','occurred_at_utc','schema_version'];
const read=(key,fallback)=>{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback}, put=(key,value)=>localStorage.setItem(key,JSON.stringify(value)), uuid=()=>crypto.randomUUID();
let cfg,meta,token='',expires=0,busy=false,attached,changeTimer,active=Date.now(),idle=false,backoff=0,conflicts=[],message='Local only — connect Google to sync.',ready=false;
let root,info,connectBtn,syncBtn,reportBtn,dialog,conflictList, keyInput, projectInput;
const $=s=>document.querySelector(s);
function initMeta(){cfg=read(CONFIG,{});meta=read(META,{device:uuid(),baseline:{},pending:[],heads:{},lastSync:null});if(meta.applying)finishApply();}
function readStates(){return Object.fromEntries(Object.entries(M.tracks).map(([t,c])=>[t,read(c.key,M.blank())]));}
function flatStates(states=readStates()){return Object.assign({},...Object.entries(states).map(([t,s])=>M.flatten(t,s)))}
function persist(){put(META,meta)}
function event(k,value,parents,op){const [track,entity,field]=JSON.parse(k);return {id:uuid(),device:meta.device,track,entity,field,op:op|| (value===null?'clear':'set'),value,parents,at:new Date().toISOString()};}
function capture(){
 meta=read(META,meta);if(meta.applying)finishApply();
 const local=flatStates(),diff=M.changes(meta.baseline,local);if(!diff.length)return;
 const all=M.heads([...Object.values(meta.heads).flat(),...meta.pending]);
 const next={...meta,baseline:local,pending:[...meta.pending]};
 for(const [k,v] of diff)next.pending.push(event(k,v,(all[k]||[]).map(e=>e.id)));
 put(META,next);meta=next;
}
function finishApply(){
 const a=meta.applying;if(!a)return;
 for(const [t,s] of Object.entries(a.states))put(M.tracks[t].key,s);
 const next={...meta,baseline:flatStates(a.states),heads:a.heads,pending:a.pending,lastSync:a.lastSync};delete next.applying;put(META,next);meta=next;
}
function apply(remote,acked,confirmed){
 capture();
 const pending=meta.pending.filter(e=>!acked.has(e.id)),h=M.heads([...remote,...pending]),p=M.project(h,flatStates());
 const current=readStates(),states=Object.fromEntries(Object.entries(current).map(([t,s])=>[t,M.inflate(t,p.values,s)]));
 // Recovery marker allows interrupted writes to finish without treating partial application as local new edits.
 const next={...meta,applying:{states,heads:M.heads(remote),pending,lastSync:confirmed?new Date().toISOString():meta.lastSync}};put(META,next);meta=next;finishApply();conflicts=p.conflicts;
 if(attached&&M.changes(M.flatten(attached.track,current[attached.track]),M.flatten(attached.track,states[attached.track])).length)attached.reload(states[attached.track]);return {p,h};
}
function safeText(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function status(msg){if(msg!==undefined)message=msg;if(!info)return;
 let dirty=0;try{dirty=M.changes(meta.baseline,flatStates()).length+meta.pending.length}catch{}
 info.textContent=message+(dirty?' · '+dirty+' pending':'')+(meta.lastSync?' · Last verified '+new Date(meta.lastSync).toLocaleString():'');
 connectBtn.textContent=token&&Date.now()<expires?(cfg.file?'Google connected':'Choose tracker'):(cfg.file?'Reconnect Google':'Connect Google');
 connectBtn.disabled=busy;syncBtn.disabled=busy;reportBtn.disabled=busy||!cfg.file;
 root.dataset.syncstate=conflicts.length?'conflict':token&&Date.now()<expires?'connected':'local';renderConflicts();
}
function renderConflicts(){
 if(!conflictList)return;conflictList.replaceChildren();if(!conflicts.length)return;
 const h=document.createElement('strong');h.textContent=conflicts.length+' conflicting change(s) — choose the version to keep';conflictList.append(h);
 for(const c of conflicts){const d=document.createElement('details'),summary=document.createElement('summary');const [,e,f]=JSON.parse(c.key);summary.textContent=e+' · '+f;d.append(summary);for(const alt of c.alternatives){const p=document.createElement('p'),b=document.createElement('button');p.textContent=(alt.value===null?'(cleared)':String(alt.value))+' — '+alt.at;b.type='button';b.textContent='Keep this version';b.addEventListener('click',()=>resolve(c,alt));d.append(p,b)}conflictList.append(d);}
}
function resolve(c,alt){try{capture();const h=M.heads([...Object.values(meta.heads).flat(),...meta.pending]);const e=event(c.key,alt.value,(h[c.key]||[]).map(x=>x.id),'resolve');meta.pending.push(e);persist();apply(Object.values(meta.heads).flat(),new Set(),false);status('Resolution saved locally. Sync to confirm.');if(token)sync();}catch(e){status(e.message)}}
function script(src){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.async=true;s.onload=resolve;s.onerror=()=>reject(Error('Google sign-in could not load. Local progress is still saved.'));document.head.append(s);})}
let libraries;
function loadGoogle(){return libraries??=(Promise.all([script('https://accounts.google.com/gsi/client'),script('https://apis.google.com/js/api.js')]).then(()=>new Promise((res,rej)=>gapi.load('picker',{callback:res,onerror:()=>rej(Error('Picker could not load')),timeout:10000,ontimeout:()=>rej(Error('Picker load timed out'))}))).then(()=>{ready=true;status();}).catch(e=>{libraries=null;status(e.message);throw e;}));}
function setup(){
 keyInput.value=cfg.apiKey||'';projectInput.value=cfg.project||PROJECT;dialog.hidden=false;keyInput.focus();
}
function requestToken(){
 if(!ready){status('Google is loading. Press Connect Google again shortly.');loadGoogle().catch(()=>{});return;}
 active=Date.now();idle=false;
 if(!cfg.file&&!cfg.apiKey){setup();return;}
 const client=google.accounts.oauth2.initTokenClient({client_id:CLIENT,scope:SCOPE,prompt:'select_account',callback:async response=>{
 if(response.error||!response.access_token){status('Google authorization cancelled or denied. Local progress is safe.');return;}
 if(!google.accounts.oauth2.hasGrantedAllScopes(response,SCOPE)){status('File-specific access was not granted.');return;}
 token=response.access_token;expires=Date.now()+Math.max(0,(Number(response.expires_in)||3600)-60)*1000;
 if(cfg.file){await sync();}else choose();},error_callback:()=>status('Google sign-in popup closed or blocked. Try again.')});
 client.requestAccessToken();
}
function choose(){
 if(!cfg.apiKey){setup();return;}try{
 const view=new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMode(google.picker.DocsViewMode.LIST);
 const picker=new google.picker.PickerBuilder().addView(view).setSelectableMimeTypes('application/vnd.google-apps.spreadsheet').setOAuthToken(token).setDeveloperKey(cfg.apiKey).setAppId(cfg.project||PROJECT).setOrigin(location.origin).setTitle('Choose Mindful MBA Progress').setCallback(async data=>{
  if(data.action===google.picker.Action.PICKED){const doc=data.docs?.[0];if(!doc?.id)return;busy=true;status('Checking private tracker…');try{await validate(doc.id);if(cfg.file&&cfg.file!==doc.id)throw Error('This device is already linked to another tracker. No data sent.');cfg.file=doc.id;put(CONFIG,cfg);status('Tracker linked.');}catch(e){status(e.message);return;}finally{busy=false;status();}await sync();}
  else if(data.action===google.picker.Action.CANCEL)status('File selection cancelled. No data sent.');
 }).build();picker.setVisible(true);
 }catch(e){status('Picker unavailable. Check the restricted browser API key and project number.');}}
async function api(file,path='',options={}){
 if(!token||Date.now()>=expires)throw Error('Reconnect Google — authorization expired.');
 const base='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(file);
 const response=await fetch(base+path,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...options.headers}});
 if(response.status===401){token='';expires=0;throw Error('Reconnect Google — authorization expired.');}
 if(response.status===403)throw Error('Google denied tracker access. Check account, Drive file permission, API setup and Picker.');
 if(response.status===429)throw Error('Google rate limit. Pending changes preserved.');
 if(!response.ok)throw Error('Google sync error ('+response.status+'). Pending changes preserved.');
 return response.json();
}
async function values(file,range){return (await api(file,'/values/'+encodeURIComponent(range)+'?valueRenderOption=UNFORMATTED_VALUE')).values||[];}
async function validate(file){
 const z=await api(file,'?fields=properties(title),sheets(properties(title))');
 if(z.properties?.title!=='Mindful MBA Progress'||!['Events','ActivityIndex','Settings','ProgressView','WeekView','BooksView','ReviewView','ConflictsView'].every(n=>z.sheets?.some(s=>s.properties.title===n)))throw Error('Select the original Mindful MBA Progress spreadsheet, not another file.');
 const [head,ids,settings]=await Promise.all([values(file,'Events!A1:J1'),values(file,'ActivityIndex!A2:A145'),values(file,'Settings!A2:B9')]);
 if(JSON.stringify(head[0])!==JSON.stringify(HEAD)||!settings.some(r=>r[0]==='schema_version'&&String(r[1])==='1'))throw Error('Tracker schema does not match. No data sent.');
 const expected=[];for(const [t,c] of Object.entries(M.tracks))for(let w=0;w<c.weeks;w++)for(let j=0;j<4;j++)expected.push(M.actId(t,w,j));
 if(JSON.stringify(ids.map(r=>r[0]).sort())!==JSON.stringify(expected.sort()))throw Error('Tracker activity catalog does not match. No data sent.');
}
async function pull(file){const r=await values(file,'Events!A1:J');if(JSON.stringify(r.shift())!==JSON.stringify(HEAD))throw Error('Event log header changed. No data sent.');return r.filter(r=>r.some(x=>x!==''&&x!==null)).map(M.parseRow);}
async function sync(forceReport=false){
 if(busy)return;
 try{capture();}catch(e){status('Local queue storage failed; back up now. '+e.message);return;}
 if(!navigator.onLine){status('Offline — saved on this device.');return;}
 if(!token||Date.now()>=expires||!cfg.file){status('Local progress saved. Reconnect Google to upload.');return;}
 busy=true;status('Checking Google Drive…');
 try{
 const file=cfg.file;const hadPending=meta.pending.length>0;await validate(file);let remote=await pull(file),seen=new Set(remote.map(e=>e.id));
 // Never re-send acknowledged events, even after an ambiguous network response.
 capture();let queue=meta.pending.filter(e=>!seen.has(e.id));let wrote=false;
 if(queue.length){for(let i=0;i<queue.length;i+=100){await api(file,'/values/'+encodeURIComponent('Events!A1:J')+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({majorDimension:'ROWS',values:queue.slice(i,i+100).map(M.row)})});}remote=await pull(file);seen=new Set(remote.map(e=>e.id));if(queue.some(e=>!seen.has(e.id)))throw Error('Google has not confirmed every event. Pending changes preserved.');wrote=true;}
 const result=apply(remote,seen,true);
 // Only refresh projections after changed events or explicit report request; Events remains authoritative.
 if(wrote||hadPending||forceReport){try{const h=M.heads(remote);await projections(file,{h,p:M.project(h)},remote);}catch(e){status('Events safely synced; tracker report refresh failed. '+e.message);return;}}
 backoff=0;status(conflicts.length?'Synced — conflicting versions need review.':'Synced to Google Drive.');
 }catch(e){backoff=Date.now()+60000;status(e.message||'Sync failed. Pending data preserved.');}finally{busy=false;status();}
}
async function projections(file,{p,h},remote){
 const [a,w,b]=await Promise.all([values(file,'ProgressView!A2:A145'),values(file,'WeekView!A2:A37'),values(file,'BooksView!A2:A24')]);
 const checkIds=(rows,expected)=>{if(rows.length!==expected.length||JSON.stringify(rows.map(r=>r[0]).sort())!==JSON.stringify(expected.sort()))throw Error('Tracker report IDs changed; event log remains safe.');};
 const activityIds=[],weekIds=[],bookIds=[];for(const [t,c] of Object.entries(M.tracks)){for(let i=0;i<c.weeks;i++){weekIds.push(M.weekId(t,i));for(let j=0;j<4;j++)activityIds.push(M.actId(t,i,j));}for(let i=0;i<c.books;i++)bookIds.push(M.bookId(t,i));}checkIds(a,activityIds);checkIds(w,weekIds);checkIds(b,bookIds);
 const data=[],lookup=(t,e,f)=>p.values[M.fieldKey(t,e,f)]??'',stamp=(t,e,f)=>{const es=h[M.fieldKey(t,e,f)]||[];return es.map(x=>x.at).sort().at(-1)||'';};
 for(let i=0;i<a.length;i++){const id=a[i][0],t=id.split(':')[0];if(!M.valid(t,id,'status','not_started'))throw Error('Progress rows changed');let s=lookup(t,id,'status')||'not_started';data.push({range:'ProgressView!B'+(i+2)+':F'+(i+2),values:[[s,lookup(t,id,'minutes_logged')||0,lookup(t,id,'resume_marker'),['status','minutes_logged','resume_marker'].map(f=>stamp(t,id,f)).sort().at(-1)||'',s==='completed'?stamp(t,id,'status'):'']]});}
 let reviews=[];
 for(let i=0;i<w.length;i++){const id=w[i][0],t=id.split(':')[0],statuses=[1,2,3,4].map(j=>lookup(t,id+':s'+j,'status')||'not_started'),n=statuses.filter(s=>s==='completed').length,logged=n===4?lookup(t,id,'logged_date'):'';
 data.push({range:'WeekView!B'+(i+2),values:[[logged?'completed':statuses.some(s=>s!=='not_started')?'in_progress':'not_started']]},{range:'WeekView!D'+(i+2)+':F'+(i+2),values:[[lookup(t,id,'journal'),lookup(t,id,'evidence'),logged]]});
 if(logged)for(const day of [1,7,30,90]){let date=new Date(logged+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+day);if(!isNaN(date))reviews.push([id+':r'+day,date.toISOString().slice(0,10),lookup(t,id,'review_'+day)]);}
 }
 for(let i=0;i<b.length;i++){let id=b[i][0],t=id.split(':')[0];data.push({range:'BooksView!B'+(i+2),values:[[lookup(t,id,'book_status')||'not_started']]});}
 // Clear previous generated report records with blank values, not the source event history.
 const reviewRows=Array.from({length:144},(_,i)=>reviews[i]||['','','']);
 const oldConf=await values(file,'ConflictsView!A2:D');const cr=p.conflicts.map(c=>{const [,e,f]=JSON.parse(c.key);return [e,f,JSON.stringify(c.alternatives.map(x=>x.id)),'unresolved'];});
 data.push({range:'ReviewView!A2:C145',values:reviewRows},{range:'ConflictsView!A2:D'+(Math.max(oldConf.length,cr.length,1)+1),values:Array.from({length:Math.max(oldConf.length,cr.length,1)},(_,i)=>cr[i]||['','','',''])},{range:'Settings!B7:B8',values:[['connected'],['Report updated '+new Date().toISOString()+'; Events is canonical']]});
 await api(file,'/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'RAW',data})});
}
function activity(){if(idle){idle=false;status('Session resumed. Sync now, or wait for automatic sync.');}active=Date.now();}
function changed(){clearTimeout(changeTimer);changeTimer=setTimeout(()=>{try{capture();status()}catch(e){status('Local queue unavailable; export a backup.')}},800);}
function mount(){
 root=document.createElement('section');root.className='syncbar';root.setAttribute('aria-label','Google Drive synchronization');
 root.innerHTML='<div class="synchead"><div><strong>Learning sync</strong><div class="syncinfo" id="sync-info" role="status"></div></div><div class="controls"><button type="button" id="sync-connect">Connect Google</button><button type="button" id="sync-now">Sync now</button><button type="button" id="sync-report">Refresh tracker</button><button type="button" id="sync-setup">Settings</button></div></div><div id="sync-config" hidden><p>Use the browser API key restricted to this site and Google Picker API. Select the private <strong>Mindful MBA Progress</strong> sheet when asked. No client secret required.</p><label>Restricted browser API key <input id="sync-key" autocomplete="off" spellcheck="false"></label><label>Cloud project number <input id="sync-project" inputmode="numeric"></label><button type="button" id="sync-config-save">Save setup</button><button type="button" id="sync-config-cancel">Cancel</button></div><div id="sync-conflicts"></div>';
 document.querySelector('.trackbar').after(root);info=$('#sync-info');connectBtn=$('#sync-connect');syncBtn=$('#sync-now');reportBtn=$('#sync-report');dialog=$('#sync-config');conflictList=$('#sync-conflicts');keyInput=$('#sync-key');projectInput=$('#sync-project');
 connectBtn.onclick=()=>{activity();if(token&&Date.now()<expires&&!cfg.file)choose();else requestToken();};
 syncBtn.onclick=()=>{activity();if(!token||Date.now()>=expires)requestToken();else if(!cfg.file)choose();else sync();};reportBtn.onclick=()=>{activity();sync(true);};$('#sync-setup').onclick=setup;
 $('#sync-config-save').onclick=()=>{const k=keyInput.value.trim(),n=projectInput.value.trim();if(!k||!/^\d+$/.test(n)){status('Enter the restricted API key and numeric project number.');return;}cfg.apiKey=k;cfg.project=n;put(CONFIG,cfg);dialog.hidden=true;status('Setup saved on this device. Press Connect Google.');};
 $('#sync-config-cancel').onclick=()=>{dialog.hidden=true;};
}
function attach(args){attached=args;try{initMeta();mount();attached.reload(readStates()[attached.track]);capture();status(cfg.file?'Local progress saved. Reconnect Google to sync.':undefined);loadGoogle().catch(()=>{});
 const interval=setInterval(()=>{if(Date.now()-active>=1800000){if(!idle){idle=true;if(token&&cfg.file&&navigator.onLine)sync().finally(()=>{idle=true;status('Sync paused after 30 minutes idle.');});else status('Sync paused after 30 minutes idle.');}return;}if(token&&Date.now()>=expires){token='';status('Google authorization expired. Local progress saved. Reconnect to upload.');return;}if(!document.hidden&&navigator.onLine&&token&&cfg.file&&Date.now()>=backoff)sync().catch(()=>{});},60000);
 for(const evt of ['pointerdown','keydown','input','touchstart'])document.addEventListener(evt,activity,{passive:true});window.addEventListener('online',()=>{if(!idle&&token&&cfg.file)sync();});window.addEventListener('offline',()=>status('Offline — saved locally.'));
 document.addEventListener('visibilitychange',()=>{if(document.hidden){try{capture();}catch{}if(!idle&&token&&cfg.file&&navigator.onLine)sync();}else if(!idle&&Date.now()-active<1800000&&token&&cfg.file)sync();});
 window.addEventListener('pagehide',()=>{try{capture();}catch{}});window.addEventListener('storage',e=>{if(e.key===META&&!busy){try{meta=read(META,meta);status();}catch{}}if(e.key===M.tracks[attached.track].key&&!busy){try{attached.reload(readStates()[attached.track]);}catch{}}});
 }catch(e){if(info)status('Sync setup unavailable: '+e.message);else console.warn('Mindful sync unavailable',e.message);}}
window.MindfulSync={attach,changed};
})();
