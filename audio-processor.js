// Capture only; output buffers remain zero, so microphone audio is never monitored.
class PCMCapture extends AudioWorkletProcessor {
  constructor(options) {
    super(); this.channels = options.processorOptions.channels;
    this.active = false; this.used = 0; this.allocate();
    this.port.onmessage = ({data}) => {
      if (data === 'start') this.active = true;
      if (data === 'stop') { this.active = false; this.flush(); this.port.postMessage({type:'stopped'}); }
    };
  }
  allocate() { this.buffers = Array.from({length:this.channels}, () => new Float32Array(2048)); }
  flush() {
    if (!this.used) return;
    const channels = this.buffers.map(b => b.slice(0, this.used));
    this.port.postMessage({type:'pcm', channels}, channels.map(c => c.buffer));
    this.used = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!this.active || !input.length) return true;
    for (let i = 0; i < input[0].length; i++) {
      for (let c = 0; c < this.channels; c++) this.buffers[c][this.used] = input[c]?.[i] || 0;
      if (++this.used === 2048) this.flush();
    }
    return true;
  }
}
registerProcessor('pcm-capture', PCMCapture);
