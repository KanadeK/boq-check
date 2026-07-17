import type { InspectionResult, InspectionSettings, SheetMapping, WorkbookData } from '../domain';
import type { ParsedWorkbookMeta } from '../features/inspection/parser';

export interface ParseWorkbookRequest {
  readonly type: 'parse';
  readonly requestId: string;
  readonly fileName: string;
  readonly fileSize: number;
  readonly buffer: ArrayBuffer;
}

export interface InspectWorkbookRequest {
  readonly type: 'inspect';
  readonly requestId: string;
  readonly mappings: readonly SheetMapping[];
  readonly settings: InspectionSettings;
}

export type WorkerRequest = ParseWorkbookRequest | InspectWorkbookRequest;

export interface InspectionPayload {
  readonly workbook: WorkbookData;
  readonly result: InspectionResult;
  readonly durationMs: number;
}

export type WorkerPhase = 'reading' | 'mapping' | 'checking' | 'complete';

export interface WorkerProgressResponse {
  readonly type: 'progress';
  readonly requestId: string;
  readonly phase: WorkerPhase;
  readonly percent: number;
  readonly message: string;
}

export interface ParseSuccessResponse {
  readonly type: 'parse-success';
  readonly requestId: string;
  readonly meta: ParsedWorkbookMeta;
}

export interface InspectionSuccessResponse {
  readonly type: 'inspection-success';
  readonly requestId: string;
  readonly payload: InspectionPayload;
}

export interface WorkerErrorResponse {
  readonly type: 'error';
  readonly requestId: string;
  readonly message: string;
}

export type WorkerResponse =
  WorkerProgressResponse | ParseSuccessResponse | InspectionSuccessResponse | WorkerErrorResponse;

export type WorkerProgressHandler = (progress: WorkerProgressResponse) => void;
