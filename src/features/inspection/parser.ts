import ExcelJS from 'exceljs';

import {
  HEADER_SCAN_ROW_LIMIT,
  createBoQRow,
  detectHeaderRow,
  type BoQCell,
  type FieldKey,
  type HeaderRowCandidate,
  type SheetMapping,
  type WorkbookData,
} from '../../domain';
import { validateXlsxArchive } from './zip-guard';

const MAX_WORKSHEET_COUNT = 100;
const MAX_TOTAL_POPULATED_ROWS = 100_000;
const MAX_TOTAL_POPULATED_CELLS = 1_000_000;
const HEADER_PREVIEW_ROW_LIMIT = 200;

export interface ParsedSheetMeta {
  readonly name: string;
  readonly effectiveRowCount: number;
  readonly actualRowCount: number;
  readonly columnCount: number;
  readonly headerCandidate: HeaderRowCandidate | null;
  /** Display text for up to 200 rows; automatic header detection still scans only the first 30. */
  readonly scanRows: readonly (readonly string[])[];
}

export interface ParsedWorkbookMeta {
  readonly fileName: string;
  readonly fileSize: number;
  readonly sheets: readonly ParsedSheetMeta[];
}

export interface LoadedWorkbook {
  readonly workbook: ExcelJS.Workbook;
  readonly meta: ParsedWorkbookMeta;
}

export async function loadWorkbook(
  buffer: ArrayBuffer,
  fileName: string,
  fileSize: number,
): Promise<LoadedWorkbook> {
  validateXlsxArchive(buffer);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new Error('无法解析该文件。文件可能已损坏、受密码保护，或不是有效的 .xlsx。');
  }
  if (workbook.worksheets.length === 0) {
    throw new Error('工作簿中没有可读取的工作表。');
  }
  validateWorkbookComplexity(workbook);

  const sheets = workbook.worksheets.map((sheet) => buildSheetMeta(sheet));
  return { workbook, meta: { fileName, fileSize, sheets } };
}

function validateWorkbookComplexity(workbook: ExcelJS.Workbook): void {
  if (workbook.worksheets.length > MAX_WORKSHEET_COUNT) {
    throw new Error(`工作表数量超过安全上限 ${String(MAX_WORKSHEET_COUNT)}，请拆分工作簿后检查。`);
  }

  let populatedRows = 0;
  let populatedCells = 0;
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => {
      populatedRows += 1;
      populatedCells += row.actualCellCount;
    });
    if (populatedRows > MAX_TOTAL_POPULATED_ROWS || populatedCells > MAX_TOTAL_POPULATED_CELLS) {
      throw new Error(
        '工作簿规模超过浏览器安全处理上限（最多 100,000 个非空行或 1,000,000 个非空单元格），请拆分后检查。',
      );
    }
  }
}

export function buildWorkbookData(
  loaded: LoadedWorkbook,
  mappings: readonly SheetMapping[],
): WorkbookData {
  const sheets = mappings.map((mapping) => {
    const worksheet = loaded.workbook.getWorksheet(mapping.sheetName);
    if (worksheet === undefined) throw new Error(`找不到工作表“${mapping.sheetName}”。`);
    const lastRowNumber = findLastPopulatedRowNumber(worksheet);
    const rows = [];
    for (let rowNumber = mapping.headerRow + 1; rowNumber <= lastRowNumber; rowNumber += 1) {
      const row = worksheet.getRow(rowNumber);
      const values: Partial<Record<FieldKey, BoQCell>> = {};
      for (const [field, column] of Object.entries(mapping.fields) as [FieldKey, number][]) {
        values[field] = extractCell(row.getCell(column));
      }
      rows.push(
        createBoQRow({
          sheetName: worksheet.name,
          excelRow: rowNumber,
          values,
        }),
      );
    }
    return {
      name: worksheet.name,
      headerRow: mapping.headerRow,
      mapping,
      rows,
    };
  });

  return {
    fileName: loaded.meta.fileName,
    fileSize: loaded.meta.fileSize,
    sheets,
  };
}

export function extractCell(cell: ExcelJS.Cell): BoQCell {
  const rawValue = cell.value;
  if (isFormulaValue(rawValue)) {
    const formula = 'formula' in rawValue ? rawValue.formula : rawValue.sharedFormula;
    const rawResult: unknown = Object.hasOwn(rawValue, 'result')
      ? (rawValue as { readonly result?: unknown }).result
      : undefined;
    const resultAvailable = rawResult !== null && rawResult !== undefined;
    const value = resultAvailable ? normalizeUnknownExcelValue(rawResult) : null;
    return {
      value,
      text: resultAvailable ? displayText(value, cell.text) : '',
      formula,
      formulaResultAvailable: resultAvailable,
    };
  }

  const value = normalizeExcelValue(rawValue);
  return {
    value,
    text: displayText(value, cell.text),
    formula: null,
    formulaResultAvailable: true,
  };
}

function buildSheetMeta(sheet: ExcelJS.Worksheet): ParsedSheetMeta {
  const columnCount = Math.max(1, Math.min(sheet.actualColumnCount || sheet.columnCount || 1, 256));
  const lastRowNumber = findLastPopulatedRowNumber(sheet);
  const scanRowCount = Math.min(HEADER_PREVIEW_ROW_LIMIT, Math.max(lastRowNumber, 1));
  const scanRows = Array.from({ length: scanRowCount }, (_, index) =>
    readDisplayRow(sheet.getRow(index + 1), columnCount),
  );
  let effectiveRowCount = 0;
  sheet.eachRow((row) => {
    if (readDisplayRow(row, columnCount).some((value) => value.trim().length > 0)) {
      effectiveRowCount += 1;
    }
  });

  return {
    name: sheet.name,
    effectiveRowCount,
    actualRowCount: lastRowNumber,
    columnCount,
    headerCandidate: detectHeaderRow(scanRows.slice(0, HEADER_SCAN_ROW_LIMIT)),
    scanRows,
  };
}

function findLastPopulatedRowNumber(sheet: ExcelJS.Worksheet): number {
  let lastRowNumber = 0;
  sheet.eachRow((row) => {
    lastRowNumber = Math.max(lastRowNumber, row.number);
  });
  return lastRowNumber;
}

function readDisplayRow(row: ExcelJS.Row, columnCount: number): string[] {
  return Array.from({ length: columnCount }, (_, index) => {
    const cell = row.getCell(index + 1);
    return displayText(normalizeExcelValue(cell.value), cell.text);
  });
}

type FormulaCellValue = ExcelJS.CellFormulaValue | ExcelJS.CellSharedFormulaValue;

function isFormulaValue(value: ExcelJS.CellValue): value is FormulaCellValue {
  if (typeof value !== 'object' || value === null || value instanceof Date) return false;
  return Object.hasOwn(value, 'formula') || Object.hasOwn(value, 'sharedFormula');
}

function normalizeExcelValue(value: ExcelJS.CellValue | undefined): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if ('richText' in value && Array.isArray(value.richText)) {
    return value.richText.map((part) => part.text).join('');
  }
  if ('text' in value && typeof value.text === 'string') return value.text;
  if ('error' in value && typeof value.error === 'string') return value.error;
  return cellObjectToText(value);
}

function normalizeUnknownExcelValue(value: unknown): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Date
  ) {
    return normalizeExcelValue(value);
  }
  if (typeof value === 'object') {
    return normalizeExcelValue(value as ExcelJS.CellValue);
  }
  return null;
}

function cellObjectToText(value: object): string {
  if ('result' in value) {
    const result = (value as { readonly result?: ExcelJS.CellValue }).result;
    return primitiveText(normalizeExcelValue(result));
  }
  return '';
}

function displayText(value: unknown, excelText: string): string {
  if (excelText.trim().length > 0) return excelText;
  if (value === null || value === undefined) return '';
  return primitiveText(value);
}

function primitiveText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return '';
}
