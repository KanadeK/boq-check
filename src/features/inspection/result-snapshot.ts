import type { Issue, WorkbookData } from '../../domain';

export function createIssueWorkbookSnapshot(
  workbook: WorkbookData,
  issues: readonly Pick<Issue, 'sheetName' | 'excelRow'>[],
): WorkbookData {
  const rowsBySheet = new Map<string, Set<number>>();
  for (const issue of issues) {
    const rows = rowsBySheet.get(issue.sheetName) ?? new Set<number>();
    rows.add(issue.excelRow);
    rowsBySheet.set(issue.sheetName, rows);
  }

  return {
    ...workbook,
    sheets: workbook.sheets.map((sheet) => {
      const requiredRows = rowsBySheet.get(sheet.name);
      return {
        ...sheet,
        rows:
          requiredRows === undefined
            ? []
            : sheet.rows.filter(({ excelRow }) => requiredRows.has(excelRow)),
      };
    }),
  };
}
