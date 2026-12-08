import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  Plus,
  Save,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BannerDisplayMode, HeroBanner, ServiceItem, WebsiteSettings } from '../../types/models';
import { adminDeleteBanner, adminReorderBanners, adminSaveBanner } from '../../lib/firestoreService';
import { prepareBannerImageUpload, readImageDimensionsFromUrl } from '../../lib/utils';
import { useToast } from '../Toast';

interface AdminBannerManagerProps {
  banners: HeroBanner[];
  services: ServiceItem[];
  settings: WebsiteSettings;
  onRefresh: () => Promise<void>;
}

const DESTINATION_OPTIONS = [
  { value: 'services', label: 'Explore All Services' },
  { value: 'adventure', label: 'Adventure Activities' },
  { value: 'spiritual', label: 'Religious & Spiritual Travel' },
  { value: 'transport', label: 'Travel & Ticket Services' },
  { value: 'book', label: 'Open Booking Flow' },
  { value: 'gallery', label: 'Photo Gallery' },
  { value: 'track', label: 'My Booking / Track Booking' },
  { value: 'contact', label: 'Contact & Location' },
];

function createEmptyBanner(nextPriority: number, settings: WebsiteSettings): HeroBanner {
  return {
    id: `banner_${Date.now()}`,
    title: settings.heroTitle,
    subtitle: settings.heroSubtitle,
    buttonText: 'Explore Activities',
    buttonDestination: 'services',
    desktopImageUrl: '',
    desktopWidth: 1600,
    desktopHeight: 500,
    desktopAspectRatio: 3.2,
    mobileImageUrl: '',
    mobileWidth: undefined,
    mobileHeight: undefined,
    mobileAspectRatio: undefined,
    displayMode: 'fit_full',
    priority: nextPriority,
    active: true,
  };
}

export const AdminBannerManager: React.FC<AdminBannerManagerProps> = ({
  banners,
  services,
  settings,
  onRefresh,
}) => {
  const { notify } = useToast();
  const showToast = (variant: 'success' | 'error' | 'info', message: string) => notify(message, variant);
  const sortedBanners = useMemo(
    () => [...banners].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)),
    [banners]
  );

  const [editingBanner, setEditingBanner] = useState<HeroBanner | null>(null);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [uploadingDesktop, setUploadingDesktop] = useState(false);
  const [uploadingMobile, setUploadingMobile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [desktopUrlInput, setDesktopUrlInput] = useState('');
  const [mobileUrlInput, setMobileUrlInput] = useState('');

  const startNewBanner = () => {
    const nextPriority =
      sortedBanners.length > 0
        ? Math.max(...sortedBanners.map((b) => b.priority || 0)) + 1
        : 1;
    setEditingBanner(createEmptyBanner(nextPriority, settings));
    setDesktopUrlInput('');
    setMobileUrlInput('');
    setPreviewViewport('desktop');
  };

  const startEditBanner = (b: HeroBanner) => {
    setEditingBanner({ ...b });
    setDesktopUrlInput(b.desktopImageUrl.startsWith('http') ? b.desktopImageUrl : '');
    setMobileUrlInput(b.mobileImageUrl?.startsWith('http') ? b.mobileImageUrl : '');
    setPreviewViewport('desktop');
  };

  const handleDesktopFileUpload = async (file: File) => {
    if (!editingBanner) return;
    setUploadingDesktop(true);
    try {
      const detected = await prepareBannerImageUpload(file);
      setEditingBanner({
        ...editingBanner,
        desktopImageUrl: detected.dataUrl,
        desktopWidth: detected.width,
        desktopHeight: detected.height,
        desktopAspectRatio: detected.aspectRatio,
      });
      showToast(
        'success',
        `Desktop banner ready: ${detected.width} × ${detected.height}px (Ratio ${detected.aspectRatio}:1)`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to process desktop banner image.');
    } finally {
      setUploadingDesktop(false);
    }
  };

  const handleMobileFileUpload = async (file: File) => {
    if (!editingBanner) return;
    setUploadingMobile(true);
    try {
      const detected = await prepareBannerImageUpload(file);
      setEditingBanner({
        ...editingBanner,
        mobileImageUrl: detected.dataUrl,
        mobileWidth: detected.width,
        mobileHeight: detected.height,
        mobileAspectRatio: detected.aspectRatio,
      });
      showToast(
        'success',
        `Mobile banner ready: ${detected.width} × ${detected.height}px (Ratio ${detected.aspectRatio}:1)`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to process mobile banner image.');
    } finally {
      setUploadingMobile(false);
    }
  };

  const handleApplyExternalUrl = async (target: 'desktop' | 'mobile') => {
    if (!editingBanner) return;
    const rawUrl = (target === 'desktop' ? desktopUrlInput : mobileUrlInput).trim();
    if (!rawUrl || !(rawUrl.startsWith('https://') || rawUrl.startsWith('http://') || rawUrl.startsWith('/'))) {
      showToast('error', 'Enter a valid image URL starting with https:// or /');
      return;
    }
    try {
      const dims = await readImageDimensionsFromUrl(rawUrl);
      if (target === 'desktop') {
        setEditingBanner({
          ...editingBanner,
          desktopImageUrl: rawUrl,
          desktopWidth: dims.width,
          desktopHeight: dims.height,
          desktopAspectRatio: dims.aspectRatio,
        });
      } else {
        setEditingBanner({
          ...editingBanner,
          mobileImageUrl: rawUrl,
          mobileWidth: dims.width,
          mobileHeight: dims.height,
          mobileAspectRatio: dims.aspectRatio,
        });
      }
      showToast('success', `Detected ${dims.width} × ${dims.height}px automatically.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to detect image dimensions from URL.');
    }
  };

  const handleSave = async () => {
    if (!editingBanner) return;
    if (!editingBanner.desktopImageUrl) {
      showToast('error', 'Please upload a desktop banner image first.');
      return;
    }
    setSaving(true);
    try {
      await adminSaveBanner(editingBanner);
      await onRefresh();
      setEditingBanner(null);
      showToast('success', 'Hero banner saved and live on the homepage.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save banner.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (banner: HeroBanner) => {
    try {
      await adminSaveBanner({ ...banner, active: !banner.active });
      await onRefresh();
      showToast('success', banner.active ? 'Banner disabled.' : 'Banner enabled.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to update banner status.');
    }
  };

  const handleDelete = async (bannerId: string) => {
    try {
      await adminDeleteBanner(bannerId);
      await onRefresh();
      if (editingBanner?.id === bannerId) setEditingBanner(null);
      showToast('success', 'Banner deleted.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to delete banner.');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedBanners.length) return;
    const reordered = [...sortedBanners];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setReordering(true);
    try {
      await adminReorderBanners(reordered);
      await onRefresh();
      showToast('success', 'Banner priority order updated.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to reorder banners.');
    } finally {
      setReordering(false);
    }
  };

  const previewImg =
    previewViewport === 'mobile' && editingBanner?.mobileImageUrl
      ? editingBanner.mobileImageUrl
      : editingBanner?.desktopImageUrl;
  const previewW =
    previewViewport === 'mobile' && editingBanner?.mobileWidth
      ? editingBanner.mobileWidth
      : editingBanner?.desktopWidth || 1600;
  const previewH =
    previewViewport === 'mobile' && editingBanner?.mobileHeight
      ? editingBanner.mobileHeight
      : editingBanner?.desktopHeight || 900;

  return (
    <div className="space-y-6">
      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0B2545] flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#D99B16]" />
            <span>Adaptive Homepage Banner Manager</span>
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload any image size (1920×600, 1600×500, 1200×400, 1080×1080, 1080×1920, or custom). Natural dimensions and aspect ratio are auto-detected so banners never crop or stretch.
          </p>
        </div>
        <button
          type="button"
          onClick={startNewBanner}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-semibold hover:bg-[#123663] transition shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#F5B700]" />
          <span>Add New Banner</span>
        </button>
      </div>

      {/* Banner Editor + Live Desktop/Mobile Preview */}
      {editingBanner && (
        <div className="bg-white rounded-2xl border-2 border-[#0B2545]/20 p-5 sm:p-6 shadow-md space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B2545]">
                {banners.some((b) => b.id === editingBanner.id) ? 'Edit Banner' : 'Create New Adaptive Banner'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Detected Desktop Size:{' '}
                <strong className="text-[#0B2545] tabular-nums">
                  {editingBanner.desktopWidth} × {editingBanner.desktopHeight} px
                </strong>{' '}
                (Aspect Ratio{' '}
                <strong className="text-[#0B2545] tabular-nums">
                  {Number(editingBanner.desktopAspectRatio).toFixed(2)}:1
                </strong>
                )
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingBanner(null)}
              className="text-sm font-medium text-slate-500 hover:text-slate-800 px-3 py-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left Column: Uploads & Fields */}
            <div className="space-y-4">
              {/* Desktop Banner Upload */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-[#0B2545] flex items-center gap-1.5">
                    <Monitor className="w-4 h-4 text-[#D99B16]" />
                    <span>Desktop Banner Image (Any Size) *</span>
                  </label>
                  {editingBanner.desktopImageUrl && (
                    <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                      {editingBanner.desktopWidth} × {editingBanner.desktopHeight}px
                    </span>
                  )}
                </div>

                <label className="flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl border border-dashed border-[#0B2545]/30 bg-white hover:bg-[#EFF6FF] text-sm font-semibold text-[#0B2545] cursor-pointer transition">
                  {uploadingDesktop ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 text-[#D99B16]" />
                  )}
                  <span>
                    {editingBanner.desktopImageUrl ? 'Replace Desktop Image' : 'Upload Desktop Image'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleDesktopFileUpload(f);
                    }}
                  />
                </label>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={desktopUrlInput}
                    onChange={(e) => setDesktopUrlInput(e.target.value)}
                    placeholder="Or paste image URL (https://...)"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                  />
                  <button
                    type="button"
                    onClick={() => void handleApplyExternalUrl('desktop')}
                    className="px-3 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    Detect Size
                  </button>
                </div>
              </div>

              {/* Optional Mobile Banner Upload */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-[#0B2545] flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#D99B16]" />
                    <span>Optional Mobile Banner (Square / Portrait)</span>
                  </label>
                  {editingBanner.mobileImageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBanner({
                          ...editingBanner,
                          mobileImageUrl: '',
                          mobileWidth: undefined,
                          mobileHeight: undefined,
                          mobileAspectRatio: undefined,
                        })
                      }
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove Mobile Image
                    </button>
                  )}
                </div>

                <label className="flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-[#EFF6FF] text-xs font-semibold text-slate-700 cursor-pointer transition">
                  {uploadingMobile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 text-slate-500" />
                  )}
                  <span>
                    {editingBanner.mobileImageUrl
                      ? `Replace Mobile Banner (${editingBanner.mobileWidth}×${editingBanner.mobileHeight}px)`
                      : 'Upload Separate Mobile Image (Optional)'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleMobileFileUpload(f);
                    }}
                  />
                </label>
              </div>

              {/* Display Mode Selector */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Banner Display Mode
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        value: 'fit_full',
                        label: 'Fit Full (No Crop)',
                        desc: 'Shows 100% of any banner size cleanly',
                      },
                      {
                        value: 'natural_aspect',
                        label: 'Natural Aspect',
                        desc: 'Full width at exact natural height',
                      },
                      {
                        value: 'responsive_cover',
                        label: 'Cover Overlay',
                        desc: 'Edge-to-edge hero with text overlay',
                      },
                    ] as { value: BannerDisplayMode; label: string; desc: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() =>
                        setEditingBanner({ ...editingBanner, displayMode: mode.value })
                      }
                      className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                        editingBanner.displayMode === mode.value
                          ? 'border-[#0B2545] bg-[#EFF6FF] ring-2 ring-[#0B2545]/15'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#0B2545]">{mode.label}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{mode.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Banner Text & CTA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Banner Title
                  </label>
                  <input
                    type="text"
                    value={editingBanner.title || ''}
                    onChange={(e) => setEditingBanner({ ...editingBanner, title: e.target.value })}
                    placeholder="EXPLORE RISHIKESH WITH RIDDHI SIDDHI YATRA CLUB"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Banner Subtitle
                  </label>
                  <textarea
                    rows={2}
                    value={editingBanner.subtitle || ''}
                    onChange={(e) => setEditingBanner({ ...editingBanner, subtitle: e.target.value })}
                    placeholder="Adventure, Spirituality & Unforgettable Travel Experiences – All in One Place."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CTA Button Label
                  </label>
                  <input
                    type="text"
                    value={editingBanner.buttonText || ''}
                    onChange={(e) => setEditingBanner({ ...editingBanner, buttonText: e.target.value })}
                    placeholder="Explore Activities"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    CTA Button Destination
                  </label>
                  <select
                    value={editingBanner.buttonDestination || 'services'}
                    onChange={(e) =>
                      setEditingBanner({ ...editingBanner, buttonDestination: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                  >
                    <optgroup label="Website Sections">
                      {DESTINATION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Specific Services">
                      {services.map((s) => (
                        <option key={s.id} value={`service:${s.id}`}>
                          Service: {s.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Priority Order (1 = First)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={editingBanner.priority}
                    onChange={(e) =>
                      setEditingBanner({
                        ...editingBanner,
                        priority: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 w-full cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingBanner.active}
                      onChange={(e) => setEditingBanner({ ...editingBanner, active: e.target.checked })}
                      className="w-4 h-4 accent-[#0B2545]"
                    />
                    <span className="text-sm font-semibold text-slate-800">Active on Homepage</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Right Column: Live Desktop / Mobile Preview */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Live Preview Before Saving
                </span>
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('desktop')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      previewViewport === 'desktop'
                        ? 'bg-[#0B2545] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('mobile')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      previewViewport === 'mobile'
                        ? 'bg-[#0B2545] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 rounded-2xl border border-slate-200 bg-slate-100 p-4 flex items-center justify-center overflow-hidden">
                <div
                  className={`bg-[#071B33] text-white rounded-xl overflow-hidden shadow-lg transition-all ${
                    previewViewport === 'mobile' ? 'w-[280px]' : 'w-full'
                  }`}
                >
                  {previewImg ? (
                    editingBanner.displayMode === 'responsive_cover' ? (
                      <div className="relative min-h-[210px] flex items-end p-4">
                        <img
                          src={previewImg}
                          alt="Banner preview"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-[#0B2545]/55 to-transparent" />
                        <div className="relative z-10">
                          <p className="font-display font-bold text-sm leading-tight">
                            {editingBanner.title || settings.heroTitle}
                          </p>
                          <p className="text-[11px] text-slate-200 mt-1 line-clamp-2">
                            {editingBanner.subtitle || settings.heroSubtitle}
                          </p>
                          <span className="inline-block mt-2.5 px-3 py-1 rounded-lg bg-[#F5B700] text-[#0B2545] text-[11px] font-bold">
                            {editingBanner.buttonText || 'Explore Activities'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div
                          className="w-full bg-[#071B33] flex items-center justify-center"
                          style={
                            editingBanner.displayMode === 'natural_aspect'
                              ? undefined
                              : { aspectRatio: `${previewW} / ${previewH}`, maxHeight: '300px' }
                          }
                        >
                          <img
                            src={previewImg}
                            alt="Banner preview"
                            className={
                              editingBanner.displayMode === 'natural_aspect'
                                ? 'w-full h-auto block'
                                : 'w-full h-full max-h-[300px] object-contain block'
                            }
                          />
                        </div>
                        <div className="p-3.5 bg-[#0B2545] border-t border-white/10">
                          <p className="font-display font-bold text-xs sm:text-sm leading-tight">
                            {editingBanner.title || settings.heroTitle}
                          </p>
                          <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
                            {editingBanner.subtitle || settings.heroSubtitle}
                          </p>
                          <span className="inline-block mt-2.5 px-3 py-1 rounded-lg bg-[#F5B700] text-[#0B2545] text-[11px] font-bold">
                            {editingBanner.buttonText || 'Explore Activities'}
                          </span>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="h-56 flex flex-col items-center justify-center text-slate-400 p-6 text-center">
                      <ImageIcon className="w-10 h-10 mb-2 opacity-60" />
                      <p className="text-xs">Upload a banner image to preview it live</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingBanner(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || uploadingDesktop || uploadingMobile}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#123663] disabled:opacity-60 transition cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-[#F5B700]" />}
                  <span>Save Banner</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Existing Banners List */}
      <div className="space-y-3">
        {sortedBanners.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
            No custom banners configured yet. Click "Add New Banner" to upload your first banner.
          </div>
        ) : (
          sortedBanners.map((banner, index) => (
            <div
              key={banner.id}
              className={`bg-white rounded-2xl border p-4 shadow-xs flex flex-col md:flex-row gap-4 items-start md:items-center ${
                banner.active ? 'border-slate-200' : 'border-slate-200 opacity-70 bg-slate-50'
              }`}
            >
              {/* Adaptive Thumbnail (no distortion) */}
              <div className="w-full md:w-52 h-28 rounded-xl bg-[#071B33] overflow-hidden shrink-0 flex items-center justify-center border border-slate-200">
                <img
                  src={banner.desktopImageUrl}
                  alt={banner.title || 'Banner'}
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#0B2545] bg-[#EFF6FF] px-2 py-0.5 rounded-md tabular-nums">
                    Priority #{index + 1}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                      banner.active
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {banner.active ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Active
                      </>
                    ) : (
                      'Disabled'
                    )}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {banner.desktopWidth} × {banner.desktopHeight}px ({Number(banner.desktopAspectRatio).toFixed(2)}:1)
                  </span>
                  <span className="text-xs font-medium text-slate-600 capitalize">
                    • {banner.displayMode.replace('_', ' ')}
                  </span>
                  {banner.mobileImageUrl && (
                    <span className="text-xs font-medium text-[#0B2545]">
                      • Dedicated Mobile Banner
                    </span>
                  )}
                </div>

                <h4 className="font-display font-bold text-[#0B2545] text-sm sm:text-base truncate">
                  {banner.title || settings.heroTitle}
                </h4>
                <p className="text-xs text-slate-600 line-clamp-1">
                  {banner.subtitle || settings.heroSubtitle}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={index === 0 || reordering}
                  onClick={() => void handleMove(index, -1)}
                  title="Move up"
                  className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={index === sortedBanners.length - 1 || reordering}
                  onClick={() => void handleMove(index, 1)}
                  title="Move down"
                  className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleActive(banner)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {banner.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{banner.active ? 'Hide' : 'Show'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => startEditBanner(banner)}
                  className="px-3 py-2 rounded-lg bg-[#0B2545] text-white text-xs font-semibold hover:bg-[#123663] cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(banner.id)}
                  className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete banner"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
