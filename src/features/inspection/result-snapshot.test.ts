import { describe, expect, it } from 'vitest';

import { createBoQRow, type WorkbookData } from '../../domain';
import { createIssueWorkbookSnapshot } from './result-snapshot';

describe('createIssueWorkbookSnapshot', () => {
  it('只保留问题详情需要的原行，同时保留工作表元数据', () => {
    const workbook: WorkbookData = {
      fileName: '虚构清单.xlsx',
      fileSize: 1024,
      sheets: [
        {
          name: '清单一',
          headerRow: 1,
          mapping: {
            sheetName: '清单一',
            headerRow: 1,
            fields: {},
            confidence: 1,
            confirmed: true,
          },
          rows: [
            createBoQRow({ sheetName: '清单一', excelRow: 2, values: { code: '001' } }),
            createBoQRow({ sheetName: '清单一', excelRow: 3, values: { code: '002' } }),
          ],
        },
      ],
    };

    const snapshot = createIssueWorkbookSnapshot(workbook, [{ sheetName: '清单一', excelRow: 3 }]);

    expect(snapshot.sheets[0]?.mapping).toBe(workbook.sheets[0]?.mapping);
    expect(snapshot.sheets[0]?.rows.map(({ excelRow }) => excelRow)).toEqual([3]);
  });
});
