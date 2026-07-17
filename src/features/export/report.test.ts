import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import type { ExportReportInput } from './report';
import {
  buildReportFileName,
  createMachineReport,
  exportJsonReport,
  exportXlsxReport,
} from './report';
import type { Issue, RuleDefinition } from '../../domain/types';

const checkedAt = new Date(2026, 6, 15, 9, 5, 7);

const rules: readonly RuleDefinition[] = [
  {
    id: 'BQ002',
    name: '计量单位缺失',
    description: '明细行计量单位为空。',
    defaultSeverity: 'error',
    enabled: true,
    applicableFields: ['unit'],
    check: () => [],
    message: '计量单位缺失。',
    suggestion: '核对后补充计量单位。',
  },
  {
    id: 'BQ003',
    name: '项目编码缺失',
    description: '明细行项目编码为空。',
    defaultSeverity: 'warning',
    enabled: true,
    applicableFields: ['code'],
    check: () => [],
    message: '项目编码缺失。',
    suggestion: '请根据清单类型人工确认。',
  },
  {
    id: 'BQ013',
    name: '文本清洁问题',
    description: '文本中存在多余空格或换行。',
    defaultSeverity: 'info',
    enabled: true,
    applicableFields: ['name', 'description'],
    check: () => [],
    message: '文本需要清理。',
    suggestion: '统一文本格式。',
  },
];

const issues: readonly Issue[] = [
  {
    id: 'BQ013-综合楼清单-37-name',
    severity: 'info',
    ruleId: 'BQ013',
    ruleName: '文本清洁问题',
    sheetName: '综合楼清单',
    excelRow: 37,
    code: '010801001001',
    name: '示例门窗安装',
    field: 'name',
    currentValue: ' 示例门窗安装  ',
    message: '项目名称存在前后空格。',
    suggestion: '删除多余空格。',
    relatedRows: [],
  },
  {
    id: 'BQ003-综合楼清单-8-code',
    severity: 'warning',
    ruleId: 'BQ003',
    ruleName: '项目编码缺失',
    sheetName: '综合楼清单',
    excelRow: 8,
    code: '',
    name: '示例钢筋制作安装',
    field: 'code',
    currentValue: '',
    message: '项目编码缺失。',
    suggestion: '请根据清单类型人工确认。',
    relatedRows: [],
  },
  {
    id: 'BQ002-综合楼清单-12-unit',
    severity: 'error',
    ruleId: 'BQ002',
    ruleName: '计量单位缺失',
    sheetName: '综合楼清单',
    excelRow: 12,
    code: '010103001001',
    name: '示例砌块墙',
    field: 'unit',
    currentValue: '',
    message: '计量单位缺失。',
    suggestion: '核对后补充计量单位。',
    relatedRows: [18, 20],
  },
];

function createInput(): ExportReportInput {
  return {
    sourceFileName: '综合楼清单（虚构演示）.xlsx',
    checkedAt,
    sheetNames: ['综合楼清单'],
    detailRowCount: 20,
    issues,
    rules,
    settings: {
      enabledRules: { BQ003: false },
      amountTolerance: { absolute: '0.01', relative: '0.0001' },
      priceDeviationThreshold: '0.5',
      minimumDescriptionLength: 4,
    },
    softwareVersion: '0.1.0',
  };
}

describe('XLSX report export', () => {
  it('creates the three complete worksheets and preserves original Excel row numbers', async () => {
    const exported = await exportXlsxReport(createInput());
    const readback = new ExcelJS.Workbook();
    await readback.xlsx.load(exported.data as never);

    expect(readback.worksheets.map((sheet) => sheet.name)).toEqual([
      '检查汇总',
      '问题台账',
      '规则说明',
    ]);

    const summary = readback.getWorksheet('检查汇总');
    const ledger = readback.getWorksheet('问题台账');
    const ruleSheet = readback.getWorksheet('规则说明');
    expect(summary).toBeDefined();
    expect(ledger).toBeDefined();
    expect(ruleSheet).toBeDefined();
    if (summary === undefined || ledger === undefined || ruleSheet === undefined) return;

    expect(summary.getCell('B4').value).toBe('综合楼清单（虚构演示）.xlsx');
    expect(summary.getCell('B7').value).toBe(20);
    expect(summary.getCell('B8').value).toBe(1);
    expect(summary.getCell('B9').value).toBe(1);
    expect(summary.getCell('B10').value).toBe(1);
    expect(summary.getCell('B11').value).toBe('BQ002、BQ013');
    expect(summary.getCell('B12').value).toBe('固定容差 0.01 元；相对容差 0.01%');

    expect(ledger.getRow(1).values).toEqual([
      undefined,
      '序号',
      '等级',
      '规则编号',
      '工作表',
      'Excel 行号',
      '关联行',
      '清单编码',
      '项目名称',
      '问题字段',
      '当前值',
      '问题说明',
      '处理建议',
    ]);
    expect(ledger.getCell('B2').value).toBe('错误');
    expect(ledger.getCell('E2').value).toBe(12);
    expect(ledger.getCell('F2').value).toBe('18、20');
    expect(ledger.getCell('J2').value).toBe('—');
    expect(ledger.getCell('B3').value).toBe('警告');
    expect(ledger.getCell('E3').value).toBe(8);
    expect(ledger.getCell('G3').value).toBe('—');
    expect(ledger.getCell('J3').value).toBe('—');
    expect(ledger.getCell('B4').value).toBe('提示');
    expect(ledger.getCell('E4').value).toBe(37);

    const [ledgerView] = ledger.views;
    expect(ledgerView?.state).toBe('frozen');
    if (ledgerView?.state === 'frozen') expect(ledgerView.ySplit).toBe(1);
    expect(ledger.autoFilter).toBe('A1:L4');
    expect(ledger.getCell('K2').alignment.wrapText).toBe(true);
    expect(ledger.getCell('B2').fill).toMatchObject({
      type: 'pattern',
      fgColor: { argb: 'FFFFE8E8' },
    });

    expect(ruleSheet.getCell('A2').value).toBe('BQ002');
    expect(ruleSheet.getCell('D2').value).toBe('是');
    expect(ruleSheet.getCell('A3').value).toBe('BQ003');
    expect(ruleSheet.getCell('D3').value).toBe('否');
    expect(ruleSheet.autoFilter).toBe('A1:F4');
  });

  it('uses a timestamped report name instead of the Chinese source file name', async () => {
    const exported = await exportXlsxReport(createInput());
    expect(exported.fileName).toBe('boq-check-report-20260715-0905.xlsx');
    expect(exported.fileName).not.toBe(createInput().sourceFileName);
    expect(exported.data.byteLength).toBeGreaterThan(1_000);
  });
});

describe('JSON report export', () => {
  it('includes machine-readable source, settings, counts and complete issues', () => {
    const report = createMachineReport(createInput());
    expect(report.source.fileName).toBe('综合楼清单（虚构演示）.xlsx');
    expect(report.source.detailRowCount).toBe(20);
    expect(report.summary).toEqual({
      issueCount: 3,
      errorCount: 1,
      warningCount: 1,
      infoCount: 1,
    });
    expect(report.settings.enabledRuleIds).toEqual(['BQ002', 'BQ013']);
    expect(report.issues.map((issue) => issue.excelRow)).toEqual([12, 8, 37]);
    expect(report.issues[0]).toMatchObject({
      ruleId: 'BQ002',
      sheetName: '综合楼清单',
      excelRow: 12,
      field: 'unit',
      message: '计量单位缺失。',
      suggestion: '核对后补充计量单位。',
    });
  });

  it('serializes valid UTF-8 JSON and keeps the Chinese source file name', () => {
    const exported = exportJsonReport(createInput());
    expect(exported.fileName).toBe('boq-check-report-20260715-0905.json');
    const parsed = JSON.parse(exported.data) as ReturnType<typeof createMachineReport>;
    expect(parsed.source.fileName).toBe('综合楼清单（虚构演示）.xlsx');
    expect(parsed.disclaimer).toBe('检查结果仅用于辅助复核，不构成造价审核结论。');
  });
});

describe('report file names', () => {
  it('pads every timestamp component', () => {
    expect(buildReportFileName(new Date(2026, 0, 2, 3, 4), 'xlsx')).toBe(
      'boq-check-report-20260102-0304.xlsx',
    );
  });
});
