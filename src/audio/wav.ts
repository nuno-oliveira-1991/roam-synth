const HEADER = 44;

export function packed(channels: readonly Float32Array[]): Uint8Array<ArrayBuffer> {
  const frames = channels[0]?.length ?? 0;
  const out = new Uint8Array(new ArrayBuffer(frames * channels.length * 3));
  let at = 0;
  for (let i = 0; i < frames; i++) {
    for (const c of channels) {
      const v = Math.round(Math.max(-1, Math.min(1, c[i] ?? 0)) * 0x7fffff);
      out[at++] = v & 0xff;
      out[at++] = (v >> 8) & 0xff;
      out[at++] = (v >> 16) & 0xff;
    }
  }
  return out;
}

export function wav(parts: readonly BlobPart[], bytes: number, rate: number, channels = 2): Blob {
  const head = new DataView(new ArrayBuffer(HEADER));
  const text = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, HEADER - 8 + bytes, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, channels, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * channels * 3, true);
  head.setUint16(32, channels * 3, true);
  head.setUint16(34, 24, true);
  text(36, 'data');
  head.setUint32(40, bytes, true);
  return new Blob([head, ...parts], { type: 'audio/wav' });
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
