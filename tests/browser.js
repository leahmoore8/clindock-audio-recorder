import {processAudio,stats} from '../dsp.js';
const output=document.querySelector('#results');
const check=(x,msg)=>{if(!x)throw Error(msg);};
const base={mode:'none',notch:16100,q:1,lowpass:11500,amplify:false,gain:1};
async function run(){
 document.querySelector('#run').disabled=true;output.textContent='';let failed=0,passed=0;
 async function test(name,fn){try{await fn();output.textContent+=`PASS ${name}\n`;passed++;}catch(e){output.textContent+=`FAIL ${name}: ${e.message}\n`;failed++;}}
 const tone=(f,rate,a=.4)=>Float32Array.from({length:rate},(_,i)=>a*Math.sin(2*Math.PI*f*i/rate));
 const rms=c=>Math.sqrt(c.slice(4096).reduce((s,x)=>s+x*x,0)/(c.length-4096));
 for(const rate of [44100,48000]){
  await test(`${rate} Hz bypass preserves PCM`,async()=>{const a=tone(1000,rate),b=(await processAudio([a],rate,base))[0];check(a.every((x,i)=>Math.abs(x-b[i])<1e-6),'bypass differs');});
  await test(`${rate} Hz notch rejects 16100 Hz`,async()=>{const a=tone(16100,rate),b=(await processAudio([a],rate,{...base,mode:'notch'}))[0];check(20*Math.log10(rms(b)/rms(a)) < -60,'notch insufficient');});
  await test(`${rate} Hz lowpass cutoff near -3 dB`,async()=>{const a=tone(11500,rate),b=(await processAudio([a],rate,{...base,mode:'lowpass'}))[0];const d=20*Math.log10(rms(b)/rms(a));check(Math.abs(d+3.012)<.05,`cutoff ${d} dB`);});
 }
 await test('Lowpass preserves speech-band tone and attenuates 20 kHz',async()=>{for(const [f,threshold]of [[1000,-.1],[20000,-20]]){const a=tone(f,48000),b=(await processAudio([a],48000,{...base,mode:'lowpass'}))[0],d=20*Math.log10(rms(b)/rms(a));check(f===1000?d>threshold:d<threshold,`${f} Hz: ${d} dB`);}});
 await test('Independent gain and clipping detection',async()=>{const a=tone(1000,48000,.5),b=await processAudio([a],48000,{...base,amplify:true,gain:5});check(stats(b).clipped>0,'no clipping detected');check(Math.abs(stats(b).peak-7.959)<.02,'wrong gain');});
 await test('Stereo channels remain distinct',async()=>{const a=tone(1000,48000),b=await processAudio([a,new Float32Array(a.length)],48000,base);check(rms(b[0])>.2&&rms(b[1])===0,'stereo crossed');});
 const html=await (await fetch('../index.html')).text();
 async function fixture(setup){
  const frame=document.createElement('iframe');frame.style.cssText='width:390px;height:600px';document.querySelector('#fixture').append(frame);
  frame.srcdoc=html.replace('<head>',`<head><base href="${new URL('../',location.href)}"><script>${setup}<\/script>`);
  await new Promise((resolve,reject)=>{frame.onload=resolve;setTimeout(()=>reject(Error('frame timeout')),5000);});
  await new Promise(r=>setTimeout(r,100));return frame;
 }
 for(const name of ['NotAllowedError','NotFoundError','NotReadableError','OverconstrainedError'])await test(`UI handles ${name}`,async()=>{
  const f=await fixture(`navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('test','${name}')}`);
  f.contentDocument.querySelector('#connect').click();await new Promise(r=>setTimeout(r,100));check(!f.contentDocument.querySelector('#connect').disabled,'button stuck');check(f.contentDocument.querySelector('#start').disabled,'record enabled without device');check(f.contentDocument.querySelector('#message').textContent.length>30,'no explanatory error');f.remove();
 });
 await test('Unsupported browser disables capture',async()=>{const f=await fixture('window.AudioContext=undefined;window.webkitAudioContext=undefined;');check(f.contentDocument.querySelector('#connect').disabled,'enabled');check(f.contentDocument.querySelector('#message').textContent.includes('unavailable'),'missing error');f.remove();});
 await test('Mobile layout has no horizontal overflow',async()=>{const f=await fixture('');check(f.contentDocument.documentElement.scrollWidth<=390,'horizontal overflow');f.remove();});
 const waitFor=async(fn)=>{const end=Date.now()+10000;while(!fn()){if(Date.now()>end)throw Error('Timed out waiting for UI');await new Promise(r=>setTimeout(r,50));}};
 const syntheticSetup=`
 window.confirm=()=>true;
 navigator.mediaDevices.enumerateDevices=async()=>[{kind:'audioinput',deviceId:'synthetic-usb',label:'Synthetic USB microphone'}];
 navigator.mediaDevices.getUserMedia=async()=>{
  const ac=new AudioContext({sampleRate:48000});await ac.resume();
  const osc=ac.createOscillator(),gain=ac.createGain(),dest=ac.createMediaStreamDestination();
  osc.frequency.value=1000;gain.gain.value=.2;osc.connect(gain);gain.connect(dest);osc.start();
  const track=dest.stream.getAudioTracks()[0],stop=track.stop.bind(track);
  track.getSettings=()=>({deviceId:'synthetic-usb',sampleRate:48000,channelCount:2,echoCancellation:false,noiseSuppression:false,autoGainControl:false});
  track.stop=()=>{stop();osc.stop();ac.close();};window.testTrack=track;return dest.stream;
 };`;
 for(const fallback of [false,true])await test(`${fallback?'Compatibility':'AudioWorklet'} capture, reprocess, disconnect and repeat`,async()=>{
  const f=await fixture(syntheticSetup+(fallback?'window.AudioWorkletNode=undefined;':'')),d=f.contentDocument;
  try{
   d.querySelector('#connect').click();await waitFor(()=>!d.querySelector('#connect').disabled);
   d.querySelector('#device').value='synthetic-usb';d.querySelector('#device').dispatchEvent(new Event('change'));
   for(let session=0;session<2;session++){
    d.querySelector('#start').click();await waitFor(()=>d.querySelector('#status').textContent==='Recording');
    await new Promise(r=>setTimeout(r,500));
    if(session===0)d.querySelector('#stop').click();else f.contentWindow.testTrack.dispatchEvent(new Event('ended'));
    await waitFor(()=>!d.querySelector('#downloadProcessed').disabled);
    check(d.querySelector('#recordInfo').textContent.includes('48,000'),'wrong rate');
    check(!d.querySelector('#originalStats').textContent.includes('−∞'),'silent capture');
    const wav=await (await fetch(d.querySelector('#originalPlayer').src)).arrayBuffer();check(wav.byteLength>1000,'empty WAV');
    d.querySelector('#gain').value='2';d.querySelector('#amplify').checked=true;d.querySelector('#gain').dispatchEvent(new Event('input',{bubbles:true}));
    check(d.querySelector('#downloadProcessed').disabled,'stale export enabled');
    d.querySelector('#apply').click();await waitFor(()=>!d.querySelector('#downloadProcessed').disabled);
    check(d.querySelector('#appliedConfig').textContent.includes('gain-2x'),'gain not applied');
    d.querySelector('#discard').click();check(!d.querySelector('#start').disabled,'restart unavailable');
   }
  }finally{f.remove();}
 });
 output.textContent+=`\n${passed} passed, ${failed} failed.\n`;document.body.dataset.result=failed?'fail':'pass';document.querySelector('#run').disabled=false;
}
document.querySelector('#run').onclick=run;if(new URLSearchParams(location.search).has('auto'))run();
