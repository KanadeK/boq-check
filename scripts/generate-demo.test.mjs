import fs from 'node:fs/promises';
import path from 'node:path';

import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { buildWorkbookData, loadWorkbook } from '../src/features/inspection/parser.ts';
import { inspectWorkbook, RULES } from '../src/rules/index.ts';

const demoDirectory = path.resolve('public', 'demo');
const workbookPath = path.join(demoDirectory, 'boq-check-demo.xlsx');
const snapshotPath = path.join(demoDirectory, 'expected-results.json');

describe('fictional demo workbook', () => {
  it('contains the exact fictional project title, two sections and 20 detail rows', async () => {
    const [workbookBytes, snapshotText] = await Promise.all([
      fs.readFile(workbookPath),
      fs.readFile(snapshotPath, 'utf8'),
    ]);
    const snapshot = JSON.parse(snapshotText);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(workbookBytes);
    const sheet = workbook.getWorksheet(snapshot.sheetName);

    expect(sheet).toBeDefined();
    if (sheet === undefined) return;

    expect(snapshot.projectName).toBe('示例工程——综合楼清单质量检查演示');
    expect(snapshot.fictionalData).toBe(true);
    expect(sheet.getCell('A1').value).toBe(snapshot.projectName);
    expect(String(sheet.getCell('A2').value)).toContain('完全虚构演示数据');
    expect(String(sheet.getCell('C5').value)).toContain('分部一');
    expect(String(sheet.getCell('C21').value)).toContain('分部二');
    expect(sheet.getCell('C27').value).toBe('示例分部小计');
    expect(String(sheet.getCell('A28').value)).toContain(
      '所有编码、名称、规格、数量和价格均为虚构',
    );

    expect(snapshot.headerRow).toBe(4);
    expect(snapshot.detailRowCount).toBeGreaterThanOrEqual(15);
    expect(snapshot.detailRowCount).toBeLessThanOrEqual(25);
    expect(snapshot.detailExcelRows).toHaveLength(20);
    expect(snapshot.detailExcelRows).toEqual([
      6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26,
    ]);
    expect(sheet.getRow(4).values).toEqual([
      undefined,
      '序号',
      '项目编码',
      '项目名称',
      '项目特征',
      '计量单位',
      '工程量',
      '综合单价',
      '合价',
    ]);
  });

  it('contains every specified anomaly at stable original Excel rows', async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await fs.readFile(workbookPath));
    const sheet = workbook.getWorksheet('综合楼清单');
    expect(sheet).toBeDefined();
    if (sheet === undefined) return;

    expect(sheet.getCell('B7').value).toBeNull();
    expect(sheet.getCell('E8').value).toBeNull();
    expect(sheet.getCell('D9').value).toBeNull();
    expect(sheet.getCell('H10').value).toBe(3000);
    expect(Number(sheet.getCell('F10').value) * Number(sheet.getCell('G10').value)).toBe(2880);
    expect(Array.from(sheet.getRow(11).values).slice(2)).toEqual(
      Array.from(sheet.getRow(12).values).slice(2),
    );
    expect(sheet.getCell('B10').value).toBe(sheet.getCell('B13').value);
    expect(sheet.getCell('E10').value).not.toBe(sheet.getCell('E13').value);
    expect(sheet.getCell('E14').value).toBe('m2');
    expect(sheet.getCell('E15').value).toBe('㎡');
    expect(String(sheet.getCell('B16').value)).not.toBe(String(sheet.getCell('B16').value).trim());
    expect(String(sheet.getCell('D16').value)).toContain('\n');
    expect(sheet.getCell('G17').value).toBe(0);
    expect(Number(sheet.getCell('F18').value)).toBeLessThan(0);
    expect(sheet.getCell('D19').value).toBe('待定');
    expect([22, 23, 24].map((row) => sheet.getCell(`G${row}`).value)).toEqual([100, 102, 300]);
    expect(sheet.getCell('H25').value).toMatchObject({ formula: 'F25*G25' });
    expect(sheet.getCell('H25').value.result).toBeUndefined();
  });

  it('keeps a self-consistent expected-results issue-count snapshot', async () => {
    const snapshot = JSON.parse(await fs.readFile(snapshotPath, 'utf8'));
    const severityTotal = Object.values(snapshot.expectedIssueCounts.bySeverity).reduce(
      (sum, value) => sum + value,
      0,
    );
    const ruleTotal = Object.values(snapshot.expectedIssueCounts.byRule).reduce(
      (sum, value) => sum + value,
      0,
    );
    const anomalyKeys = snapshot.requiredAnomalies.map((anomaly) => anomaly.key);

    expect(severityTotal).toBe(snapshot.expectedIssueCounts.total);
    expect(ruleTotal).toBe(snapshot.expectedIssueCounts.total);
    const severityByRule = Object.fromEntries(RULES.map((rule) => [rule.id, rule.defaultSeverity]));
    const severityFromRules = Object.entries(snapshot.expectedIssueCounts.byRule).reduce(
      (counts, [ruleId, count]) => {
        const severity = severityByRule[ruleId];
        if (severity === undefined) throw new Error(`快照包含未知规则 ${ruleId}`);
        counts[severity] += count;
        return counts;
      },
      { error: 0, warning: 0, info: 0 },
    );
    expect(severityFromRules).toEqual(snapshot.expectedIssueCounts.bySeverity);
    expect(anomalyKeys).toEqual(
      expect.arrayContaining([
        'missing-code',
        'missing-unit',
        'missing-description',
        'amount-mismatch',
        'exact-duplicate',
        'same-code-unit-conflict',
        'unit-notation',
        'text-cleanliness',
        'zero-unit-price',
        'negative-quantity',
        'placeholder-description',
      ]),
    );
  });

  it('matches the parser and all enabled inspection rules exactly', async () => {
    const [workbookBytes, snapshotText] = await Promise.all([
      fs.readFile(workbookPath),
      fs.readFile(snapshotPath, 'utf8'),
    ]);
    const snapshot = JSON.parse(snapshotText);
    const workbookCopy = new Uint8Array(workbookBytes.byteLength);
    workbookCopy.set(workbookBytes);
    const arrayBuffer = workbookCopy.buffer;
    const loaded = await loadWorkbook(arrayBuffer, 'boq-check-demo.xlsx', workbookBytes.byteLength);
    const workbookData = buildWorkbookData(loaded, [
      {
        sheetName: snapshot.sheetName,
        headerRow: snapshot.headerRow,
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
    const result = inspectWorkbook(workbookData);
    const byRule = Object.fromEntries(
      [...new Set(result.issues.map((issue) => issue.ruleId))]
        .sort()
        .map((ruleId) => [ruleId, result.issues.filter((issue) => issue.ruleId === ruleId).length]),
    );
    const actualCounts = {
      total: result.issues.length,
      bySeverity: {
        error: result.summary.errorCount,
        warning: result.summary.warningCount,
        info: result.summary.infoCount,
      },
      byRule,
    };

    expect(result.summary.detailRowCount).toBe(snapshot.detailRowCount);
    expect(actualCounts).toEqual(snapshot.expectedIssueCounts);
  });
});
