import type {
  BoQRow,
  FieldKey,
  FieldMapping,
  RuleId,
  SheetMapping,
  WorkbookData,
  WorksheetData,
} from '../domain/types';
import { describe, expect, it } from 'vitest';
import { RULE_IDS } from '../domain/types';
import { createBoQRow, type CellInputValue } from '../domain/cells';
import { DEFAULT_INSPECTION_SETTINGS } from '../domain/settings';
import { inspectWorkbook, runRuleForSheet } from './engine';
import { getRule, RULES, validateRuleRegistry } from './registry';

type RowOverrides = Readonly<Partial<Record<FieldKey, CellInputValue>>>;

const BASE_VALUES: Readonly<Record<Exclude<FieldKey, 'sequence'>, CellInputValue>> = {
  code: '010101001',
  name: '现浇混凝土墙',
  description: '现浇混凝土，模板及养护',
  unit: 'm³',
  quantity: '2',
  unitPrice: '10',
  amount: '20',
};

const FIELD_MAPPING: FieldMapping = {
  sequence: 1,
  code: 2,
  name: 3,
  description: 4,
  unit: 5,
  quantity: 6,
  unitPrice: 7,
  amount: 8,
};

function makeRow(overrides: RowOverrides = {}, excelRow = 2, sheetName = '单位工程A'): BoQRow {
  return createBoQRow({
    sheetName,
    excelRow,
    values: { ...BASE_VALUES, ...overrides },
  });
}

function makeSheet(rows: readonly BoQRow[], name = '单位工程A'): WorksheetData {
  const mapping: SheetMapping = {
    sheetName: name,
    headerRow: 1,
    fields: FIELD_MAPPING,
    confidence: 1,
    confirmed: true,
  };
  return { name, headerRow: 1, mapping, rows };
}

function issuesFor(ruleId: RuleId, rows: readonly BoQRow[]) {
  return runRuleForSheet(getRule(ruleId), makeSheet(rows), DEFAULT_INSPECTION_SETTINGS);
}

interface RuleCase {
  readonly ruleId: RuleId;
  readonly normal: () => readonly BoQRow[];
  readonly abnormal: () => readonly BoQRow[];
  readonly expectedField: FieldKey | null;
}

const RULE_CASES: readonly RuleCase[] = [
  {
    ruleId: 'BQ001',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ name: '' })],
    expectedField: 'name',
  },
  {
    ruleId: 'BQ002',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ unit: '' })],
    expectedField: 'unit',
  },
  {
    ruleId: 'BQ003',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ code: '' })],
    expectedField: 'code',
  },
  {
    ruleId: 'BQ004',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ description: '—' })],
    expectedField: 'description',
  },
  {
    ruleId: 'BQ005',
    normal: () => [makeRow({ quantity: '1,200.50' })],
    abnormal: () => [makeRow({ quantity: '十二' })],
    expectedField: 'quantity',
  },
  {
    ruleId: 'BQ006',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ quantity: '（1,200）' })],
    expectedField: 'quantity',
  },
  {
    ruleId: 'BQ007',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ quantity: '0' })],
    expectedField: 'quantity',
  },
  {
    ruleId: 'BQ008',
    normal: () => [makeRow({ quantity: '3', unitPrice: '0.1', amount: '0.31' })],
    abnormal: () => [makeRow({ quantity: '3', unitPrice: '0.1', amount: '0.32' })],
    expectedField: 'amount',
  },
  {
    ruleId: 'BQ009',
    normal: () => [makeRow({}, 2), makeRow({}, 3)],
    abnormal: () => [makeRow({}, 2), makeRow({ unit: 'm²' }, 3)],
    expectedField: 'code',
  },
  {
    ruleId: 'BQ010',
    normal: () => [makeRow({}, 2), makeRow({ amount: '21' }, 3)],
    abnormal: () => [makeRow({}, 2), makeRow({}, 3)],
    expectedField: null,
  },
  {
    ruleId: 'BQ011',
    normal: () => [makeRow({ unit: 'm2' }, 2), makeRow({ unit: '㎡' }, 3)],
    abnormal: () => [makeRow({ unit: 'm²' }, 2), makeRow({ unit: 'm³' }, 3)],
    expectedField: 'unit',
  },
  {
    ruleId: 'BQ012',
    normal: () => [makeRow({ unit: 'm2' }, 2), makeRow({ unit: 'm2' }, 3)],
    abnormal: () => [makeRow({ unit: 'm2' }, 2), makeRow({ unit: '㎡' }, 3)],
    expectedField: 'unit',
  },
  {
    ruleId: 'BQ013',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ name: ' 现浇  混凝土墙\n' })],
    expectedField: 'name',
  },
  {
    ruleId: 'BQ014',
    normal: () => [makeRow()],
    abnormal: () => [makeRow({ description: '暂估' })],
    expectedField: 'description',
  },
  {
    ruleId: 'BQ015',
    normal: () => [
      makeRow({
        amount: {
          value: 20,
          text: '20',
          formula: 'F2*G2',
          formulaResultAvailable: true,
        },
      }),
    ],
    abnormal: () => [
      makeRow({
        amount: {
          value: null,
          text: '',
          formula: 'F2*G2',
          formulaResultAvailable: false,
        },
      }),
    ],
    expectedField: 'amount',
  },
  {
    ruleId: 'BQ016',
    normal: () => [
      makeRow({ unitPrice: '80' }, 2),
      makeRow({ unitPrice: '100' }, 3),
      makeRow({ unitPrice: '120' }, 4),
    ],
    abnormal: () => [
      makeRow({ unitPrice: '100' }, 2),
      makeRow({ unitPrice: '100' }, 3),
      makeRow({ unitPrice: '200' }, 4),
    ],
    expectedField: 'unitPrice',
  },
];

describe.each(RULE_CASES)('$ruleId', ({ ruleId, normal, abnormal, expectedField }) => {
  it('正常数据不报告', () => {
    expect(issuesFor(ruleId, normal())).toEqual([]);
  });

  it('异常数据报告且保留字段和原 Excel 行号', () => {
    const issues = issuesFor(ruleId, abnormal());
    expect(issues).toHaveLength(1);
    expect(issues[0]?.field).toBe(expectedField);
    expect(issues[0]?.ruleId).toBe(ruleId);
    expect(issues[0]?.excelRow).toBeGreaterThanOrEqual(2);
  });
});

describe('规则注册表和执行器', () => {
  it('注册 16 条元数据完整且编号、名称唯一的规则', () => {
    expect(RULES).toHaveLength(16);
    expect(RULES.map(({ id }) => id)).toEqual(RULE_IDS);
    expect(validateRuleRegistry()).toEqual([]);
    expect(new Set(RULES.map(({ name }) => name)).size).toBe(16);
  });

  it('只在工作表内部执行重复和冲突检查', () => {
    const sheetA = makeSheet([makeRow({}, 7, '单位工程A')], '单位工程A');
    const sheetB = makeSheet([makeRow({}, 12, '单位工程B')], '单位工程B');
    const workbook: WorkbookData = {
      fileName: '中文清单文件.xlsx',
      fileSize: 1024,
      sheets: [sheetA, sheetB],
    };
    const result = inspectWorkbook(workbook);
    expect(result.issues.filter(({ ruleId }) => ruleId === 'BQ009' || ruleId === 'BQ010')).toEqual(
      [],
    );
    expect(result.summary.sheetCount).toBe(2);
    expect(result.summary.detailRowCount).toBe(2);
  });

  it('所有跨行规则均保持工作表隔离', () => {
    const cases: readonly {
      readonly ruleId: RuleId;
      readonly sheetARows: readonly BoQRow[];
      readonly sheetBRows: readonly BoQRow[];
    }[] = [
      {
        ruleId: 'BQ009',
        sheetARows: [makeRow({ unit: 'm²' }, 7, '单位工程A')],
        sheetBRows: [makeRow({ unit: 'm³' }, 12, '单位工程B')],
      },
      {
        ruleId: 'BQ010',
        sheetARows: [makeRow({}, 7, '单位工程A')],
        sheetBRows: [makeRow({}, 12, '单位工程B')],
      },
      {
        ruleId: 'BQ011',
        sheetARows: [makeRow({ unit: 'm²' }, 7, '单位工程A')],
        sheetBRows: [makeRow({ unit: 'm³' }, 12, '单位工程B')],
      },
      {
        ruleId: 'BQ012',
        sheetARows: [makeRow({ unit: 'm2' }, 7, '单位工程A')],
        sheetBRows: [makeRow({ unit: '㎡' }, 12, '单位工程B')],
      },
      {
        ruleId: 'BQ016',
        sheetARows: [
          makeRow({ unitPrice: '100' }, 7, '单位工程A'),
          makeRow({ unitPrice: '102' }, 8, '单位工程A'),
        ],
        sheetBRows: [makeRow({ unitPrice: '300' }, 12, '单位工程B')],
      },
    ];

    cases.forEach(({ ruleId, sheetARows, sheetBRows }) => {
      const rule = getRule(ruleId);
      const combinedWorkbook: WorkbookData = {
        fileName: `${ruleId}-同表对照.xlsx`,
        fileSize: 1024,
        sheets: [makeSheet([...sheetARows, ...sheetBRows], '合并工作表')],
      };
      const workbook: WorkbookData = {
        fileName: `${ruleId}-跨表隔离.xlsx`,
        fileSize: 1024,
        sheets: [makeSheet(sheetARows, '单位工程A'), makeSheet(sheetBRows, '单位工程B')],
      };
      expect(inspectWorkbook(combinedWorkbook, undefined, [rule]).issues.length).toBeGreaterThan(0);
      expect(inspectWorkbook(workbook, undefined, [rule]).issues).toEqual([]);
    });
  });

  it('在同一工作表报告重复记录并提供关联行号', () => {
    const issues = issuesFor('BQ010', [makeRow({}, 11), makeRow({}, 19)]);
    expect(issues[0]).toMatchObject({ excelRow: 19, relatedRows: [11] });
  });

  it('占位词由 BQ014 单独报告，不重复触发 BQ004', () => {
    const row = makeRow({ description: '待定' });
    expect(issuesFor('BQ004', [row])).toEqual([]);
    expect(issuesFor('BQ014', [row])).toHaveLength(1);
  });

  it('BQ012 只比较同名称和特征的可比明细', () => {
    const rows = [
      makeRow({ name: '地面面层', description: '厚度 20 mm', unit: 'm2' }, 14),
      makeRow({ name: '地面面层', description: '厚度 20 mm', unit: '㎡' }, 15),
      makeRow({ name: '预制构件', description: '截面 300×500 mm', unit: 'm²' }, 16),
    ];
    expect(issuesFor('BQ012', rows)).toEqual([
      expect.objectContaining({ excelRow: 15, relatedRows: [14] }),
    ]);
  });

  it('尊重单条规则开关', () => {
    const workbook: WorkbookData = {
      fileName: '零值示例.xlsx',
      fileSize: 512,
      sheets: [makeSheet([makeRow({ quantity: '0', amount: '0' })])],
    };
    const result = inspectWorkbook(workbook, { enabledRules: { BQ007: false } });
    expect(result.issues.some(({ ruleId }) => ruleId === 'BQ007')).toBe(false);
    expect(result.enabledRuleIds).not.toContain('BQ007');
  });

  it('输出对价格偏离规则的非市场合理性免责声明', () => {
    const issues = issuesFor('BQ016', [
      makeRow({ unitPrice: '100' }, 2),
      makeRow({ unitPrice: '100' }, 3),
      makeRow({ unitPrice: '200' }, 4),
    ]);
    expect(issues[0]?.message).toContain('不是市场价格合理性判断');
    expect(issues[0]?.suggestion).toContain('不构成');
  });
});
