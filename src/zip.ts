export interface Entry {
  name: string;
  data: Blob;
}

const CHUNK = 2 ** 21;

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

async function checksum(data: Blob): Promise<number> {
  let crc = 0xffffffff;
  for (let at = 0; at < data.size; at += CHUNK) {
    const bytes = new Uint8Array(await data.slice(at, at + CHUNK).arrayBuffer());
    for (const byte of bytes) crc = (TABLE[(crc ^ byte) & 255] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function fields(values: [size: 2 | 4, value: number][]): ArrayBuffer {
  const out = new ArrayBuffer(values.reduce((sum, [size]) => sum + size, 0));
  const view = new DataView(out);
  let at = 0;
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return out;
}

const UTF8 = 0x800;

export async function zip(entries: readonly Entry[], now = new Date()): Promise<Blob> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const files: BlobPart[] = [];
  const index: ArrayBuffer[] = [];
  let offset = 0;
  let indexSize = 0;
  for (const { name, data } of entries) {
    const label = new TextEncoder().encode(name).slice().buffer;
    const about: [2 | 4, number][] = [[2, 20], [2, UTF8], [2, 0], [2, time], [2, date], [4, await checksum(data)], [4, data.size], [4, data.size], [2, label.byteLength], [2, 0]];
    const head = fields([[4, 0x04034b50], ...about]);
    files.push(head, label, data);
    const listing = fields([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
    index.push(listing, label);
    indexSize += listing.byteLength + label.byteLength;
    offset += head.byteLength + label.byteLength + data.size;
  }
  const end = fields([[4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, indexSize], [4, offset], [2, 0]]);
  return new Blob([...files, ...index, end], { type: 'application/zip' });
}
