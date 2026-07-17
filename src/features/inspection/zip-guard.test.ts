import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { inspectXlsxCentralDirectory, validateXlsxArchive } from './zip-guard';

describe('XLSX ZIP 资源预检', () => {
  it('读取中央目录并汇总压缩与解压大小', () => {
    const archive = createCentralDirectory([
      { name: '[Content_Types].xml', compressedBytes: 40, uncompressedBytes: 120 },
      { name: 'xl/worksheets/sheet1.xml', compressedBytes: 80, uncompressedBytes: 360 },
    ]);

    expect(inspectXlsxCentralDirectory(archive)).toEqual({
      entryCount: 2,
      totalCompressedBytes: 120,
      totalUncompressedBytes: 480,
    });
  });

  it('拒绝中央目录声明的超大解压条目而不实际分配该内存', () => {
    const archive = createCentralDirectory([
      {
        name: 'xl/sharedStrings.xml',
        compressedBytes: 1024,
        uncompressedBytes: 300 * 1024 * 1024,
      },
    ]);

    expect(() => inspectXlsxCentralDirectory(archive)).toThrow('XLSX 中存在解压后过大的内部文件');
  });

  it('按实际流式解压字节数阻断伪造中央目录大小的高压缩条目', () => {
    const zipped = zipSync(
      {
        'xl/sharedStrings.xml': new Uint8Array(2 * 1024 * 1024).fill(65),
      },
      { level: 9 },
    );
    const archive = Uint8Array.from(zipped);
    overwriteCentralDirectoryUncompressedSize(archive, 1);
    const limits = {
      maxEntries: 10,
      maxEntryBytes: 1024 * 1024,
      maxTotalBytes: 2 * 1024 * 1024,
    };

    expect(inspectXlsxCentralDirectory(archive.buffer, limits).totalUncompressedBytes).toBe(1);
    expect(() => validateXlsxArchive(archive.buffer, limits)).toThrow(
      'XLSX 中存在实际解压后过大的内部文件',
    );
  });
});

function createCentralDirectory(
  entries: readonly {
    readonly name: string;
    readonly compressedBytes: number;
    readonly uncompressedBytes: number;
  }[],
): ArrayBuffer {
  const encodedNames = entries.map(({ name }) => new TextEncoder().encode(name));
  const centralDirectorySize = encodedNames.reduce(
    (total, name) => total + 46 + name.byteLength,
    0,
  );
  const bytes = new Uint8Array(centralDirectorySize + 22);
  const view = new DataView(bytes.buffer);
  let cursor = 0;

  entries.forEach((entry, index) => {
    const name = encodedNames[index];
    if (name === undefined) throw new Error('测试 ZIP 文件名缺失。');
    view.setUint32(cursor, 0x02014b50, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 20, true);
    view.setUint16(cursor + 10, 8, true);
    view.setUint32(cursor + 20, entry.compressedBytes, true);
    view.setUint32(cursor + 24, entry.uncompressedBytes, true);
    view.setUint16(cursor + 28, name.byteLength, true);
    bytes.set(name, cursor + 46);
    cursor += 46 + name.byteLength;
  });

  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 8, entries.length, true);
  view.setUint16(cursor + 10, entries.length, true);
  view.setUint32(cursor + 12, centralDirectorySize, true);
  view.setUint32(cursor + 16, 0, true);
  return bytes.buffer;
}

function overwriteCentralDirectoryUncompressedSize(bytes: Uint8Array, size: number): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset <= bytes.byteLength - 46; offset += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) continue;
    view.setUint32(offset + 24, size, true);
    return;
  }
  throw new Error('测试 ZIP 中未找到中央目录条目。');
}
