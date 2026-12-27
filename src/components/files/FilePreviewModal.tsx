import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileBox, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../../api/client';
import type { FileRecord } from '../../types/nexus';
import { formatBytes, formatDateTime, parseCsv } from '../../utils/format';
import { MarkdownRenderer } from '../common/MarkdownRenderer';
import { Modal } from '../common/Modal';
import { FormatBadge } from '../common/StatusBadge';

interface FilePreviewModalProps {
  file: FileRecord | null;
  onClose: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({ file, onClose }) => {
  const [textContent, setTextContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const ext = file?.ext.toUpperCase() ?? '';
  const isTextFormat = ext === 'TXT' || ext === 'MD' || ext === 'CSV';

  useEffect(() => {
    setZoomed(false);
    setTextContent('');
    setError(null);
    if (!file || !isTextFormat) return;

    let cancelled = false;
    setLoading(true);
    api.files
      .fetchPreviewText(file.id)
      .then((content) => {
        if (!cancelled) setTextContent(content);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load preview');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file, isTextFormat]);

  const csvRows = useMemo(() => {
    if (ext !== 'CSV' || !textContent) return [];
    return parseCsv(textContent);
  }, [ext, textContent]);

  if (!file) return null;

  const previewUrl = api.files.previewUrl(file.id);
  const downloadUrl = api.files.downloadUrl(file.id);

  return (
    <Modal
      isOpen={Boolean(file)}
      onClose={onClose}
      title={file.name}
      subtitle={`${file.ext} · ${formatBytes(file.sizeBytes)} · ${file.folderPath}`}
      maxWidthClass="max-w-4xl"
      testId="file-preview-modal"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated"
          >
            Close
          </button>
          <a
            href={downloadUrl}
            download={file.name}
            data-testid="preview-download-btn"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs nexus-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download file</span>
          </a>
        </>
      }
    >
      {ext === 'PDF' && (
        <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-base h-[65vh]">
          <iframe
            src={previewUrl}
            title={file.name}
            data-testid="preview-pdf-frame"
            className="w-full h-full border-0"
          />
        </div>
      )}

      {isTextFormat && loading && (
        <div className="py-12 text-center text-sm text-text-secondary">Loading preview...</div>
      )}

      {isTextFormat && error && (
        <div className="p-4 rounded-xl bg-danger/10 border border-danger/30 text-sm text-danger">
          {error}
        </div>
      )}

      {ext === 'TXT' && !loading && !error && (
        <pre
          data-testid="preview-txt-content"
          className="p-4 rounded-xl bg-void border border-[var(--border-subtle)] font-mono text-xs sm:text-sm text-text-primary whitespace-pre-wrap break-words max-h-[62vh] overflow-auto"
        >
          {textContent || '(Empty text file)'}
        </pre>
      )}

      {ext === 'MD' && !loading && !error && (
        <div
          data-testid="preview-md-content"
          className="p-5 rounded-xl bg-base/70 border border-[var(--border-subtle)] max-h-[62vh] overflow-auto"
        >
          <MarkdownRenderer content={textContent} emptyPlaceholder="(Empty Markdown file)" />
        </div>
      )}

      {ext === 'CSV' && !loading && !error && (
        <div
          data-testid="preview-csv-table"
          className="rounded-xl border border-[var(--border-subtle)] overflow-auto max-h-[62vh]"
        >
          {csvRows.length === 0 ? (
            <div className="p-6 text-sm text-text-secondary">Empty CSV file.</div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-elevated sticky top-0">
                <tr>
                  {csvRows[0].map((header, idx) => (
                    <th
                      key={idx}
                      className="px-3 py-2 font-mono font-semibold text-text-primary border-b border-[var(--border-subtle)]"
                    >
                      {header || `Column ${idx + 1}`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {csvRows.slice(1).map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="border-b last:border-b-0 border-[var(--border-subtle)] hover:bg-elevated/40"
                  >
                    {csvRows[0].map((_, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 text-text-secondary whitespace-nowrap">
                        {row[cIdx] ?? ''}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {(ext === 'PNG' || ext === 'JPG' || ext === 'JPEG') && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] text-text-secondary hover:text-text-primary hover:bg-elevated"
            >
              {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
              <span>{zoomed ? 'Fit to view' : 'Actual size'}</span>
            </button>
          </div>
          <div className="rounded-xl bg-void border border-[var(--border-subtle)] p-4 flex items-center justify-center max-h-[60vh] overflow-auto">
            <img
              src={previewUrl}
              alt={file.name}
              data-testid="preview-image"
              className={zoomed ? 'max-w-none' : 'max-h-[54vh] max-w-full object-contain rounded-lg'}
            />
          </div>
        </div>
      )}

      {ext === 'MP4' && (
        <div className="rounded-xl bg-void border border-[var(--border-subtle)] overflow-hidden">
          <video
            controls
            src={previewUrl}
            data-testid="preview-video"
            className="w-full max-h-[62vh]"
          />
        </div>
      )}

      {!file.previewable && (
        <div
          data-testid="preview-metadata-card"
          className="rounded-xl bg-base/70 border border-[var(--border-subtle)] p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5"
        >
          <div className="p-4 rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-glow)] text-accent shrink-0">
            <FileBox className="w-8 h-8" />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-base font-semibold text-text-primary break-all">{file.name}</h3>
              <FormatBadge ext={file.ext} />
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">
              This Office or archive format cannot be rendered natively inside the browser. Use Download to open it locally on your computer.
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 pt-2 text-xs">
              <div>
                <dt className="text-text-muted inline">Size: </dt>
                <dd className="text-text-primary font-mono inline">{formatBytes(file.sizeBytes)}</dd>
              </div>
              <div>
                <dt className="text-text-muted inline">Location: </dt>
                <dd className="text-text-primary inline">{file.folderPath}</dd>
              </div>
              <div>
                <dt className="text-text-muted inline">Uploaded: </dt>
                <dd className="text-text-primary inline">{formatDateTime(file.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-text-muted inline">MIME Type: </dt>
                <dd className="text-text-primary font-mono inline break-all">{file.mimeType}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </Modal>
  );
};
