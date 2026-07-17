import { Unzip, UnzipInflate } from 'fflate';

const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_ENTRY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_MIN_SIZE = 22;
const MAX_ZIP_COMMENT_SIZE = 0xffff;

const STREAM_INPUT_CHUNK_BYTES = 4096;

export interface ArchiveExpansionLimits {
  readonly maxEntries: number;
  readonly maxEntryBytes: number;
  readonly maxTotalBytes: number;
}

const DEFAULT_ARCHIVE_LIMITS: ArchiveExpansionLimits = {
  maxEntries: 4096,
  maxEntryBytes: 64 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
};

export interface ZipArchiveStats {
  readonly entryCount: number;
  readonly totalCompressedBytes: number;
  readonly totalUncompressedBytes: number;
}

export function validateXlsxArchive(
  buffer: ArrayBuffer,
  limits: ArchiveExpansionLimits = DEFAULT_ARCHIVE_LIMITS,
): ZipArchiveStats {
  const declared = inspectXlsxCentralDirectory(buffer, limits);
  const actualUncompressedBytes = inspectActualExpansion(buffer, limits);
  return {
    entryCount: declared.entryCount,
    totalCompressedBytes: declared.totalCompressedBytes,
    totalUncompressedBytes: actualUncompressedBytes,
  };
}

export function inspectXlsxCentralDirectory(
  buffer: ArrayBuffer,
  limits: ArchiveExpansionLimits = DEFAULT_ARCHIVE_LIMITS,
): ZipArchiveStats {
  const view = new DataView(buffer);
  const endOffset = findEndOfCentralDirectory(view);
  if (endOffset < 0) {
    throw new Error('无法读取 XLSX 压缩目录。文件可能已损坏或不是有效的 .xlsx。');
  }

  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDirectoryDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralDirectorySize = view.getUint32(endOffset + 12, true);
  const centralDirectoryOffset = view.getUint32(endOffset + 16, true);

  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new Error('暂不支持分卷 XLSX 压缩包，请重新导出为单个 .xlsx 文件。');
  }
  if (
    entryCount === 0xffff ||
    centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    throw new Error('暂不支持 ZIP64 格式的 XLSX，请拆分工作簿后重新导出。');
  }
  if (entryCount > limits.maxEntries) {
    throw new Error(`XLSX 内部文件数量超过安全上限 ${String(limits.maxEntries)}，请拆分后检查。`);
  }

  const centralDirectoryEnd = centralDirectoryOffset + centralDirectorySize;
  if (
    centralDirectoryOffset > buffer.byteLength ||
    centralDirectoryEnd > buffer.byteLength ||
    centralDirectoryEnd > endOffset
  ) {
    throw new Error('XLSX 压缩目录位置无效，文件可能已损坏。');
  }

  let cursor = centralDirectoryOffset;
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (
      cursor + 46 > centralDirectoryEnd ||
      view.getUint32(cursor, true) !== CENTRAL_DIRECTORY_ENTRY_SIGNATURE
    ) {
      throw new Error('XLSX 压缩目录条目无效，文件可能已损坏。');
    }

    const flags = view.getUint16(cursor + 8, true);
    const compressedBytes = view.getUint32(cursor + 20, true);
    const uncompressedBytes = view.getUint32(cursor + 24, true);
    const fileNameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);

    if ((flags & 0x1) !== 0) {
      throw new Error('暂不支持受密码保护或加密的 XLSX 文件。');
    }
    if (compressedBytes === 0xffffffff || uncompressedBytes === 0xffffffff) {
      throw new Error('暂不支持包含 ZIP64 条目的 XLSX，请拆分工作簿后重新导出。');
    }
    if (uncompressedBytes > limits.maxEntryBytes) {
      throw new Error('XLSX 中存在解压后过大的内部文件，请拆分工作簿后检查。');
    }

    totalCompressedBytes += compressedBytes;
    totalUncompressedBytes += uncompressedBytes;
    if (totalUncompressedBytes > limits.maxTotalBytes) {
      throw new Error('XLSX 解压后总大小超过浏览器安全处理上限，请拆分工作簿后检查。');
    }

    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  if (cursor > centralDirectoryEnd) {
    throw new Error('XLSX 压缩目录长度无效，文件可能已损坏。');
  }

  return {
    entryCount,
    totalCompressedBytes,
    totalUncompressedBytes,
  };
}

function inspectActualExpansion(buffer: ArrayBuffer, limits: ArchiveExpansionLimits): number {
  let entryCount = 0;
  let totalBytes = 0;
  try {
    const unzipper = new Unzip((file) => {
      entryCount += 1;
      if (entryCount > limits.maxEntries) {
        throw new ArchiveLimitError(
          `XLSX 内部文件数量超过安全上限 ${String(limits.maxEntries)}，请拆分后检查。`,
        );
      }

      let entryBytes = 0;
      file.ondata = (error, chunk) => {
        if (error !== null) throw error;
        entryBytes += chunk.byteLength;
        totalBytes += chunk.byteLength;
        if (entryBytes > limits.maxEntryBytes) {
          throw new ArchiveLimitError('XLSX 中存在实际解压后过大的内部文件，请拆分工作簿后检查。');
        }
        if (totalBytes > limits.maxTotalBytes) {
          throw new ArchiveLimitError(
            'XLSX 实际解压后总大小超过浏览器安全处理上限，请拆分工作簿后检查。',
          );
        }
      };
      file.start();
    });
    unzipper.register(UnzipInflate);

    const bytes = new Uint8Array(buffer);
    for (let offset = 0; offset < bytes.byteLength; offset += STREAM_INPUT_CHUNK_BYTES) {
      const end = Math.min(bytes.byteLength, offset + STREAM_INPUT_CHUNK_BYTES);
      unzipper.push(bytes.subarray(offset, end), end === bytes.byteLength);
    }
  } catch (error) {
    if (error instanceof ArchiveLimitError) throw error;
    throw new Error('XLSX 压缩数据无法安全解压，文件可能已损坏或格式不受支持。', {
      cause: error,
    });
  }
  return totalBytes;
}

class ArchiveLimitError extends Error {}

function findEndOfCentralDirectory(view: DataView): number {
  const lastPossibleOffset = view.byteLength - END_OF_CENTRAL_DIRECTORY_MIN_SIZE;
  const firstPossibleOffset = Math.max(0, lastPossibleOffset - MAX_ZIP_COMMENT_SIZE);
  for (let offset = lastPossibleOffset; offset >= firstPossibleOffset; offset -= 1) {
    if (view.getUint32(offset, true) !== END_OF_CENTRAL_DIRECTORY_SIGNATURE) continue;
    const commentLength = view.getUint16(offset + 20, true);
    if (offset + END_OF_CENTRAL_DIRECTORY_MIN_SIZE + commentLength === view.byteLength) {
      return offset;
    }
  }
  return -1;
}
