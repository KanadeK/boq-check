import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ExcelJS from 'exceljs';
import { unzipSync, zipSync } from 'fflate';
import { format } from 'prettier';

const PROJECT_NAME = '示例工程——综合楼清单质量检查演示';
const SHEET_NAME = '综合楼清单';
const DISCLAIMER = '完全虚构演示数据，仅用于软件功能展示，不代表任何真实工程。';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(scriptDirectory, '..');
const outputDirectory = path.join(projectDirectory, 'public', 'demo');
const workbookPath = path.join(outputDirectory, 'boq-check-demo.xlsx');
const snapshotPath = path.join(outputDirectory, 'expected-results.json');

const colors = {
  navy: '243447',
  navySoft: 'E8EDF2',
  orange: 'E87924',
  orangeSoft: 'FFF0E5',
  white: 'FFFFFF',
  ink: '18212B',
  muted: '5D6875',
  border: 'CDD5DF',
  note: 'F4F6F8',
};

const thinBorder = {
  top: { style: 'thin', color: { argb: colors.border } },
  left: { style: 'thin', color: { argb: colors.border } },
  bottom: { style: 'thin', color: { argb: colors.border } },
  right: { style: 'thin', color: { argb: colors.border } },
};

const details = [
  [1, '010101001001', '示例混凝土基础', '虚构尺寸：500×500；强度等级：示例值', 'm³', 10, 680, 6800],
  [2, null, '示例钢筋制作安装', '虚构规格：HRB400；仅演示缺少编码', 't', 2, 4200, 8400],
  [3, '010103001001', '示例砌块墙', '虚构厚度：200 mm；砂浆等级：示例值', null, 30, 185, 5550],
  [4, '010401001001', '示例金属构件', null, 't', 1.5, 5600, 8400],
  [5, '010501001001', '示例预制构件', '虚构截面：300×500 mm', 'm³', 4, 720, 3000],
  [6, '010601001001', '示例模板安装', '虚构模板类型：可重复使用模板', '㎡', 50, 42, 2100],
  [7, '010601001001', '示例模板安装', '虚构模板类型：可重复使用模板', '㎡', 50, 42, 2100],
  [8, '010501001001', '示例预制构件', '虚构截面：300×500 mm', 'm²', 4, 720, 2880],
  [9, '010701001001', '示例地面面层', '虚构做法：面层厚度 20 mm', 'm2', 80, 95, 7600],
  [10, '010701001002', '示例地面面层', '虚构做法：面层厚度 20 mm', '㎡', 40, 95, 3800],
  [11, ' 010801001001 ', ' 示例门窗安装  ', '虚构材质  ：铝合金\n 仅作演示', '樘', 6, 850, 5100],
  [12, '010901001001', '示例措施项目', '虚构内容：现场保护', '项', 1, 0, 0],
  [13, '011001001001', '示例拆除项目', '虚构内容：演示负工程量', 'm²', -2, 45, -90],
  [14, '011101001001', '示例暂定项目', '待定', '项', 1, 500, 500],
  [15, '011201001001', '示例给排水管段', '虚构规格：DN50', 'm', 25, 68, 1700],
];

const secondSectionDetails = [
  [16, '020101001001', '示例设备基础', '虚构规格：A 型', '个', 1, 100, 100],
  [17, '020101001001', '示例设备基础', '虚构规格：A 型', '个', 2, 102, 204],
  [18, '020101001001', '示例设备基础', '虚构规格：A 型', '个', 3, 300, 900],
  [
    19,
    '020201001001',
    '示例公式结果缺失项',
    '虚构说明：金额单元格仅含公式',
    '项',
    5,
    25,
    { formula: 'F25*G25' },
  ],
  [20, '020301001001', '示例电缆敷设', '虚构规格：四芯示例电缆', 'm', 4, 80, 320],
];

const expectedResults = {
  schemaVersion: 1,
  projectName: PROJECT_NAME,
  fictionalData: true,
  sheetName: SHEET_NAME,
  headerRow: 4,
  detailRowCount: 20,
  detailExcelRows: [...Array.from({ length: 15 }, (_, index) => index + 6), 22, 23, 24, 25, 26],
  structuralRows: {
    title: [1, 5, 21],
    note: [2, 28],
    blank: [3],
    subtotal: [27],
  },
  requiredAnomalies: [
    { key: 'missing-code', excelRows: [7], expectedRuleIds: ['BQ003'] },
    { key: 'missing-unit', excelRows: [8], expectedRuleIds: ['BQ002'] },
    { key: 'missing-description', excelRows: [9], expectedRuleIds: ['BQ004'] },
    { key: 'amount-mismatch', excelRows: [10], expectedRuleIds: ['BQ008'] },
    { key: 'exact-duplicate', excelRows: [11, 12], expectedRuleIds: ['BQ010'] },
    { key: 'same-code-unit-conflict', excelRows: [10, 13], expectedRuleIds: ['BQ009'] },
    { key: 'unit-notation', excelRows: [14, 15], expectedRuleIds: ['BQ012'] },
    { key: 'text-cleanliness', excelRows: [16], expectedRuleIds: ['BQ013'] },
    { key: 'zero-unit-price', excelRows: [17], expectedRuleIds: ['BQ007'] },
    { key: 'negative-quantity', excelRows: [18], expectedRuleIds: ['BQ006'] },
    { key: 'placeholder-description', excelRows: [19], expectedRuleIds: ['BQ014'] },
    { key: 'price-deviation', excelRows: [22, 23, 24], expectedRuleIds: ['BQ016'] },
    { key: 'formula-without-cached-result', excelRows: [25], expectedRuleIds: ['BQ015'] },
  ],
  expectedIssueCounts: {
    total: 18,
    bySeverity: { error: 5, warning: 8, info: 5 },
    byRule: {
      BQ002: 1,
      BQ003: 1,
      BQ004: 1,
      BQ006: 2,
      BQ007: 2,
      BQ008: 1,
      BQ009: 1,
      BQ010: 1,
      BQ011: 1,
      BQ012: 1,
      BQ013: 3,
      BQ014: 1,
      BQ015: 1,
      BQ016: 1,
    },
  },
};

function styleDetailRow(row) {
  row.height = 34;
  row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
    cell.border = thinBorder;
    cell.font = { name: 'Microsoft YaHei', size: 10, color: { argb: colors.ink } };
    cell.alignment = {
      vertical: 'middle',
      horizontal:
        columnNumber >= 6 ? 'right' : columnNumber === 1 || columnNumber === 5 ? 'center' : 'left',
      wrapText: true,
    };
  });
  row.getCell(2).numFmt = '@';
  for (const columnNumber of [6, 7, 8])
    row.getCell(columnNumber).numFmt = '#,##0.00;[Red]-#,##0.00';
}

function addSectionRow(sheet, rowNumber, title) {
  const row = sheet.getRow(rowNumber);
  row.getCell(3).value = title;
  for (let columnNumber = 1; columnNumber <= 8; columnNumber += 1) {
    const cell = row.getCell(columnNumber);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.navySoft } };
    cell.font = { name: 'Microsoft YaHei', size: 11, bold: true, color: { argb: colors.navy } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = thinBorder;
  }
  row.height = 28;
}

async function generateDemo() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'BoQ Check';
  workbook.lastModifiedBy = 'BoQ Check';
  workbook.title = PROJECT_NAME;
  workbook.subject = '完全虚构的工程量清单质量检查演示数据';
  workbook.keywords = '演示,虚构,BoQ Check';
  workbook.created = new Date('2026-01-01T00:00:00.000Z');
  workbook.modified = new Date('2026-01-01T00:00:00.000Z');

  const sheet = workbook.addWorksheet(SHEET_NAME, {
    properties: { defaultRowHeight: 22 },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ state: 'frozen', ySplit: 4, activeCell: 'A6', showGridLines: false }],
  });

  sheet.columns = [
    { key: 'sequence', width: 8 },
    { key: 'code', width: 19 },
    { key: 'name', width: 24 },
    { key: 'description', width: 40 },
    { key: 'unit', width: 11 },
    { key: 'quantity', width: 13 },
    { key: 'unitPrice', width: 15 },
    { key: 'amount', width: 16 },
  ];

  sheet.mergeCells('A1:H1');
  sheet.getCell('A1').value = PROJECT_NAME;
  sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.navy } };
  sheet.getCell('A1').font = {
    name: 'Microsoft YaHei',
    size: 18,
    bold: true,
    color: { argb: colors.white },
  };
  sheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(1).height = 42;

  sheet.mergeCells('A2:H2');
  sheet.getCell('A2').value = DISCLAIMER;
  sheet.getCell('A2').fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: colors.orangeSoft },
  };
  sheet.getCell('A2').font = { name: 'Microsoft YaHei', size: 10, color: { argb: colors.muted } };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(2).height = 26;
  sheet.getRow(3).height = 10;

  const header = sheet.getRow(4);
  header.values = [
    '序号',
    '项目编码',
    '项目名称',
    '项目特征',
    '计量单位',
    '工程量',
    '综合单价',
    '合价',
  ];
  header.height = 32;
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.navy } };
    cell.font = { name: 'Microsoft YaHei', size: 10, bold: true, color: { argb: colors.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });

  addSectionRow(sheet, 5, '分部一 · 建筑装饰示例（完全虚构）');
  details.forEach((values, index) => {
    const row = sheet.getRow(index + 6);
    row.values = values;
    styleDetailRow(row);
  });

  addSectionRow(sheet, 21, '分部二 · 安装及价格差异示例（完全虚构）');
  secondSectionDetails.forEach((values, index) => {
    const row = sheet.getRow(index + 22);
    row.values = values;
    styleDetailRow(row);
  });

  const subtotal = sheet.getRow(27);
  subtotal.getCell(3).value = '示例分部小计';
  subtotal.getCell(8).value = { formula: 'SUM(H22:H26)', result: 1649 };
  subtotal.height = 28;
  subtotal.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.navySoft } };
    cell.font = { name: 'Microsoft YaHei', size: 10, bold: true, color: { argb: colors.navy } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: columnNumber === 8 ? 'right' : 'left',
      wrapText: true,
    };
    cell.border = thinBorder;
  });
  subtotal.getCell(8).numFmt = '#,##0.00;[Red]-#,##0.00';

  sheet.mergeCells('A28:H28');
  const note = sheet.getCell('A28');
  note.value =
    '说明：本表仅用于 BoQ Check 功能演示；所有编码、名称、规格、数量和价格均为虚构，不构成造价审核结论。';
  note.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.note } };
  note.font = { name: 'Microsoft YaHei', size: 10, italic: true, color: { argb: colors.muted } };
  note.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  note.border = thinBorder;
  sheet.getRow(28).height = 38;

  sheet.autoFilter = { from: 'A4', to: 'H26' };
  sheet.pageMargins = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
  sheet.headerFooter.oddFooter = '&LBoQ Check · 虚构演示数据&C第 &P / &N 页&R仅供功能演示';

  await fs.mkdir(outputDirectory, { recursive: true });
  const workbookBytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  const deterministicWorkbookBytes = zipSync(unzipSync(workbookBytes), {
    level: 6,
    mtime: new Date('2026-01-01T00:00:00.000Z'),
  });
  await fs.writeFile(workbookPath, deterministicWorkbookBytes);
  const snapshotJson = await format(JSON.stringify(expectedResults), {
    parser: 'json',
    printWidth: 100,
  });
  await fs.writeFile(snapshotPath, snapshotJson, 'utf8');

  console.log(`Generated ${path.relative(projectDirectory, workbookPath)}`);
  console.log(`Generated ${path.relative(projectDirectory, snapshotPath)}`);
}

await generateDemo();
