import ExcelJS from 'exceljs';

import type {
  FieldKey,
  InspectionSettings,
  Issue,
  RuleDefinition,
  RuleId,
  Severity,
} from '../../domain/types';

const REPORT_DISCLAIMER = '检查结果仅用于辅助复核，不构成造价审核结论。';
const PRIVACY_NOTICE = '文件仅在当前设备本地处理，未上传至服务器。';

const COLORS = {
  navy: 'FF243447',
  navySoft: 'FFE8EDF2',
  orange: 'FFE87924',
  orangeSoft: 'FFFFF0E5',
  white: 'FFFFFFFF',
  ink: 'FF18212B',
  muted: 'FF5D6875',
  border: 'FFCDD5DF',
  error: 'FFFFE8E8',
  errorText: 'FFA61B1B',
  warning: 'FFFFF0D8',
  warningText: 'FF9A4D00',
  info: 'FFE7EFF6',
  infoText: 'FF34546F',
} as const;

const SEVERITY_ORDER: Readonly<Record<Severity, number>> = {
  error: 0,
  warning: 1,
  info: 2,
};

const SEVERITY_LABELS: Readonly<Record<Severity, string>> = {
  error: '错误',
  warning: '警告',
  info: '提示',
};

const FIELD_LABELS: Readonly<Record<FieldKey, string>> = {
  sequence: '序号',
  code: '项目编码',
  name: '项目名称',
  description: '项目特征',
  unit: '计量单位',
  quantity: '工程量',
  unitPrice: '综合单价',
  amount: '合价',
};

export const XLSX_REPORT_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const JSON_REPORT_MIME = 'application/json;charset=utf-8';

export interface ExportReportInput {
  readonly sourceFileName: string;
  readonly checkedAt: Date;
  readonly sheetNames: readonly string[];
  readonly detailRowCount: number;
  readonly issues: readonly Issue[];
  readonly rules: readonly RuleDefinition[];
  readonly settings: InspectionSettings;
  readonly softwareVersion?: string;
}

export interface ExportedBinaryFile {
  readonly fileName: string;
  readonly mimeType: typeof XLSX_REPORT_MIME;
  readonly data: Uint8Array;
}

export interface ExportedTextFile {
  readonly fileName: string;
  readonly mimeType: typeof JSON_REPORT_MIME;
  readonly data: string;
}

export interface MachineReport {
  readonly schemaVersion: 1;
  readonly generatedBy: 'BoQ Check';
  readonly softwareVersion: string;
  readonly generatedAt: string;
  readonly source: {
    readonly fileName: string;
    readonly sheets: readonly string[];
    readonly detailRowCount: number;
  };
  readonly summary: {
    readonly issueCount: number;
    readonly errorCount: number;
    readonly warningCount: number;
    readonly infoCount: number;
  };
  readonly settings: {
    readonly enabledRuleIds: readonly RuleId[];
    readonly amountTolerance: InspectionSettings['amountTolerance'];
    readonly priceDeviationThreshold: string;
    readonly minimumDescriptionLength: number;
  };
  readonly privacyNotice: typeof PRIVACY_NOTICE;
  readonly disclaimer: typeof REPORT_DISCLAIMER;
  readonly issues: readonly Issue[];
}

interface IssueCounts {
  readonly total: number;
  readonly error: number;
  readonly warning: number;
  readonly info: number;
}

export function createReportWorkbook(input: ExportReportInput): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'BoQ Check';
  workbook.lastModifiedBy = 'BoQ Check';
  workbook.title = 'BoQ Check 检查报告';
  workbook.subject = '工程量清单 Excel 交付前辅助检查报告';
  workbook.keywords = 'BoQ Check,清单体检,问题台账';
  workbook.created = new Date(input.checkedAt);
  workbook.modified = new Date(input.checkedAt);

  addSummaryWorksheet(workbook, input);
  addIssuesWorksheet(workbook, input.issues);
  addRulesWorksheet(workbook, input.rules, input.settings);

  return workbook;
}

export async function exportXlsxReport(input: ExportReportInput): Promise<ExportedBinaryFile> {
  const workbook = createReportWorkbook(input);
  const buffer = await workbook.xlsx.writeBuffer();

  return {
    fileName: buildReportFileName(input.checkedAt, 'xlsx'),
    mimeType: XLSX_REPORT_MIME,
    data: new Uint8Array(buffer),
  };
}

export function createMachineReport(input: ExportReportInput): MachineReport {
  const sortedIssues = sortIssues(input.issues);
  const counts = countIssues(sortedIssues);

  return {
    schemaVersion: 1,
    generatedBy: 'BoQ Check',
    softwareVersion: input.softwareVersion ?? '0.1.0',
    generatedAt: input.checkedAt.toISOString(),
    source: {
      fileName: input.sourceFileName,
      sheets: [...input.sheetNames],
      detailRowCount: input.detailRowCount,
    },
    summary: {
      issueCount: counts.total,
      errorCount: counts.error,
      warningCount: counts.warning,
      infoCount: counts.info,
    },
    settings: {
      enabledRuleIds: enabledRuleIds(input.rules, input.settings),
      amountTolerance: { ...input.settings.amountTolerance },
      priceDeviationThreshold: input.settings.priceDeviationThreshold,
      minimumDescriptionLength: input.settings.minimumDescriptionLength,
    },
    privacyNotice: PRIVACY_NOTICE,
    disclaimer: REPORT_DISCLAIMER,
    issues: sortedIssues,
  };
}

export function exportJsonReport(input: ExportReportInput): ExportedTextFile {
  return {
    fileName: buildReportFileName(input.checkedAt, 'json'),
    mimeType: JSON_REPORT_MIME,
    data: `${JSON.stringify(createMachineReport(input), null, 2)}\n`,
  };
}

export function downloadExportedFile(file: ExportedBinaryFile | ExportedTextFile): void {
  const blob = new Blob([file.data as unknown as BlobPart], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.fileName;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function buildReportFileName(checkedAt: Date, extension: 'xlsx' | 'json'): string {
  const year = String(checkedAt.getFullYear()).padStart(4, '0');
  const month = String(checkedAt.getMonth() + 1).padStart(2, '0');
  const day = String(checkedAt.getDate()).padStart(2, '0');
  const hour = String(checkedAt.getHours()).padStart(2, '0');
  const minute = String(checkedAt.getMinutes()).padStart(2, '0');
  return `boq-check-report-${year}${month}${day}-${hour}${minute}.${extension}`;
}

function addSummaryWorksheet(workbook: ExcelJS.Workbook, input: ExportReportInput): void {
  const sheet = workbook.addWorksheet('检查汇总', {
    properties: { defaultRowHeight: 22 },
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
    views: [{ state: 'frozen', ySplit: 3, activeCell: 'A4', showGridLines: false }],
  });
  const counts = countIssues(input.issues);
  const activeRules = enabledRuleIds(input.rules, input.settings);

  sheet.columns = [{ width: 20 }, { width: 76 }];
  sheet.mergeCells('A1:B1');
  sheet.getCell('A1').value = 'BoQ Check · 清单体检报告';
  styleTitleCell(sheet.getCell('A1'));
  sheet.getRow(1).height = 40;

  sheet.mergeCells('A2:B2');
  sheet.getCell('A2').value = REPORT_DISCLAIMER;
  sheet.getCell('A2').fill = solidFill(COLORS.orangeSoft);
  sheet.getCell('A2').font = { name: 'Microsoft YaHei', size: 10, color: { argb: COLORS.muted } };
  sheet.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  sheet.getRow(2).height = 28;
  sheet.getRow(3).height = 9;

  const rows: ReadonlyArray<readonly [string, ExcelJS.CellValue]> = [
    ['原文件名', input.sourceFileName],
    ['检查时间', new Date(input.checkedAt)],
    ['检查工作表', input.sheetNames.length > 0 ? input.sheetNames.join('、') : '—'],
    ['明细行数', input.detailRowCount],
    ['错误数量', counts.error],
    ['警告数量', counts.warning],
    ['提示数量', counts.info],
    ['启用规则', activeRules.length > 0 ? activeRules.join('、') : '无'],
    [
      '金额容差',
      `固定容差 ${input.settings.amountTolerance.absolute} 元；相对容差 ${formatPercentage(
        input.settings.amountTolerance.relative,
      )}`,
    ],
    ['软件版本', input.softwareVersion ?? '0.1.0'],
    ['隐私说明', PRIVACY_NOTICE],
    ['责任边界', REPORT_DISCLAIMER],
  ];

  rows.forEach(([label, value], index) => {
    const rowNumber = index + 4;
    const row = sheet.getRow(rowNumber);
    row.values = [label, value];
    row.height = rowNumber >= 14 ? 36 : 28;
    styleSummaryRow(row);
  });

  sheet.getCell('B5').numFmt = 'yyyy-mm-dd hh:mm:ss';
  for (const rowNumber of [7, 8, 9, 10]) {
    sheet.getCell(`B${String(rowNumber)}`).numFmt = '#,##0';
  }
  sheet.pageSetup.margins = {
    left: 0.3,
    right: 0.3,
    top: 0.5,
    bottom: 0.5,
    header: 0.2,
    footer: 0.2,
  };
  sheet.headerFooter.oddFooter = '&LBoQ Check&C第 &P / &N 页&R本地处理·辅助复核';
  sheet.pageSetup.printArea = 'A1:B15';
}

function addIssuesWorksheet(workbook: ExcelJS.Workbook, issues: readonly Issue[]): void {
  const sheet = workbook.addWorksheet('问题台账', {
    properties: { defaultRowHeight: 22 },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: false }],
  });
  const headers = [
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
  ];
  const widths = [8, 10, 12, 18, 12, 18, 20, 28, 16, 24, 42, 42];
  sheet.columns = widths.map((width) => ({ width }));
  sheet.getRow(1).values = headers;
  styleHeaderRow(sheet.getRow(1));

  sortIssues(issues).forEach((issue, index) => {
    const row = sheet.getRow(index + 2);
    row.values = [
      index + 1,
      SEVERITY_LABELS[issue.severity],
      issue.ruleId,
      issue.sheetName,
      issue.excelRow,
      issue.relatedRows.length === 0 ? '—' : issue.relatedRows.join('、'),
      displayEmptyValue(issue.code),
      displayEmptyValue(issue.name),
      issue.field === null ? '—' : FIELD_LABELS[issue.field],
      displayEmptyValue(issue.currentValue),
      issue.message,
      issue.suggestion,
    ];
    styleIssueRow(row, issue.severity);
  });

  const finalRow = Math.max(1, issues.length + 1);
  const finalRowReference = String(finalRow);
  sheet.autoFilter = { from: 'A1', to: `L${finalRowReference}` };
  sheet.pageSetup.margins = {
    left: 0.2,
    right: 0.2,
    top: 0.4,
    bottom: 0.4,
    header: 0.2,
    footer: 0.2,
  };
  sheet.headerFooter.oddFooter = '&LBoQ Check 问题台账&C第 &P / &N 页&R行号对应原始 Excel';
  sheet.pageSetup.printTitlesRow = '1:1';
  sheet.pageSetup.printArea = `A1:L${finalRowReference}`;
}

function displayEmptyValue(value: string): string {
  return value.length === 0 ? '—' : value;
}

function addRulesWorksheet(
  workbook: ExcelJS.Workbook,
  rules: readonly RuleDefinition[],
  settings: InspectionSettings,
): void {
  const sheet = workbook.addWorksheet('规则说明', {
    properties: { defaultRowHeight: 22 },
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ state: 'frozen', ySplit: 1, activeCell: 'A2', showGridLines: false }],
  });
  sheet.columns = [
    { width: 12 },
    { width: 24 },
    { width: 12 },
    { width: 16 },
    { width: 52 },
    { width: 46 },
  ];
  sheet.getRow(1).values = ['规则编号', '名称', '默认等级', '本次是否启用', '说明', '建议'];
  styleHeaderRow(sheet.getRow(1));

  [...rules]
    .sort((left, right) => left.id.localeCompare(right.id))
    .forEach((rule, index) => {
      const enabled = isRuleEnabled(rule, settings);
      const row = sheet.getRow(index + 2);
      row.values = [
        rule.id,
        rule.name,
        SEVERITY_LABELS[rule.defaultSeverity],
        enabled ? '是' : '否',
        rule.description,
        rule.suggestion,
      ];
      row.height = 42;
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { name: 'Microsoft YaHei', size: 10, color: { argb: COLORS.ink } };
        cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
        cell.border = bottomBorder();
      });
      applySeverityStyle(row.getCell(3), rule.defaultSeverity);
      row.getCell(4).font = {
        name: 'Microsoft YaHei',
        size: 10,
        bold: true,
        color: { argb: enabled ? COLORS.orange : COLORS.muted },
      };
      row.getCell(4).alignment = { vertical: 'top', horizontal: 'center' };
    });

  const finalRow = Math.max(1, rules.length + 1);
  const finalRowReference = String(finalRow);
  sheet.autoFilter = { from: 'A1', to: `F${finalRowReference}` };
  sheet.pageSetup.margins = {
    left: 0.2,
    right: 0.2,
    top: 0.4,
    bottom: 0.4,
    header: 0.2,
    footer: 0.2,
  };
  sheet.headerFooter.oddFooter = '&LBoQ Check 规则说明&C第 &P / &N 页&R请结合业务人工复核';
  sheet.pageSetup.printTitlesRow = '1:1';
  sheet.pageSetup.printArea = `A1:F${finalRowReference}`;
}

function styleTitleCell(cell: ExcelJS.Cell): void {
  cell.fill = solidFill(COLORS.navy);
  cell.font = { name: 'Microsoft YaHei', size: 18, bold: true, color: { argb: COLORS.white } };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 32;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = solidFill(COLORS.navy);
    cell.font = { name: 'Microsoft YaHei', size: 10, bold: true, color: { argb: COLORS.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = bottomBorder(COLORS.orange, 'medium');
  });
}

function styleSummaryRow(row: ExcelJS.Row): void {
  row.getCell(1).fill = solidFill(COLORS.navySoft);
  row.getCell(1).font = {
    name: 'Microsoft YaHei',
    size: 10,
    bold: true,
    color: { argb: COLORS.navy },
  };
  row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.getCell(2).font = { name: 'Microsoft YaHei', size: 10, color: { argb: COLORS.ink } };
  row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  row.getCell(1).border = bottomBorder();
  row.getCell(2).border = bottomBorder();
}

function styleIssueRow(row: ExcelJS.Row, severity: Severity): void {
  row.height = 42;
  row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
    cell.font = { name: 'Microsoft YaHei', size: 10, color: { argb: COLORS.ink } };
    cell.alignment = {
      vertical: 'top',
      horizontal:
        columnNumber === 1 || columnNumber === 2 || columnNumber === 5 ? 'center' : 'left',
      wrapText: true,
    };
    cell.border = bottomBorder();
  });
  row.getCell(1).numFmt = '0';
  row.getCell(5).numFmt = '0';
  row.getCell(6).numFmt = '@';
  applySeverityStyle(row.getCell(2), severity);
}

function applySeverityStyle(cell: ExcelJS.Cell, severity: Severity): void {
  const styles: Readonly<Record<Severity, { readonly fill: string; readonly text: string }>> = {
    error: { fill: COLORS.error, text: COLORS.errorText },
    warning: { fill: COLORS.warning, text: COLORS.warningText },
    info: { fill: COLORS.info, text: COLORS.infoText },
  };
  cell.fill = solidFill(styles[severity].fill);
  cell.font = {
    name: 'Microsoft YaHei',
    size: 10,
    bold: true,
    color: { argb: styles[severity].text },
  };
  cell.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
}

function enabledRuleIds(
  rules: readonly RuleDefinition[],
  settings: InspectionSettings,
): readonly RuleId[] {
  return rules.filter((rule) => isRuleEnabled(rule, settings)).map((rule) => rule.id);
}

function isRuleEnabled(rule: RuleDefinition, settings: InspectionSettings): boolean {
  return settings.enabledRules[rule.id] ?? rule.enabled;
}

function sortIssues(issues: readonly Issue[]): Issue[] {
  return [...issues].sort((left, right) => {
    const severityDifference = SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity];
    if (severityDifference !== 0) return severityDifference;
    const sheetDifference = left.sheetName.localeCompare(right.sheetName, 'zh-CN');
    if (sheetDifference !== 0) return sheetDifference;
    const rowDifference = left.excelRow - right.excelRow;
    if (rowDifference !== 0) return rowDifference;
    return left.ruleId.localeCompare(right.ruleId);
  });
}

function countIssues(issues: readonly Issue[]): IssueCounts {
  let error = 0;
  let warning = 0;
  let info = 0;
  for (const issue of issues) {
    if (issue.severity === 'error') error += 1;
    else if (issue.severity === 'warning') warning += 1;
    else info += 1;
  }
  return { total: issues.length, error, warning, info };
}

function formatPercentage(value: string): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return value;
  const percent = numeric * 100;
  return `${percent.toLocaleString('zh-CN', { maximumFractionDigits: 6 })}%`;
}

function solidFill(color: string): ExcelJS.Fill {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
}

function bottomBorder(
  color: string = COLORS.border,
  style: ExcelJS.BorderStyle = 'thin',
): Partial<ExcelJS.Borders> {
  return { bottom: { style, color: { argb: color } } };
}

export { PRIVACY_NOTICE, REPORT_DISCLAIMER };
