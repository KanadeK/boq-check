import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FieldKey } from '../../domain';
import type { ParsedWorkbookMeta } from '../inspection/parser';
import { MappingScreen, type MappingScreenProps } from './MappingScreen';
import type { SheetMappingState } from './model';

afterEach(cleanup);

const HEADERS = [
  '序号',
  '项目编码',
  '项目名称',
  '项目特征',
  '计量单位',
  '工程量',
  '综合单价',
  '合价',
] as const;

const COMPLETE_FIELDS: Readonly<Record<FieldKey, number>> = {
  sequence: 1,
  code: 2,
  name: 3,
  description: 4,
  unit: 5,
  quantity: 6,
  unitPrice: 7,
  amount: 8,
};

const META: ParsedWorkbookMeta = {
  fileName: '待检查清单.xlsx',
  fileSize: 4096,
  sheets: [
    {
      name: '清单一',
      effectiveRowCount: 2,
      actualRowCount: 2,
      columnCount: 8,
      headerCandidate: null,
      scanRows: [HEADERS, ['1', '010101001001', '混凝土基础', 'C30', 'm³', '10', '680', '6800']],
    },
  ],
};

function makeState(
  fields: SheetMappingState['mapping']['fields'] = COMPLETE_FIELDS,
): SheetMappingState {
  return {
    selected: true,
    mapping: {
      sheetName: '清单一',
      headerRow: 1,
      fields,
      confidence: 0.96,
      confirmed: false,
    },
  };
}

function renderMapping(overrides: Partial<MappingScreenProps> = {}) {
  const props: MappingScreenProps = {
    meta: META,
    states: [makeState()],
    error: null,
    validationMessages: ['请确认 清单一 的字段映射。'],
    onChange: vi.fn(),
    onHeaderRowChange: vi.fn(),
    onFieldChange: vi.fn(),
    onBack: vi.fn(),
    onStart: vi.fn(),
    ...overrides,
  };
  render(<MappingScreen {...props} />);
  return props;
}

describe('MappingScreen', () => {
  it('允许把人工表头行设置到自动扫描的前 30 行之后', async () => {
    const user = userEvent.setup();
    const onHeaderRowChange = vi.fn();
    const firstSheet = META.sheets[0];
    if (!firstSheet) throw new Error('测试夹具必须至少包含一个工作表。');
    renderMapping({
      meta: {
        ...META,
        sheets: [
          {
            ...firstSheet,
            actualRowCount: 40,
            scanRows: Array.from({ length: 31 }, (_, index) => (index === 30 ? HEADERS : [])),
          },
        ],
      },
      onHeaderRowChange,
    });

    const input = screen.getByLabelText('清单一 表头行');
    await user.clear(input);
    await user.type(input, '31');

    expect(onHeaderRowChange).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({ actualRowCount: 40 }),
      31,
    );
  });

  it('检查错误单独提示且不会阻止映射有效时重试', () => {
    renderMapping({
      error: '检查线程异常终止，请重试。',
      validationMessages: [],
    });

    expect(screen.getByRole('alert')).toHaveTextContent('检查线程异常终止');
    expect(screen.getByRole('button', { name: '开始检查' })).toBeEnabled();
  });

  it('修改字段映射和表头行时回传准确位置', async () => {
    const user = userEvent.setup();
    const props = renderMapping();

    await user.selectOptions(screen.getByLabelText('清单一 项目编码'), '');
    expect(props.onFieldChange).toHaveBeenCalledWith(0, 'code', null);

    fireEvent.change(screen.getByLabelText('清单一 表头行'), {
      target: { value: '2' },
    });
    expect(props.onHeaderRowChange).toHaveBeenCalledWith(0, META.sheets[0], 2);
  });

  it('缺少必填字段时显示具体提示并阻止开始检查', async () => {
    const user = userEvent.setup();
    const fieldsWithoutCode: SheetMappingState['mapping']['fields'] = {
      sequence: 1,
      name: 3,
      description: 4,
      unit: 5,
      quantity: 6,
      unitPrice: 7,
      amount: 8,
    };
    const props = renderMapping({
      states: [makeState(fieldsWithoutCode)],
      validationMessages: ['清单一 仍有 1 个必填字段未映射。'],
    });

    expect(screen.getByRole('alert')).toHaveTextContent('缺少必填映射：项目编码');
    expect(screen.getByRole('checkbox', { name: /我已确认此工作表的字段映射/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: '开始检查' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('清单一 项目编码'), '2');
    expect(props.onFieldChange).toHaveBeenCalledWith(0, 'code', 2);
  });

  it('映射完整时允许确认并开始检查', async () => {
    const user = userEvent.setup();
    const props = renderMapping({ validationMessages: [] });

    await user.click(screen.getByRole('checkbox', { name: /我已确认此工作表的字段映射/ }));
    expect(props.onChange).toHaveBeenCalledWith(
      0,
      expect.objectContaining({
        mapping: expect.objectContaining({ confirmed: true }),
      }),
    );

    const startButton = screen.getByRole('button', { name: '开始检查' });
    expect(startButton).toBeEnabled();
    await user.click(startButton);
    expect(props.onStart).toHaveBeenCalledOnce();
  });
});
