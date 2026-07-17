import type { FieldCells, FieldKey, RowClassification } from './types';
import { isBlank, normalizeText, toDisplayText } from '../utils/text';

const NUMERIC_FIELDS: readonly FieldKey[] = ['quantity', 'unitPrice', 'amount'];
const STRUCTURAL_TEXT_FIELDS: readonly FieldKey[] = ['sequence', 'name', 'description'];
const SUBTOTAL_PATTERN = /(?:小计|合计|总计|汇总|累计)(?:[（(][^）)]*[）)])?$/u;
const NOTE_PATTERN = /^(?:说明|备注|注\s*[:：]|提示\s*[:：])/u;
const TITLE_PATTERN = /^(?:分部|章节|第[一二三四五六七八九十百零〇0-9]+[章节部])/u;

function cellHasContent(cells: FieldCells, field: FieldKey): boolean {
  const cell = cells[field];
  return cell !== undefined && (cell.formula !== null || !isBlank(cell.text || cell.value));
}

function fieldText(cells: FieldCells, field: FieldKey): string {
  const cell = cells[field];
  return normalizeText(cell?.text || toDisplayText(cell?.value));
}

export function classifyRow(cells: FieldCells): RowClassification {
  const hasAnyContent = Object.values(cells).some(
    (cell) => cell.formula !== null || !isBlank(cell.text || cell.value),
  );
  if (!hasAnyContent) return { kind: 'blank', reason: 'all-fields-empty' };

  const searchableText = ['sequence', 'code', 'name', 'description']
    .map((field) => fieldText(cells, field as FieldKey))
    .join(' ')
    .trim();

  const repeatedMergedText = repeatedMappedText(cells);
  if (repeatedMergedText !== null) {
    if (SUBTOTAL_PATTERN.test(repeatedMergedText)) {
      return { kind: 'subtotal', reason: 'subtotal-keyword' };
    }
    if (NOTE_PATTERN.test(repeatedMergedText)) return { kind: 'note', reason: 'note-keyword' };
    return { kind: 'title', reason: 'heading-without-detail-signals' };
  }

  if (cellHasContent(cells, 'code')) return { kind: 'detail', reason: 'code-present' };
  if (cellHasContent(cells, 'unit')) return { kind: 'detail', reason: 'unit-present' };

  if (STRUCTURAL_TEXT_FIELDS.some((field) => SUBTOTAL_PATTERN.test(fieldText(cells, field)))) {
    return { kind: 'subtotal', reason: 'subtotal-keyword' };
  }
  if (NOTE_PATTERN.test(searchableText)) return { kind: 'note', reason: 'note-keyword' };
  if (TITLE_PATTERN.test(searchableText)) {
    return { kind: 'title', reason: 'heading-without-detail-signals' };
  }

  if (NUMERIC_FIELDS.some((field) => cellHasContent(cells, field))) {
    return { kind: 'detail', reason: 'numeric-field-present' };
  }
  if (cellHasContent(cells, 'name') && cellHasContent(cells, 'description')) {
    return { kind: 'detail', reason: 'description-pair' };
  }
  if (cellHasContent(cells, 'name') || cellHasContent(cells, 'sequence')) {
    return { kind: 'title', reason: 'heading-without-detail-signals' };
  }
  return { kind: 'note', reason: 'narrative-without-detail-signals' };
}

function repeatedMappedText(cells: FieldCells): string | null {
  const values = Object.keys(cells)
    .map((field) => fieldText(cells, field as FieldKey))
    .filter((value) => value.length > 0);
  if (values.length < 3 || new Set(values).size !== 1) return null;
  return values[0] ?? null;
}

export function countRowsByKind(
  rows: readonly { readonly classification: RowClassification }[],
): Readonly<Record<RowClassification['kind'], number>> {
  const counts: Record<RowClassification['kind'], number> = {
    detail: 0,
    title: 0,
    subtotal: 0,
    note: 0,
    blank: 0,
  };
  rows.forEach(({ classification }) => {
    counts[classification.kind] += 1;
  });
  return counts;
}
