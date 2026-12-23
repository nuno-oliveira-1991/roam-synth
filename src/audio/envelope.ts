interface Leg {
  from: number;
  straight: boolean;
  level: (time: number) => number;
}

const GRAIN = 0.00005;

export class Envelope {
  readonly risen: number;
  private readonly param: AudioParam;
  private readonly peak: number;
  private legs: Leg[];

  constructor(param: AudioParam, peak: number, start: number, attack: number, sustain: number, fall: number) {
    this.param = param;
    this.peak = peak;
    this.risen = start + attack;
    param.setValueAtTime(0, start);
    param.linearRampToValueAtTime(peak, this.risen);
    this.legs = [{ from: start, straight: true, level: (t) => Math.min(1, (t - start) / attack) }];
    this.curve(1, sustain, this.risen, fall);
  }

  level(time: number): number {
    return this.leg(time)?.level(time) ?? 0;
  }

  head(to: number, at: number, fall: number): void {
    this.curve(this.hold(at), to, at, fall);
  }

  cut(at: number, over: number): void {
    const from = this.hold(at);
    this.param.linearRampToValueAtTime(0, at + over);
    this.legs.push({ from: at, straight: true, level: (t) => from * Math.max(0, 1 - (t - at) / over) });
  }

  private curve(from: number, to: number, at: number, fall: number): void {
    this.param.setTargetAtTime(this.peak * to, at, fall);
    this.legs.push({ from: at, straight: false, level: (t) => to + (from - to) * Math.exp((at - t) / fall) });
  }

  private leg(time: number): Leg | undefined {
    return this.legs.findLast((l) => l.from < time - GRAIN);
  }

  private hold(at: number): number {
    const { param } = this;
    const leg = this.leg(at);
    const level = leg?.level(at) ?? 0;
    this.legs = this.legs.filter((l) => l.from < at - GRAIN);
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(at);
      return level;
    }
    param.cancelScheduledValues(at);
    if (leg?.straight) param.linearRampToValueAtTime(this.peak * level, at);
    else param.setValueAtTime(this.peak * level, at);
    return level;
  }
}
