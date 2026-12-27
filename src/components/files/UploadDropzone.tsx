import React, { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { ALLOWED_FILE_EXTENSIONS } from '../../types/nexus';

interface UploadDropzoneProps {
  onUpload: (files: File[]) => Promise<void>;
  uploading?: boolean;
  targetLabel?: string;
}

const ACCEPT_ATTR = ALLOWED_FILE_EXTENSIONS.map((ext) => `.${ext.toLowerCase()}`).join(',');

export const UploadDropzone: React.FC<UploadDropzoneProps> = ({
  onUpload,
  uploading = false,
  targetLabel = 'current folder',
}) => {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    await onUpload(files);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <div
      data-testid="upload-dropzone"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-nexus border-2 border-dashed p-5 transition-all text-center ${
        dragging
          ? 'border-accent bg-[var(--accent-soft)] shadow-glow'
          : 'border-[var(--border-strong)] bg-base/40 hover:border-accent/60'
      }`}
    >
      <input
        ref={inputRef}
        data-testid="upload-input"
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        onChange={(e) => void handleFiles(e.target.files)}
        className="sr-only"
        id="nexus-file-upload-input"
      />
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 text-left">
          <div className="p-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-glow)] text-accent shrink-0">
            <UploadCloud className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-text-primary">
              {uploading ? 'Uploading files to local vault...' : `Drag & drop files into ${targetLabel}`}
            </div>
            <div className="mt-0.5 text-[11px] text-text-secondary">
              Supported: {ALLOWED_FILE_EXTENSIONS.join(', ')} (up to 100 MB per file)
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="upload-select-btn"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="shrink-0 px-4 py-2 rounded-lg text-xs nexus-btn-primary"
        >
          {uploading ? 'Uploading...' : 'Select files'}
        </button>
      </div>
    </div>
  );
};
