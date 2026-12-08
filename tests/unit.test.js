import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeWav} from '../wav-encoder.js';
import {stats,validateConfig,spectrum} from '../dsp.js';
import {uploadWav} from '../upload.js';
const c={mode:'both',notch:16100,lowpass:11500,q:1,gain:1,amplify:false};
for(const rate of [16000,44100,48000,96000])test(`WAV headers and stereo interleaving at ${rate} Hz`,async()=>{
 const b=await encodeWav([new Float32Array([-1,0,1]),new Float32Array([1,.5,-.5])],rate).arrayBuffer(),v=new DataView(b);
 assert.equal(new TextDecoder().decode(b.slice(0,4)),'RIFF');assert.equal(v.getUint32(4,true),48);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),rate);assert.equal(v.getUint32(28,true),rate*4);assert.equal(v.getUint16(32,true),4);assert.equal(v.getUint16(34,true),16);assert.equal(v.getUint32(40,true),12);assert.equal(v.getInt16(44,true),-32768);assert.equal(v.getInt16(46,true),32767);assert.equal(v.getInt16(50,true),16384);
});
test('WAV clamps clipping and handles nonfinite samples',async()=>{const v=new DataView(await encodeWav([new Float32Array([2,-2,NaN])],48000).arrayBuffer());assert.equal(v.getInt16(44,true),32767);assert.equal(v.getInt16(46,true),-32768);assert.equal(v.getInt16(48,true),0);});
test('Reject invalid channel lengths',()=>assert.throws(()=>encodeWav([new Float32Array(2),new Float32Array(1)],48000)));
test('Nyquist validation rejects impossible frequencies and reports input bandwidth',()=>{assert.throws(()=>validateConfig(c,32000));assert.throws(()=>validateConfig({...c,notch:24000},48000));assert.throws(()=>validateConfig({...c,q:0},48000));assert.equal(validateConfig(c,48000,16000).length,2);assert.deepEqual(validateConfig(c,48000,48000),[]);assert.equal(validateConfig(c,48000).length,1);});
test('Peak RMS and clipping metrics',()=>{const s=stats([new Float32Array([1,-1])]);assert.equal(s.peak,0);assert.equal(s.rms,0);assert.equal(s.clipped,2);assert.equal(stats([new Float32Array(10)]).peak,-Infinity);});
test('FFT locates synthetic tone and estimates amplitude',()=>{const a=Float32Array.from({length:4096},(_,i)=>.5*Math.sin(2*Math.PI*128*i/2048));const s=spectrum(a);assert.equal(s.indexOf(Math.max(...s)),128);assert.ok(Math.abs(s[128]+6.02)<.1);});
test('Upload multipart body, success and HTTP errors',async()=>{const save=globalThis.fetch;try{globalThis.fetch=async(url,options)=>{assert.equal(options.method,'POST');assert.ok(options.body.get('file') instanceof Blob);return {ok:true,status:201};};assert.equal((await uploadWav(new Blob(['wav']),'https://example.com/upload')).status,201);globalThis.fetch=async()=>({ok:false,status:500});await assert.rejects(uploadWav(new Blob(['wav']),'https://example.com/upload'),/HTTP 500/);await assert.rejects(uploadWav(new Blob(['wav']),'http://example.com/upload'),/HTTPS/);globalThis.fetch=async()=>{throw new TypeError('Network failed');};await assert.rejects(uploadWav(new Blob(['wav']),'https://example.com/upload'),/Network failed/);}finally{globalThis.fetch=save;}});
