import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatFileSize } from '../lib/utils';

export interface UploadedFileSummary {
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  dataUrl?: string;
}

interface FileUploadFieldProps {
  label: string;
  hindiHint?: string;
  helperText?: string;
  required?: boolean;
  accept?: string;
  maxSizeMb?: number;
  value?: UploadedFileSummary | null;
  onSelectFile: (file: File) => Promise<void>;
  onRemove: () => void;
  uploadProgress?: number | null;
  disabled?: boolean;
}

export const FileUploadField: React.FC<FileUploadFieldProps> = ({
  label,
  hindiHint,
  helperText,
  required = false,
  accept = '.jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf',
  maxSizeMb = 20,
  value,
  onSelectFile,
  onRemove,
  uploadProgress = null,
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [localProgress, setLocalProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const effectiveProgress = uploadProgress !== null ? uploadProgress : processing ? localProgress : null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so re-selecting same filename triggers onChange
    e.target.value = '';
    if (!file) return;

    setError(null);
    setProcessing(true);
    setLocalProgress(25);
    try {
      const tick = window.setTimeout(() => setLocalProgress(68), 180);
      await onSelectFile(file);
      window.clearTimeout(tick);
      setLocalProgress(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed. Please try another file.');
    } finally {
      window.setTimeout(() => {
        setProcessing(false);
        setLocalProgress(0);
      }, 220);
    }
  };

  const triggerPicker = () => {
    if (disabled || processing) return;
    inputRef.current?.click();
  };

  const isImage = value?.mimeType?.startsWith('image/');

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label className="text-xs font-bold text-[#0B2545] sm:text-sm">
          {label}
          {hindiHint && <span className="ml-1.5 font-medium text-slate-500">({hindiHint})</span>}
          {required && <span className="ml-0.5 text-rose-600">*</span>}
        </label>
        <span className="rounded bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#0B2545]">
          Max {maxSizeMb} MB per file • JPG, PNG, WEBP, PDF
        </span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={handleFileChange}
        disabled={disabled || processing}
        className="hidden"
      />

      {!value ? (
        <button
          type="button"
          onClick={triggerPicker}
          disabled={disabled || processing}
          className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition ${
            error
              ? 'border-rose-300 bg-rose-50/70 hover:bg-rose-50'
              : 'border-slate-300 bg-[#F8FBFF] hover:border-[#0B2545] hover:bg-[#EFF6FF]'
          } disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {processing ? (
            <>
              <Loader2 className="h-6 w-6 animate-spin text-[#0B2545]" />
              <span className="text-sm font-bold text-[#0B2545]">
                Validating &amp; preparing file... {localProgress}%
              </span>
            </>
          ) : (
            <>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0B2545] text-[#F5B700] shadow-sm">
                <Upload className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-[#0B2545]">Tap to select file</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {helperText || `Maximum file size allowed: ${maxSizeMb} MB per file. (JPG, JPEG, PNG, WEBP, PDF)`}
                </p>
              </div>
            </>
          )}
        </button>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3">
          <div className="flex items-center gap-3">
            {isImage && value.dataUrl ? (
              <img
                src={value.dataUrl}
                alt={value.fileName}
                className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover bg-white"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-[#F5B700]">
                {isImage ? <ImageIcon className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[#0B2545]" title={value.fileName}>
                {value.fileName}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="font-semibold">{formatFileSize(value.sizeBytes)}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Validated &amp; ready
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={triggerPicker}
                disabled={disabled || processing}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-[#0B2545] hover:bg-slate-50 disabled:opacity-50"
                title="Replace file"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Replace</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  onRemove();
                }}
                disabled={disabled || processing}
                className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-white p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                title="Remove file"
                aria-label="Remove file"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {effectiveProgress !== null && effectiveProgress > 0 && (
        <div className="space-y-1">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0B2545] via-[#1B4B82] to-[#F5B700] transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(4, effectiveProgress))}%` }}
            />
          </div>
          <p className="text-right text-[11px] font-semibold text-[#0B2545]">
            Uploading securely... {effectiveProgress}%
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
