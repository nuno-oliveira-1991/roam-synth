export interface Keeper {
  take: () => string;
  put: (body: string) => void;
}

interface Kept {
  kind: string;
  body: string;
}

const MOST = 100;

export class History {
  changed: () => void = () => {};
  private readonly keepers = new Map<string, Keeper>();
  private past: Kept[] = [];
  private future: Kept[] = [];

  register(kind: string, keeper: Keeper): void {
    this.keepers.set(kind, keeper);
  }

  get behind(): number {
    return this.past.length;
  }

  get ahead(): number {
    return this.future.length;
  }

  keep(kind: string): void {
    const body = this.keepers.get(kind)?.take();
    if (body === undefined) return;
    this.past = [...this.past, { kind, body }].slice(-MOST);
    this.future = [];
    this.changed();
  }

  undo(): boolean {
    return this.go(this.past, this.future);
  }

  redo(): boolean {
    return this.go(this.future, this.past);
  }

  forget(): void {
    this.past = [];
    this.future = [];
    this.changed();
  }

  private go(from: Kept[], to: Kept[]): boolean {
    let moved = false;
    for (let kept = from.pop(); kept && !moved; kept = moved ? undefined : from.pop()) {
      const keeper = this.keepers.get(kept.kind);
      const now = keeper?.take();
      if (!keeper || now === undefined || now === kept.body) continue;
      to.push({ kind: kept.kind, body: now });
      keeper.put(kept.body);
      moved = true;
    }
    this.changed();
    return moved;
  }
}
