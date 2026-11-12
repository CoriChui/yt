// The house picker page: one HTML document with its style and script inline, served by tools/audio/sfx-house.mjs.
//
// One tab per kind. A tab lists the kind's house sounds in star order (numbered as export names them), then the library sounds
// that match the kind or the tab's search. Play decodes a sound once and plays it with Web Audio, a take's span only, one
// sound at a time. With "Play as the build plays it" on, a sound is cut at maxLen with a linear fade from maxLen - fade to
// maxLen, the way an outside build trims it. All links are relative: the token stays in the address bar only.
import { normKind } from './sfx-library.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const keyOf = (k) => (k === null ? '' : k);
const labelOf = (k) => (k === null ? 'no kind yet' : k);

const STYLE = `
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--ink:#17191e;--mute:#5f6672;--line:#d9dde3;--accent:#2f6fdb;--star:#b9770e;--warn:#b5462f}
@media (prefers-color-scheme:dark){:root{--bg:#131519;--card:#1c1f25;--ink:#eceef2;--mute:#9aa2ae;--line:#30353d;--accent:#6d9bf0;--star:#e0a33c;--warn:#e07a62}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,sans-serif}
.wrap{max-width:980px;margin:0 auto;padding:18px 20px 40px}
header{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:14px}
header div{flex:1;min-width:280px}
h1{font-size:18px;margin:0 0 2px}h2{font-size:14px;margin:18px 0 6px}
p{margin:0}.mute{color:var(--mute)}
button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:3px 10px;min-height:30px;cursor:pointer}
button:hover:not(:disabled){border-color:var(--mute)}button:disabled{opacity:.45;cursor:default}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
input[type=search],input[type=text]{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:4px 8px;min-height:30px}
.switch{display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px}
.switch input{width:16px;height:16px;margin:0}
.switch small{display:block;color:var(--mute);font-size:12px}
.bar{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
[role=tablist]{display:flex;flex-wrap:wrap;gap:2px;flex:1}
[role=tab]{border:0;border-bottom:2px solid transparent;border-radius:0;background:none;padding:6px 10px;color:var(--mute)}
[role=tab][aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
#addkind{display:flex;gap:6px;padding-bottom:6px}#newkind{width:9em}
#panel{padding-top:12px}
#find{display:flex;gap:6px;max-width:520px}#find input{flex:1;min-width:0}
#find[hidden]{display:none}
.msg{font-size:13px;color:var(--mute);margin-top:8px;white-space:pre-line}.msg.err{color:var(--warn)}.msg:empty{display:none}
ol,ul{list-style:none;margin:0;padding:0;display:grid;gap:4px}
li{display:grid;grid-template-columns:4.5em minmax(0,1fr) auto;gap:2px 10px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 8px}
li.starred{border-color:var(--star)}
li .num{grid-row:1/span 2;font-variant-numeric:tabular-nums;color:var(--mute);font-size:12px}
li .nm{word-break:break-all}
li .meta{grid-column:2;font-size:12px;color:var(--mute);font-variant-numeric:tabular-nums}
li .note{color:var(--warn)}
li .acts{grid-column:3;grid-row:1/span 2;display:flex;gap:4px;align-items:center}
.star{min-width:34px}.star[aria-pressed=true]{color:var(--star);border-color:var(--star)}
.play[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
li.empty{display:block;border:0;background:none;color:var(--mute);font-size:13px;padding:4px 0}
`;

// the page's script; normKind and D (the data) are put in front of it
const SCRIPT = `
var $=function(id){return document.getElementById(id)};
var cur=D.kinds.length?D.kinds[0]:'tap',qs=Object.create(null),asked=0,actx=null,loaded={},loading={},now=null;
function keyOf(k){return k===null?'':k}
function labelOf(k){return k===null?'no kind yet':k}
function msg(text,err){var m=$('msg');m.textContent=text||'';m.className='msg'+(err?' err':'')}
function asBuild(){return D.maxLen!==null&&$('asbuild').checked}
function fmtLen(d){return typeof d==='number'?(d>=0.1?d.toFixed(1):d.toFixed(2))+' s':''}
function fmtLevel(p){return typeof p==='number'?(isFinite(p)?Math.round(p)+' dB':'silent'):''}

// sound: decoded once, one at a time
function ctx(){
 if(!actx)actx=new (window.AudioContext||window.webkitAudioContext)();
 if(actx.state==='suspended')actx.resume();
 return actx;
}
function load(src){
 if(loaded[src])return Promise.resolve(loaded[src]);
 if(!loading[src])loading[src]=fetch(src).then(function(r){if(!r.ok)throw new Error('could not load this sound');return r.arrayBuffer()})
  .then(function(b){return ctx().decodeAudioData(b)}).then(function(buf){loaded[src]=buf;return buf})
  .catch(function(e){delete loading[src];throw e});
 return loading[src];
}
function stop(){
 var n=now;now=null;if(!n)return;
 if(n.node)try{n.node.stop()}catch(e){}
 if(n.btn){n.btn.textContent='Play';n.btn.setAttribute('aria-pressed','false')}
}
function play(r,btn){
 if(now&&now.id===r.id){stop();return}
 stop();ctx();
 var mine={id:r.id,btn:btn,node:null};now=mine;
 btn.textContent='Stop';btn.setAttribute('aria-pressed','true');
 load('sound/'+encodeURIComponent(r.id)).then(function(buf){
  if(now!==mine)return;
  var ac=ctx(),off=r.region?r.region.start:0,len=Math.min(r.region?r.region.end-r.region.start:buf.duration,buf.duration-off);
  var src=ac.createBufferSource(),g=ac.createGain(),t0=ac.currentTime+0.02;
  src.buffer=buf;src.connect(g);g.connect(ac.destination);
  g.gain.setValueAtTime(1,t0);
  if(asBuild()){
   // as an outside build trims: cut at maxLen, the gain falling in a straight line from maxLen - fade to 0 at maxLen
   var f=Math.min(Math.max(0,D.fade||0),D.maxLen);
   if(f>0){g.gain.setValueAtTime(1,t0+D.maxLen-f);g.gain.linearRampToValueAtTime(0,t0+D.maxLen)}
   len=Math.min(len,D.maxLen);
  }
  src.onended=function(){if(now===mine)stop()};
  mine.node=src;src.start(t0,off,Math.max(0,len));
 }).catch(function(e){if(now===mine)stop();msg(e.message,true)});
}

// the server
function post(url,data){
 return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
  .then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
  .catch(function(){return{ok:false,j:{error:'Could not reach the picker. Start it again with yt audio sfx house.'}}});
}
function load_kind(){
 var k=cur,n=++asked,p=new URLSearchParams();
 p.set('k',keyOf(k));if(qs[keyOf(k)])p.set('q',qs[keyOf(k)]);
 fetch('kind?'+p).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(x){
  if(n!==asked)return;
  if(!x.ok)return msg(x.j.error,true);
  render(x.j);
 }).catch(function(){if(n===asked)msg('Could not reach the picker. Start it again with yt audio sfx house.',true)});
}

// the tabs
function tabs(){return Array.prototype.slice.call(document.querySelectorAll('[role=tab]'))}
function tabOf(k){return tabs().filter(function(t){return t.dataset.k===keyOf(k)})[0]}
function addTab(k){
 var t=document.createElement('button');
 t.type='button';t.setAttribute('role','tab');t.id='tab-'+tabs().length;t.dataset.k=keyOf(k);t.textContent=labelOf(k);
 t.setAttribute('aria-controls','panel');t.setAttribute('aria-selected','false');t.tabIndex=-1;
 $('tabs').appendChild(t);return t;
}
function pick(k,focus){
 stop();cur=k;msg('');
 tabs().forEach(function(t){var on=t.dataset.k===keyOf(k);t.setAttribute('aria-selected',on?'true':'false');t.tabIndex=on?0:-1;if(on){$('panel').setAttribute('aria-labelledby',t.id);if(focus)t.focus()}});
 $('find').hidden=k===null;$('q').value=qs[keyOf(k)]||'';
 $('q').setAttribute('aria-label','Search the library for other '+labelOf(k)+' sounds');
 $('intro').textContent=k===null?'Stars from before kinds existed. Star each sound under a kind, then take it out here.':'';
 $('starred').textContent='';$('others').textContent='';
 load_kind();
}
$('tabs').addEventListener('click',function(e){var t=e.target.closest('[role=tab]');if(t)pick(t.dataset.k===''?null:t.dataset.k)});
$('tabs').addEventListener('keydown',function(e){
 if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
 var all=tabs(),i=all.indexOf(document.activeElement);if(i<0)return;
 e.preventDefault();var t=all[(i+(e.key==='ArrowRight'?1:all.length-1))%all.length];
 pick(t.dataset.k===''?null:t.dataset.k,true);
});
$('addkind').addEventListener('submit',function(e){
 e.preventDefault();
 var k=normKind($('newkind').value);
 if(!k)return msg('that is not a usable kind name',true);
 $('newkind').value='';
 if(!tabOf(k)){addTab(k);pick(k);msg('A new kind stays after its first star.');return}
 pick(k);
});
$('find').addEventListener('submit',function(e){e.preventDefault();qs[keyOf(cur)]=$('q').value.trim();load_kind()});
$('asbuild').addEventListener('change',function(){stop();load_kind()});

// the rows
function render(j){
 var ol=$('starred'),ul=$('others');ol.textContent='';ul.textContent='';
 $('starredh').textContent=cur===null?'Stars with no kind':'House sounds for '+cur+', in export order';
 $('othersh').hidden=ul.hidden=cur===null;
 if(!j.starred.length)ol.appendChild(empty(cur===null?'None left.':'None yet. Star a sound below.'));
 j.starred.forEach(function(r,i){ol.appendChild(row(r,true,i,j.starred.length))});
 if(cur!==null&&!j.others.length)ul.appendChild(empty(qs[keyOf(cur)]?'Nothing in the library matches those words.':'Nothing in the library matches this kind. Try other words in the search.'));
 j.others.forEach(function(r){ul.appendChild(row(r,false))});
}
function empty(t){var li=document.createElement('li');li.className='empty';li.textContent=t;return li}
function btn(text,label){var b=document.createElement('button');b.type='button';b.textContent=text;if(label){b.setAttribute('aria-label',label);b.title=label}return b}
function row(r,starred,i,count){
 var li=document.createElement('li'),num=document.createElement('span'),nm=document.createElement('span'),meta=document.createElement('span'),acts=document.createElement('span');
 li.className=starred?'starred':'';
 num.className='num';num.textContent=starred&&cur!==null?cur+'-'+(i+1):'';
 nm.className='nm';nm.textContent=r.name;
 meta.className='meta';
 var parts=r.missing?[]:[r.source,r.licence,fmtLen(r.durSec),fmtLevel(r.peakDb)];
 if(!r.missing&&asBuild()&&r.durSec>D.maxLen)parts.push('cut at '+D.maxLen+' s');
 meta.textContent=parts.filter(Boolean).join(' \\u00b7 ');
 var note=r.missing?'no longer in the library':r.subscription?'subscription: not for the house set':'';
 if(note){var s=document.createElement('span');s.className='note';s.textContent=(meta.textContent?' \\u00b7 ':'')+note;meta.appendChild(s)}
 acts.className='acts';
 if(!r.missing){
  var p=btn('Play');p.className='play';p.setAttribute('aria-pressed','false');p.setAttribute('aria-label','Play '+r.name);
  p.addEventListener('click',function(){play(r,p)});acts.appendChild(p);
 }
 if(starred&&(r.missing||r.subscription||cur===null)){
  var u=btn('Unstar','Take '+r.name+' out of the house set');u.addEventListener('click',function(){star(r,false)});acts.appendChild(u);
 }else if(!r.subscription){
  var st=btn(starred?'\\u2605':'\\u2606',starred?'In the house set as '+cur+'. Click to take it out':'Star as a house '+cur+' sound');
  st.className='star';st.setAttribute('aria-pressed',starred?'true':'false');
  st.addEventListener('click',function(){star(r,!starred)});acts.appendChild(st);
 }
 if(starred&&cur!==null){
  var up=btn('\\u2191','Move up'),down=btn('\\u2193','Move down');
  up.disabled=i===0;down.disabled=i===count-1;
  up.addEventListener('click',function(){move(r,-1)});down.addEventListener('click',function(){move(r,1)});
  acts.appendChild(up);acts.appendChild(down);
 }
 li.appendChild(num);li.appendChild(nm);li.appendChild(acts);li.appendChild(meta);
 return li;
}
function star(r,on){post('star',{id:r.id,kind:cur,on:on}).then(function(x){if(!x.ok)return msg(x.j.error,true);msg('');load_kind()})}
function move(r,by){post('move',{id:r.id,kind:cur,by:by}).then(function(x){if(!x.ok)return msg(x.j.error,true);load_kind()})}
window.addEventListener('keydown',function(e){if(e.key==='Escape')stop()});

if(!tabOf(cur))addTab(cur);
pick(cur);
`;

/**
 * The page. kinds: the tabs, in order; null is the tab of stars with no kind ("no kind yet"). perKind: how many library sounds a
 * tab lists at most. error: a plain message shown at the top (a broken house file). maxLen and fade: seconds, or null; with maxLen the "Play as the build plays it" switch starts on.
 */
export function housePage({ kinds, perKind, maxLen = null, fade = null, error = null }) {
  const data = JSON.stringify({ kinds, perKind, maxLen, fade }).replace(/</g, '\\u003c');
  const tabs = kinds.map((k, i) => `<button type="button" role="tab" id="tab-${i}" data-k="${esc(keyOf(k))}" aria-controls="panel" aria-selected="false" tabindex="-1">${esc(labelOf(k))}</button>`).join('');
  const on = maxLen !== null && maxLen !== undefined;
  const how = on ? (fade ? `cut at ${maxLen} s, fading over the last ${fade} s` : `cut at ${maxLen} s`) : 'Start with --max-len S to use this.';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>House sounds</title>
<style>${STYLE}</style></head><body>
<div class="wrap">
${error ? `<p class="msg err" role="alert">${esc(error)}</p>\n` : ''}<header><div><h1>House sounds</h1>
<p class="mute">Star the sounds the channel uses again and again. In each kind, the order of the stars is the order export numbers the files in. Up to ${Number(perKind) || 16} library sounds per kind.</p></div>
<label class="switch"><input type="checkbox" id="asbuild" role="switch"${on ? ' checked' : ' disabled'}><span>Play as the build plays it<small>${esc(how)}</small></span></label>
</header>
<div class="bar"><div role="tablist" id="tabs" aria-label="Kinds">${tabs}</div>
<form id="addkind" autocomplete="off"><input type="text" id="newkind" placeholder="New kind" aria-label="New kind"><button type="submit">Add kind</button></form></div>
<section id="panel" role="tabpanel">
<form id="find" autocomplete="off"><input id="q" type="search" placeholder="Other words for this kind"><button type="submit">Search</button></form>
<p id="intro" class="mute"></p>
<p id="msg" class="msg" role="status"></p>
<h2 id="starredh">House sounds</h2>
<ol id="starred"></ol>
<h2 id="othersh">From the library</h2>
<ul id="others"></ul>
</section>
</div>
<script>
(function(){
'use strict';
var D=${data};
${normKind.toString()}
${SCRIPT}
})();
</script></body></html>
`;
}
