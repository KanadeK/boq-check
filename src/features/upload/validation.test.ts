import { describe, expect, it } from 'vitest';

import { MAX_FILE_SIZE_BYTES, validateSelectedFile } from './validation';

describe('validateSelectedFile', () => {
  it('对旧版 .xls 给出专用另存提示', async () => {
    const result = await validateSelectedFile(fakeFile('虚构清单.xls', [0xd0, 0xcf, 0x11, 0xe0]));

    expect(result).toMatchObject({
      valid: false,
      code: 'legacy-xls',
      message: '暂不支持 .xls，请先在 Excel 或计价软件中另存为 .xlsx。',
    });
  });

  it('在读取文件头前拒绝超过 30 MB 的文件', async () => {
    const result = await validateSelectedFile(
      fakeFile('大型虚构清单.xlsx', [0x50, 0x4b, 0x03, 0x04], MAX_FILE_SIZE_BYTES + 1),
    );

    expect(result).toMatchObject({ valid: false, code: 'too-large' });
  });

  it('拒绝扩展名正确但 ZIP 文件头损坏的文件', async () => {
    const result = await validateSelectedFile(fakeFile('损坏清单.xlsx', [1, 2, 3, 4]));

    expect(result).toMatchObject({ valid: false, code: 'signature' });
  });

  it('接受中文文件名和标准 XLSX ZIP 文件头', async () => {
    const result = await validateSelectedFile(
      fakeFile('示例工程——虚构清单.xlsx', [0x50, 0x4b, 0x03, 0x04]),
    );

    expect(result).toMatchObject({ valid: true, code: 'ok' });
  });
});

function fakeFile(name: string, bytes: readonly number[], size = bytes.length): File {
  return {
    name,
    size,
    slice: () => ({
      arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
    }),
  } as unknown as File;
}
