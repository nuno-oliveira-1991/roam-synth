declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

const BLOCK = 4096;

class Tape extends AudioWorkletProcessor {
  private left = new Float32Array(BLOCK);
  private right = new Float32Array(BLOCK);
  private at = 0;
  private running = true;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.port.postMessage([this.left.slice(0, this.at), this.right.slice(0, this.at)]);
      this.port.postMessage(null);
      this.running = false;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const l = inputs[0]?.[0];
    if (!l || !this.running) return this.running;
    this.left.set(l, this.at);
    this.right.set(inputs[0]?.[1] ?? l, this.at);
    this.at += l.length;
    if (this.at >= BLOCK) {
      this.port.postMessage([this.left, this.right]);
      this.left = new Float32Array(BLOCK);
      this.right = new Float32Array(BLOCK);
      this.at = 0;
    }
    return true;
  }
}

registerProcessor('tape', Tape);
