export const db = x => x > 0 ? 20 * Math.log10(x) : -Infinity;
export function stats(channels) {
  let peak = 0, sum = 0, clipped = 0, n = 0;
  for (const c of channels) for (const x of c) { peak = Math.max(peak, Math.abs(x)); sum += x*x; clipped += Math.abs(x) >= 1 ? 1 : 0; n++; }
  return {peak:db(peak), rms:db(Math.sqrt(sum/n)), clipped};
}
export function validateConfig(c, rate, inputRate) {
  const warnings = [];
  if (!['none','notch','lowpass','both'].includes(c.mode)) throw new Error('Unknown filter mode');
  if (!Number.isFinite(c.gain) || c.gain < .1 || c.gain > 5) throw new Error('Gain must be 0.1–5.0');
  if (!Number.isFinite(c.q) || c.q <= 0 || c.q > 100) throw new Error('Notch Q must be above 0 and at most 100');
  for (const [active, freq, label] of [[['notch','both'].includes(c.mode),c.notch,'Notch'],[['lowpass','both'].includes(c.mode),c.lowpass,'Low-pass']]) {
    if (!active) continue;
    if (!Number.isFinite(freq) || freq <= 0 || freq >= rate/2) throw new Error(`${label} frequency must be above 0 and below ${rate/2} Hz (processing Nyquist).`);
    if (inputRate && freq >= inputRate/2) warnings.push(`${label} is outside the reported input bandwidth (${inputRate/2} Hz Nyquist). Resampling cannot restore missing frequencies.`);
  }
  if (!inputRate) warnings.push('Input sample rate is unreported; effective microphone bandwidth cannot be verified.');
  return warnings;
}
export async function processAudio(channels, rate, config) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error('OfflineAudioContext is unavailable. Use a supported browser.');
  validateConfig(config, rate);
  const ctx = new Offline(channels.length, channels[0].length, rate);
  const buffer = ctx.createBuffer(channels.length, channels[0].length, rate);
  channels.forEach((c,i) => buffer.getChannelData(i).set(c));
  const source = ctx.createBufferSource(); source.buffer = buffer;
  let tail = source;
  if (['notch','both'].includes(config.mode)) {
    const f = ctx.createBiquadFilter(); f.type = 'notch'; f.frequency.value = config.notch; f.Q.value = config.q; tail.connect(f); tail = f;
  }
  if (['lowpass','both'].includes(config.mode)) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = config.lowpass;
    f.Q.value = 20 * Math.log10(0.707); // Web Audio lowpass Q is in dB.
    tail.connect(f); tail = f;
  }
  const gain = ctx.createGain(); gain.gain.value = config.amplify ? config.gain : 1;
  tail.connect(gain); gain.connect(ctx.destination); source.start();
  const rendered = await ctx.startRendering();
  return Array.from({length:rendered.numberOfChannels}, (_,i) => rendered.getChannelData(i).slice());
}
// Hann-window FFT, averaged over up to 24 evenly spaced windows, channel 1.
export function spectrum(samples, size = 2048) {
  const power = new Float64Array(size/2), windows = Math.min(24, Math.max(1, Math.floor(samples.length/size)));
  for (let w = 0; w < windows; w++) {
    const re = new Float64Array(size), im = new Float64Array(size);
    const start = windows === 1 ? 0 : Math.floor(w*(Math.max(0,samples.length-size))/(windows-1));
    for (let i = 0; i < size; i++) re[i] = (samples[start+i] || 0) * .5*(1-Math.cos(2*Math.PI*i/(size-1)));
    for (let i=1,j=0;i<size;i++) { let bit=size>>1; for (;j&bit;bit>>=1) j^=bit; j^=bit; if(i<j) [re[i],re[j]]=[re[j],re[i]]; }
    for (let len=2;len<=size;len*=2) for(let i=0;i<size;i+=len) for(let j=0;j<len/2;j++) {
      const angle=-2*Math.PI*j/len, a=i+j,b=a+len/2;
      const tr=re[b]*Math.cos(angle)-im[b]*Math.sin(angle), ti=re[b]*Math.sin(angle)+im[b]*Math.cos(angle);
      re[b]=re[a]-tr; im[b]=im[a]-ti; re[a]+=tr; im[a]+=ti;
    }
    for(let i=0;i<power.length;i++) power[i]+=(re[i]**2+im[i]**2)*16/(size*size)/windows;
  }
  return Array.from(power, x => 10*Math.log10(Math.max(x,1e-12)));
}
