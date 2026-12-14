/* Mindful MBA sync event model. No credentials or user data. */
(function (root) {
'use strict';
const tracks={'leadership-lab':{key:'mindful-mba-v1',weeks:12,books:6},'mba-core':{key:'mindful-mba-core-v1',weeks:24,books:17}};
const blank=()=>({week:0,checks:{},notes:{},answers:{},evidence:{},completion:{},reviews:{},bookStatus:{},start:'',time:'19:30',sessionStatus:{},resumeMarkers:{},minutesLogged:{}});
const pad=n=>String(n).padStart(2,'0'), weekId=(t,w)=>t+':w'+pad(w+1), actId=(t,w,s)=>weekId(t,w)+':s'+(s+1), bookId=(t,b)=>t+':book:'+pad(b+1);
const fieldKey=(t,e,f)=>JSON.stringify([t,e,f]);
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const statusSet=new Set(['not_started','in_progress','paused','completed']);
function valid(t,e,f,v){
 const c=tracks[t];if(!c||typeof e!=='string'||typeof f!=='string')return false;
 if(e===t) return f==='week'?(v===null||Number.isInteger(v)&&v>=0&&v<c.weeks):['start','time'].includes(f)&&(v===null||typeof v==='string'&&v.length<=30);
 let m=e.match(/^([^:]+):w(\d{2})(?::s([1-4]))?$/);
 if(m&&m[1]===t&&+m[2]>=1&&+m[2]<=c.weeks){
  if(m[3])return f==='status'?(v===null||statusSet.has(v)):f==='minutes_logged'?(v===null||Number.isFinite(v)&&v>=0&&v<=100000):f==='resume_marker'&&(v===null||typeof v==='string'&&v.length<=1000);
  return /^(journal|evidence|logged_date|answer_[0-9]+|review_(1|7|30|90))$/.test(f)&&(v===null||typeof v==='string'&&v.length<=45000);
 }
 m=e.match(/^([^:]+):book:(\d{2})$/);
 return !!(m&&m[1]===t&&+m[2]>=1&&+m[2]<=c.books&&f==='book_status'&&(v===null||typeof v==='string'&&v.length<=100));
}
function flatten(t,input){
 const c=tracks[t],s={...blank(),...input},out={};const put=(e,f,v)=>{if(v===undefined||v===null||v==='')return;if(!valid(t,e,f,v)||JSON.stringify(v).length>45000)throw Error('An existing value is too long or incompatible for sync: '+e+' '+f+'. Export a backup before editing it.');out[fieldKey(t,e,f)]=v;};
 if(s.week)put(t,'week',s.week);if(s.start)put(t,'start',s.start);if(s.time!=='19:30')put(t,'time',s.time);
 for(let w=0;w<c.weeks;w++){
  const e=weekId(t,w);put(e,'journal',s.notes?.[w]);put(e,'evidence',s.evidence?.[w]);put(e,'logged_date',s.completion?.[w]);
  for(const [k,v] of Object.entries(s.answers||{}))if(k.startsWith(w+'-')&&/^\d+$/.test(k.split('-')[1]))put(e,'answer_'+k.split('-')[1],v);
  for(const delay of [1,7,30,90])put(e,'review_'+delay,s.reviews?.[w+'-'+delay]);
  for(let j=0;j<4;j++){const k=w+'-'+j,id=actId(t,w,j);const status=s.checks?.[k]?'completed':s.sessionStatus?.[k]|| (Object.hasOwn(s.checks||{},k)?'not_started':undefined);
   put(id,'status',status==='completed'&&!s.checks?.[k]?'not_started':status);put(id,'resume_marker',s.resumeMarkers?.[k]);put(id,'minutes_logged',s.minutesLogged?.[k]);}
 }
 for(let b=0;b<c.books;b++)put(bookId(t,b),'book_status',s.bookStatus?.[b]);
 return out;
}
function inflate(t,values,current={}){
 const c=tracks[t],s={...current,...blank()};
 for(const [k,v] of Object.entries(values)){const [track,e,f]=JSON.parse(k);if(track!==t||v===null||!valid(track,e,f,v))continue;
  if(e===t){s[f]=v;continue}
  const m=e.match(/:w(\d{2})(?::s([1-4]))?$/);
  if(m){const w=+m[1]-1;if(m[2]){const key=w+'-'+(+m[2]-1);if(f==='status'){s.checks[key]=v==='completed';s.sessionStatus[key]=v;}if(f==='minutes_logged')s.minutesLogged[key]=v;if(f==='resume_marker')s.resumeMarkers[key]=v;}
   else if(f==='journal')s.notes[w]=v;else if(f==='evidence')s.evidence[w]=v;else if(f==='logged_date')s.completion[w]=v;else if(f.startsWith('answer_'))s.answers[w+'-'+f.slice(7)]=v;else if(f.startsWith('review_'))s.reviews[w+'-'+f.slice(7)]=v;
  }else if(f==='book_status')s.bookStatus[+e.split(':').pop()-1]=v;
 }
 for(let w=0;w<c.weeks;w++)if(![0,1,2,3].every(i=>s.checks[w+'-'+i]))delete s.completion[w];
 return s;
}
function parseRow(row){
 if(!Array.isArray(row)||row.length<10||String(row[9])!=='1'||!['set','clear','resolve'].includes(row[5])||typeof row[0]!=='string'||!row[0])throw Error('Unexpected event log schema. No data was overwritten.');
 let value,parents;try{value=JSON.parse(row[6]);parents=JSON.parse(row[7]);}catch{throw Error('Invalid event log JSON. No data was overwritten.');}
 if(!Array.isArray(parents)||parents.some(x=>typeof x!=='string')||parents.includes(row[0])||!valid(row[2],row[3],row[4],value))throw Error('Unexpected event field. No data was overwritten.');
 return {id:row[0],device:row[1],track:row[2],entity:row[3],field:row[4],op:row[5],value,parents,at:row[8]};
}
const row=e=>[e.id,e.device,e.track,e.entity,e.field,e.op,JSON.stringify(e.value),JSON.stringify(e.parents),e.at,1];
const key=e=>fieldKey(e.track,e.entity,e.field);
function heads(events){
 const unique=new Map();for(const e of events){if(unique.has(e.id)&&JSON.stringify(row(unique.get(e.id)))!==JSON.stringify(row(e)))throw Error('Duplicate event ID with conflicting content.');unique.set(e.id,e);}
 const grouped={};for(const e of unique.values())(grouped[key(e)]??=[]).push(e);
 const result={};for(const [k,es] of Object.entries(grouped)){const superseded=new Set(es.flatMap(e=>e.parents));result[k]=es.filter(e=>!superseded.has(e.id)).sort((a,b)=>a.id.localeCompare(b.id));if(!result[k].length)throw Error('Invalid event history cycle.');}return result;
}
function project(headMap,prefer={}){
 const values={},conflicts=[];for(const [k,es] of Object.entries(headMap)){const picked=es.find(e=>same(e.value,prefer[k]))||es[0];values[k]=picked.value;if(es.some(e=>!same(e.value,picked.value)))conflicts.push({key:k,alternatives:es,selected:picked.id});}return {values,conflicts};
}
function changes(before,after){return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>!same(before[k],after[k])).map(k=>[k,after[k]??null]);}
const api={tracks,blank,weekId,actId,bookId,fieldKey,flatten,inflate,parseRow,row,key,heads,project,changes,same,valid,statusSet};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MindfulSyncModel=api;
})(typeof window==='undefined'?globalThis:window);
