import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';

import { createBoQRow, createFieldCells } from './cells';
import { matchFieldAlias } from './fields';
import { detectHeaderRow, mappingFromHeaderCandidate, scoreHeaderRow } from './header';
import { classifyRow, countRowsByKind } from './row-classifier';
import { DEFAULT_INSPECTION_SETTINGS, validateInspectionSettings } from './settings';
import { compareAmount, decimalMedian, parseNumeric } from '../utils/number';
import { normalizeUnit } from '../utils/text';

describe('中文表头识别', () => {
  it.each([
    ['项次', 'sequence'],
    ['清单编码', 'code'],
    ['清单名称', 'name'],
    ['项目特征描述', 'description'],
    ['单位', 'unit'],
    ['清单工程量', 'quantity'],
    ['含税综合单价', 'unitPrice'],
    ['综合合价', 'amount'],
  ] as const)('将“%s”识别为 %s', (header, field) => {
    expect(matchFieldAlias(header)?.field).toBe(field);
  });

  it('忽略空白和换行并识别带补充说明的表头', () => {
    expect(matchFieldAlias(' 项目\n编码 ')?.field).toBe('code');
    expect(matchFieldAlias('综合单价（含税）')?.field).toBe('unitPrice');
  });
});

describe('表头行推测', () => {
  const header = [
    '序号',
    '项目编码',
    '项目名称',
    '项目特征',
    '计量单位',
    '工程量',
    '综合单价',
    '合价',
  ];

  it('从前 30 行选择字段覆盖最完整的行并产生一列一字段映射', () => {
    const rows = [
      ['示例工程——综合楼清单质量检查演示'],
      ['工程量清单'],
      header,
      ['1', '010101', '示例项目'],
    ];
    const candidate = detectHeaderRow(rows);
    expect(candidate?.rowNumber).toBe(3);
    expect(candidate?.matches).toHaveLength(8);
    expect(candidate?.confidence).toBe(1);
    expect(candidate === null ? null : mappingFromHeaderCandidate(candidate).amount).toBe(8);
  });

  it('不会扫描第 30 行之后的候选表头', () => {
    const rows = Array.from({ length: 31 }, () => ['普通文字']);
    rows[30] = header;
    expect(detectHeaderRow(rows)).toBeNull();
  });

  it('重复别名列不会提高字段覆盖率', () => {
    const candidate = scoreHeaderRow(['项目名称', '名称', '单位'], 6);
    expect(candidate.matches.map(({ field }) => field)).toEqual(['name', 'unit']);
  });
});

describe('清单行分类', () => {
  it.each([
    [{ code: '010101', name: '现浇构件' }, 'detail', 'code-present'],
    [{ name: '第一章 土石方工程' }, 'title', 'heading-without-detail-signals'],
    [{ name: '本页合计', amount: 100 }, 'subtotal', 'subtotal-keyword'],
    [{ description: '备注：本表数据仅用于演示' }, 'note', 'note-keyword'],
    [{ name: '', description: '', quantity: '' }, 'blank', 'all-fields-empty'],
  ] as const)('分类 %#', (values, kind, reason) => {
    expect(classifyRow(createFieldCells(values))).toEqual({ kind, reason });
  });

  it('缺少编码和单位但包含数值的行仍视为明细', () => {
    const classification = classifyRow(createFieldCells({ name: '待补字段明细', quantity: 2 }));
    expect(classification).toEqual({ kind: 'detail', reason: 'numeric-field-present' });
  });

  it('将合并单元格在各映射列重复出现的分部标题识别为标题', () => {
    const mergedTitle = '分部一 · 建筑装饰示例（完全虚构）';
    const classification = classifyRow(
      createFieldCells({
        sequence: mergedTitle,
        code: mergedTitle,
        name: mergedTitle,
        description: mergedTitle,
        unit: mergedTitle,
        quantity: mergedTitle,
        unitPrice: mergedTitle,
        amount: mergedTitle,
      }),
    );
    expect(classification).toEqual({ kind: 'title', reason: 'heading-without-detail-signals' });
  });

  it('没有结构关键词的合并章节名也不会因映射列重复而误判为明细', () => {
    const mergedTitle = '土石方工程';
    const classification = classifyRow(
      createFieldCells({
        sequence: mergedTitle,
        code: mergedTitle,
        name: mergedTitle,
        description: mergedTitle,
        unit: mergedTitle,
        quantity: mergedTitle,
        unitPrice: mergedTitle,
        amount: mergedTitle,
      }),
    );
    expect(classification).toEqual({ kind: 'title', reason: 'heading-without-detail-signals' });
  });

  it('名称含汇总关键词但具备编码和单位的正常项目仍视为明细', () => {
    const classification = classifyRow(
      createFieldCells({
        code: '031001001001',
        name: '累计式流量计',
        description: '虚构设备安装示例',
        unit: '台',
        quantity: 1,
      }),
    );
    expect(classification).toEqual({ kind: 'detail', reason: 'code-present' });
  });

  it('汇总各类行数量', () => {
    const rows = [
      createBoQRow({ sheetName: 'A', excelRow: 2, values: { code: '1' } }),
      createBoQRow({ sheetName: 'A', excelRow: 3, values: { name: '第一章' } }),
      createBoQRow({ sheetName: 'A', excelRow: 4, values: { name: '合计' } }),
    ];
    expect(countRowsByKind(rows)).toMatchObject({ detail: 1, title: 1, subtotal: 1 });
  });
});

describe('数值解析和金额容差', () => {
  it.each([
    [' 1,234,567.89 ', '1234567.89'],
    ['1 234.50', '1234.5'],
    ['－12.50', '-12.5'],
    ['(1,234.50)', '-1234.5'],
    ['（88.6）', '-88.6'],
  ])('解析 %s', (input, expected) => {
    const parsed = parseNumeric(input);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.decimal.equals(expected)).toBe(true);
  });

  it.each(['12,34', '1 23', 'Infinity', '一百', {}, null])('拒绝非法数字 %#', (input) => {
    expect(parseNumeric(input).ok).toBe(false);
  });

  it('使用固定容差和相对容差中较大的一个', () => {
    const fixedPass = compareAmount('3', '0.1', '0.31', { absolute: '0.01', relative: '0.0001' });
    const fixedFail = compareAmount('3', '0.1', '0.311', { absolute: '0.01', relative: '0.0001' });
    const relativePass = compareAmount('1000000', '1', '1000099', {
      absolute: '0.01',
      relative: '0.0001',
    });
    expect(fixedPass?.withinTolerance).toBe(true);
    expect(fixedFail?.withinTolerance).toBe(false);
    expect(relativePass?.allowedTolerance.equals(100)).toBe(true);
    expect(relativePass?.withinTolerance).toBe(true);
  });

  it('使用 Decimal 计算偶数和奇数个价格的中位数', () => {
    expect(decimalMedian([new Decimal(1), new Decimal(9), new Decimal(5)])?.equals(5)).toBe(true);
    expect(decimalMedian([new Decimal(2), new Decimal(8)])?.equals(5)).toBe(true);
  });
});

describe('检查设置校验', () => {
  it('拒绝空白或负数容差，并接受默认设置', () => {
    expect(validateInspectionSettings(DEFAULT_INSPECTION_SETTINGS)).toEqual([]);
    expect(
      validateInspectionSettings({
        ...DEFAULT_INSPECTION_SETTINGS,
        amountTolerance: { absolute: '', relative: '-0.1' },
      }),
    ).toEqual([
      '固定金额容差必须是大于或等于 0 的有效数字。',
      '相对金额容差必须是大于或等于 0 的有效数字。',
    ]);
  });
});

describe('单位规范化', () => {
  it.each([
    ['m2', 'm²'],
    ['㎡', 'm²'],
    ['m²', 'm²'],
    ['m3', 'm³'],
    ['㎥', 'm³'],
    ['立方米', 'm³'],
  ])('将 %s 规范化为 %s', (source, expected) => {
    expect(normalizeUnit(source)).toBe(expected);
  });
});
