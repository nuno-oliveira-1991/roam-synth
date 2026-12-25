import type { Engine } from './engine.ts';

const REST = 60_000;

const LOOK = 5_000;

const SILENCE = 0.0001;

export class Doze {
  private readonly engine: Engine;
  private readonly busy: () => boolean;
  private since = performance.now();
  private asleep = false;

  constructor(engine: Engine, busy: () => boolean) {
    this.engine = engine;
    this.busy = busy;
    setInterval(() => this.look(), LOOK);
  }

  wake(): Promise<void> {
    this.since = performance.now();
    if (this.engine.awake && !this.asleep) return Promise.resolve();
    this.asleep = false;
    return this.rouse();
  }

  async back(): Promise<void> {
    this.since = performance.now();
    if (this.asleep) return;
    if (this.engine.awake) {
      if (await this.engine.ticking()) return;
      await this.engine.suspend();
    } else if (!this.busy()) return;
    await this.rouse();
  }

  private rouse(): Promise<void> {
    return this.engine.resume().catch(() => {});
  }

  stir(): void {
    this.since = performance.now();
    if (this.asleep) void this.wake();
  }

  private look(): void {
    if (this.asleep || !this.engine.awake) return;
    if (this.busy() || this.engine.sounding || this.engine.level() > SILENCE) this.since = performance.now();
    if (performance.now() - this.since < REST) return;
    this.asleep = true;
    void this.engine.suspend();
  }
}
