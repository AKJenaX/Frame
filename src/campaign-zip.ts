// Store ZIP entries uncompressed. The source images are already compressed.
export type ZipImage = { filename: string; bytes: Uint8Array<ArrayBuffer> };

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++)
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ -1) >>> 0;
}

export function zipImages(images: ZipImage[]) {
  const encoder = new TextEncoder();
  const local: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let localLength = 0;
  let directoryLength = 0;

  for (const { filename, bytes } of images) {
    const name = encoder.encode(filename);
    const crc = crc32(bytes);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true); // 1980-01-01, the first valid DOS date.
    header.setUint32(14, crc, true);
    header.setUint32(18, bytes.length, true);
    header.setUint32(22, bytes.length, true);
    header.setUint16(26, name.length, true);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(14, 33, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, bytes.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, localLength, true);

    local.push(header.buffer, name, bytes);
    directory.push(entry.buffer, name);
    localLength += 30 + name.length + bytes.length;
    directoryLength += 46 + name.length;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, images.length, true);
  end.setUint16(10, images.length, true);
  end.setUint32(12, directoryLength, true);
  end.setUint32(16, localLength, true);
  return new Blob([...local, ...directory, end.buffer], {
    type: "application/zip",
  });
}
