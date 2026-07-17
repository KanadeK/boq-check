/// <reference lib="webworker" />

import type { LoadedWorkbook } from '../features/inspection/parser';
import { buildWorkbookData, loadWorkbook } from '../features/inspection/parser';
import { createIssueWorkbookSnapshot } from '../features/inspection/result-snapshot';
import { inspectWorkbook } from '../rules';
import type { WorkerRequest, WorkerResponse } from './protocol';

const workerScope: DedicatedWorkerGlobalScope = self as DedicatedWorkerGlobalScope;
let loadedWorkbook: LoadedWorkbook | null = null;

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  void handleRequest(event.data);
});

async function handleRequest(request: WorkerRequest): Promise<void> {
  try {
    if (request.type === 'parse') {
      progress(request.requestId, 'reading', 8, '正在读取工作簿结构');
      loadedWorkbook = await loadWorkbook(request.buffer, request.fileName, request.fileSize);
      progress(request.requestId, 'reading', 82, '正在识别工作表与表头');
      progress(request.requestId, 'complete', 100, '工作簿解析完成');
      post({
        type: 'parse-success',
        requestId: request.requestId,
        meta: loadedWorkbook.meta,
      });
      return;
    }

    if (loadedWorkbook === null) throw new Error('当前没有已解析的工作簿，请重新选择文件。');
    const startedAt = performance.now();
    progress(request.requestId, 'mapping', 18, '正在按确认的字段映射识别明细行');
    const workbook = buildWorkbookData(loadedWorkbook, request.mappings);
    progress(request.requestId, 'checking', 62, '正在执行已启用的检查规则');
    const result = inspectWorkbook(workbook, request.settings);
    const resultWorkbook = createIssueWorkbookSnapshot(workbook, result.issues);
    const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
    progress(request.requestId, 'complete', 100, '检查完成');
    post({
      type: 'inspection-success',
      requestId: request.requestId,
      payload: { workbook: resultWorkbook, result, durationMs },
    });
  } catch (error) {
    post({
      type: 'error',
      requestId: request.requestId,
      message: error instanceof Error ? error.message : '处理文件时发生未知错误。',
    });
  }
}

function progress(
  requestId: string,
  phase: 'reading' | 'mapping' | 'checking' | 'complete',
  percent: number,
  message: string,
): void {
  post({ type: 'progress', requestId, phase, percent, message });
}

function post(response: WorkerResponse): void {
  workerScope.postMessage(response);
}

export {};
