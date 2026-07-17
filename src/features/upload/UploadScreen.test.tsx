import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UploadScreen, type UploadScreenProps } from './UploadScreen';

afterEach(cleanup);

function renderUpload(overrides: Partial<UploadScreenProps> = {}) {
  const props: UploadScreenProps = {
    busy: false,
    demoBusy: false,
    error: null,
    onSelectFile: vi.fn(),
    onLoadDemo: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
  const view = render(<UploadScreen {...props} />);
  return { ...view, props };
}

describe('UploadScreen', () => {
  it('显示上传错误，并允许重新选择文件', async () => {
    const user = userEvent.setup();
    const { container, props } = renderUpload({
      error: '仅支持 .xlsx 文件，请检查文件扩展名。',
    });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error('未找到文件输入框');

    expect(screen.getByRole('alert')).toHaveTextContent('仅支持 .xlsx 文件');

    const file = new File(['workbook'], '清单.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await user.upload(input, file);

    expect(props.onSelectFile).toHaveBeenCalledWith(file);
  });

  it('在忙碌状态禁用入口并忽略拖放文件', () => {
    const { container, props } = renderUpload({ busy: true });
    const file = new File(['workbook'], '清单.xlsx');
    const dropzone = screen.getByRole('group', { name: '拖拽或选择 Excel 文件' });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');

    const selectButton = screen.getByRole('button', { name: '选择文件' });
    expect(selectButton).toBeDisabled();
    expect(selectButton).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '加载演示清单' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '取消读取' })).toBeEnabled();
    expect(dropzone).toHaveAttribute('aria-disabled', 'true');
    expect(input).toBeDisabled();

    fireEvent.drop(dropzone, {
      dataTransfer: { files: { item: () => file } },
    });

    expect(props.onSelectFile).not.toHaveBeenCalled();
  });

  it('忙碌时允许用户取消读取', async () => {
    const user = userEvent.setup();
    const { props } = renderUpload({ busy: true });

    await user.click(screen.getByRole('button', { name: '取消读取' }));

    expect(props.onCancel).toHaveBeenCalledOnce();
  });

  it('单独标记演示清单加载状态', () => {
    renderUpload({ busy: true, demoBusy: true });

    const demoButton = screen.getByRole('button', { name: '加载演示清单' });
    expect(demoButton).toBeDisabled();
    expect(demoButton).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '选择文件' })).not.toHaveAttribute('aria-busy');
  });
});
