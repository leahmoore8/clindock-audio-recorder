export function encodeWav(channels, sampleRate) {
  if (!channels.length || channels.length > 2 || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new Error('Invalid WAV format');
  const frames = channels[0].length;
  if (!frames || channels.some(c => c.length !== frames)) throw new Error('Invalid PCM channel lengths');
  const bytes = frames * channels.length * 2;
  if (bytes > 0xffffffff - 36) throw new Error('Recording exceeds WAV size limit');
  const buffer = new ArrayBuffer(44 + bytes), v = new DataView(buffer);
  const str = (offset, s) => [...s].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels.length, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * channels.length * 2, true);
  v.setUint16(32, channels.length * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, bytes, true);
  let p = 44;
  for (let i = 0; i < frames; i++) for (const channel of channels) {
    const x = Number.isFinite(channel[i]) ? Math.max(-1, Math.min(1, channel[i])) : 0;
    v.setInt16(p, Math.round(x * (x < 0 ? 32768 : 32767)), true); p += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}
