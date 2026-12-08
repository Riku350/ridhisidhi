import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { HeroVideo } from '../../types/models';
import {
  adminDeleteHeroVideo,
  adminReorderHeroVideos,
  adminSaveHeroVideo,
  adminSetPrimaryHeroVideo,
} from '../../lib/firestoreService';
import {
  FIREBASE_PROJECT_ID,
  FIREBASE_STORAGE_BUCKET,
  deleteStorageObjectBestEffort,
  fetchStorageBucketStatus,
  formatStorageUploadError,
  formatUserFriendlyError,
  uploadPublicVideoWithProgress,
  type StorageBucketStatus,
  type VideoUploadController,
  type VideoUploadProgressInfo,
} from '../../lib/firebase';
import {
  formatFileSize,
  readVideoDurationSeconds,
  validateFileClientAndServer,
} from '../../lib/utils';
import { useToast } from '../Toast';

interface AdminVideoManagerProps {
  videos: HeroVideo[];
  onRefresh: () => Promise<void>;
}

export const AdminVideoManager: React.FC<AdminVideoManagerProps> = ({ videos, onRefresh }) => {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const uploadControllerRef = useRef<VideoUploadController | null>(null);

  const [storageStatus, setStorageStatus] = useState<StorageBucketStatus | null>(null);
  const [checkingStorage, setCheckingStorage] = useState(false);

  const [title, setTitle] = useState('');
  const [displayDurationSeconds, setDisplayDurationSeconds] = useState('0');
  const [activeOnUpload, setActiveOnUpload] = useState(true);
  const [primaryOnUpload, setPrimaryOnUpload] = useState(videos.length === 0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [bytesTransferred, setBytesTransferred] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [uploadPaused, setUploadPaused] = useState(false);
  const [uploadBackend, setUploadBackend] = useState<'firebase_storage' | 'server_storage' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [replacingVideo, setReplacingVideo] = useState<HeroVideo | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDuration, setEditDuration] = useState('0');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sortedVideos = [...videos].sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
  const activeCount = sortedVideos.filter((v) => v.active).length;

  const checkStorageBucket = async (forceRefresh = false) => {
    setCheckingStorage(true);
    try {
      const status = await fetchStorageBucketStatus(forceRefresh);
      setStorageStatus(status);
    } finally {
      setCheckingStorage(false);
    }
  };

  useEffect(() => {
    void checkStorageBucket(false);
  }, []);

  const resetUploadProgressState = () => {
    uploadControllerRef.current = null;
    setUploadProgress(0);
    setBytesTransferred(0);
    setTotalBytes(0);
    setUploadPaused(false);
    setUploadBackend(null);
  };

  const applyProgressUpdate = (info: VideoUploadProgressInfo) => {
    setUploadProgress(info.percent);
    setBytesTransferred(info.bytesTransferred);
    setTotalBytes(info.totalBytes);
    setUploadPaused(info.state === 'paused');
    setUploadBackend(info.backend);
  };

  const handleTogglePauseResume = () => {
    const controller = uploadControllerRef.current;
    if (!controller) return;
    if (uploadPaused) {
      controller.resume();
      setUploadPaused(false);
    } else {
      controller.pause();
      setUploadPaused(true);
    }
  };

  const handleCancelActiveUpload = () => {
    const controller = uploadControllerRef.current;
    if (!controller) return;
    controller.cancel();
  };

  const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    try {
      await validateFileClientAndServer(file, 'admin_video');
      setSelectedFile(file);
      if (!title.trim()) {
        const cleanBase = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setTitle(cleanBase.slice(0, 80) || 'Rishikesh Highlight Video');
      }
    } catch (err) {
      setSelectedFile(null);
      setUploadError(formatStorageUploadError(err));
    }
  };

  const handleUploadNewVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);

    if (!selectedFile) {
      setUploadError('Please select an MP4 or WEBM video file. Maximum file size allowed: 20 MB per file.');
      return;
    }
    if (title.trim().length < 2) {
      setUploadError('Please enter a descriptive video title (at least 2 characters).');
      return;
    }

    setUploading(true);
    setUploadProgress(1);
    setBytesTransferred(0);
    setTotalBytes(selectedFile.size);
    setUploadPaused(false);

    try {
      await validateFileClientAndServer(selectedFile, 'admin_video');
      const durationSeconds = await readVideoDurationSeconds(selectedFile);

      const { downloadUrl, storagePath, backend } = await uploadPublicVideoWithProgress(
        selectedFile,
        applyProgressUpdate,
        (controller) => {
          uploadControllerRef.current = controller;
        }
      );

      // Save ONLY metadata + URL in Firestore AFTER storage upload succeeds
      const parsedDisplayDuration = Math.max(0, Math.min(600, Number(displayDurationSeconds) || 0));
      const newVideoId = await adminSaveHeroVideo({
        title: title.trim(),
        videoUrl: downloadUrl,
        storagePath,
        mimeType: selectedFile.type === 'video/webm' ? 'video/webm' : 'video/mp4',
        sizeBytes: selectedFile.size,
        durationSeconds,
        displayDurationSeconds: parsedDisplayDuration,
        displayOrder: sortedVideos.length + 1,
        active: activeOnUpload,
        isHomepagePrimary: primaryOnUpload || sortedVideos.length === 0,
      });

      if (primaryOnUpload && sortedVideos.length > 0) {
        await adminSetPrimaryHeroVideo(newVideoId, [
          ...sortedVideos,
          {
            id: newVideoId,
            title: title.trim(),
            videoUrl: downloadUrl,
            storagePath,
            mimeType: selectedFile.type === 'video/webm' ? 'video/webm' : 'video/mp4',
            sizeBytes: selectedFile.size,
            durationSeconds,
            displayDurationSeconds: parsedDisplayDuration,
            displayOrder: sortedVideos.length + 1,
            active: activeOnUpload,
            isHomepagePrimary: true,
          },
        ]);
      }

      setTitle('');
      setDisplayDurationSeconds('0');
      setSelectedFile(null);
      setPrimaryOnUpload(false);
      await onRefresh();
      notify(
        backend === 'firebase_storage'
          ? 'Video uploaded to Firebase Storage and added to 24/7 homepage loop!'
          : 'Video uploaded securely and added to 24/7 homepage loop!',
        'success'
      );
    } catch (err) {
      const msg = formatStorageUploadError(err);
      setUploadError(msg);
      notify(msg, 'error');
    } finally {
      setUploading(false);
      resetUploadProgressState();
    }
  };

  const handleReplaceVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = replacingVideo;
    setReplacingVideo(null);
    if (!file || !target) return;

    setBusyId(target.id);
    setUploadProgress(1);
    setBytesTransferred(0);
    setTotalBytes(file.size);
    setUploadPaused(false);
    setUploadError(null);

    try {
      await validateFileClientAndServer(file, 'admin_video');
      const durationSeconds = await readVideoDurationSeconds(file);
      const { downloadUrl, storagePath } = await uploadPublicVideoWithProgress(
        file,
        applyProgressUpdate,
        (controller) => {
          uploadControllerRef.current = controller;
        }
      );

      const oldPath = target.storagePath;
      await adminSaveHeroVideo({
        ...target,
        videoUrl: downloadUrl,
        storagePath,
        mimeType: file.type === 'video/webm' ? 'video/webm' : 'video/mp4',
        sizeBytes: file.size,
        durationSeconds,
      });

      if (oldPath && oldPath !== storagePath) {
        await deleteStorageObjectBestEffort(oldPath);
      }

      await onRefresh();
      notify(`Replaced video for "${target.title}".`, 'success');
    } catch (err) {
      const msg = formatStorageUploadError(err);
      setUploadError(msg);
      notify(msg, 'error');
    } finally {
      setBusyId(null);
      resetUploadProgressState();
    }
  };

  const handleToggleActive = async (video: HeroVideo) => {
    setBusyId(video.id);
    try {
      await adminSaveHeroVideo({
        ...video,
        active: !video.active,
      });
      await onRefresh();
      notify(video.active ? 'Video paused from homepage loop.' : 'Video activated in homepage loop.', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to update video status.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetPrimary = async (video: HeroVideo) => {
    setBusyId(video.id);
    try {
      await adminSetPrimaryHeroVideo(video.id, sortedVideos);
      await onRefresh();
      notify(`"${video.title}" is now the primary homepage video.`, 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to set primary video.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedVideos.length) return;
    const nextOrder = [...sortedVideos];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setBusyId(moved.id);
    try {
      await adminReorderHeroVideos(nextOrder);
      await onRefresh();
      notify('Playlist display order updated.', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to reorder playlist.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveInlineEdit = async (video: HeroVideo) => {
    if (editTitle.trim().length < 2) {
      notify('Title must be at least 2 characters.', 'error');
      return;
    }
    setBusyId(video.id);
    try {
      await adminSaveHeroVideo({
        ...video,
        title: editTitle.trim(),
        displayDurationSeconds: Math.max(0, Math.min(600, Number(editDuration) || 0)),
      });
      setEditingId(null);
      await onRefresh();
      notify('Video settings saved.', 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to save video edits.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (video: HeroVideo) => {
    setBusyId(video.id);
    try {
      await adminDeleteHeroVideo(video.id, video.storagePath);
      setConfirmDeleteId(null);
      await onRefresh();
      notify(`Deleted "${video.title}".`, 'success');
    } catch (err) {
      notify(formatUserFriendlyError(err, 'Failed to delete video.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const isAnyUploadActive = uploading || (Boolean(busyId) && uploadProgress > 0);
  const firebaseConsoleStorageUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/storage`;

  return (
    <div className="space-y-6">
      {/* Header Status Strip */}
      <div className="rounded-3xl bg-gradient-to-r from-[#0B2545] via-[#133A6B] to-[#0B2545] p-6 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Video &amp; Background Management
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold">
              24/7 Looping Homepage Video System
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-sky-100 sm:text-sm">
              Upload MP4 or WEBM videos with resumable progress, pause/resume, and cancel controls. Maximum file size allowed: 20 MB per file. Active videos auto-play muted in a continuous loop with automatic Hero Banner fallback.
            </p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-right">
            <p className="text-[11px] uppercase tracking-wider text-sky-200">Live Playlist</p>
            <p className="font-display text-2xl font-extrabold text-[#F5B700]">
              {activeCount} Active
            </p>
            <p className="text-[11px] text-sky-100">
              {activeCount === 0 ? 'Showing Adaptive Hero Banner' : `${sortedVideos.length} total uploaded`}
            </p>
          </div>
        </div>
      </div>

      {/* Live Storage Bucket Health & Configuration Diagnostics */}
      {storageStatus && (
        <div
          className={`rounded-2xl border p-4 ${
            storageStatus.firebaseBucketExists
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : 'border-amber-200 bg-amber-50/80 text-amber-950'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  storageStatus.firebaseBucketExists
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 text-white'
                }`}
              >
                {storageStatus.firebaseBucketExists ? (
                  <Cloud className="h-4 w-4" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
              </div>
              <div className="space-y-1 text-xs">
                <p className="font-bold">
                  {storageStatus.firebaseBucketExists
                    ? `Firebase Cloud Storage Connected (${storageStatus.storageBucket || FIREBASE_STORAGE_BUCKET})`
                    : `Authorized App Video Storage Active — Firebase Bucket Not Enabled Yet (HTTP ${storageStatus.httpStatus || 404})`}
                </p>
                {storageStatus.firebaseBucketExists ? (
                  <p className="text-emerald-800">
                    Uploads stream directly to Firebase Cloud Storage using resumable uploads, and only video metadata + download URL are saved in Firestore.
                  </p>
                ) : (
                  <p className="text-amber-900/90 leading-relaxed">
                    Firebase bucket <span className="font-mono font-semibold">{storageStatus.storageBucket || FIREBASE_STORAGE_BUCKET}</span> returned 404 (not provisioned in Firebase Console yet), which previously caused <span className="font-mono font-semibold">storage/unknown</span>. Admin-authenticated resumable App Video Storage is automatically handling uploads, previews, and 24/7 homepage streaming right now. To switch to Firebase Cloud Storage anytime, enable Storage in Firebase Console and publish your <span className="font-mono">storage.rules</span>.
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!storageStatus.firebaseBucketExists && FIREBASE_PROJECT_ID && (
                <a
                  href={firebaseConsoleStorageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  Enable in Firebase Console
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                disabled={checkingStorage}
                onClick={() => void checkStorageBucket(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#0B2545] hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingStorage ? 'animate-spin' : ''}`} />
                Re-check Storage
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload New Video Form */}
      <form
        noValidate
        onSubmit={(e) => void handleUploadNewVideo(e)}
        className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-[#0B2545] flex items-center gap-2">
            <Upload className="h-5 w-5 text-[#D99B16]" />
            Upload New Background Video
          </h3>
          <span className="rounded-lg bg-[#EFF6FF] px-2.5 py-1 text-[11px] font-bold text-[#0B2545]">
            MP4 / WEBM • Maximum file size allowed: 20 MB per file.
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".mp4,.webm,video/mp4,video/webm"
          onChange={(e) => void handleSelectFile(e)}
          className="hidden"
          disabled={uploading}
        />

        <input
          ref={replaceInputRef}
          type="file"
          accept=".mp4,.webm,video/mp4,video/webm"
          onChange={(e) => void handleReplaceVideoFile(e)}
          className="hidden"
          disabled={uploading || Boolean(busyId)}
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Video File (MP4 / WEBM) *
            </label>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-slate-300 bg-[#F8FBFF] px-4 py-3 text-left transition hover:border-[#0B2545] hover:bg-[#EFF6FF] disabled:opacity-50"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-[#F5B700]">
                  <Film className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#0B2545]">
                    {selectedFile ? selectedFile.name : 'Choose MP4 or WEBM video'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {selectedFile
                      ? `${formatFileSize(selectedFile.size)} • Ready to upload`
                      : 'Maximum file size allowed: 20 MB per file.'}
                  </p>
                </div>
              </div>
              {selectedFile && <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />}
            </button>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Video Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Ganga Rafting & Rishikesh Aerial"
              maxLength={120}
              disabled={uploading}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm font-medium text-[#0B2545] outline-none focus:border-[#0B2545]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="mb-1.5 block text-xs font-bold text-slate-700">
              Display Duration (sec)
            </label>
            <input
              type="number"
              min={0}
              max={600}
              value={displayDurationSeconds}
              onChange={(e) => setDisplayDurationSeconds(e.target.value)}
              placeholder="0 = Full length"
              disabled={uploading}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm font-medium text-[#0B2545] outline-none focus:border-[#0B2545]"
            />
            <p className="mt-1 text-[10px] text-slate-500">0 = Play full video before next clip</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activeOnUpload}
                onChange={(e) => setActiveOnUpload(e.target.checked)}
                disabled={uploading}
                className="h-4 w-4 accent-[#0B2545]"
              />
              Activate immediately on homepage
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={primaryOnUpload}
                onChange={(e) => setPrimaryOnUpload(e.target.checked)}
                disabled={uploading}
                className="h-4 w-4 accent-[#D99B16]"
              />
              Set as Primary Homepage Video
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAnyUploadActive && uploadControllerRef.current && (
              <>
                <button
                  type="button"
                  onClick={handleTogglePauseResume}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  {uploadPaused ? (
                    <>
                      <Play className="h-4 w-4" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-4 w-4" />
                      Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCancelActiveUpload}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                >
                  <X className="h-4 w-4" />
                  Cancel
                </button>
              </>
            )}
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#0B2545] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#143d70] disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className={`h-4 w-4 text-[#F5B700] ${uploadPaused ? '' : 'animate-spin'}`} />
                  {uploadPaused ? `Paused (${uploadProgress}%)` : `Uploading ${uploadProgress}%`}
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 text-[#F5B700]" />
                  Upload Video to Loop
                </>
              )}
            </button>
          </div>
        </div>

        {isAnyUploadActive && (
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-[#F8FBFF] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#0B2545]">
              <span>
                {uploadPaused
                  ? 'Upload paused — click Resume to continue'
                  : uploadBackend === 'firebase_storage'
                    ? 'Uploading to Firebase Cloud Storage...'
                    : 'Uploading via Authorized Resumable Storage...'}
              </span>
              <span>
                {totalBytes > 0
                  ? `${formatFileSize(bytesTransferred)} / ${formatFileSize(totalBytes)} — ${uploadProgress}%`
                  : `${uploadProgress}%`}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  uploadPaused
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-[#0B2545] via-[#1C4D8C] to-[#F5B700]'
                }`}
                style={{ width: `${Math.max(4, uploadProgress)}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}
      </form>

      {/* Playlist Management Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-[#0B2545]">
            Homepage Video Playlist ({sortedVideos.length})
          </h3>
          <p className="text-xs text-slate-500">
            Primary video starts first; active clips loop continuously with smooth crossfades.
          </p>
        </div>

        {sortedVideos.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Film className="mx-auto h-10 w-10 text-slate-400" />
            <p className="mt-3 font-display text-base font-bold text-[#0B2545]">
              No homepage videos uploaded yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Your homepage currently displays the Adaptive Hero Banner image. Upload one or more MP4/WEBM clips (max 20 MB each) above to enable 24/7 looping video backgrounds.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sortedVideos.map((video, idx) => {
              const isBusy = busyId === video.id;
              const isEditing = editingId === video.id;
              return (
                <div
                  key={video.id}
                  className={`overflow-hidden rounded-3xl border bg-white shadow-xs transition ${
                    video.isHomepagePrimary
                      ? 'border-[#F5B700] ring-2 ring-[#F5B700]/25'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Video Preview */}
                  <div className="relative aspect-video bg-[#0B2545]">
                    <video
                      src={video.videoUrl}
                      muted
                      playsInline
                      controls
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
                      <span className="rounded-lg bg-[#0B2545]/85 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs">
                        #{idx + 1}
                      </span>
                      {video.isHomepagePrimary && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5B700] px-2.5 py-1 text-[11px] font-extrabold text-[#0B2545]">
                          <Star className="h-3 w-3 fill-current" />
                          Primary
                        </span>
                      )}
                      <span
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          video.active
                            ? 'bg-emerald-600/90 text-white'
                            : 'bg-slate-700/90 text-slate-200'
                        }`}
                      >
                        {video.active ? 'Active in Loop' : 'Inactive'}
                      </span>
                    </div>
                  </div>

                  {/* Metadata & Controls */}
                  <div className="p-4 space-y-3">
                    {isEditing ? (
                      <div className="space-y-2.5 rounded-2xl bg-[#F4F8FC] p-3">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-[#0B2545]"
                        />
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-slate-600">
                            Display Duration (sec, 0=full):
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={editDuration}
                            onChange={(e) => setEditDuration(e.target.value)}
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#0B2545]"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveInlineEdit(video)}
                            className="rounded-lg bg-[#0B2545] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="truncate font-display text-base font-bold text-[#0B2545]">
                            {video.title}
                          </h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {formatFileSize(video.sizeBytes)} •{' '}
                            {video.mimeType === 'video/webm' ? 'WEBM' : 'MP4'} •{' '}
                            {video.durationSeconds > 0 ? `${video.durationSeconds}s clip` : 'Auto duration'}
                            {video.displayDurationSeconds > 0
                              ? ` • Switch every ${video.displayDurationSeconds}s`
                              : ' • Plays full clip'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(video.id);
                            setEditTitle(video.title);
                            setEditDuration(String(video.displayDurationSeconds || 0));
                          }}
                          className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-[#0B2545] hover:bg-slate-50"
                        >
                          Edit
                        </button>
                      </div>
                    )}

                    {/* Action Toolbar */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(video)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                          video.active
                            ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {video.active ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {video.active ? 'Active' : 'Activate'}
                      </button>

                      {!video.isHomepagePrimary && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSetPrimary(video)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Set Primary
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setReplacingVideo(video);
                          replaceInputRef.current?.click();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0B2545] hover:bg-slate-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Replace
                      </button>

                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy || idx === 0}
                          onClick={() => void handleMove(idx, -1)}
                          className="rounded-lg border border-slate-200 p-2 text-[#0B2545] hover:bg-slate-50 disabled:opacity-40"
                          title="Move earlier in playlist"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || idx === sortedVideos.length - 1}
                          onClick={() => void handleMove(idx, 1)}
                          className="rounded-lg border border-slate-200 p-2 text-[#0B2545] hover:bg-slate-50 disabled:opacity-40"
                          title="Move later in playlist"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteId === video.id ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(video)}
                            className="rounded-lg bg-rose-600 px-2.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(video.id)}
                            className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                            title="Delete video"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
