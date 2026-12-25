interface Speaker {
  audioSession?: { type: string };
}

export function claimSpeaker(): void {
  const { audioSession } = navigator as Speaker;
  if (audioSession) audioSession.type = 'playback';
}

let lock: WakeLockSentinel | null = null;
let wanted = false;

export async function keepLit(on: boolean): Promise<void> {
  wanted = on;
  if (!on) {
    const held = lock;
    lock = null;
    await held?.release();
    return;
  }
  if ((lock && !lock.released) || !('wakeLock' in navigator)) return;
  const made = await navigator.wakeLock.request('screen').catch(() => null);
  if (wanted && (!lock || lock.released)) lock = made;
  else await made?.release();
}
