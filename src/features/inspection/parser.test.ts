import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { buildWorkbookData, loadWorkbook, type LoadedWorkbook } from './parser';

describe('buildWorkbookData', () => {
  it('保留中间空行之后的末尾数据行及其原始 Excel 行号', () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('虚构清单');
    worksheet.getRow(1).values = [
      '序号',
      '项目编码',
      '项目名称',
      '项目特征',
      '计量单位',
      '工程量',
      '综合单价',
      '合价',
    ];
    worksheet.getRow(2).values = [1, '001', '示例项目一', '虚构描述一', 'm2', 1, 2, 2];
    worksheet.getRow(4).values = [2, '002', '示例项目二', '虚构描述二', 'm2', 3, 4, 12];

    expect(worksheet.actualRowCount).toBe(3);
    expect(worksheet.rowCount).toBe(4);

    const loaded: LoadedWorkbook = {
      workbook,
      meta: {
        fileName: '虚构清单.xlsx',
        fileSize: 1,
        sheets: [],
      },
    };

    const data = buildWorkbookData(loaded, [
      {
        sheetName: '虚构清单',
        headerRow: 1,
        fields: {
          sequence: 1,
          code: 2,
          name: 3,
          description: 4,
          unit: 5,
          quantity: 6,
          unitPrice: 7,
          amount: 8,
        },
        confidence: 1,
        confirmed: true,
      },
    ]);

    expect(data.sheets[0]?.rows.map(({ excelRow }) => excelRow)).toEqual([2, 3, 4]);
    expect(data.sheets[0]?.rows[2]?.cells.code?.text).toBe('002');
  });

  it('自动识别只看前 30 行，但保留第 31 行供人工选择和预览', async () => {
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('深表头清单');
    worksheet.getRow(31).values = [
      '序号',
      '项目编码',
      '项目名称',
      '项目特征',
      '计量单位',
      '工程量',
      '综合单价',
      '合价',
    ];
    const bytes = await workbook.xlsx.writeBuffer();

    const loaded = await loadWorkbook(
      new Uint8Array(bytes).buffer,
      '第31行表头.xlsx',
      bytes.byteLength,
    );

    expect(loaded.meta.sheets[0]?.headerCandidate).toBeNull();
    expect(loaded.meta.sheets[0]?.actualRowCount).toBe(31);
    expect(loaded.meta.sheets[0]?.scanRows[30]?.[1]).toBe('项目编码');
  });
});
