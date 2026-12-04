// The sound studio page: one HTML document with its style and script inline, served by tools/audio/sfx-studio.mjs.
//
// The video plays the cut's preview with the library cues left out (meme sounds stay in it). The page plays each library
// cue itself with Web Audio at its place in the preview (previewTimeOf), at its gain held under the voice (limitedGainDb),
// with its pitch as the playback rate and a linear fade over its last tailMs, through one master gain that follows the video's
// volume and mute. The video stays at normal speed, since the cues are timed for it. Every change is saved to the server at once;
// the server answers how many changes are not applied yet. All links are relative: the token stays in the address bar only.
//
// Under the sound lane, the music lane: one bar per music cue from its start beat to its end beat, with the duck drawn inside
// it, and a dashed bar for each proposed spot with no track yet. The page plays each music cue's track itself at its place in
// the preview (the preview copy has no music bed), through its own gain node driven by the one envelope (musicEnvelope in
// music-duck.mjs, embedded from its source), into the same master gain as the sound cues.
//
// The sound plan (/yt:sfx) shows as dashed marks on the sound lane, one per proposed cue no cue has been made from yet. Each
// cue says its story moment in the panel; a new cue needs one before a sound can be used. Under the lane, the effects budget
// per minute (audio.sfx.budget), a minute over its cap in red (minuteBudget, embedded from its source).
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';
import { dbAt, mergeSpeech, musicEnvelope } from './music-duck.mjs';
import { MUSIC_DEFAULTS } from './music-library.mjs';
import { cueSchedule, drifted, gainCalls, laneRows, limitedGainDb, minuteBudget, musicPlace, previewTimeOf, staleSources, timelineTimeOf } from './sfx-studio-math.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The status line for n sound changes and m music changes not applied, or '' for none. The page embeds it from its source. */
export function statusText(n, m) {
  var count = function (k, what) { return k + ' ' + what + (k === 1 ? 'change' : 'changes'); };
  m = m || 0;
  if (n > 0 && m > 0) return count(n, 'sound ') + ' and ' + count(m, 'music ') + ' not applied. Run: yt audio sfx apply, then yt audio music apply';
  if (m > 0) return count(m, 'music ') + ' not applied. Run: yt audio music apply';
  if (n > 0) return count(n, '') + ' not applied. Run: yt audio sfx apply';
  return '';
}

const STYLE = `
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--ink:#17191e;--mute:#5f6672;--line:#d9dde3;--accent:#2f6fdb;--cue:#2f6fdb;--changed:#c27a12;--new:#2a8a4a;--meme:#a3a9b3;--warn:#b5462f;--music:#7a55c7;--musicbg:#ece6f8}
@media (prefers-color-scheme:dark){:root{--bg:#131519;--card:#1c1f25;--ink:#eceef2;--mute:#9aa2ae;--line:#30353d;--accent:#6d9bf0;--cue:#6d9bf0;--changed:#e0a33c;--new:#5fc47f;--meme:#5b616b;--warn:#e07a62;--music:#a78bea;--musicbg:#2a2440}}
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
.marker.proposed{background:transparent;border:1.5px dashed var(--new)}
#budget{display:flex;gap:4px;margin-top:6px;flex-wrap:wrap;font-size:12px;font-variant-numeric:tabular-nums}
#budget span{padding:1px 6px;border:1px solid var(--line);border-radius:4px;color:var(--mute)}#budget span.over{border-color:var(--warn);color:var(--warn);font-weight:600}
#budget b{font-weight:600;color:var(--ink);margin-right:4px}
#momentrow{display:grid;gap:4px}#moment{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px}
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
#mlane{position:relative;height:40px;background:var(--card);border:1px solid var(--line);border-radius:8px;cursor:pointer;overflow:hidden;user-select:none}
#mbars{position:absolute;left:8px;right:8px;top:5px;bottom:5px}
#mplayhead{position:absolute;top:0;bottom:0;left:0;width:0;margin:0 8px;border-left:2px solid var(--warn);pointer-events:none}
.mbar{position:absolute;height:28px;min-height:0;padding:0 8px;border:1px solid var(--music);border-radius:5px;background:var(--musicbg);overflow:hidden;text-align:left;font-size:12px;white-space:nowrap;text-overflow:ellipsis}
.mbar .mt{position:relative;z-index:1}.mbar .uv{position:relative;z-index:1;margin-left:6px;color:var(--music);font-weight:600}
.mbar .duck{position:absolute;left:0;top:3px;width:100%;height:calc(100% - 6px);pointer-events:none;overflow:visible}
.mbar .duck polyline{fill:none;stroke:var(--music);stroke-width:1.5}
.mbar.changed{border-color:var(--changed)}.mbar.new{border-color:var(--new)}.mbar.on{outline:2px solid var(--ink);outline-offset:1px}
.mbar.spot{border:1px dashed var(--mute);background:transparent;color:var(--mute)}
.grip{position:absolute;top:0;bottom:0;width:8px;cursor:ew-resize;z-index:2}.grip.l{left:0}.grip.r{right:0}
#medit{display:contents}#medit[hidden]{display:none}
#mfind{display:flex;gap:6px}#mfind input{min-width:0;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px}#mq{flex:1}#mbpm{width:84px}
#malts{list-style:none;margin:0;padding:0;display:grid;gap:4px;max-height:40vh;overflow:auto}
#malts li{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:6px 8px;border:1px solid var(--line);border-radius:6px}
#malts li.used{border-color:var(--accent)}#malts li.proposed .nm::after{content:" (proposed)";color:var(--music);font-size:12px}
#malts .meta{grid-column:1;font-size:12px;color:var(--mute)}#malts .acts{grid-column:2;grid-row:1/span 2;display:flex;gap:4px;align-items:center}
.sw{display:flex;align-items:center;gap:8px}
`;

// the page's script; the math functions and D (the data) are put in front of it
const SCRIPT = `
var $=function(id){return document.getElementById(id)};
var video=$('v'),lane=$('lane'),marks=$('marks'),head=$('playhead'),ruler=$('ruler');
var cues=D.cues,sel=null,actx=null,loaded={},loading={},playing=new Map(),audition=null,saveTimer=null,altList=[];
var schanges=D.changes,mchanges=D.music.changes;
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
function setStatus(n,err){if(!err)schanges=n;var s=$('status');s.className=err?'err':'';s.textContent=err||statusText(schanges,mchanges)}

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
function stopAll(){playing.forEach(stopNode);playing.clear();mstopAll()}
function resync(){stopAll();tick();mtick()}
function restart(c){if(playing.has(c)){stopNode(playing.get(c));playing.delete(c)}tick()}
function hear(snd,c){
 stopNode(audition);audition=null;
 if(!snd||!snd.src)return;
 load(snd.src).then(function(buf){
  var s=cueSchedule(0,bufSec(buf,snd),ratioOf(c),0,D.tailMs/1000);
  if(s){stopNode(audition);audition=startNode(buf,snd,c,s,ctx().currentTime)}
 }).catch(function(e){msg('altmsg',e.message,true)});
}
setInterval(function(){tick();mtick()},150);
video.addEventListener('play',function(){ctx();preloadAll();mpreloadAll();resync()});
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
 openProposal().forEach(function(p){
  var b=document.createElement('button'),label='Proposed cue '+fmt(p.at)+': '+p.moment+(p.role?' ('+p.role+')':'')+', '+p.candidates+(p.candidates===1?' candidate':' candidates');
  b.type='button';b.className='marker proposed'+(sel&&sel.pending&&sel.proposal===p.n?' on':'');b.dataset.p=p.n;b.dataset.at=p.at;
  b.style.left=pct(p.at);b.style.top='34px';b.setAttribute('aria-label',label);b.title=label;marks.appendChild(b);
 });
 renderBudget();
}
function openProposal(){return (D.proposal||[]).filter(function(p){return !cues.some(function(c){return c.proposal===p.n})})}
function renderBudget(){
 var el=$('budget');if(!el)return;el.textContent='';
 var r=minuteBudget(cues,D.total,D.budget),head=document.createElement('span'),hb=document.createElement('b');
 hb.textContent=r.effects+' of '+r.allowed;head.appendChild(hb);head.appendChild(document.createTextNode(' effects ('+D.budget.avgPerMin+' a minute)'));
 if(r.effects>r.allowed)head.className='over';el.appendChild(head);
 r.minutes.forEach(function(m){var x=document.createElement('span');x.textContent=fmt(m.minute*60).replace(/\\.0$/,'')+' '+m.effects+'/'+m.cap;if(m.over)x.className='over';x.title=m.effects+' effects in this minute, at most '+m.cap;el.appendChild(x)});
}
function openPlanned(n){
 var p=(D.proposal||[]).find(function(x){return x.n===n});if(!p)return;
 select({at:p.at,gain:-6,pitch:0,sound:null,pending:true,moment:p.moment,role:p.role||undefined,proposal:p.n});seekTo(p.at);
}
lane.addEventListener('click',function(e){
 var m=e.target.closest('.marker');
 if(m&&m.dataset.p!==undefined)return openPlanned(+m.dataset.p);
 if(m){if(m.getAttribute('aria-disabled')!=='true'){var c=cues[+m.dataset.i];select(c);seekTo(c.at)}return}
 var r=ruler.getBoundingClientRect();
 seekTo(Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*D.total);
});
function seekTo(t){video.currentTime=Math.max(0,previewTimeOf(t,D.beats))}
function playheadAt(){return Math.min(D.total,timelineTimeOf(video.currentTime||0,D.beats))}
(function frame(){var t=playheadAt();head.style.left=pct(t);$('clock').textContent=fmt(t)+' / '+fmt(D.total);requestAnimationFrame(frame)})();
window.addEventListener('resize',function(){renderRuler();renderLane();renderMusic()});

// the panel
function msg(id,text,err){var m=$(id);m.textContent=text||'';m.className='msg'+(err?' err':'')}
function select(c){
 if(sel&&sel.pending&&sel!==c)sel=null;
 mdeselect();
 sel=c;$('empty').hidden=true;$('edit').hidden=false;
 $('q').value='';msg('inboxmsg','');fill();renderLane();loadAlts('');
}
function closePanel(){stopNode(audition);audition=null;sel=null;$('edit').hidden=true;mdeselect();$('empty').hidden=false;renderLane()}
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
 $('moment').value=c.moment||'';$('rolev').textContent=c.role?'(role: '+c.role+')':'';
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
$('moment').addEventListener('input',function(){var v=this.value.trim();if(v)sel.moment=v.slice(0,120);else delete sel.moment;if(!sel.pending){renderLane();save()}});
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
$('add').addEventListener('click',function(){select({at:round3(playheadAt()),gain:-6,pitch:0,sound:null,pending:true});$('moment').focus()});

// alternatives
function soundOfAlt(a){return{name:a.name,source:a.source,licence:a.licence,durSec:a.durSec,peakDb:a.peakDb,region:a.region,src:'sound/'+encodeURIComponent(a.id)}}
function loadAlts(q){
 var c=sel,p=new URLSearchParams();
 if(c.pending&&c.proposal!==undefined)p.set('proposal',c.proposal);
 else if(c.id!==undefined)p.set('id',c.id);else if(c.file!==undefined)p.set('file',c.file);
 if(q)p.set('q',q);
 if(!q&&c.id===undefined&&c.file===undefined&&!p.has('proposal')){renderAlts([],'Type words to search the library.');return}
 fetch('alternatives?'+p).then(function(r){return r.json()}).then(function(list){if(sel===c)renderAlts(Array.isArray(list)?list:[],list.error)})
  .catch(function(){msg('altmsg','Could not reach the studio. Is it still running?',true)});
}
function renderAlts(list,note){
 altList=list;var ul=$('alts');ul.textContent='';
 msg('altmsg',note||(list.length?'':'No matches. Try the search box or Search Freesound.'));
 list.forEach(function(a){
  var li=document.createElement('li'),nm=document.createElement('span'),meta=document.createElement('span'),acts=document.createElement('span');
  if(sel&&sel.id===a.id)li.className='used';
  nm.className='nm';nm.textContent=a.name+(a.proposed?' (proposed)':'');
  meta.className='meta';meta.textContent=[a.source,a.licence,a.durSec.toFixed(2)+' s'].join(' · ');
  acts.className='acts';
  var play=document.createElement('button'),use=document.createElement('button'),star=document.createElement('button');
  play.type=use.type=star.type='button';play.textContent='Play';use.textContent='Use';
  star.className='star';star.setAttribute('aria-pressed',a.house?'true':'false');star.textContent=a.house?'\\u2605':'\\u2606';
  star.title=a.house?'In the house set: offered first everywhere':'Add to the house set';star.setAttribute('aria-label',star.title);
  play.addEventListener('click',function(){ctx();hear(soundOfAlt(a),sel)});
  use.addEventListener('click',function(){
   var c=sel;
   if(c.pending&&!c.moment){msg('altmsg','Write the story moment this cue marks first (a reveal, a result, a fail, a deliberate transition, a joke).',true);$('moment').focus();return}
   c.id=a.id;delete c.file;c.sound=soundOfAlt(a);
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
 if(c.moment)o.moment=c.moment;
 if(c.role)o.role=c.role;
 if(c.qa)o.qa=c.qa;
 if(c.proposal!==undefined)o.proposal=c.proposal;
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
 if(e.key==='Escape'){if(sel||msel){e.preventDefault();closePanel()}return}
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

// the music lane's script, after the sound lane's (it uses its helpers: $, ctx, load, masterOf, stopNode, seekTo, playheadAt, post)
const MSCRIPT = `
// the music lane: M is D.music; each cue { from, to (null: a sting), gain, fadeIn, fadeOut, in, underVoice, src or id, base?, sound }
var M=D.music;if(!M.dynamic)M.dynamic={enabled:false,dropBeforeSec:0.5,returnAfterSec:0.8,explainExtraDb:-4};
var mcues=M.cues,msel=null,mplaying=new Map(),mflat=false,maudition=null,maudG=null,maudOwn=false,msaveTimer=null,maltList=[],drag=null,justDragged=false;
// decoded tracks, kept only while a cue uses them (a 3 minute track is about 70 MB decoded); auditions are never kept
var mloaded={},mloading={},DRIFT=0.05;
var mlane=$('mlane'),mbars=$('mbars'),mhead=$('mplayhead'),NB=D.beats.length;
// speech in preview seconds, the clock the preview and this page play on (the preview's bed does the same)
var speechP=(M.speech||[]).map(function(x){return{start:previewTimeOf(x.start,D.beats),end:previewTimeOf(x.end,D.beats)}});
function clampN(x,lo,hi){return Math.min(hi,Math.max(lo,x))}
function noEnd(c){return c.to===null||c.to===undefined}
function tlEndOf(b){var x=D.beats[b-1];return x.tlStart+x.tlLen}
function beatsText(from,to){return to===null||to===undefined?'from beat '+from:(from===to?'beat '+from:'beats '+from+' to '+to)}
function mlenOf(c){return c.sound&&c.sound.durSec!==null&&c.sound.durSec!==undefined?c.sound.durSec:null}
function mplace(c){
 var f=mlenOf(c),cc=c;
 if(f===null&&noEnd(c))cc={from:c.from,to:c.from,in:c.in,fadeIn:c.fadeIn,fadeOut:c.fadeOut};
 return musicPlace(cc,D.beats,f===null?Infinity:f);
}
// the one envelope; flat: as if nobody spoke (Hear without duck), the fades kept
// dynamic: the cue's own switch, else audio.music.dynamic.enabled; its beats are the tagged ones it plays under, in preview seconds
function mdyn(c){return typeof c.dynamic==='boolean'?c.dynamic:!!M.dynamic.enabled}
function mbeats(c){
 var out=[],to=noEnd(c)?c.from:c.to;
 for(var b=c.from;b<=to;b++){var x=D.beats[b-1];if(x.ownSound||x.peak||x.shows)out.push({start:x.pStart,end:x.pStart+x.pLen,ownSound:!!x.ownSound,peak:x.peak,shows:x.shows})}
 return out;
}
function menvelope(c,flat){var p=mplace(c),d=mdyn(c);return musicEnvelope({startSec:p.startSec,durSec:p.durSec,gain:c.gain,fadeIn:p.fadeIn,fadeOut:p.fadeOut,underVoice:c.underVoice,dynamic:d,beats:d?mbeats(c):[]},flat?[]:speechP,M.duck,M.dynamic)}
function mspan(c){
 var p=mplace(c),t0=D.beats[c.from-1].tlStart,to=noEnd(c)?null:c.to;
 var full=to!==null&&Math.abs(p.durSec-(D.beats[to-1].pStart+D.beats[to-1].pLen-p.startSec))<1e-6;
 return{t0:t0,t1:full?tlEndOf(to):timelineTimeOf(p.startSec+Math.max(0,p.durSec),D.beats),p:p};
}
function mtitle(c){return c.sound?c.sound.title:'no track yet'}
function mstateOf(c){
 if(c.base===undefined)return 'new';
 var b=M.base[c.base],n=function(x){return x===null||x===undefined?null:x},near=function(x,y){return Math.abs(x-y)<=0.0005};
 if(!b||c.id!==undefined||c.src!==b.src||c.from!==b.from||n(c.to)!==n(b.to)||c.gain!==b.gain||!near(c.fadeIn,b.fadeIn)||!near(c.fadeOut,b.fadeOut)||!near(c.in,b.in)||c.underVoice!==b.underVoice||n(c.dynamic)!==n(b.dynamic)||!!c.inContinue!==!!b.inContinue)return 'changed';
 return '';
}
function wpct(d){return Math.min(100,Math.max(0,d/D.total*100))+'%'}
function mspotOf(c){
 if(c.spot!==undefined)return c.spot;
 var to=noEnd(c)?c.from:c.to;
 for(var i=0;i<M.spots.length;i++)if(M.spots[i].from<=to&&M.spots[i].to>=c.from)return M.spots[i].n;
 return null;
}
function spotOpen(s){return !mcues.some(function(c){var to=noEnd(c)?c.from:c.to;return c.from<=s.to&&to>=s.from})}

// the lane: bars on rows, so two cues that overlap are both seen
function duckSvg(c,sp){
 var pts=menvelope(c,false),w=sp.t1-sp.t0;
 if(!(w>0)||!pts.length)return null;
 var ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),pl=document.createElementNS(ns,'polyline');
 svg.setAttribute('viewBox','0 0 1000 100');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','duck');
 // 0 dB at the top of the bar, floorDb at the bottom
 pl.setAttribute('points',pts.map(function(q){var x=(timelineTimeOf(q.t,D.beats)-sp.t0)/w*1000,y=clampN(q.db/M.duck.floorDb*100,0,100);return x.toFixed(1)+','+y.toFixed(1)}).join(' '));
 pl.setAttribute('vector-effect','non-scaling-stroke');
 svg.appendChild(pl);return svg;
}
function renderMusic(){
 mbars.textContent='';
 var items=mcues.map(function(c,i){return{c:c,i:i,sp:mspan(c)}});
 M.spots.forEach(function(s){if(spotOpen(s))items.push({s:s,sp:{t0:D.beats[s.from-1].tlStart,t1:tlEndOf(s.to)}})});
 var rows=laneRows(items.map(function(it){return it.sp})),nrows=0;
 items.forEach(function(it,k){
  var row=rows[k];nrows=Math.max(nrows,row+1);
  var b=document.createElement('button'),t=document.createElement('span'),label,st='';
  b.type='button';b.style.left=pct(it.sp.t0);b.style.width=wpct(it.sp.t1-it.sp.t0);b.style.top=(row*32)+'px';t.className='mt';
  if(it.s){
   var s=it.s;b.className='mbar spot';b.dataset.spot=s.n;
   label='Proposed music spot '+fmt(it.sp.t0)+' to '+fmt(it.sp.t1)+', '+beatsText(s.from,s.to)+': '+(s.mood||'no mood given')+', '+s.candidates+(s.candidates===1?' candidate':' candidates');
   t.textContent=s.mood||'proposed spot';b.appendChild(t);
  }else{
   var c=it.c;st=mstateOf(c);
   b.className='mbar'+(c.underVoice?' voice':'')+(st?' '+st:'')+(c===msel?' on':'');b.dataset.i=it.i;
   label='Music '+fmt(it.sp.t0)+' to '+fmt(it.sp.t1)+', '+beatsText(c.from,c.to)+': '+mtitle(c)+(c.underVoice?', under the voice':'');
   t.textContent=mtitle(c);b.appendChild(t);
   if(c.underVoice){var u=document.createElement('span');u.className='uv';u.textContent='under the voice';b.appendChild(u)}
   var svg=duckSvg(c,it.sp);if(svg)b.appendChild(svg);
   var gl=document.createElement('span');gl.className='grip l';gl.dataset.edge='from';b.appendChild(gl);
   if(!noEnd(c)){var gr=document.createElement('span');gr.className='grip r';gr.dataset.edge='to';b.appendChild(gr)}
  }
  b.setAttribute('aria-label',label);b.title=label+(st?' ('+(st==='new'?'added':'changed')+')':'');
  mbars.appendChild(b);
 });
 mlane.style.height=(Math.max(1,nrows)*32+8)+'px';
}
function laneTime(x){var r=mbars.getBoundingClientRect();return clampN((x-r.left)/r.width,0,1)*D.total}
mlane.addEventListener('click',function(e){
 if(justDragged){justDragged=false;return}
 var b=e.target.closest('.mbar');
 if(b){
  if(b.dataset.spot!==undefined)return openSpot(+b.dataset.spot);
  var c=mcues[+b.dataset.i];mselect(c);seekTo(D.beats[c.from-1].tlStart);return;
 }
 seekTo(laneTime(e.clientX));
});
// drag a bar's ends: the start snaps to beat starts, the end to beat ends
// the lane holds the pointer while dragging (the bars are drawn again as it moves), so the drag never sticks
mlane.addEventListener('pointerdown',function(e){
 justDragged=false;
 var g=e.target.closest('.grip');if(!g)return;
 var b=g.closest('.mbar');drag={c:mcues[+b.dataset.i],edge:g.dataset.edge,moved:false};e.preventDefault();
 try{mlane.setPointerCapture(e.pointerId)}catch(x){}
});
mlane.addEventListener('pointermove',function(e){
 if(!drag)return;
 var c=drag.c,t=laneTime(e.clientX),best=1,d=Infinity,i,a;
 if(drag.edge==='from'){
  for(i=1;i<=NB;i++){a=Math.abs(D.beats[i-1].tlStart-t);if(a<d){d=a;best=i}}
  best=Math.min(best,noEnd(c)?NB:c.to);
  if(best!==c.from){c.from=best;drag.moved=true;renderMusic();if(c===msel)mfill()}
 }else{
  for(i=1;i<=NB;i++){a=Math.abs(tlEndOf(i)-t);if(a<d){d=a;best=i}}
  best=Math.max(best,c.from);
  if(best!==c.to){c.to=best;drag.moved=true;renderMusic();if(c===msel)mfill()}
 }
});
// up: the pointer was let go (not cancelled). A grip pressed and let go without a move is a click on its bar: the lane holds
// the pointer, so the click that follows lands on the lane, not the bar, and is ignored
function endDrag(up){
 var d=drag;drag=null;
 if(!d)return false;
 if(d.moved){mrestart(d.c);msave()}
 else if(up===true){mselect(d.c);seekTo(D.beats[d.c.from-1].tlStart)}
 return true;
}
// justDragged eats that one click; the next press clears it, in case no click came
mlane.addEventListener('pointerup',function(){if(endDrag(true))justDragged=true});
['pointercancel','lostpointercapture'].forEach(function(t){mlane.addEventListener(t,function(){endDrag(false)})});
(function mframe(){mhead.style.left=pct(playheadAt());requestAnimationFrame(mframe)})();

// playing: each cue's track at its place in the preview, through its own gain node, into the one master
function msrcOf(c){return c.sound&&c.sound.src&&!c.sound.missing?c.sound.src:null}
// fetched and decoded, kept nowhere: auditions use this, so trying alternatives never piles up decoded tracks
function mdecode(src){return fetch(src).then(function(r){if(!r.ok)throw new Error('could not load '+src);return r.arrayBuffer()}).then(function(b){return ctx().decodeAudioData(b)})}
function mused(src){return mcues.some(function(c){return msrcOf(c)===src})}
// a cue's track, kept while some cue uses it
function mload(src){
 if(mloaded[src])return Promise.resolve(mloaded[src]);
 if(!mloading[src])mloading[src]=mdecode(src).then(function(buf){delete mloading[src];if(mused(src))mloaded[src]=buf;return buf},function(e){delete mloading[src];throw e});
 return mloading[src];
}
// drops the decoded tracks no cue uses any more (after a swap, a back, a remove)
function mprune(){staleSources(Object.keys(mloaded),mcues).forEach(function(s){delete mloaded[s]})}
// a track that would not load is not asked for again until its cue gets another track
function mfail(src){
 var title=src;
 mcues.forEach(function(c){if(msrcOf(c)===src){c.failedSrc=src;title=mtitle(c)}});
 setStatus(schanges,'Could not load the music track '+title+'; it does not play here.');
}
function mwant(c){var s=msrcOf(c);if(!s||c.failedSrc===s||mloaded[s]||mloading[s])return;mload(s).catch(function(){mfail(s)})}
function mpreloadAll(){mcues.forEach(mwant)}
function mstart(buf,c,p,nowP,ctxNow){
 var ac=ctx(),src=ac.createBufferSource(),g=ac.createGain(),into=Math.max(0,nowP-p.startSec),wait=Math.max(0,p.startSec-nowP);
 src.buffer=buf;
 gainCalls(menvelope(c,mflat&&c===msel),nowP,ctxNow,dbAt).forEach(function(k){g.gain[k.fn](k.value,k.at)});
 src.connect(g);g.connect(masterOf());
 src.start(ctxNow+wait,(c.in||0)+into,Math.max(0,p.durSec-into));
 return src;
}
function mtick(){
 if(!actx||video.paused||video.seeking||video.readyState<3)return;
 var now=video.currentTime,at=actx.currentTime;
 // a cue that drifted from the video (a stall, a slow frame) is placed again from where the video is
 mplaying.forEach(function(v,c){if(v&&drifted(v.p0,v.ctx0,at,now,DRIFT)){stopNode(v.node);mplaying.delete(c)}});
 mcues.forEach(function(c){
  var s=msrcOf(c);if(!s||mplaying.has(c)||c.failedSrc===s)return;
  var buf=mloaded[s];if(!buf){mwant(c);return}
  var p=mplace(c);
  if(!(p.durSec>0)||now>=p.startSec+p.durSec-1e-3){mplaying.set(c,null);return}
  if(p.startSec-now>LOOK)return;
  mplaying.set(c,{node:mstart(buf,c,p,now,at),p0:now,ctx0:at});
 });
}
function mstopCue(c){var v=mplaying.get(c);if(v)stopNode(v.node);mplaying.delete(c)}
function mstopAll(){mplaying.forEach(function(v){if(v)stopNode(v.node)});mplaying.clear()}
function mrestart(c){mstopCue(c);mtick()}
function mstopHear(){stopNode(maudition);maudition=null;maudG=null;maudOwn=false;$('mhere').textContent='Play from here'}
// own: the selected cue's own track (Play from here), which plays again from a new In point; else a track being tried
function mhear(snd,gain,from,own){
 mstopHear();
 if(!snd||!snd.src)return;
 (mloaded[snd.src]?Promise.resolve(mloaded[snd.src]):mdecode(snd.src)).then(function(buf){
  var ac=ctx(),s=ac.createBufferSource(),g=ac.createGain();
  s.buffer=buf;g.gain.setValueAtTime(Math.pow(10,gain/20),ac.currentTime);s.connect(g);g.connect(masterOf());
  mstopHear();s.start(ac.currentTime,clampN(from,0,buf.duration));maudition=s;maudG=g;maudOwn=!!own;$('mhere').textContent='Stop';
  s.onended=function(){if(maudition===s)mstopHear()};
 }).catch(function(e){msg('maltmsg',e.message,true)});
}
video.addEventListener('play',mstopHear);

// the panel
function mdeselect(){
 if(!msel)return;
 mstopHear();
 var was=msel;msel=null;
 if(mflat){mflat=false;mrestart(was)}
 $('medit').hidden=true;renderMusic();
}
function mselect(c){
 if(msel&&msel!==c)mdeselect();
 if(sel){stopNode(audition);audition=null;sel=null;$('edit').hidden=true;renderLane()}
 msel=c;$('empty').hidden=true;$('medit').hidden=false;$('mq').value='';
 mfill();renderMusic();mloadAlts();
}
function newCue(from,to){return{from:from,to:to,gain:-12,fadeIn:0.5,fadeOut:1,in:0,underVoice:false,dynamic:null,sound:null,pending:true}}
function openSpot(n){
 var s=M.spots.find(function(x){return x.n===n});if(!s)return;
 var c=newCue(s.from,s.to);c.spot=n;mselect(c);seekTo(D.beats[s.from-1].tlStart);
}
function barSec(c){return c.sound&&c.sound.bpm?4*60/c.sound.bpm:null}
function mfill(){
 var c=msel,snd=c.sound,dur=mlenOf(c),sp=mspan(c),s=null,n=mspotOf(c),i;
 for(i=0;i<M.spots.length;i++)if(M.spots[i].n===n)s=M.spots[i];
 $('mptitle').textContent=(c.pending?'New music at ':'Music at ')+fmt(sp.t0);
 $('mname').textContent=snd?snd.title:'No track yet: pick one below and click Use. What you set here is saved then.';
 $('mmeta').textContent=snd?[snd.licence,snd.bpm?snd.bpm+' BPM':'',dur!==null?fmt(dur):'',snd.missing?'the file is missing, so it does not play here':''].filter(Boolean).join(' · '):'';
 var notes=[];
 if(s&&s.mood)notes.push('Proposed for this spot: '+s.mood);
 if(s&&s.ask)notes.push('The brief asks for music under the voice here: '+s.ask);
 msg('mask',notes.join('\\n'));
 $('mbeats').textContent=beatsText(c.from,c.to)+', '+fmt(sp.t0)+' to '+fmt(sp.t1);
 $('mfrom-').disabled=c.from<=1;$('mfrom+').disabled=c.from>=(noEnd(c)?NB:c.to);
 $('mto-').disabled=noEnd(c)||c.to<=c.from;$('mto+').disabled=noEnd(c)||c.to>=NB;
 var mi=$('min');mi.max=dur!==null?Math.max(0,dur-0.1).toFixed(1):'0';mi.value=c.in;mi.disabled=$('min-1').disabled=$('min+1').disabled=dur===null;$('minv').textContent=fmt(c.in);
 var bs=barSec(c);$('minbar-').hidden=!bs;$('minbar+').hidden=!bs;
 $('mgain').value=c.gain;$('mgainv').textContent=c.gain+' dB';
 $('mfadein').value=c.fadeIn;$('mfadeinv').textContent=c.fadeIn.toFixed(1)+' s';
 $('mfadeout').value=c.fadeOut;$('mfadeoutv').textContent=c.fadeOut.toFixed(1)+' s';
 $('munder').checked=!!c.underVoice;
 $('mdyn').checked=mdyn(c);
 var nb=mbeats(c);
 $('mdynnote').textContent=mdyn(c)?'Follows the story: off under a beat with its own sound, out around a peak, '+(-M.dynamic.explainExtraDb)+' dB deeper under an explaining beat'+(nb.length?' ('+nb.length+' tagged '+(nb.length===1?'beat':'beats')+' here).':' (no tagged beats here).'):'Plays at its own level the whole way, whatever the beats are tagged.';
 $('mcont').hidden=!c.inContinue;
 var under=c.underVoice?'drops '+(-M.duck.depthDb)+' dB (to '+Math.round(Math.max(M.duck.floorDb,c.gain+M.duck.depthDb))+' dB)':'goes silent';
 $('mundernote').textContent=M.speech?'Under speech this cue '+under+' and comes back in the pauses.':'No voice timing yet: nothing ducks. Once the voice is timed, this cue '+under+' under speech.';
 $('mflat').setAttribute('aria-pressed',mflat?'true':'false');
 var b=c.base!==undefined?M.base[c.base]:null;$('morig').hidden=!(b&&mstateOf(c)==='changed');
 $('mremove').hidden=!!c.pending;$('mplay').disabled=!msrcOf(c);$('mhere').disabled=!msrcOf(c);
}
// what is being heard follows the panel at once: the level always, and the cue's own track plays again from a new In point
function mfollowHear(c){if(maudition&&maudG&&c===msel)maudG.gain.setValueAtTime(Math.pow(10,c.gain/20),ctx().currentTime)}
function mchanged(c){mfollowHear(c);if(c.pending)return mfill();mprune();mfill();renderMusic();mrestart(c);msave()}
function inMax(c){var d=mlenOf(c);return d===null?Infinity:Math.max(0,d-0.001)}
function setIn(v){var c=msel;c.in=round3(clampN(v,0,inMax(c)));delete c.inContinue;mchanged(c);if(maudition&&maudOwn)mhear(c.sound,c.gain,c.in,true)}
$('min').addEventListener('input',function(){setIn(+this.value)});
$('min-1').addEventListener('click',function(){setIn(msel.in-1)});
$('min+1').addEventListener('click',function(){setIn(msel.in+1)});
$('minbar-').addEventListener('click',function(){var b=barSec(msel);if(b)setIn(msel.in-b)});
$('minbar+').addEventListener('click',function(){var b=barSec(msel);if(b)setIn(msel.in+b)});
$('mhere').addEventListener('click',function(){if(maudition)mstopHear();else{ctx();mhear(msel.sound,msel.gain,msel.in,true)}});
$('mplay').addEventListener('click',function(){ctx();seekTo(D.beats[msel.from-1].tlStart);video.play()});
$('mgain').addEventListener('input',function(){msel.gain=+this.value;mchanged(msel)});
$('mfadein').addEventListener('input',function(){msel.fadeIn=round3(+this.value);mchanged(msel)});
$('mfadeout').addEventListener('input',function(){msel.fadeOut=round3(+this.value);mchanged(msel)});
$('munder').addEventListener('change',function(){msel.underVoice=this.checked;mchanged(msel)});
$('mdyn').addEventListener('change',function(){msel.dynamic=this.checked;mchanged(msel)});
function moveBeat(edge,n){
 var c=msel;
 if(edge==='from')c.from=clampN(c.from+n,1,noEnd(c)?NB:c.to);else if(!noEnd(c))c.to=clampN(c.to+n,c.from,NB);
 mchanged(c);
}
$('mfrom-').addEventListener('click',function(){moveBeat('from',-1)});
$('mfrom+').addEventListener('click',function(){moveBeat('from',1)});
$('mto-').addEventListener('click',function(){moveBeat('to',-1)});
$('mto+').addEventListener('click',function(){moveBeat('to',1)});
// heard flat until clicked again; never saved
$('mflat').addEventListener('click',function(){mflat=!mflat;mfill();mrestart(msel)});
$('morig').addEventListener('click',function(){
 var c=msel,b=c.base!==undefined?M.base[c.base]:null;if(!b)return;
 ['from','to','gain','fadeIn','fadeOut','in','underVoice','dynamic','inContinue','sound'].forEach(function(k){c[k]=b[k]});
 delete c.id;c.src=b.src;mwant(c);
 mchanged(c);mrenderAlts(maltList);
});
$('mremove').addEventListener('click',function(){
 var c=msel,i=mcues.indexOf(c);if(i<0)return;
 mstopCue(c);
 mcues.splice(i,1);mprune();mdeselect();$('empty').hidden=false;msave();
});
$('mclose').addEventListener('click',function(){mdeselect();$('empty').hidden=false});
$('madd').addEventListener('click',function(){
 var t=playheadAt(),b=1;for(var i=1;i<=NB;i++)if(D.beats[i-1].tlStart<=t+1e-6)b=i;
 mselect(newCue(b,b));$('mq').focus();
});

// alternatives: the spot's proposed candidates first, then the library by shared words
function altSound(a){return{title:a.title,licence:a.licence,bpm:a.bpm,durSec:a.durSec,src:'track/'+encodeURIComponent(a.id)}}
function mloadAlts(){
 var c=msel,p=new URLSearchParams(),n=mspotOf(c),q=$('mq').value.trim(),bpm=$('mbpm').value.replace(/\\s+/g,'');
 if(n!==null)p.set('spot',n);
 if(c.id!==undefined)p.set('id',c.id);else if(c.src!==undefined)p.set('src',c.src);
 if(q)p.set('q',q);
 if(bpm)p.set('bpm',bpm);
 fetch('music-alternatives?'+p).then(function(r){return r.json()}).then(function(list){if(msel===c)mrenderAlts(Array.isArray(list)?list:[],list.error)})
  .catch(function(){msg('maltmsg','Could not reach the studio. Is it still running?',true)});
}
function mrenderAlts(list,note){
 maltList=list;var ul=$('malts');ul.textContent='';
 msg('maltmsg',note||(list.length?'':'No matches. Try other words or a mood.'));
 list.forEach(function(a){
  var li=document.createElement('li'),nm=document.createElement('span'),meta=document.createElement('span'),acts=document.createElement('span');
  li.className=(msel&&msel.id===a.id?'used ':'')+(a.proposed?'proposed':'');
  nm.className='nm';nm.textContent=a.title;
  meta.className='meta';meta.textContent=[a.licence,a.bpm?a.bpm+' BPM':'',fmt(a.durSec),(a.moods||[]).join(', '),a.in!==null&&a.in!==undefined?'suggested in '+fmt(a.in):''].filter(Boolean).join(' · ');
  acts.className='acts';
  var play=document.createElement('button'),use=document.createElement('button');
  play.type=use.type='button';play.textContent='Play';use.textContent='Use';
  play.addEventListener('click',function(){ctx();mhear(altSound(a),msel?msel.gain:-12,a.in||0)});
  use.addEventListener('click',function(){
   var c=msel;c.id=a.id;delete c.src;c.sound=altSound(a);
   if(a.in!==null&&a.in!==undefined)c.in=a.in;
   c.in=round3(clampN(c.in,0,inMax(c)));delete c.inContinue;
   if(c.pending){delete c.pending;delete c.spot;mcues.push(c)}
   mchanged(c);mwant(c);mrenderAlts(maltList);
  });
  acts.appendChild(play);acts.appendChild(use);
  li.appendChild(nm);li.appendChild(acts);li.appendChild(meta);ul.appendChild(li);
 });
}
$('mfind').addEventListener('submit',function(e){e.preventDefault();mloadAlts()});

// saving: the whole music list at once; the answer is the count of music changes not applied
function mbody(){return JSON.stringify({proposed:mcues.map(function(c){
 var o={from:c.from,gain:c.gain,fadeIn:c.fadeIn,fadeOut:c.fadeOut,in:c.in,underVoice:!!c.underVoice};
 if(typeof c.dynamic==='boolean')o.dynamic=c.dynamic;
 if(c.inContinue)o.inContinue=true;
 if(!noEnd(c))o.to=c.to;
 if(c.id!==undefined)o.id=c.id;else o.src=c.src;
 if(c.base!==undefined)o.base=c.base;
 return o})})}
function msave(){clearTimeout(msaveTimer);msaveTimer=setTimeout(mpush,200)}
function mpush(){msaveTimer=null;post('music-picks',mbody()).then(function(x){if(x.ok){mchanges=x.j.changes;setStatus(schanges)}else setStatus(0,'Music not saved: '+x.j.error)})}
window.addEventListener('pagehide',function(){if(msaveTimer){clearTimeout(msaveTimer);msaveTimer=null;navigator.sendBeacon('music-picks',new Blob([mbody()],{type:'text/plain'}))}});

renderMusic();
`;

const NO_BUDGET = { avgPerMin: 4, maxInAnyMin: 8, maxFirstMin: 6 };
const NO_MUSIC = { cues: [], base: [], speech: null, duck: MUSIC_DEFAULTS.duck, dynamic: MUSIC_DEFAULTS.dynamic, spots: [], changes: 0 };
const beatsText = (from, to) => (to === null || to === undefined ? `from beat ${from}` : from === to ? `beat ${from}` : `beats ${from} to ${to}`);

/** A music cue's place on the timeline: { t0, t1 }, by the same math as the page (musicPlace, then back to timeline time). */
function musicSpan(c, beats) {
  const f = c.sound?.durSec ?? null;
  const noEnd = c.to === null || c.to === undefined;
  const p = musicPlace(f === null && noEnd ? { ...c, to: c.from } : c, beats, f === null ? Infinity : f);
  const t0 = beats[c.from - 1].tlStart;
  const end = (b) => beats[b - 1].tlStart + beats[b - 1].tlLen;
  const full = !noEnd && Math.abs(p.durSec - (beats[c.to - 1].pStart + beats[c.to - 1].pLen - p.startSec)) < 1e-6;
  return { t0, t1: full ? end(c.to) : timelineTimeOf(p.startSec + Math.max(0, p.durSec), beats) };
}

/** The music lane as first drawn (the script draws it again with the duck line): one bar per cue, a dashed bar per open spot. */
function musicBars(music, beats, total) {
  const pos = (t0, t1) => `left:${Math.min(100, Math.max(0, (t0 / (total || 1)) * 100))}%;width:${Math.min(100, Math.max(0, ((t1 - t0) / (total || 1)) * 100))}%`;
  const bars = music.cues.map((c, i) => {
    const { t0, t1 } = musicSpan(c, beats);
    const title = c.sound?.title ?? 'no track yet';
    const label = `Music ${fmtTimeline(t0)} to ${fmtTimeline(t1)}, ${beatsText(c.from, c.to)}: ${title}${c.underVoice ? ', under the voice' : ''}`;
    return `<button type="button" class="mbar${c.underVoice ? ' voice' : ''}" data-i="${i}" style="${pos(t0, t1)}" aria-label="${esc(label)}"><span class="mt">${esc(title)}</span></button>`;
  });
  const used = (s) => music.cues.some((c) => c.from <= s.to && (c.to ?? c.from) >= s.from);
  for (const s of music.spots) {
    if (used(s)) continue;
    const t0 = beats[s.from - 1].tlStart;
    const t1 = beats[s.to - 1].tlStart + beats[s.to - 1].tlLen;
    const label = `Proposed music spot ${fmtTimeline(t0)} to ${fmtTimeline(t1)}, ${beatsText(s.from, s.to)}: ${s.mood || 'no mood given'}, ${s.candidates} ${s.candidates === 1 ? 'candidate' : 'candidates'}`;
    bars.push(`<button type="button" class="mbar spot" data-spot="${s.n}" style="${pos(t0, t1)}" aria-label="${esc(label)}"><span class="mt">${esc(s.mood || 'proposed spot')}</span></button>`);
  }
  return bars.join('');
}

/**
 * The page. cues: the proposed cues, each with `sound` = { name, source, licence, durSec, peakDb, region, src, missing? } (src a
 * relative link, or null for a meme or a missing file). base: the cut's cues with `at` in seconds, to mark changed ones, each with
 * its own `sound` (null for a meme) for "Back to the cut's sound".
 * beats: [{ tlStart, pStart, tlLen, pLen }]. total: the timeline's length. changes: the server's count of changes not applied.
 * voicePeak and ceilingDb: null with no voice; voiceAssumed: true when voicePeak is the stand-in for a voice not recorded yet. alternatives: how many the panel lists at most.
 * music: { cues, base, speech, duck, spots, changes }. cues: the music picks, each { from, to (null for a sting), gain, fadeIn,
 * fadeOut, in, underVoice, src or id, base?, sound: { title, licence, bpm, durSec, src, missing? } }; base: the cut's own cues
 * the same way (for "Back to the cut's music"); speech: [{ start, end }] in timeline seconds, or null with no voice timing;
 * duck: audio.music.duck; spots: the proposal's spots { n, from, to, mood, ask, underVoice, candidates (a count) }; changes:
 * the server's count of music changes not applied. proposal: the sound plan's cues { n, at, beat, moment, role, candidates (a
 * count) }; budget: { avgPerMin, maxInAnyMin, maxFirstMin } from audio.sfx.budget.
 */
export function studioPage({ title, cutName, beats, total, cues, base = [], changes = 0, voicePeak, ceilingDb, voiceAssumed = false, tailMs, frameSec, alternatives, freesoundMaxSec, music = NO_MUSIC, proposal = [], budget = NO_BUDGET }) {
  const data = JSON.stringify({ beats, total, cues, base, changes, voicePeak, ceilingDb, tailMs, frameSec, freesoundMaxSec, music, proposal, budget }).replace(/</g, '\\u003c');
  const markers = cues
    .map((c, i) => {
      const meme = c.meme !== undefined;
      const label = `${fmtTimeline(c.at)} ${c.sound?.name ?? c.file ?? c.id ?? ''}${meme ? ' (meme, read only)' : ''}`;
      const left = Math.min(100, Math.max(0, (c.at / (total || 1)) * 100));
      return `<button type="button" class="marker${meme ? ' meme' : ''}" data-i="${i}" data-at="${c.at}" aria-label="${esc(label)}"${meme ? ' aria-disabled="true" tabindex="-1"' : ''} style="left:${left}%"></button>`;
    })
    .join('');
  const used = new Set(cues.map((c) => c.proposal).filter((n) => n !== undefined));
  const planned = proposal
    .filter((p) => !used.has(p.n))
    .map((p) => {
      const label = `Proposed cue ${fmtTimeline(p.at)}: ${p.moment}${p.role ? ` (${p.role})` : ''}, ${p.candidates} ${p.candidates === 1 ? 'candidate' : 'candidates'}`;
      return `<button type="button" class="marker proposed" data-p="${p.n}" data-at="${p.at}" aria-label="${esc(label)}" style="left:${Math.min(100, Math.max(0, (p.at / (total || 1)) * 100))}%;top:34px"></button>`;
    })
    .join('');
  const levels = ceilingDb === null || ceilingDb === undefined ? 'no voice yet: levels are not checked'
    : voiceAssumed ? `no voice yet: cues are held under ${ceilingDb.toFixed(1)} dB, ${(voicePeak - ceilingDb).toFixed(0)} dB under a voice brought to its usual peak of ${voicePeak.toFixed(1)} dB`
    : `cues are held under ${ceilingDb.toFixed(1)} dB, ${(voicePeak - ceilingDb).toFixed(0)} dB under the voice's peak`;
  const duckText = music.speech ? `ducks under the voice: ${-music.duck.depthDb} dB down where a cue is marked under the voice, silent where it is not` : 'no voice timing yet: nothing ducks';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}: ${esc(cutName)}</title>
<style>${STYLE}</style></head><body>
<div class="wrap">
<header><h1>${esc(title)}</h1><span class="mute">${esc(cutName)}</span><p id="status" role="status">${esc(statusText(changes, music.changes))}</p></header>
<main>
<video id="v" controls controlsList="noplaybackrate" preload="auto" src="preview.mp4"></video>
<div class="lanehead"><h2>Sound cues</h2><span class="mute" id="levels">${esc(levels)}</span></div>
<div id="lane" aria-label="Sound lane, in timeline time"><div id="ruler"></div><div id="marks">${markers}${planned}</div><div id="playhead"></div></div>
<div id="budget" aria-label="Effects per minute against the budget"></div>
<div class="under"><button type="button" class="main" id="add">Add cue at playhead</button><span id="clock" class="mute"></span>
<span class="legend"><i style="background:var(--cue)"></i>as in the cut<i style="background:var(--changed)"></i>changed<i style="background:var(--new)"></i>added<i style="background:var(--meme)"></i>meme, read only<i style="border:1.5px dashed var(--new)"></i>proposed by the sound plan</span></div>
<div class="lanehead"><h2>Music</h2><span class="mute" id="mduck">${esc(duckText)}</span></div>
<div id="mlane" aria-label="Music lane, in timeline time"><div id="mbars">${musicBars(music, beats, total)}</div><div id="mplayhead"></div></div>
<div class="under"><button type="button" id="madd">Add music at playhead</button>
<span class="legend"><i style="background:var(--music)"></i>a music cue, its line the level (top 0 dB)<i style="border:1px dashed var(--mute)"></i>a proposed spot with no track yet</span></div>
<p class="mute" style="margin-top:8px">Space plays and pauses. Left and right go to the previous and next cue. Escape closes the panel. Times are timeline times.</p>
</main>
<aside aria-label="Cue">
<p id="empty" class="mute">Click a cue on the lane to hear and change it, or add one at the playhead.</p>
<div id="edit" hidden>
<div class="ph"><h2 id="ptitle">Cue</h2><button type="button" id="pclose">Close</button></div>
<div id="cur"><b id="curname"></b><span id="curmeta" class="mute"></span></div>
<label id="momentrow"><span>Story moment <span id="rolev" class="mute"></span></span><input id="moment" maxlength="120" placeholder="Which moment does it mark? (the lid falls off)" autocomplete="off"></label>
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
<div id="medit" hidden>
<div class="ph"><h2 id="mptitle">Music</h2><button type="button" id="mclose">Close</button></div>
<div id="mcur"><b id="mname"></b> <span id="mmeta" class="mute"></span></div>
<p id="mask" class="msg"></p>
<div class="row"><button type="button" id="mplay">Play in place</button><button type="button" id="morig" hidden>Back to the cut's music</button><button type="button" id="mremove">Remove</button></div>
<div class="row"><span>Beats <b id="mbeats"></b></span></div>
<div class="row"><button type="button" id="mfrom-" aria-label="Start one beat earlier">Start -1 beat</button><button type="button" id="mfrom+" aria-label="Start one beat later">Start +1 beat</button><button type="button" id="mto-" aria-label="End one beat earlier">End -1 beat</button><button type="button" id="mto+" aria-label="End one beat later">End +1 beat</button></div>
<label class="ctl"><span>In</span><input type="range" id="min" min="0" max="1" step="0.1"><output id="minv"></output></label>
<div class="row"><button type="button" id="min-1">-1 s</button><button type="button" id="min+1">+1 s</button><button type="button" id="minbar-">-1 bar</button><button type="button" id="minbar+">+1 bar</button><button type="button" id="mhere">Play from here</button></div>
<label class="ctl"><span>Level</span><input type="range" id="mgain" min="-40" max="0" step="1"><output id="mgainv"></output></label>
<label class="ctl"><span>Fade in</span><input type="range" id="mfadein" min="0" max="10" step="0.1"><output id="mfadeinv"></output></label>
<label class="ctl"><span>Fade out</span><input type="range" id="mfadeout" min="0" max="10" step="0.1"><output id="mfadeoutv"></output></label>
<label class="sw"><input type="checkbox" id="munder" role="switch"> Under the voice</label>
<label class="sw"><input type="checkbox" id="mdyn" role="switch"> Dynamic (follows the story)</label>
<p id="mdynnote" class="mute" style="font-size:13px"></p>
<p id="mcont" class="mute" style="font-size:13px" hidden>This cue continues the track where the cue before it stopped. Moving the start point makes it a fixed place.</p>
<p id="mundernote" class="mute" style="font-size:13px"></p>
<div class="row"><button type="button" id="mflat" aria-pressed="false">Hear without duck</button></div>
<h3>Alternatives</h3>
<form id="mfind" autocomplete="off"><input id="mq" type="search" placeholder="Words or a mood" aria-label="Search the music library"><input id="mbpm" placeholder="BPM 80-110" aria-label="BPM range"><button type="submit">Search</button></form>
<p id="maltmsg" class="msg"></p>
<ul id="malts"></ul>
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
${statusText.toString()}
${mergeSpeech.toString()}
${dbAt.toString()}
${musicEnvelope.toString()}
${musicPlace.toString()}
${gainCalls.toString()}
${laneRows.toString()}
${minuteBudget.toString()}
${staleSources.toString()}
${drifted.toString()}
${SCRIPT}
${MSCRIPT}
})();
</script></body></html>
`;
}
