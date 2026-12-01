import { fileTypeFromBuffer } from 'file-type';
import AdmZip from 'adm-zip';
import path from 'path';
import crypto from 'crypto';

export interface DetectedFileInfo {
  format: string;
  mime: string;
  extension: string;
  supported: boolean;
  isArchive: boolean;
  isPasswordProtected: boolean;
  reasonIfUnsupported?: string;
  conversionSuggestion?: string;
  sha256: string;
}

export interface SafeArchiveEntry {
  filename: string;
  buffer: Buffer;
  size: number;
}

const MAX_ARCHIVE_FILES = 50;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SINGLE_EXTRACTED_FILE = 15 * 1024 * 1024; // 15 MB

const UNSUPPORTED_SIGNATURES: Record<
  string,
  { reason: string; suggestion: string }
> = {
  exe: {
    reason: 'Executable binary files cannot contain extractable financial records and are blocked for security.',
    suggestion: 'Export financial data from the software into PDF, CSV, Excel (XLSX), or Tally XML.',
  },
  dll: {
    reason: 'System library binaries are not financial documents.',
    suggestion: 'Upload exported statements or reports in PDF, XLSX, CSV, or XML.',
  },
  mp4: {
    reason: 'Video files are not supported financial document formats.',
    suggestion: 'Take a high-resolution screenshot (PNG/JPG) or export the statement as PDF/CSV.',
  },
  mp3: {
    reason: 'Audio recordings are not structured financial documents.',
    suggestion: 'Upload invoices, receipts, or bank statements in PDF, DOCX, XLSX, or CSV.',
  },
  psd: {
    reason: 'Adobe Photoshop project files are layered design sources rather than standard financial records.',
    suggestion: 'Export the document as PNG, JPEG, or PDF before uploading.',
  },
  dmg: {
    reason: 'Disk image installers are not financial documents.',
    suggestion: 'Upload PDF, Excel, CSV, or image scans of your financial records.',
  },
};

export async function detectActualFileType(
  buffer: Buffer,
  originalFilename: string
): Promise<DetectedFileInfo> {
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const originalExt = path.extname(originalFilename).toLowerCase().replace('.', '');

  if (buffer.length === 0) {
    return {
      format: 'EMPTY',
      mime: 'application/x-empty',
      extension: originalExt,
      supported: false,
      isArchive: false,
      isPasswordProtected: false,
      reasonIfUnsupported: 'The uploaded file is 0 bytes (empty).',
      conversionSuggestion: 'Verify the file exported completely from your bank or accounting system and re-upload.',
      sha256,
    };
  }

  // 1. Magic-byte detection via file-type
  const magic = await fileTypeFromBuffer(buffer);
  const headText = buffer.subarray(0, 4096).toString('utf8');
  const headTrimmed = headText.trimStart();

  // Check executable / ELF / PE / Mach-O headers explicitly
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) // ELF
  ) {
    return {
      format: 'EXECUTABLE_BINARY',
      mime: 'application/x-executable',
      extension: originalExt || 'bin',
      supported: false,
      isArchive: false,
      isPasswordProtected: false,
      reasonIfUnsupported: UNSUPPORTED_SIGNATURES.exe.reason,
      conversionSuggestion: UNSUPPORTED_SIGNATURES.exe.suggestion,
      sha256,
    };
  }

  // PDF detection (magic %PDF-)
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-' || magic?.mime === 'application/pdf') {
    const rawStr = buffer.toString('latin1');
    const isEncrypted = /\/Encrypt\s+\d+\s+\d+\s+R/.test(rawStr) || /\/Encrypt\s*<</.test(rawStr);
    return {
      format: 'PDF',
      mime: 'application/pdf',
      extension: 'pdf',
      supported: true,
      isArchive: false,
      isPasswordProtected: isEncrypted,
      sha256,
    };
  }

  // Images (JPG, PNG, TIFF, BMP, WEBP)
  if (magic && ['image/jpeg', 'image/png', 'image/tiff', 'image/bmp', 'image/webp'].includes(magic.mime)) {
    return {
      format: magic.ext.toUpperCase(),
      mime: magic.mime,
      extension: magic.ext,
      supported: true,
      isArchive: false,
      isPasswordProtected: false,
      sha256,
    };
  }

  // ZIP-based Office formats (XLSX, DOCX, ODT, ODS, PPTX) or plain ZIP archive
  if (magic?.mime === 'application/zip' || (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04)) {
    try {
      const zip = new AdmZip(buffer);
      const entryNames = zip.getEntries().map((e) => e.entryName);
      if (entryNames.some((n) => n.startsWith('xl/'))) {
        return { format: 'XLSX', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
      }
      if (entryNames.some((n) => n.startsWith('word/'))) {
        return { format: 'DOCX', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: 'docx', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
      }
      if (entryNames.some((n) => n.startsWith('ppt/'))) {
        return { format: 'PPTX', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
      }
      const mimetypeEntry = zip.getEntry('mimetype');
      if (mimetypeEntry) {
        const mimeVal = mimetypeEntry.getData().toString('utf8').trim();
        if (mimeVal.includes('spreadsheet')) {
          return { format: 'ODS', mime: mimeVal, extension: 'ods', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
        }
        if (mimeVal.includes('text')) {
          return { format: 'ODT', mime: mimeVal, extension: 'odt', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
        }
      }
      return { format: 'ZIP', mime: 'application/zip', extension: 'zip', supported: true, isArchive: true, isPasswordProtected: false, sha256 };
    } catch {
      return {
        format: 'CORRUPTED_ZIP',
        mime: 'application/zip',
        extension: 'zip',
        supported: false,
        isArchive: false,
        isPasswordProtected: false,
        reasonIfUnsupported: 'Archive header is damaged or uses an unsupported encryption method.',
        conversionSuggestion: 'Re-create the ZIP archive with standard Deflate compression or upload the individual financial files directly.',
        sha256,
      };
    }
  }

  // Legacy OLE2 Compound Binary (XLS, DOC)
  if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
    if (originalExt === 'doc') {
      return { format: 'DOC', mime: 'application/msword', extension: 'doc', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    }
    return { format: 'XLS', mime: 'application/vnd.ms-excel', extension: 'xls', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  // Check explicitly banned / unsupported binary types detected by file-type
  if (magic) {
    const info = UNSUPPORTED_SIGNATURES[magic.ext];
    if (info) {
      return {
        format: magic.ext.toUpperCase(),
        mime: magic.mime,
        extension: magic.ext,
        supported: false,
        isArchive: false,
        isPasswordProtected: false,
        reasonIfUnsupported: info.reason,
        conversionSuggestion: info.suggestion,
        sha256,
      };
    }
    // Any other non-text binary
    if (!magic.mime.startsWith('text/') && magic.mime !== 'application/xml' && magic.mime !== 'application/json') {
      return {
        format: magic.ext.toUpperCase(),
        mime: magic.mime,
        extension: magic.ext,
        supported: false,
        isArchive: false,
        isPasswordProtected: false,
        reasonIfUnsupported: `Binary format "${magic.ext.toUpperCase()}" (${magic.mime}) is not a recognized financial document or ledger format.`,
        conversionSuggestion: 'Convert or export this file to PDF, CSV, XLSX, JSON, or PNG/JPG.',
        sha256,
      };
    }
  }

  // Verify buffer is reasonably text-readable (reject random unmapped binary blobs)
  let nonPrintable = 0;
  const sampleLen = Math.min(buffer.length, 2048);
  for (let i = 0; i < sampleLen; i++) {
    const b = buffer[i];
    if (b === 0 || (b < 0x09 && b !== 0x00) || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      nonPrintable++;
    }
  }
  if (nonPrintable > sampleLen * 0.1) {
    return {
      format: 'UNKNOWN_BINARY',
      mime: 'application/octet-stream',
      extension: originalExt || 'bin',
      supported: false,
      isArchive: false,
      isPasswordProtected: false,
      reasonIfUnsupported: 'File contains unrecognized binary data that does not match any financial document signature.',
      conversionSuggestion: 'Re-export from your banking portal or accounting software as PDF, CSV, XLSX, MT940, OFX, or CAMT.053.',
      sha256,
    };
  }

  // Text-based structured formats detection by content signature (NOT extension!)
  if (headTrimmed.startsWith('{\\rtf')) {
    return { format: 'RTF', mime: 'application/rtf', extension: 'rtf', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  if (/^OFXHEADER:/i.test(headTrimmed) || /<OFX>/i.test(headText)) {
    return { format: originalExt === 'qfx' ? 'QFX' : 'OFX', mime: 'application/x-ofx', extension: originalExt === 'qfx' ? 'qfx' : 'ofx', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  if (/^!Type:/im.test(headTrimmed)) {
    return { format: 'QIF', mime: 'application/x-qif', extension: 'qif', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  if (/:20:/.test(headText) && (/:25:/.test(headText) || /:60F:/.test(headText) || /:61:/.test(headText))) {
    return { format: 'MT940', mime: 'text/plain', extension: 'mt940', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  if (headTrimmed.startsWith('{') || headTrimmed.startsWith('[')) {
    try {
      JSON.parse(buffer.toString('utf8'));
      return { format: 'JSON', mime: 'application/json', extension: 'json', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    } catch {
      // fall through
    }
  }

  if (headTrimmed.startsWith('<')) {
    const lowerHead = headText.toLowerCase();
    if (lowerHead.includes('camt.053')) {
      return { format: 'CAMT.053', mime: 'application/xml', extension: 'xml', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    }
    if (lowerHead.includes('camt.054')) {
      return { format: 'CAMT.054', mime: 'application/xml', extension: 'xml', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    }
    if (lowerHead.includes('<tallymessage') || (lowerHead.includes('<envelope>') && lowerHead.includes('<voucher'))) {
      return { format: 'TALLY_XML', mime: 'application/xml', extension: 'xml', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    }
    if (lowerHead.includes('<html') || lowerHead.includes('<!doctype html')) {
      return { format: 'HTML', mime: 'text/html', extension: 'html', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
    }
    return { format: 'XML', mime: 'application/xml', extension: 'xml', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  // CSV vs TXT heuristic
  const lines = buffer.toString('utf8').split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 10);
  const commaConsistent =
    lines.length >= 2 &&
    lines.filter((l) => l.includes(',')).length >= Math.min(2, lines.length);
  if (commaConsistent || originalExt === 'csv') {
    return { format: 'CSV', mime: 'text/csv', extension: 'csv', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
  }

  return { format: 'TXT', mime: 'text/plain', extension: 'txt', supported: true, isArchive: false, isPasswordProtected: false, sha256 };
}

export function extractZipSafely(buffer: Buffer): SafeArchiveEntry[] {
  const zip = new AdmZip(buffer);
  const entries = zip.getEntries();

  if (entries.length > MAX_ARCHIVE_FILES) {
    throw new Error(`Archive contains ${entries.length} files, exceeding the security limit of ${MAX_ARCHIVE_FILES} files.`);
  }

  let totalUncompressed = 0;
  const extracted: SafeArchiveEntry[] = [];

  for (const entry of entries) {
    if (entry.isDirectory) continue;

    // Path traversal prevention
    const normalized = path.posix.normalize(entry.entryName.replace(/\\/g, '/'));
    if (normalized.startsWith('/') || normalized.startsWith('../') || normalized.includes('/../')) {
      throw new Error(`Security violation: unsafe archive path "${entry.entryName}" detected.`);
    }

    const uncompressedSize = entry.header.size || 0;
    if (uncompressedSize > MAX_SINGLE_EXTRACTED_FILE) {
      throw new Error(`Archive entry "${entry.entryName}" exceeds 15 MB individual file limit.`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
      throw new Error('Archive exceeds 50 MB decompression limit (potential zip bomb rejected).');
    }

    const data = entry.getData();
    if (data.length > MAX_SINGLE_EXTRACTED_FILE) {
      throw new Error(`Extracted file "${entry.entryName}" exceeded maximum size limit.`);
    }

    // Ignore macOS resource fork files
    const base = path.posix.basename(normalized);
    if (base.startsWith('._') || normalized.includes('__MACOSX/')) continue;

    extracted.push({
      filename: base,
      buffer: data,
      size: data.length,
    });
  }

  return extracted;
}
