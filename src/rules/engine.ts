import type {
  InspectionResult,
  InspectionSettings,
  Issue,
  RuleDefinition,
  WorkbookData,
  WorksheetData,
} from '../domain/types';
import { getCellText } from '../domain/cells';
import { mergeInspectionSettings } from '../domain/settings';
import { RULES } from './registry';

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

export function runRuleForSheet(
  rule: RuleDefinition,
  sheet: WorksheetData,
  settings: InspectionSettings,
): readonly Issue[] {
  const detailRows = sheet.rows.filter(({ classification }) => classification.kind === 'detail');
  return rule.check({ sheet, detailRows, settings }).map((result, index) => ({
    id: `${rule.id}:${encodeURIComponent(sheet.name)}:${String(result.row.excelRow)}:${String(index + 1)}`,
    severity: rule.defaultSeverity,
    ruleId: rule.id,
    ruleName: rule.name,
    sheetName: sheet.name,
    excelRow: result.row.excelRow,
    code: getCellText(result.row, 'code'),
    name: getCellText(result.row, 'name'),
    field: result.field,
    currentValue:
      result.currentValue ?? (result.field === null ? '' : getCellText(result.row, result.field)),
    message: result.message ?? rule.message,
    suggestion: result.suggestion ?? rule.suggestion,
    relatedRows: result.relatedRows ?? [],
  }));
}

export function inspectWorkbook(
  workbook: WorkbookData,
  settingsOverride?: Partial<InspectionSettings>,
  rules: readonly RuleDefinition[] = RULES,
): InspectionResult {
  const settings = mergeInspectionSettings(settingsOverride);
  const enabledRules = rules.filter((rule) => settings.enabledRules[rule.id] ?? rule.enabled);
  const issues = workbook.sheets.flatMap((sheet) =>
    enabledRules.flatMap((rule) => runRuleForSheet(rule, sheet, settings)),
  );
  issues.sort((left, right) => {
    const severityDifference = SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity];
    if (severityDifference !== 0) return severityDifference;
    const sheetDifference = left.sheetName.localeCompare(right.sheetName, 'zh-CN');
    if (sheetDifference !== 0) return sheetDifference;
    if (left.excelRow !== right.excelRow) return left.excelRow - right.excelRow;
    return left.ruleId.localeCompare(right.ruleId);
  });

  return {
    issues,
    summary: {
      sheetCount: workbook.sheets.length,
      detailRowCount: workbook.sheets.reduce(
        (sum, sheet) =>
          sum + sheet.rows.filter(({ classification }) => classification.kind === 'detail').length,
        0,
      ),
      errorCount: issues.filter(({ severity }) => severity === 'error').length,
      warningCount: issues.filter(({ severity }) => severity === 'warning').length,
      infoCount: issues.filter(({ severity }) => severity === 'info').length,
    },
    enabledRuleIds: enabledRules.map(({ id }) => id),
  };
}

/** Backwards-compatible descriptive alias used by tests and non-worker callers. */
export const runRules = inspectWorkbook;
