import React, { useEffect, useState } from 'react';
import { ImagePlus, Loader2, QrCode, Save, Trash2, Upload } from 'lucide-react';
import type { GalleryCategory, GalleryPhoto, WebsiteSettings } from '../../types/models';
import {
  adminDeleteGalleryPhoto,
  adminSaveGalleryPhoto,
  adminSaveWebsiteSettings,
} from '../../lib/firestoreService';
import { uploadPublicMediaWithFallback } from '../../lib/firebase';
import { compressPublicImage } from '../../lib/utils';
import { SafeImage } from '../SafeImage';
import { useToast } from '../Toast';

interface AdminSiteAndGalleryViewProps {
  mode: 'settings' | 'gallery';
  settings: WebsiteSettings;
  gallery: GalleryPhoto[];
  onRefreshSite: () => Promise<void>;
}

export function AdminSiteAndGalleryView({
  mode,
  settings,
  gallery,
  onRefreshSite,
}: AdminSiteAndGalleryViewProps) {
  const { notify } = useToast();
  const [form, setForm] = useState<WebsiteSettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Gallery state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<GalleryCategory>('rafting');
  const [newCaption, setNewCaption] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setForm({ ...settings, ownerName: settings.ownerName || 'PREM SAGAR KUSHWAHA' });
  }, [settings]);

  const handleUploadSettingImage = async (
    field: 'heroImageUrl' | 'logoUrl' | 'customQrImageUrl',
    file?: File
  ) => {
    if (!file) return;
    setUploadingField(field);
    try {
      const compressed = await compressPublicImage(file);
      const url = await uploadPublicMediaWithFallback(file, 'site', compressed);
      setForm((prev) => ({ ...prev, [field]: url }));
      notify('Image uploaded. Click Save Website Settings to publish.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Image upload failed.', 'error');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await adminSaveWebsiteSettings(form);
      await onRefreshSite();
      notify('Website settings, contact details, and UPI config updated live.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save website settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadGalleryFile = async (file?: File) => {
    if (!file) return;
    setUploadingField('gallery');
    try {
      const compressed = await compressPublicImage(file);
      const url = await uploadPublicMediaWithFallback(file, 'gallery', compressed);
      setNewImageUrl(url);
      notify('Photo ready to publish to gallery.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to process photo.', 'error');
    } finally {
      setUploadingField(null);
    }
  };

  const handleAddGalleryPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newImageUrl.trim()) {
      notify('Please enter a title and upload or paste an image URL.', 'error');
      return;
    }
    if (newCategory === 'customer_experience' && !consentChecked) {
      notify('Customer experience photos require explicit customer permission confirmation.', 'error');
      return;
    }

    setSavingPhoto(true);
    try {
      await adminSaveGalleryPhoto({
        id: '',
        title: newTitle.trim(),
        category: newCategory,
        imageUrl: newImageUrl.trim(),
        caption: newCaption.trim(),
        customerConsentConfirmed: consentChecked,
        sortOrder: gallery.length + 1,
      });
      await onRefreshSite();
      setNewTitle('');
      setNewCaption('');
      setNewImageUrl('');
      notify('Photo published to gallery.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save gallery photo.', 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleDeleteGallery = async (photo: GalleryPhoto) => {
    if (photo.id.startsWith('default-')) {
      notify('Add your own Firestore gallery photos to override the initial starter photos.', 'info');
      return;
    }
    if (confirmDeleteId !== photo.id) {
      setConfirmDeleteId(photo.id);
      return;
    }
    try {
      await adminDeleteGalleryPhoto(photo.id);
      setConfirmDeleteId(null);
      await onRefreshSite();
      notify('Gallery photo removed.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  if (mode === 'gallery') {
    return (
      <div className="space-y-8">
        <form
          onSubmit={(e) => void handleAddGalleryPhoto(e)}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ImagePlus className="w-5 h-5 text-[#0B4F6C]" />
            <h2 className="font-display text-lg font-semibold text-slate-900">Upload New Gallery Photo</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Photo Title *</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Morning Rapids at Shivpuri"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category *</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as GalleryCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="rafting">River Rafting</option>
                <option value="bungee">Bungee Jumping</option>
                <option value="camping">Camping</option>
                <option value="yatra">Chardham & Yatra</option>
                <option value="ganga_aarti">Ganga Aarti</option>
                <option value="customer_experience">Customer Experience (Requires Permission)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Caption</label>
              <input
                type="text"
                value={newCaption}
                onChange={(e) => setNewCaption(e.target.value)}
                placeholder="Optional short caption"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#0B4F6C] border border-[#0B4F6C] rounded-lg hover:bg-[#0B4F6C] hover:text-white cursor-pointer">
              {uploadingField === 'gallery' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              Upload Image File
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => void handleUploadGalleryFile(e.target.files?.[0])}
              />
            </label>
            <input
              type="url"
              value={newImageUrl}
              onChange={(e) => setNewImageUrl(e.target.value)}
              placeholder="Or paste HTTPS image URL..."
              className="flex-1 min-w-[220px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="h-4 w-4 accent-[#0B4F6C]"
            />
            I confirm we hold rights or customer permission to publish this photograph publicly.
          </label>

          <button
            type="submit"
            disabled={savingPhoto}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-50 cursor-pointer"
          >
            {savingPhoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Publish to Gallery
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {gallery.map((photo) => (
            <div key={photo.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100">
                <SafeImage src={photo.imageUrl} alt={photo.title} className="w-full h-full object-cover" />
              </div>
              <div className="p-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] text-slate-500 capitalize">{photo.category.replace('_', ' ')}</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{photo.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteGallery(photo)}
                  aria-label={`Delete ${photo.title}`}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer shrink-0 flex items-center gap-1 ${
                    confirmDeleteId === photo.id
                      ? 'bg-rose-600 text-white'
                      : 'text-rose-600 border border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {confirmDeleteId === photo.id ? 'Confirm?' : ''}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-8">
      {/* Website Branding & Hero */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">Website Branding & Hero Content</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
            <input
              type="text"
              required
              value={form.businessName}
              onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Owner Name</label>
            <input
              type="text"
              required
              value={form.ownerName || ''}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              placeholder="PREM SAGAR KUSHWAHA"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Footer Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Hero Heading</label>
            <input
              type="text"
              required
              value={form.heroTitle}
              onChange={(e) => setForm({ ...form, heroTitle: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Hero Subheading</label>
            <input
              type="text"
              value={form.heroSubtitle}
              onChange={(e) => setForm({ ...form, heroSubtitle: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Top Announcement Banner (optional — leave empty to hide)
            </label>
            <input
              type="text"
              value={form.bannerText || ''}
              onChange={(e) => setForm({ ...form, bannerText: e.target.value })}
              placeholder="e.g. Chardham Yatra 2026 Bookings Open — Use code YATRA10"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {/* Hero & Logo Uploads */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">Hero Background Image</label>
            {form.heroImageUrl && (
              <div className="aspect-[16/9] rounded-lg overflow-hidden border border-slate-200">
                <SafeImage src={form.heroImageUrl} alt="Hero preview" className="w-full h-full object-cover" />
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B4F6C] border border-[#0B4F6C] rounded-lg cursor-pointer">
                {uploadingField === 'heroImageUrl' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Replace Hero Image
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUploadSettingImage('heroImageUrl', e.target.files?.[0])}
                />
              </label>
              <input
                type="text"
                value={form.heroImageUrl || ''}
                onChange={(e) => setForm({ ...form, heroImageUrl: e.target.value })}
                placeholder="Image URL"
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">Brand Logo (optional)</label>
            {form.logoUrl ? (
              <img
                src={form.logoUrl}
                alt="Logo preview"
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-lg object-cover border border-slate-200"
              />
            ) : (
              <div className="h-16 w-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-[11px] text-slate-400">
                No logo
              </div>
            )}
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer">
                {uploadingField === 'logoUrl' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                Upload Logo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUploadSettingImage('logoUrl', e.target.files?.[0])}
                />
              </label>
              {form.logoUrl && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, logoUrl: '' })}
                  className="px-3 py-2 text-xs text-red-600 border border-red-200 rounded-lg cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* UPI Payment Configuration */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <QrCode className="w-5 h-5 text-[#0B4F6C]" />
          <h2 className="font-display text-lg font-semibold text-slate-900">UPI Payment & QR Settings</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Business UPI ID (used to generate dynamic exact-amount QR)
            </label>
            <input
              type="text"
              value={form.upiId || ''}
              onChange={(e) => setForm({ ...form, upiId: e.target.value })}
              placeholder="e.g. riddhisiddhiyatra@okaxis"
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">UPI Payee Display Name</label>
            <input
              type="text"
              required
              value={form.upiDisplayName}
              onChange={(e) => setForm({ ...form, upiDisplayName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Advance Payment Percentage (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              value={form.advancePaymentPercent}
              onChange={(e) => setForm({ ...form, advancePaymentPercent: Number(e.target.value) || 0 })}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-800 pt-6 cursor-pointer">
            <input
              type="checkbox"
              checked={form.allowPartialPayment}
              onChange={(e) => setForm({ ...form, allowPartialPayment: e.target.checked })}
              className="h-4 w-4 accent-[#0B4F6C]"
            />
            Allow customers to choose Advance or Full payment
          </label>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Payment Instructions</label>
          <textarea
            rows={2}
            value={form.paymentInstructions || ''}
            onChange={(e) => setForm({ ...form, paymentInstructions: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer">
            {uploadingField === 'customQrImageUrl' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            Upload Optional Static Payment QR
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleUploadSettingImage('customQrImageUrl', e.target.files?.[0])}
            />
          </label>
          {form.customQrImageUrl && (
            <span className="text-xs text-emerald-700">Custom QR image configured</span>
          )}
        </div>
      </div>

      {/* Contact Information & Policies */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">Contact Details & Legal Policies</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">WhatsApp Number</label>
            <input
              type="tel"
              required
              value={form.whatsappNumber}
              onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value.replace(/\D/g, '') })}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Call Number</label>
            <input
              type="tel"
              required
              value={form.callNumber}
              onChange={(e) => setForm({ ...form, callNumber: e.target.value.replace(/\D/g, '') })}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Business Email</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Office Address</label>
          <input
            type="text"
            required
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">About Us Description</label>
          <textarea
            rows={3}
            value={form.aboutText || ''}
            onChange={(e) => setForm({ ...form, aboutText: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Cancellation & Refund Policy</label>
            <textarea
              rows={4}
              value={form.refundPolicy || ''}
              onChange={(e) => setForm({ ...form, refundPolicy: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Privacy Policy</label>
            <textarea
              rows={4}
              value={form.privacyPolicy || ''}
              onChange={(e) => setForm({ ...form, privacyPolicy: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Terms & Conditions</label>
            <textarea
              rows={4}
              value={form.termsPolicy || ''}
              onChange={(e) => setForm({ ...form, termsPolicy: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-50 cursor-pointer"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save Website & Payment Settings
        </button>
      </div>
    </form>
  );
}
