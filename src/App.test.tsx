import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const appTestState = vi.hoisted(() => ({
  forceValidFile: false,
  inspectReject: null as ((reason: Error) => void) | null,
}));

vi.mock('./features/upload/validation', () => ({
  MAX_FILE_SIZE_BYTES: 30 * 1024 * 1024,
  MAX_FILE_SIZE_LABEL: '30 MB',
  validateSelectedFile: () =>
    Promise.resolve(
      appTestState.forceValidFile
        ? { valid: true, code: 'ok', message: '文件校验通过。' }
        : {
            valid: false,
            code: 'extension',
            message: '仅支持 .xlsx 文件，请检查文件扩展名。',
          },
    ),
}));

vi.mock('./workers/client', () => ({
  InspectionWorkerClient: class {
    parse() {
      return Promise.resolve({
        fileName: '虚构清单.xlsx',
        fileSize: 4,
        sheets: [
          {
            name: '虚构清单',
            effectiveRowCount: 2,
            actualRowCount: 2,
            columnCount: 8,
            headerCandidate: {
              rowNumber: 1,
              score: 8,
              confidence: 1,
              matches: [
                { field: 'sequence', column: 1, header: '序号', alias: '序号', confidence: 1 },
                {
                  field: 'code',
                  column: 2,
                  header: '项目编码',
                  alias: '项目编码',
                  confidence: 1,
                },
                {
                  field: 'name',
                  column: 3,
                  header: '项目名称',
                  alias: '项目名称',
                  confidence: 1,
                },
                {
                  field: 'description',
                  column: 4,
                  header: '项目特征',
                  alias: '项目特征',
                  confidence: 1,
                },
                {
                  field: 'unit',
                  column: 5,
                  header: '计量单位',
                  alias: '计量单位',
                  confidence: 1,
                },
                {
                  field: 'quantity',
                  column: 6,
                  header: '工程量',
                  alias: '工程量',
                  confidence: 1,
                },
                {
                  field: 'unitPrice',
                  column: 7,
                  header: '综合单价',
                  alias: '综合单价',
                  confidence: 1,
                },
                {
                  field: 'amount',
                  column: 8,
                  header: '合价',
                  alias: '合价',
                  confidence: 1,
                },
              ],
            },
            scanRows: [
              [
                '序号',
                '项目编码',
                '项目名称',
                '项目特征',
                '计量单位',
                '工程量',
                '综合单价',
                '合价',
              ],
              ['1', '001', '示例项目', '虚构描述', 'm2', '1', '2', '2'],
            ],
          },
        ],
      });
    }

    inspect() {
      return new Promise<never>((_, reject) => {
        appTestState.inspectReject = reject;
      });
    }

    terminate() {
      const reject = appTestState.inspectReject;
      appTestState.inspectReject = null;
      reject?.(new Error('检查已取消。'));
    }
  },
}));

import App from './App';

afterEach(cleanup);
beforeEach(() => {
  appTestState.forceValidFile = false;
  appTestState.inspectReject = null;
});

describe('App upload validation', () => {
  it('拒绝非 XLSX 文件并停留在上传页', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { container } = render(<App />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('未找到文件输入框');

    await user.upload(
      input,
      new File(['not-an-excel-file'], '待检查清单.txt', { type: 'text/plain' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '仅支持 .xlsx 文件，请检查文件扩展名。',
    );
    expect(
      screen.getByRole('heading', { name: '上传清单，三分钟完成交付前体检。' }),
    ).toBeInTheDocument();
  });

  it('取消检查后忽略 Worker 拒绝回调并稳定回到上传页', async () => {
    appTestState.forceValidFile = true;
    const user = userEvent.setup();
    const { container } = render(<App />);
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('未找到文件输入框');

    await user.upload(
      input,
      new File(['mock'], '虚构清单.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );

    expect(
      await screen.findByRole('heading', { name: '确认工作表与字段映射' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /我已确认此工作表的字段映射/u }));
    await user.click(screen.getByRole('button', { name: '开始检查' }));
    expect(await screen.findByRole('heading', { name: '正在检查清单' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消检查' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '检查已取消，文件和临时结果已从内存清除。',
    );
    expect(
      screen.getByRole('heading', { name: '上传清单，三分钟完成交付前体检。' }),
    ).toBeInTheDocument();
  });
});
