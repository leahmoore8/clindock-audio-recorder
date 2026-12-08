import {encodeWav} from './wav-encoder.js';
import {db,stats,spectrum,validateConfig,processAudio} from './dsp.js';
import {uploadWav} from './upload.js';
const $ = id => document.getElementById(id);
const Audio = window.AudioContext || window.webkitAudioContext;
const supported = !!(isSecureContext && navigator.mediaDevices?.getUserMedia && navigator.mediaDevices?.enumerateDevices && Audio);
let phase='idle', stream, ctx, source, capture, analyser, mute, raf, chunks=[], frames=0, channelCount=1;
let original=null, processed=null, originalBlob=null, processedBlob=null, originalURL, processedURL;
let recordingRate=48000, settings={}, recordedSettings={}, selectedLabel='', createdAt, applied=null, dirty=false, uploading=false, stopAck, fallback=false, captureWatchdog;
const MAX_SECONDS=180; // Bound peak memory on tablets; float originals and offline rendering coexist.
// Explicit on-page playback and optional browser-controlled output routing.
const playbackControls = document.createElement('div');
playbackControls.innerHTML = `<p><strong>Listen on this page — no download needed</strong></p>
<div class="actions"><button id="playProcessed" disabled>Play processed</button><button id="playOriginal" disabled class="secondary">Play original</button><button id="pausePlayback" class="secondary">Pause playback</button></div>
<p id="playbackStatus" role="status">Record and stop to prepare your processed preview.</p>
<label>Playback output<select id="outputDevice"><option value="">System default (may be USB)</option></select></label>
<div class="actions"><button id="refreshOutputs" class="secondary">Refresh outputs</button><button id="chooseOutput" class="secondary">Choose speaker output</button></div>
<p id="outputStatus" role="status"></p>`;
$('processedPlayer').before(playbackControls);
const players = [$('originalPlayer'), $('processedPlayer')];
const canRoute = players.every(p => typeof p.setSinkId === 'function');
let routing = false, outputReady = true;
function playbackBusy(){ return ['connecting','recording','stopping','processing'].includes(phase); }
function updatePlayback(){
 $('playProcessed').disabled = !processedBlob || dirty || playbackBusy() || routing || !outputReady;
 $('playOriginal').disabled = !originalBlob || playbackBusy() || routing || !outputReady;
 $('outputDevice').disabled = !canRoute || routing || playbackBusy();
 $('chooseOutput').disabled = !canRoute || !navigator.mediaDevices?.selectAudioOutput || routing || playbackBusy();
 $('refreshOutputs').disabled = !canRoute || routing || playbackBusy();
}
function pausePlayback(){ players.forEach(p=>p.pause()); }
$('pausePlayback').onclick=()=>{pausePlayback();$('playbackStatus').textContent='Playback paused.';};
async function playPreview(kind){
 if(playbackBusy() || routing || !outputReady || (kind==='processed' && dirty))return;
 const player = kind==='processed' ? players[1] : players[0];
 if(!player.getAttribute('src'))return;
 pausePlayback(); player.muted=false; player.volume=1; player.currentTime=0;
 try{await player.play();$('playbackStatus').textContent=`Playing ${kind}${kind==='processed' ? ': '+configurationName(applied) : ''}. If the timer moves silently, check Playback output and tablet media volume.`;}
 catch(e){$('playbackStatus').textContent=`Cannot play ${kind}: ${e.name}: ${e.message}`;}
}
$('playProcessed').onclick=()=>void playPreview('processed');
$('playOriginal').onclick=()=>void playPreview('original');
players.forEach((p,i)=>{
 p.addEventListener('play',()=>{
  if(playbackBusy() || routing || !outputReady || (i===1&&dirty)){p.pause();$('playbackStatus').textContent='Apply changed settings before processed playback; stop capture before listening.';return;}
  players[1-i].pause();
 });
 p.addEventListener('error',()=>{$('playbackStatus').textContent=`Audio playback error ${p.error?.code ?? ''}. Try the other preview and check browser WAV support.`;});
});
async function refreshOutputs(){
 if(!canRoute){$('outputStatus').textContent='This browser cannot select a separate speaker output. Fire OS controls routing; the webpage cannot force tablet speakers while USB is connected.';return;}
 try{
  const selected=players[0].sinkId || '';
  const outputs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audiooutput' && d.deviceId && d.deviceId!=='default');
  $('outputDevice').replaceChildren(new Option('System default (may be USB)',''));
  outputs.forEach((d,i)=>$('outputDevice').add(new Option(d.label || `Output ${i+1}`,d.deviceId)));
  if(selected && !outputs.some(d=>d.deviceId===selected)){
   $('outputDevice').add(new Option('Previously selected output (not currently listed)',selected));
   pausePlayback(); outputReady=false;
   $('outputStatus').textContent='Selected output is not listed. Choose an available output before playback.';
  }else $('outputStatus').textContent=outputs.length?'Choose the explicitly named built-in speaker, if listed. System default does not mean tablet speakers.':'No separate outputs exposed. Try Choose speaker output if enabled. Otherwise Fire OS controls routing.';
  $('outputDevice').value=selected;
 }catch(e){$('outputStatus').textContent=`Cannot list outputs: ${e.message}`;}
 finally{updatePlayback();}
}
async function routeOutput(id,label){
 pausePlayback();routing=true;outputReady=false;updatePlayback();
 try{
  for(const p of players)await p.setSinkId(id);
  outputReady=true;$('outputStatus').textContent=`Browser selected: ${label}. Verify that sound comes from the intended speakers.`;
 }catch(e){$('outputStatus').textContent=`Output selection failed: ${e.name}: ${e.message}. Select an available output again; playback is paused.`;}
 finally{routing=false;updatePlayback();}
}
$('outputDevice').onchange=()=>void routeOutput($('outputDevice').value,$('outputDevice').selectedOptions[0].textContent);
$('refreshOutputs').onclick=()=>void refreshOutputs();
$('chooseOutput').onclick=async()=>{
 try{
  const d=await navigator.mediaDevices.selectAudioOutput();
  if(!Array.from($('outputDevice').options).some(o=>o.value===d.deviceId))$('outputDevice').add(new Option(d.label||'Selected output',d.deviceId));
  $('outputDevice').value=d.deviceId;await routeOutput(d.deviceId,d.label||'Selected output');
 }catch(e){$('outputStatus').textContent=`Speaker selection was not completed: ${e.name}: ${e.message}`;}
};
navigator.mediaDevices?.addEventListener?.('devicechange',()=>void refreshOutputs());
void refreshOutputs();

function config(){return {mode:$('mode').value,notch:+$('notch').value,q:+$('q').value,lowpass:+$('lowpass').value,amplify:$('amplify').checked,gain:+$('gain').value};}
function message(s){$('message').textContent=s;}
function update(){
 const busy=['connecting','recording','stopping','processing'].includes(phase);
 $('connect').disabled=busy||uploading||!supported; $('start').disabled=busy||uploading||!$('device').value||!!original||!supported;
 $('stop').disabled=phase!=='recording'; $('discard').disabled=busy||uploading||!original;
 $('device').disabled=busy||uploading; $('channels').disabled=busy||uploading; $('filters').disabled=busy||uploading;
 $('apply').disabled=!original||busy||uploading; $('downloadOriginal').disabled=!originalBlob||busy;
 $('downloadProcessed').disabled=!processedBlob||dirty||busy; $('send').disabled=!processedBlob||dirty||busy||uploading||!$('endpoint').value.trim();
 $('status').textContent={idle:'Ready to connect',ready:'Ready to record',connecting:'Connecting microphone…',recording:'Recording',stopping:'Finishing capture…',processing:'Processing audio…',done:'Recording ready'}[phase];
 document.body.classList.toggle('recording',phase==='recording');
 updatePlayback();
}
function errorText(e){return ({NotAllowedError:'Microphone permission was denied. Allow microphone access in browser and Fire OS settings, then try again.',NotFoundError:'Selected microphone is unavailable. Reconnect it and refresh the device list.',NotReadableError:'Microphone could not be opened. Check USB power and close other recording apps.',OverconstrainedError:'Selected device or capture format is unavailable. No other microphone was substituted.',SecurityError:'Microphone access is blocked by browser security.'})[e.name] || e.message || String(e);}
async function devices(){
 const previous=$('device').value, list=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput' && d.deviceId && d.deviceId!=='default' && d.deviceId!=='communications');
 $('device').replaceChildren(new Option(list.length?'Choose a microphone':'No individually selectable microphone exposed',''));
 list.forEach((d,i)=>$('device').add(new Option(d.label||`Unnamed input ${i+1}`,d.deviceId)));
 if(list.some(d=>d.deviceId===previous)) $('device').value=previous;
 void refreshOutputs(); update(); return list;
}
$('connect').onclick=async()=>{
 phase='connecting';update();let permissionStream;
 try{permissionStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
 permissionStream.getTracks().forEach(t=>t.stop());await devices();phase='ready';message('Select the named USB microphone in Engineering mode. Permission access did not start a recording.');$('engineering').open=true;
 }catch(e){phase='idle';message(errorText(e));}finally{permissionStream?.getTracks().forEach(t=>t.stop());update();}
};
function drawWave(canvas,data,color='#286887'){
 const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;g.clearRect(0,0,w,h);g.strokeStyle='#cfdee5';g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke();
 if(!data?.length)return;g.strokeStyle=color;g.beginPath();
 for(let x=0;x<w;x++){let low=1,high=-1;const from=Math.floor(x*data.length/w),to=Math.max(from+1,Math.floor((x+1)*data.length/w));for(let i=from;i<Math.min(to,data.length);i++){low=Math.min(low,data[i]);high=Math.max(high,data[i]);}g.moveTo(x,h/2-low*h*.45);g.lineTo(x,h/2-high*h*.45);}g.stroke();
}
function live(){
 if(phase!=='recording')return;
 const data=new Float32Array(analyser.fftSize);if(analyser.getFloatTimeDomainData)analyser.getFloatTimeDomainData(data);else{const bytes=new Uint8Array(data.length);analyser.getByteTimeDomainData(bytes);bytes.forEach((v,i)=>data[i]=(v-128)/128);}drawWave($('live'),data);
 let peak=0;for(const n of data)peak=Math.max(peak,Math.abs(n));$('meter').value=Math.min(1,peak);$('level').textContent=formatDB(db(peak));
 if(peak>=.999)$('liveClip').textContent='Input is at full scale; clipping may already be present. Reduce microphone input level.';
 const sec=frames/recordingRate;$('timer').textContent=`${String(Math.floor(sec/60)).padStart(2,'0')}:${(sec%60).toFixed(1).padStart(4,'0')}`;
 raf=requestAnimationFrame(live);
}
function accept(block){
 if(!['recording','stopping'].includes(phase))return;
 const remaining=Math.floor(MAX_SECONDS*recordingRate)-frames, take=Math.min(remaining,block[0].length);
 if(take>0){chunks.push(block.map(c=>c.slice(0,take)));frames+=take;}
 if(frames>=MAX_SECONDS*recordingRate&&phase==='recording')void stop('Three-minute memory limit reached. Recording saved.');
}
async function cleanup(){
 clearInterval(captureWatchdog);cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());stream=null;
 for(const n of [source,capture,analyser,mute]){try{n?.disconnect();}catch{}}
 if(capture?.port)capture.port.close();if(capture&&fallback)capture.onaudioprocess=null;
 const old=ctx;ctx=null;try{if(old&&old.state!=='closed')await old.close();}catch{}
 source=capture=analyser=mute=null;$('meter').value=0;
}
$('start').onclick=async()=>{
 if(phase==='recording'||original)return;
 phase='connecting';update();$('originalPlayer').pause();$('processedPlayer').pause();
 chunks=[];frames=0;$('liveClip').textContent='';$('timer').textContent='00:00.0';
 try{
  const deviceId=$('device').value; if(!deviceId)throw new Error('Select an input device first.');
  try{ctx=new Audio({sampleRate:48000});}catch{ctx=new Audio();}
  await ctx.resume();if(ctx.state!=='running')throw new Error('Audio engine did not start. Tap Start again.');
  stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:{exact:deviceId},sampleRate:{ideal:48000},channelCount:{ideal:+$('channels').value},echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
  const track=stream.getAudioTracks()[0];settings=track.getSettings?.()||{};
  if(settings.deviceId&&settings.deviceId!==deviceId)throw new Error('Browser returned a different microphone. Capture refused.');
  selectedLabel=track.label||$('device').selectedOptions[0].textContent;
  channelCount=+$('channels').value;
  if(channelCount===2&&!(settings.channelCount>=2))throw new Error('Stereo support is not confirmed by the microphone settings. Choose mono.');
  recordingRate=ctx.sampleRate;recordedSettings={...settings};createdAt=new Date();
  source=ctx.createMediaStreamSource(stream);analyser=ctx.createAnalyser();analyser.fftSize=2048;source.connect(analyser);
  mute=ctx.createGain();mute.gain.value=0;mute.connect(ctx.destination);
  fallback=false;
  if(ctx.audioWorklet&&window.AudioWorkletNode){
   try{await ctx.audioWorklet.addModule(new URL('./audio-processor.js',import.meta.url));
    capture=new AudioWorkletNode(ctx,'pcm-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[channelCount],channelCount,channelCountMode:'explicit',processorOptions:{channels:channelCount}});
    capture.port.onmessage=({data})=>{if(data.type==='pcm')accept(data.channels);if(data.type==='stopped')stopAck?.();};
    capture.onprocessorerror=()=>{void stop('Audio capture failed. Received audio was retained; the recording may be incomplete.');};
   }catch(e){fallback=true;message(`AudioWorklet unavailable (${e.message}). Using compatibility capture.`);}
  }else fallback=true;
  if(fallback){
   if(!ctx.createScriptProcessor)throw new Error('This browser has no supported PCM capture method.');
   capture=ctx.createScriptProcessor(2048,channelCount,channelCount);
   capture.onaudioprocess=e=>{if(phase==='recording')accept(Array.from({length:channelCount},(_,i)=>e.inputBuffer.getChannelData(i)));};
  }
  source.connect(capture);capture.connect(mute);
  track.onended=()=>{void stop('Microphone disconnected. Captured audio was retained; reconnect and select the microphone before recording again.');};
  track.onmute=()=>{void stop('Microphone became unavailable or muted. Recording stopped to avoid an unmarked gap.');};
  if(track.readyState==='ended'||track.muted)throw new Error('Selected microphone became unavailable while connecting.');
  phase='recording';let lastFrames=0;captureWatchdog=setInterval(()=>{if(phase==='recording'&&frames===lastFrames)void stop('No new audio frames arrived for five seconds. Capture stopped; check microphone and browser support.');lastFrames=frames;},5000);if(!fallback)capture.port.postMessage('start');
  ctx.onstatechange=()=>{if(ctx&&ctx.state!=='running'&&phase==='recording')void stop('Audio engine was interrupted. Captured audio was retained.');};
  $('micName').textContent=`Selected input: ${selectedLabel}`;
  $('diagnostics').textContent=JSON.stringify({secureContext:isSecureContext,capture:fallback?'ScriptProcessor (compatibility; may drop frames under load)':'AudioWorklet',inputSampleRate:settings.sampleRate??'unreported',processingSampleRate:recordingRate,inputChannels:settings.channelCount??'unreported',recordedChannels:channelCount,appliedSettings:settings},null,2);
  message(`${fallback?'Compatibility capture. ':''}Recording locally. No live audio is sent to the speakers. Maximum duration: 3 minutes.`);update();live();
 }catch(e){await cleanup();phase='ready';message(errorText(e));update();}
};
async function stop(reason='Recording stopped.'){
 if(phase!=='recording')return;phase='stopping';update();cancelAnimationFrame(raf);
 let incomplete=false;
 if(!fallback&&capture?.port){await new Promise(resolve=>{const timer=setTimeout(()=>{incomplete=true;stopAck=null;resolve();},1500);stopAck=()=>{clearTimeout(timer);stopAck=null;resolve();};capture.port.postMessage('stop');});}
 await cleanup();
 if(!frames){phase='ready';message('No audio frames were captured. Check the microphone and try again.');update();return;}
 original=Array.from({length:channelCount},()=>new Float32Array(frames));let offset=0;
 for(const block of chunks){block.forEach((c,i)=>original[i].set(c,offset));offset+=block[0].length;}chunks=[];
 originalBlob=encodeWav(original,recordingRate);originalURL=URL.createObjectURL(originalBlob);$('originalPlayer').src=originalURL;
 $('timer').textContent=`${Math.floor(frames/recordingRate/60).toString().padStart(2,'0')}:${(frames/recordingRate%60).toFixed(1).padStart(4,'0')}`;
 $('recordInfo').textContent=`${recordingRate.toLocaleString()} Hz PCM · ${channelCount} channel(s) · ${(frames/recordingRate).toFixed(2)} s · ${(originalBlob.size/1048576).toFixed(2)} MiB per WAV`;
 drawWave($('originalWave'),original[0]);$('originalStats').textContent=describe(original);
 phase='done';message(reason+(incomplete?' Capture acknowledgement timed out; the final audio block may be missing.':''));
 await apply();
}
$('stop').onclick=()=>void stop();
function formatDB(n){return Number.isFinite(n)?`${n.toFixed(1)} dBFS`:'−∞ dBFS';}
function describe(ch){const s=stats(ch);return `Peak ${formatDB(s.peak)} · RMS ${formatDB(s.rms)}${s.clipped?` · WARNING: ${s.clipped} samples at or above full scale; WAV clips these values.`:''}`;}
function drawSpectrum(){
 const canvas=$('spectrum'),g=canvas.getContext('2d'),w=canvas.width,h=canvas.height,left=52,right=w-15,top=20,bottom=h-38;
 g.clearRect(0,0,w,h);g.font='14px system-ui';g.fillStyle='#47616d';
 for(let d=0;d>=-100;d-=20){const y=top-d/100*(bottom-top);g.fillText(String(d),4,y+5);g.strokeStyle='#d5e2e8';g.beginPath();g.moveTo(left,y);g.lineTo(right,y);g.stroke();}
 for(let i=0;i<=4;i++)g.fillText(`${(i*recordingRate/8/1000).toFixed(1)}k`,left+i*(right-left)/4-15,h-12);
 for(const [data,color]of [[original,'#286887'],[processed,'#cc701e']])if(data){const bins=spectrum(data[0]);g.strokeStyle=color;g.lineWidth=2;g.beginPath();bins.forEach((d,i)=>{const x=left+i/(bins.length-1)*(right-left),y=top+Math.min(100,Math.max(0,-d))/100*(bottom-top);if(i)g.lineTo(x,y);else g.moveTo(x,y);});g.stroke();}
}
async function apply(){
 if(!original)return;pausePlayback();phase='processing';dirty=true;update();
 try{const c=config();$('filterWarning').textContent=validateConfig(c,recordingRate,recordedSettings.sampleRate).join(' ');
 processed=await processAudio(original,recordingRate,c);processedBlob=encodeWav(processed,recordingRate);applied={...c};dirty=false;
 $('processedPlayer').pause();if(processedURL)URL.revokeObjectURL(processedURL);processedURL=URL.createObjectURL(processedBlob);$('processedPlayer').src=processedURL;$('playbackStatus').textContent='Processed preview ready. Tap Play processed — no download needed.';
 $('processedStats').textContent=describe(processed);$('appliedConfig').textContent=configurationName(c);$('processingStatus').textContent='Processing complete. Playback and export use this processed copy.';
 drawWave($('processedWave'),processed[0],'#cc701e');drawSpectrum();
 }catch(e){$('processingStatus').textContent=`Processing failed: ${errorText(e)}. Original WAV remains available.`;}
 finally{phase='done';update();}
}
$('apply').onclick=()=>void apply();
function configurationName(c){return `${c.mode}${['notch','both'].includes(c.mode)?`_notch-${c.notch}Hz-Q${c.q}`:''}${['lowpass','both'].includes(c.mode)?`_lowpass-${c.lowpass}Hz`:''}_gain-${c.amplify?c.gain:1}x`;}
function filename(kind){return `clindock_${createdAt.toISOString().replace(/[:.]/g,'-')}_${kind==='original'?'original':configurationName(applied)}_${recordingRate}Hz_${channelCount}ch.wav`;}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('downloadOriginal').onclick=()=>download(originalBlob,filename('original'));
$('downloadProcessed').onclick=()=>{if(!dirty)download(processedBlob,filename('processed'));};
$('filters').oninput=()=>{const gain=+$('gain').value;$('gainLabel').textContent=`${gain.toFixed(1)}× / ${db(gain).toFixed(1)} dB`;if(original){pausePlayback();dirty=true;$('processingStatus').textContent='Settings changed. Apply processing before exporting or sending. Playback still contains the last applied version.';}update();};
$('device').onchange=()=>{selectedLabel=$('device').selectedOptions[0]?.textContent||'';$('micName').textContent=$('device').value?`Selected input: ${selectedLabel} (verified when recording starts)`:'Select a microphone.';update();};
$('endpoint').oninput=update;
$('send').onclick=async()=>{
 if(!processedBlob||dirty||uploading)return;uploading=true;update();$('uploadStatus').textContent='Uploading processed WAV…';
 try{const r=await uploadWav(processedBlob,$('endpoint').value.trim(),filename('processed'));$('uploadStatus').textContent=`Upload accepted by server (HTTP ${r.status}).`;}
 catch(e){$('uploadStatus').textContent=`Upload failed: ${e.name==='AbortError'?'30-second timeout':errorText(e)}. Check endpoint, network and server CORS settings. You can download the WAV instead.`;}
 finally{uploading=false;update();}
};
$('discard').onclick=()=>{
 if(!confirm('Discard this recording and its processed copy? Download anything you want to keep first.'))return;
 for(const id of ['originalPlayer','processedPlayer']){$(id).pause();$(id).removeAttribute('src');$(id).load();}
 if(originalURL)URL.revokeObjectURL(originalURL);if(processedURL)URL.revokeObjectURL(processedURL);
 original=processed=originalBlob=processedBlob=originalURL=processedURL=applied=null;dirty=false;frames=0;
 for(const id of ['originalWave','processedWave','spectrum','live']){const c=$(id);c.getContext('2d').clearRect(0,0,c.width,c.height);}
 $('recordInfo').textContent='No recording yet.';$('originalStats').textContent=$('processedStats').textContent='—';$('appliedConfig').textContent='No processed recording.';
 $('filterWarning').textContent=$('processingStatus').textContent=$('liveClip').textContent='';$('timer').textContent='00:00.0';phase='ready';message('Recording discarded. Ready for a new recording.');update();
};
navigator.mediaDevices?.addEventListener?.('devicechange',async()=>{try{const id=$('device').value;const list=await devices();if(id&&!list.some(d=>d.deviceId===id)){if(phase==='recording')await stop('Selected microphone was removed. Recording stopped; no fallback microphone was selected.');else message('Selected microphone is unavailable. Reconnect and select it again.');}}catch(e){message(`Could not refresh microphone list: ${errorText(e)}`);}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase==='recording')void stop('Page was hidden. Recording stopped to avoid unverified background capture.');});
window.addEventListener('beforeunload',e=>{if(original||phase==='recording'){e.preventDefault();e.returnValue='';}});
$('diagnostics').textContent=JSON.stringify({secureContext:isSecureContext,mediaDevices:!!navigator.mediaDevices?.getUserMedia,audioContext:!!Audio,offlineAudioContext:!!(window.OfflineAudioContext||window.webkitOfflineAudioContext),audioWorklet:!!window.AudioWorkletNode,userAgent:navigator.userAgent},null,2);
if(!supported)message('Recording is unavailable: use HTTPS (or localhost) and a browser with microphone access and Web Audio support.');
update();
