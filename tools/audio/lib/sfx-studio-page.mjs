// The sound studio page: one HTML document with its style and script inline, served by tools/audio/sfx-studio.mjs.
//
// The video plays the cut's preview with the library cues left out (meme sounds stay in it). The page plays each library
// cue itself with Web Audio at its place in the preview (previewTimeOf), at its gain held under the voice (limitedGainDb),
// with its pitch as the playback rate and a linear fade over its last tailMs, through one master gain that follows the video's
// volume and mute. The video stays at normal speed, since the cues are timed for it. Every change is saved to the server at once;
// the server answers how many changes are not applied yet. All links are relative: the token stays in the address bar only.
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';
import { cueSchedule, limitedGainDb, previewTimeOf, timelineTimeOf } from './sfx-studio-math.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The status line for n changes not applied, or '' for none. */
export const statusText = (n) => (n > 0 ? `${n} ${n === 1 ? 'change' : 'changes'} not applied. Run: yt audio sfx apply` : '');

const STYLE = `
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--ink:#17191e;--mute:#5f6672;--line:#d9dde3;--accent:#2f6fdb;--cue:#2f6fdb;--changed:#c27a12;--new:#2a8a4a;--meme:#a3a9b3;--warn:#b5462f}
@media (prefers-color-scheme:dark){:root{--bg:#131519;--card:#1c1f25;--ink:#eceef2;--mute:#9aa2ae;--line:#30353d;--accent:#6d9bf0;--cue:#6d9bf0;--changed:#e0a33c;--new:#5fc47f;--meme:#5b616b;--warn:#e07a62}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,-apple-system,sans-serif}
.wrap{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;max-width:1440px;margin:0 auto;padding:16px 20px 32px}
@media (max-width:900px){.wrap{grid-template-columns:1fr}}
header{grid-column:1/-1;display:flex;align-items:baseline;gap:16px;flex-wrap:wrap}
h1{font-size:18px;margin:0}h2{font-size:15px;margin:0}h3{font-size:13px;margin:12px 0 6px;color:var(--mute);font-weight:600}
p{margin:0}.mute{color:var(--mute)}
#status{margin-left:auto;font-weight:600;color:var(--changed)}#status.err{color:var(--warn)}
video{width:100%;max-height:56vh;background:#000;border-radius:8px;display:block}
button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:4px 10px;min-height:30px;cursor:pointer}
button:hover{border-color:var(--mute)}button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button.main{background:var(--accent);border-color:var(--accent);color:#fff}
.lanehead{display:flex;align-items:baseline;gap:12px;margin:14px 0 6px}
#lane{position:relative;height:86px;background:var(--card);border:1px solid var(--line);border-radius:8px;cursor:pointer;overflow:hidden;user-select:none}
#ruler{position:absolute;left:0;right:0;top:0;height:24px;border-bottom:1px solid var(--line)}
.tick{position:absolute;top:0;height:24px;border-left:1px solid var(--line);padding-left:3px;font-size:11px;color:var(--mute);white-space:nowrap}
#marks{position:absolute;left:8px;right:8px;top:30px;bottom:6px}
#ruler,#playhead{margin:0 8px}
.marker{position:absolute;width:10px;height:14px;min-height:0;margin-left:-5px;padding:0;border:0;border-radius:3px;background:var(--cue)}
.marker.changed{background:var(--changed)}.marker.new{background:var(--new)}
.marker.meme{background:var(--meme);cursor:default;opacity:.8}
.marker.on{outline:2px solid var(--ink);outline-offset:1px}
#playhead{position:absolute;top:0;bottom:0;left:0;width:0;border-left:2px solid var(--warn);pointer-events:none}
.under{display:flex;align-items:center;gap:12px;margin-top:8px;flex-wrap:wrap}
.legend{font-size:12px;color:var(--mute)}.legend i{display:inline-block;width:8px;height:10px;border-radius:2px;margin:0 4px 0 10px;vertical-align:-1px}
#clock{font-variant-numeric:tabular-nums}
aside{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px;align-self:start;display:grid;gap:10px}
#edit{display:contents}#edit[hidden],#empty[hidden]{display:none}
.ph{display:flex;align-items:center;gap:8px}.ph h2{flex:1}
#cur b{display:block;word-break:break-all}
.ctl{display:grid;grid-template-columns:52px 1fr 64px;align-items:center;gap:8px}
.ctl output{text-align:right;font-variant-numeric:tabular-nums}
input[type=range]{width:100%}
.row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
#notes{color:var(--changed);font-size:13px}#notes:empty{display:none}
#find{display:flex;gap:6px}#find input{flex:1;min-width:0;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px}
#alts{list-style:none;margin:0;padding:0;display:grid;gap:4px;max-height:40vh;overflow:auto}
#alts li{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:6px 8px;border:1px solid var(--line);border-radius:6px}
#alts li.used{border-color:var(--accent)}
#alts .nm{word-break:break-all}#alts .meta{grid-column:1;font-size:12px;color:var(--mute)}
#alts .acts{grid-column:2;grid-row:1/span 2;display:flex;gap:4px;align-items:center}
.star{min-width:30px}.star[aria-pressed=true]{color:var(--changed);border-color:var(--changed)}
.msg{font-size:13px;color:var(--mute);white-space:pre-line}.msg.err{color:var(--warn)}.msg:empty{display:none}
`;

// the page's script; the math functions and D (the data) are put in front of it
const SCRIPT = `
var $=function(id){return document.getElementById(id)};
var video=$('v'),lane=$('lane'),marks=$('marks'),head=$('playhead'),ruler=$('ruler');
var cues=D.cues,sel=null,actx=null,loaded={},loading={},playing=new Map(),audition=null,saveTimer=null,altList=[];
var LOOK=0.6;
function fmt(s){return fmtTimeline(s)}
function round3(x){return Math.round(x*1000)/1000}
function nameOf(c){return c.sound?c.sound.name:(c.file||c.id||'no sound yet')}
function ratioOf(c){return Math.pow(2,(c.pitch||0)/12)}
function levelOf(c,snd){snd=snd||c.sound;return limitedGainDb(snd?snd.peakDb:null,c.gain,D.ceilingDb)}
function stateOf(c){
 if(c.meme!==undefined)return '';
 if(c.base===undefined)return 'new';
 var b=D.base[c.base];
 if(!b||c.id!==undefined||c.file!==b.file||Math.abs(c.at-b.at)>0.0005||c.gain!==b.gain||(c.pitch||0)!==(b.pitch||0))return 'changed';
 return '';
}
function setStatus(n,err){var s=$('status');s.className=err?'err':'';s.textContent=err||(n>0?n+(n===1?' change':' changes')+' not applied. Run: yt audio sfx apply':'')}

// sound
function ctx(){
 if(!actx)actx=new (window.AudioContext||window.webkitAudioContext)();
 if(actx.state==='suspended')actx.resume();
 return actx;
}
function load(src){
 if(loaded[src])return Promise.resolve(loaded[src]);
 if(!loading[src])loading[src]=fetch(src).then(function(r){if(!r.ok)throw new Error('could not load '+src);return r.arrayBuffer()})
  .then(function(b){return ctx().decodeAudioData(b)}).then(function(buf){loaded[src]=buf;return buf})
  .catch(function(e){delete loading[src];throw e});
 return loading[src];
}
function preloadAll(){cues.forEach(function(c){if(c.sound&&c.sound.src)load(c.sound.src).catch(function(){})})}
function bufSec(buf,snd){return snd.region?snd.region.end-snd.region.start:buf.duration}
// one master gain for every cue: it follows the video's volume, and is 0 while the video is muted
var master=null;
function follow(){if(master)master.gain.value=video.muted?0:video.volume}
function masterOf(){var ac=ctx();if(!master){master=ac.createGain();master.connect(ac.destination);follow()}return master}
video.addEventListener('volumechange',follow);
function startNode(buf,snd,c,s,when){
 var ac=ctx(),src=ac.createBufferSource(),g=ac.createGain(),lin=Math.pow(10,levelOf(c,snd).gain/20),t0=when+s.wait;
 src.buffer=buf;src.playbackRate.value=ratioOf(c);
 g.gain.setValueAtTime(lin*s.startFactor,t0);
 if(s.fadeSec>0){if(s.fadeStart>0)g.gain.setValueAtTime(lin,t0+s.fadeStart);g.gain.linearRampToValueAtTime(0,t0+s.playSec)}
 src.connect(g);g.connect(masterOf());
 src.start(t0,(snd.region?snd.region.start:0)+s.offset,s.duration);
 return src;
}
function stopNode(n){if(n)try{n.stop()}catch(e){}}
function tick(){
 if(!actx||video.paused||video.seeking||video.readyState<3)return;
 var now=video.currentTime;
 cues.forEach(function(c){
  if(c.meme!==undefined||!c.sound||!c.sound.src||playing.has(c))return;
  var buf=loaded[c.sound.src];
  if(!buf){load(c.sound.src).catch(function(){});return}
  var startP=previewTimeOf(c.at,D.beats);
  if(startP-now>LOOK)return;
  var s=cueSchedule(startP,bufSec(buf,c.sound),ratioOf(c),now,D.tailMs/1000);
  playing.set(c,s?startNode(buf,c.sound,c,s,actx.currentTime):null);
 });
}
function stopAll(){playing.forEach(stopNode);playing.clear()}
function resync(){stopAll();tick()}
function restart(c){if(playing.has(c)){stopNode(playing.get(c));playing.delete(c)}tick()}
function hear(snd,c){
 stopNode(audition);audition=null;
 if(!snd||!snd.src)return;
 load(snd.src).then(function(buf){
  var s=cueSchedule(0,bufSec(buf,snd),ratioOf(c),0,D.tailMs/1000);
  if(s){stopNode(audition);audition=startNode(buf,snd,c,s,ctx().currentTime)}
 }).catch(function(e){msg('altmsg',e.message,true)});
}
setInterval(tick,150);
video.addEventListener('play',function(){ctx();preloadAll();resync()});
['playing','seeked'].forEach(function(e){video.addEventListener(e,resync)});
['pause','seeking','waiting','ended','emptied'].forEach(function(e){video.addEventListener(e,stopAll)});
// the cues are timed for normal speed: any other speed is set back to 1, and the cues are placed again
video.addEventListener('ratechange',function(){if(video.playbackRate!==1)video.playbackRate=1;resync()});

// the lane
function pct(t){return Math.min(100,Math.max(0,t/D.total*100))+'%'}
function renderRuler(){
 ruler.textContent='';
 var w=ruler.clientWidth||800,steps=[1,2,5,10,15,30,60,120,300,600],step=steps[steps.length-1];
 for(var i=0;i<steps.length;i++)if(steps[i]/D.total*w>=64){step=steps[i];break}
 for(var t=0;t<=D.total+1e-6;t+=step){var d=document.createElement('span');d.className='tick';d.style.left=pct(t);d.textContent=fmt(t).replace(/\\.0$/,'');ruler.appendChild(d)}
}
function renderLane(){
 marks.textContent='';
 var w=marks.clientWidth||800,ends=[];
 cues.map(function(c,i){return i}).sort(function(a,b){return cues[a].at-cues[b].at}).forEach(function(i){
  var c=cues[i],px=Math.min(1,Math.max(0,c.at/D.total))*w,row=0;
  while(row<2&&ends[row]!==undefined&&px-ends[row]<14)row++;
  ends[row]=px;
  var b=document.createElement('button'),st=stateOf(c),label=fmt(c.at)+' '+nameOf(c);
  b.type='button';b.className='marker'+(c.meme!==undefined?' meme':'')+(st?' '+st:'')+(c===sel?' on':'');
  b.dataset.i=i;b.dataset.at=c.at;b.style.left=pct(c.at);b.style.top=(row*17)+'px';
  if(c.meme!==undefined){b.setAttribute('aria-disabled','true');b.tabIndex=-1;label+=' (meme, read only)'}
  b.setAttribute('aria-label',label);b.title=label+(st?' ('+(st==='new'?'added':'changed')+')':'');
  marks.appendChild(b);
 });
}
lane.addEventListener('click',function(e){
 var m=e.target.closest('.marker');
 if(m){if(m.getAttribute('aria-disabled')!=='true'){var c=cues[+m.dataset.i];select(c);seekTo(c.at)}return}
 var r=ruler.getBoundingClientRect();
 seekTo(Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*D.total);
});
function seekTo(t){video.currentTime=Math.max(0,previewTimeOf(t,D.beats))}
function playheadAt(){return Math.min(D.total,timelineTimeOf(video.currentTime||0,D.beats))}
(function frame(){var t=playheadAt();head.style.left=pct(t);$('clock').textContent=fmt(t)+' / '+fmt(D.total);requestAnimationFrame(frame)})();
window.addEventListener('resize',function(){renderRuler();renderLane()});

// the panel
function msg(id,text,err){var m=$(id);m.textContent=text||'';m.className='msg'+(err?' err':'')}
function select(c){
 if(sel&&sel.pending&&sel!==c)sel=null;
 sel=c;$('empty').hidden=true;$('edit').hidden=false;
 $('q').value='';msg('inboxmsg','');fill();renderLane();loadAlts('');
}
function closePanel(){stopNode(audition);audition=null;sel=null;$('edit').hidden=true;$('empty').hidden=false;renderLane()}
function fill(){
 var c=sel,snd=c.sound;
 $('ptitle').textContent=(c.pending?'New cue at ':'Cue at ')+fmt(c.at);
 $('curname').textContent=snd?snd.name:'No sound yet: pick one below.';
 $('curmeta').textContent=snd?[snd.source,snd.licence,snd.durSec!=null?snd.durSec.toFixed(2)+' s':''].filter(Boolean).join(' · '):'';
 $('curplay').disabled=!(snd&&snd.src);
 var b=baseOf(c);$('orig').hidden=!(b&&b.sound&&(c.id!==undefined||c.file!==b.file));
 var g=$('gain');g.min=Math.min(-30,Math.floor(c.gain));g.value=c.gain;$('gainv').textContent=c.gain+' dB';
 $('pitch').value=c.pitch||0;$('pitchv').textContent=(c.pitch>0?'+':'')+(c.pitch||0);
 $('timev').textContent=fmt(c.at);
 $('remove').hidden=!!c.pending;
 var notes=[];
 if(snd&&snd.missing)notes.push('the file is missing, so it does not play here');
 if(c.pitch)notes.push('pitch: length differs slightly in the build');
 var l=levelOf(c);
 if(l.turnedDownDb>0)notes.push('turned down '+l.turnedDownDb.toFixed(1)+' dB to stay under the voice');
 $('notes').textContent=notes.join('\\n');
}
function changed(c){if(c.pending)return fill();fill();renderLane();restart(c);save()}
$('gain').addEventListener('input',function(){sel.gain=+this.value;changed(sel)});
$('pitch').addEventListener('input',function(){sel.pitch=+this.value;changed(sel)});
function nudge(n){var f=D.frameSec;sel.at=round3(Math.min(D.total,Math.max(0,(Math.round(sel.at/f)+n)*f)));changed(sel)}
$('back').addEventListener('click',function(){nudge(-1)});
$('fwd').addEventListener('click',function(){nudge(1)});
$('tohead').addEventListener('click',function(){sel.at=round3(playheadAt());changed(sel)});
$('remove').addEventListener('click',function(){var i=cues.indexOf(sel);if(i<0)return;if(playing.has(sel)){stopNode(playing.get(sel));playing.delete(sel)}cues.splice(i,1);closePanel();save()});
$('pclose').addEventListener('click',closePanel);
$('curplay').addEventListener('click',function(){ctx();hear(sel.sound,sel)});
// A/B: the cue that started in the cut goes back to the cut's own sound (its time, gain and pitch stay as they are)
function baseOf(c){return c&&c.base!==undefined?D.base[c.base]:null}
$('orig').addEventListener('click',function(){
 var c=sel,b=baseOf(c);if(!b||!b.sound)return;
 delete c.id;c.file=b.file;c.sound=b.sound;
 if(c.sound.src)load(c.sound.src).catch(function(){});
 changed(c);renderAlts(altList);
});
$('add').addEventListener('click',function(){select({at:round3(playheadAt()),gain:-6,pitch:0,sound:null,pending:true});$('q').focus()});

// alternatives
function soundOfAlt(a){return{name:a.name,source:a.source,licence:a.licence,durSec:a.durSec,peakDb:a.peakDb,region:a.region,src:'sound/'+encodeURIComponent(a.id)}}
function loadAlts(q){
 var c=sel,p=new URLSearchParams();
 if(c.id!==undefined)p.set('id',c.id);else if(c.file!==undefined)p.set('file',c.file);
 if(q)p.set('q',q);
 if(!q&&c.id===undefined&&c.file===undefined){renderAlts([],'Type words to search the library.');return}
 fetch('alternatives?'+p).then(function(r){return r.json()}).then(function(list){if(sel===c)renderAlts(Array.isArray(list)?list:[],list.error)})
  .catch(function(){msg('altmsg','Could not reach the studio. Is it still running?',true)});
}
function renderAlts(list,note){
 altList=list;var ul=$('alts');ul.textContent='';
 msg('altmsg',note||(list.length?'':'No matches. Try the search box or Search Freesound.'));
 list.forEach(function(a){
  var li=document.createElement('li'),nm=document.createElement('span'),meta=document.createElement('span'),acts=document.createElement('span');
  if(sel&&sel.id===a.id)li.className='used';
  nm.className='nm';nm.textContent=a.name;
  meta.className='meta';meta.textContent=[a.source,a.licence,a.durSec.toFixed(2)+' s'].join(' · ');
  acts.className='acts';
  var play=document.createElement('button'),use=document.createElement('button'),star=document.createElement('button');
  play.type=use.type=star.type='button';play.textContent='Play';use.textContent='Use';
  star.className='star';star.setAttribute('aria-pressed',a.house?'true':'false');star.textContent=a.house?'\\u2605':'\\u2606';
  star.title=a.house?'In the house set: offered first everywhere':'Add to the house set';star.setAttribute('aria-label',star.title);
  play.addEventListener('click',function(){ctx();hear(soundOfAlt(a),sel)});
  use.addEventListener('click',function(){
   var c=sel;c.id=a.id;delete c.file;c.sound=soundOfAlt(a);
   if(c.pending){delete c.pending;cues.push(c)}
   load(c.sound.src).catch(function(){});changed(c);renderAlts(altList);
  });
  star.addEventListener('click',function(){
   post('house',{id:a.id,on:!a.house}).then(function(x){if(!x.ok)return msg('altmsg',x.j.error,true);a.house=!a.house;renderAlts(altList)});
  });
  acts.appendChild(play);acts.appendChild(use);acts.appendChild(star);
  li.appendChild(nm);li.appendChild(acts);li.appendChild(meta);ul.appendChild(li);
 });
}
$('find').addEventListener('submit',function(e){e.preventDefault();loadAlts($('q').value.trim())});
function wordsFor(){var q=$('q').value.trim();if(q)return q;return sel&&sel.sound?sel.sound.name.replace(/\\.[a-z0-9]+$/i,'').replace(/ take \\d+$/,'').replace(/[-_.]+/g,' '):''}
$('fs').addEventListener('click',function(){
 var w=window.open('','_blank');
 fetch('freesound?q='+encodeURIComponent(wordsFor())).then(function(r){return r.json()}).then(function(j){
  if(w){w.opener=null;w.location.href=j.url}else msg('inboxmsg','Your browser blocked the new tab. Open: '+j.url);
 }).catch(function(){if(w)w.close();msg('inboxmsg','Could not reach the studio.',true)});
});
$('inbox').addEventListener('click',function(){
 msg('inboxmsg','Checking Downloads...');
 post('inbox',{}).then(function(x){
  if(!x.ok)return msg('inboxmsg',x.j.error,true);
  var j=x.j,lines=[j.filed.length+' filed'+(j.filed.length?': '+j.filed.map(function(f){return f.name}).join(', '):'')];
  j.left.forEach(function(l){lines.push('left in Downloads: '+l.file+' ('+l.why+')')});
  if(j.duplicates)lines.push(j.duplicates+' duplicate(s) set aside');
  msg('inboxmsg',lines.join('\\n'));
  if(j.added.length)renderAlts(j.added.concat(altList.filter(function(a){return !j.added.some(function(b){return b.id===a.id})})));
 });
});

// saving
function body(){return JSON.stringify({proposed:cues.map(function(c){
 var o={at:c.at,gain:c.gain,pitch:c.pitch||0};
 if(c.id!==undefined)o.id=c.id;else o.file=c.file;
 if(c.meme!==undefined)o.meme=c.meme;
 if(c.base!==undefined)o.base=c.base;
 return o})})}
function post(url,data){
 return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:typeof data==='string'?data:JSON.stringify(data)})
  .then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
  .catch(function(){return{ok:false,j:{error:'Could not reach the studio. Start it again with yt audio sfx studio.'}}});
}
function save(){clearTimeout(saveTimer);saveTimer=setTimeout(push,200)}
function push(){saveTimer=null;post('picks',body()).then(function(x){if(x.ok)setStatus(x.j.changes);else setStatus(0,'Not saved: '+x.j.error)})}
// text/plain: Chromium refuses a beacon Blob whose type is not CORS-safelisted; the server reads JSON whatever the type
window.addEventListener('pagehide',function(){if(saveTimer){clearTimeout(saveTimer);saveTimer=null;navigator.sendBeacon('picks',new Blob([body()],{type:'text/plain'}))}});

// keys
window.addEventListener('keydown',function(e){
 var t=e.target,tag=t&&t.tagName,typing=tag==='TEXTAREA'||(tag==='INPUT'&&t.type!=='range');
 if(e.key==='Escape'){if(sel){e.preventDefault();closePanel()}return}
 if(typing||e.metaKey||e.ctrlKey||e.altKey)return;
 if(e.key===' '){e.preventDefault();if(video.paused)video.play();else video.pause();return}
 if(tag==='INPUT')return;
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
  e.preventDefault();
  var dir=e.key==='ArrowRight'?1:-1,ref=sel?sel.at:playheadAt();
  var list=cues.filter(function(c){return c.meme===undefined}).sort(function(a,b){return a.at-b.at});
  var next=dir>0?list.find(function(c){return c.at>ref+1e-6}):list.slice().reverse().find(function(c){return c.at<ref-1e-6});
  if(next){select(next);seekTo(next.at)}
 }
},true);

renderRuler();renderLane();
`;

/**
 * The page. cues: the proposed cues, each with `sound` = { name, source, licence, durSec, peakDb, region, src, missing? } (src a
 * relative link, or null for a meme or a missing file). base: the cut's cues with `at` in seconds, to mark changed ones, each with
 * its own `sound` (null for a meme) for "Back to the cut's sound".
 * beats: [{ tlStart, pStart, tlLen, pLen }]. total: the timeline's length. changes: the server's count of changes not applied.
 * voicePeak and ceilingDb: null with no voice. alternatives: how many the panel lists at most.
 */
export function studioPage({ title, cutName, beats, total, cues, base = [], changes = 0, voicePeak, ceilingDb, tailMs, frameSec, alternatives, freesoundMaxSec }) {
  const data = JSON.stringify({ beats, total, cues, base, voicePeak, ceilingDb, tailMs, frameSec, freesoundMaxSec }).replace(/</g, '\\u003c');
  const markers = cues
    .map((c, i) => {
      const meme = c.meme !== undefined;
      const label = `${fmtTimeline(c.at)} ${c.sound?.name ?? c.file ?? c.id ?? ''}${meme ? ' (meme, read only)' : ''}`;
      const left = Math.min(100, Math.max(0, (c.at / (total || 1)) * 100));
      return `<button type="button" class="marker${meme ? ' meme' : ''}" data-i="${i}" data-at="${c.at}" aria-label="${esc(label)}"${meme ? ' aria-disabled="true" tabindex="-1"' : ''} style="left:${left}%"></button>`;
    })
    .join('');
  const levels = ceilingDb === null || ceilingDb === undefined ? 'no voice yet: levels are not checked' : `cues are held under ${ceilingDb.toFixed(1)} dB, ${(voicePeak - ceilingDb).toFixed(0)} dB under the voice's peak`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}: ${esc(cutName)}</title>
<style>${STYLE}</style></head><body>
<div class="wrap">
<header><h1>${esc(title)}</h1><span class="mute">${esc(cutName)}</span><p id="status" role="status">${esc(statusText(changes))}</p></header>
<main>
<video id="v" controls controlsList="noplaybackrate" preload="auto" src="preview.mp4"></video>
<div class="lanehead"><h2>Sound cues</h2><span class="mute" id="levels">${esc(levels)}</span></div>
<div id="lane" aria-label="Sound lane, in timeline time"><div id="ruler"></div><div id="marks">${markers}</div><div id="playhead"></div></div>
<div class="under"><button type="button" class="main" id="add">Add cue at playhead</button><span id="clock" class="mute"></span>
<span class="legend"><i style="background:var(--cue)"></i>as in the cut<i style="background:var(--changed)"></i>changed<i style="background:var(--new)"></i>added<i style="background:var(--meme)"></i>meme, read only</span></div>
<p class="mute" style="margin-top:8px">Space plays and pauses. Left and right go to the previous and next cue. Escape closes the panel. Times are timeline times.</p>
</main>
<aside aria-label="Cue">
<p id="empty" class="mute">Click a cue on the lane to hear and change it, or add one at the playhead.</p>
<div id="edit" hidden>
<div class="ph"><h2 id="ptitle">Cue</h2><button type="button" id="pclose">Close</button></div>
<div id="cur"><b id="curname"></b><span id="curmeta" class="mute"></span></div>
<div class="row"><button type="button" id="curplay">Play</button><button type="button" id="orig" hidden>Back to the cut's sound</button><button type="button" id="remove">Remove</button></div>
<label class="ctl"><span>Gain</span><input type="range" id="gain" min="-30" max="0" step="1"><output id="gainv"></output></label>
<label class="ctl"><span>Pitch</span><input type="range" id="pitch" min="-12" max="12" step="1"><output id="pitchv"></output></label>
<div class="row"><span>Time <b id="timev"></b></span><button type="button" id="back" aria-label="One frame back">-1 frame</button><button type="button" id="fwd" aria-label="One frame forward">+1 frame</button><button type="button" id="tohead">Set to playhead</button></div>
<p id="notes" style="white-space:pre-line"></p>
<h3>Alternatives (up to ${Number(alternatives) || 8})</h3>
<form id="find" autocomplete="off"><input id="q" type="search" placeholder="Search the library by name" aria-label="Search the library"><button type="submit">Search</button></form>
<p id="altmsg" class="msg"></p>
<ul id="alts"></ul>
<div class="row"><button type="button" id="fs">Search Freesound</button><button type="button" id="inbox">Check Downloads</button></div>
<p class="mute" style="font-size:12px">Freesound opens in a new tab with CC0 sounds up to ${Number(freesoundMaxSec) || 6} s. Download there, then Check Downloads.</p>
<p id="inboxmsg" class="msg"></p>
</div>
</aside>
</div>
<script>
(function(){
'use strict';
var D=${data};
${previewTimeOf.toString()}
${timelineTimeOf.toString()}
${limitedGainDb.toString()}
${cueSchedule.toString()}
${fmtTimeline.toString()}
${SCRIPT}
})();
</script></body></html>
`;
}
