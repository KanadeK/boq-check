import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_INSPECTION_SETTINGS,
  type BoQCell,
  type BoQRow,
  type InspectionSettings,
  type Issue,
} from '../../domain';
import type { InspectionPayload } from '../../workers/protocol';
import { ResultsScreen, type ResultsScreenProps } from './ResultsScreen';

afterEach(cleanup);

function cell(text: string): BoQCell {
  return {
    value: text,
    text,
    formula: null,
    formulaResultAvailable: true,
  };
}

function row(excelRow: number, code: string, name: string, unit = 'm³'): BoQRow {
  return {
    sheetName: excelRow === 20 ? '安装清单' : '建筑清单',
    excelRow,
    classification: { kind: 'detail', reason: 'code-present' },
    cells: {
      code: cell(code),
      name: cell(name),
      description: cell('测试项目特征'),
      unit: cell(unit),
      quantity: cell('10'),
      unitPrice: cell('100'),
      amount: cell('900'),
    },
  };
}

const ISSUES: readonly Issue[] = [
  {
    id: 'issue-error-amount',
    severity: 'error',
    ruleId: 'BQ008',
    ruleName: '行金额计算不一致',
    sheetName: '建筑清单',
    excelRow: 10,
    code: '010501001001',
    name: '金额异常项目',
    field: 'amount',
    currentValue: '900',
    message: '工程量与综合单价的乘积和合价不一致。',
    suggestion: '核对工程量、综合单价与合价。',
    relatedRows: [],
  },
  {
    id: 'issue-warning-code',
    severity: 'warning',
    ruleId: 'BQ003',
    ruleName: '项目编码缺失',
    sheetName: '建筑清单',
    excelRow: 7,
    code: '',
    name: '缺少编码项目',
    field: 'code',
    currentValue: '',
    message: '明细行的项目编码为空。',
    suggestion: '补充项目编码。',
    relatedRows: [],
  },
  {
    id: 'issue-info-text',
    severity: 'info',
    ruleId: 'BQ013',
    ruleName: '文本整洁性',
    sheetName: '建筑清单',
    excelRow: 16,
    code: '010801001001',
    name: '门窗安装',
    field: 'name',
    currentValue: ' 门窗安装 ',
    message: '文本中存在多余空白。',
    suggestion: '清理多余空白字符。',
    relatedRows: [],
  },
  {
    id: 'issue-error-negative',
    severity: 'error',
    ruleId: 'BQ006',
    ruleName: '数值为负',
    sheetName: '安装清单',
    excelRow: 20,
    code: '020101001001',
    name: '负工程量项目',
    field: 'quantity',
    currentValue: '-2',
    message: '工程量为负数。',
    suggestion: '核对负值是否符合业务含义。',
    relatedRows: [21],
  },
];

const PAYLOAD: InspectionPayload = {
  durationMs: 42,
  workbook: {
    fileName: '测试清单.xlsx',
    fileSize: 4096,
    sheets: [
      {
        name: '建筑清单',
        headerRow: 1,
        mapping: {
          sheetName: '建筑清单',
          headerRow: 1,
          fields: {},
          confidence: 1,
          confirmed: true,
        },
        rows: [
          row(7, '', '缺少编码项目'),
          row(10, '010501001001', '金额异常项目'),
          row(16, '010801001001', '门窗安装'),
        ],
      },
      {
        name: '安装清单',
        headerRow: 1,
        mapping: {
          sheetName: '安装清单',
          headerRow: 1,
          fields: {},
          confidence: 1,
          confirmed: true,
        },
        rows: [row(20, '020101001001', '负工程量项目', '项')],
      },
    ],
  },
  result: {
    issues: ISSUES,
    summary: {
      sheetCount: 2,
      detailRowCount: 4,
      errorCount: 2,
      warningCount: 1,
      infoCount: 1,
    },
    enabledRuleIds: ['BQ003', 'BQ006', 'BQ008', 'BQ013'],
  },
};

function renderResults(overrides: Partial<ResultsScreenProps> = {}) {
  const props: ResultsScreenProps = {
    fileName: '测试清单.xlsx',
    payload: PAYLOAD,
    settings: DEFAULT_INSPECTION_SETTINGS,
    error: null,
    onReinspect: vi.fn(),
    onChangeFile: vi.fn(),
    onExportXlsx: vi.fn().mockResolvedValue(undefined),
    onExportJson: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  render(<ResultsScreen {...props} />);
  return props;
}

describe('ResultsScreen', () => {
  it('真实零问题结果使用谨慎空态而不宣称清单完全正确', () => {
    renderResults({
      payload: {
        ...PAYLOAD,
        result: {
          issues: [],
          enabledRuleIds: PAYLOAD.result.enabledRuleIds,
          summary: {
            sheetCount: 2,
            detailRowCount: 4,
            errorCount: 0,
            warningCount: 0,
            infoCount: 0,
          },
        },
      },
    });

    expect(screen.getByText('未发现已启用规则范围内的问题')).toBeInTheDocument();
    expect(screen.queryByText('清单完全正确')).not.toBeInTheDocument();
  });

  it('支持严重等级、规则和工作表筛选', async () => {
    const user = userEvent.setup();
    renderResults();

    await user.selectOptions(screen.getByLabelText('严重等级'), 'error');
    expect(screen.getByText('当前显示 2 条，共检出 4 条。')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('检查规则'), 'BQ008');
    expect(screen.getByText('当前显示 1 条，共检出 4 条。')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('金额异常项目')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('工作表'), '安装清单');
    expect(screen.getByText('没有符合当前筛选的问题')).toBeInTheDocument();
  });

  it('可按具体编码搜索，并显示无结果空态', async () => {
    const user = userEvent.setup();
    renderResults();
    const search = screen.getByPlaceholderText('搜索编码、名称或问题内容');

    await user.type(search, '010801001001');
    expect(screen.getByText('当前显示 1 条，共检出 4 条。')).toBeInTheDocument();
    const matchedRow = within(screen.getByRole('table')).getByText('010801001001').closest('tr');
    expect(matchedRow).toHaveTextContent('门窗安装');

    await user.clear(search);
    await user.type(search, '不存在的编码');
    expect(screen.getByText('没有符合当前筛选的问题')).toBeInTheDocument();
    expect(screen.getByText('调整筛选条件或清除筛选后查看全部结果。')).toBeInTheDocument();
  });

  it('导出期间显示 loading 并禁用两个导出按钮', async () => {
    const user = userEvent.setup();
    let finishExport: (() => void) | undefined;
    const pendingExport = new Promise<void>((resolve) => {
      finishExport = resolve;
    });
    const onExportXlsx = vi.fn(() => pendingExport);
    renderResults({ onExportXlsx });

    const xlsxButton = screen.getByRole('button', { name: '导出 XLSX' });
    const jsonButton = screen.getByRole('button', { name: '导出 JSON' });
    await user.click(xlsxButton);

    expect(onExportXlsx).toHaveBeenCalledOnce();
    expect(xlsxButton).toBeDisabled();
    expect(xlsxButton).toHaveAttribute('aria-busy', 'true');
    expect(jsonButton).toBeDisabled();

    finishExport?.();
    await waitFor(() => expect(xlsxButton).toBeEnabled());
    expect(jsonButton).toBeEnabled();
  });

  it('导出失败时显示可恢复错误且不会留下未处理 Promise', async () => {
    const user = userEvent.setup();
    renderResults({
      onExportXlsx: vi.fn().mockRejectedValue(new Error('无法生成 XLSX 报告。')),
    });

    await user.click(screen.getByRole('button', { name: '导出 XLSX' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('无法生成 XLSX 报告。');
    expect(screen.getByRole('button', { name: '导出 XLSX' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '导出 JSON' })).toBeEnabled();
  });

  it('规则开关只更新草稿，并在重新检查时提交完整设置', async () => {
    const user = userEvent.setup();
    const onReinspect = vi.fn();
    renderResults({ onReinspect });

    await user.click(screen.getByText('规则与容差设置'));
    const ruleSwitch = screen.getByRole('checkbox', {
      name: /BQ003 项目编码缺失/,
    });
    expect(ruleSwitch).toBeChecked();
    await user.click(ruleSwitch);
    expect(ruleSwitch).not.toBeChecked();
    expect(onReinspect).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '应用并重新检查' }));

    expect(onReinspect).toHaveBeenCalledWith({
      ...DEFAULT_INSPECTION_SETTINGS,
      enabledRules: {
        ...DEFAULT_INSPECTION_SETTINGS.enabledRules,
        BQ003: false,
      },
    } satisfies InspectionSettings);
  });

  it('容差为空时提示错误并禁止重新检查', async () => {
    const user = userEvent.setup();
    const onReinspect = vi.fn();
    renderResults({ onReinspect });

    await user.click(screen.getByText('规则与容差设置'));
    await user.clear(screen.getByLabelText('固定金额容差（元）'));

    expect(screen.getByRole('alert')).toHaveTextContent(
      '固定金额容差必须是大于或等于 0 的有效数字。',
    );
    expect(screen.getByRole('button', { name: '应用并重新检查' })).toBeDisabled();
    expect(onReinspect).not.toHaveBeenCalled();
  });

  it('大结果集每页最多渲染 100 条并可翻页', async () => {
    const user = userEvent.setup();
    const firstIssue = ISSUES[0];
    if (!firstIssue) throw new Error('测试夹具必须至少包含一个问题。');
    const issues = Array.from({ length: 205 }, (_, index): Issue => ({
      ...firstIssue,
      id: `bulk-${String(index + 1)}`,
      excelRow: index + 2,
      code: `BULK-${String(index + 1).padStart(3, '0')}`,
      name: `批量问题 ${String(index + 1)}`,
    }));
    renderResults({
      payload: {
        ...PAYLOAD,
        result: {
          issues,
          enabledRuleIds: ['BQ008'],
          summary: {
            sheetCount: 1,
            detailRowCount: 205,
            errorCount: 205,
            warningCount: 0,
            infoCount: 0,
          },
        },
      },
    });

    expect(screen.getByText('筛选后 205 条，本页显示 100 条，共检出 205 条。')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 3 页，每页最多 100 条')).toBeInTheDocument();
    expect(screen.getAllByText('批量问题 1')).not.toHaveLength(0);
    expect(screen.queryByText('批量问题 101')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '下一页' }));

    expect(screen.getByText('第 2 / 3 页，每页最多 100 条')).toBeInTheDocument();
    expect(screen.queryByText('批量问题 1')).not.toBeInTheDocument();
    expect(screen.getAllByText('批量问题 101')).not.toHaveLength(0);
  });

  it('点击 Excel 行号打开详情抽屉并展示原行字段', async () => {
    const user = userEvent.setup();
    renderResults();
    const table = screen.getByRole('table');
    const codeCell = within(table).getByText('010501001001');
    const issueRow = codeCell.closest('tr');
    if (issueRow === null) throw new Error('未找到问题行');

    const rowButton = within(issueRow).getByRole('button', { name: '10' });
    await user.click(rowButton);

    const dialog = screen.getByRole('dialog', { name: 'BQ008 行金额计算不一致' });
    expect(within(dialog).getByText('建筑清单，Excel 第 10 行')).toBeInTheDocument();
    expect(within(dialog).getByText('金额异常项目')).toBeInTheDocument();
    expect(within(dialog).getAllByText('900')).not.toHaveLength(0);
    expect(within(dialog).getByRole('button', { name: '关闭问题详情' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowButton).toHaveFocus();
  });
});
