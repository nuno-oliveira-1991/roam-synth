import url from './tape.worklet.ts?worker&url';
import { packed, wav } from './wav.ts';

const FOLD = 256;

export class Tape {
  private readonly ctx: AudioContext;
  private readonly from: AudioNode;
  private loaded: Promise<void> | null = null;
  private node: AudioWorkletNode | null = null;
  private parts: BlobPart[] = [];
  private bytes = 0;
  private since = 0;

  constructor(ctx: AudioContext, from: AudioNode) {
    this.ctx = ctx;
    this.from = from;
  }

  get running(): boolean {
    return this.node !== null;
  }

  get seconds(): number {
    return this.running ? this.ctx.currentTime - this.since : 0;
  }

  async start(): Promise<void> {
    this.loaded ??= this.ctx.audioWorklet.addModule(url);
    await this.loaded;
    if (this.node) return;
    this.parts = [];
    this.bytes = 0;
    this.since = this.ctx.currentTime;
    const node = new AudioWorkletNode(this.ctx, 'tape', { numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
    node.port.onmessage = (e: MessageEvent<Float32Array[] | null>) => {
      if (e.data) this.keep(packed(e.data));
    };
    this.from.connect(node);
    this.node = node;
  }

  async stop(): Promise<Blob | null> {
    const node = this.node;
    if (!node) return null;
    this.node = null;
    await new Promise<void>((done) => {
      node.port.onmessage = (e: MessageEvent<Float32Array[] | null>) => {
        if (e.data) this.keep(packed(e.data));
        else done();
      };
      node.port.postMessage('end');
    });
    this.from.disconnect(node);
    return wav(this.parts, this.bytes, this.ctx.sampleRate);
  }

  private keep(block: Uint8Array<ArrayBuffer>): void {
    this.parts.push(block);
    this.bytes += block.byteLength;
    if (this.parts.length > FOLD) this.parts = [new Blob(this.parts)];
  }
}
