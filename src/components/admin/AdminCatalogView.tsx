import React, { useState } from 'react';
import {
  Database,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Offer,
  PricingUnit,
  ServiceCategory,
  ServiceFormType,
  ServiceItem,
  ServicePackage,
} from '../../types/models';
import {
  adminDeleteOffer,
  adminDeletePackage,
  adminDeleteService,
  adminInitializeCoreCatalog,
  adminSaveOffer,
  adminSavePackage,
  adminSaveService,
} from '../../lib/firestoreService';
import { uploadPublicMediaWithFallback } from '../../lib/firebase';
import { compressPublicImage, formatINR, pricingUnitLabel } from '../../lib/utils';
import { useToast } from '../Toast';

interface AdminCatalogViewProps {
  mode: 'services' | 'offers';
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  hasDbServices: boolean;
  onRefreshSite: () => Promise<void>;
}

function emptyService(): ServiceItem {
  return {
    id: '',
    slug: '',
    name: '',
    category: 'adventure',
    formType: 'standard',
    shortDescription: '',
    description: '',
    images: [],
    pricingUnit: 'per_person',
    basePrice: 0,
    priceConfigured: false,
    active: true,
    availableDates: [],
    timeSlots: ['09:00 AM', '11:30 AM'],
    maxDailyBookings: 25,
    instructions: '',
    safetyRequirements: '',
    minAge: 10,
    requiresIdProof: false,
    idRequirementReason: '',
    requiresDrivingLicence: false,
    requiresParticipantPhoto: false,
    itinerary: '',
    inclusions: [],
    exclusions: [],
    duration: '',
    location: 'Laxman Jhula, Rishikesh',
    videoUrl: '',
    bookingConditions: '',
    sortOrder: 20,
  };
}

function emptyPackage(serviceId: string): ServicePackage {
  return {
    id: '',
    serviceId,
    name: '',
    description: '',
    price: 0,
    additionalCharges: 0,
    pricingUnit: 'per_person',
    duration: '',
    inclusions: [],
    exclusions: [],
    active: true,
  };
}

function emptyOffer(): Offer {
  return {
    id: '',
    code: '',
    title: '',
    description: '',
    discountType: 'percentage',
    discountValue: 10,
    minBookingAmount: 0,
    applicableCategory: 'all',
    validUntil: '',
    active: true,
  };
}

export function AdminCatalogView({
  mode,
  services,
  packages,
  offers,
  hasDbServices,
  onRefreshSite,
}: AdminCatalogViewProps) {
  const { notify } = useToast();
  const [initializing, setInitializing] = useState(false);

  // Service editor state
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [datesText, setDatesText] = useState('');
  const [slotsText, setSlotsText] = useState('');
  const [inclusionsText, setInclusionsText] = useState('');
  const [exclusionsText, setExclusionsText] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [savingService, setSavingService] = useState(false);

  // Package editor state
  const [managingPackagesFor, setManagingPackagesFor] = useState<ServiceItem | null>(null);
  const [editingPkg, setEditingPkg] = useState<ServicePackage | null>(null);
  const [savingPkg, setSavingPkg] = useState(false);

  // Offer editor state
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
  const [savingOffer, setSavingOffer] = useState(false);

  // Inline two-step delete confirmation key (avoids blocked window.confirm in iframe)
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const handleInitCatalog = async () => {
    setInitializing(true);
    try {
      await adminInitializeCoreCatalog();
      await onRefreshSite();
      notify('Initialized all 12 core services in Firestore. You can now set prices and packages.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Catalog initialization failed.', 'error');
    } finally {
      setInitializing(false);
    }
  };

  const openServiceEditor = (svc?: ServiceItem) => {
    const target = svc ? { ...svc } : emptyService();
    setEditingService(target);
    setDatesText((target.availableDates || []).join(', '));
    setSlotsText((target.timeSlots || []).join(', '));
    setInclusionsText((target.inclusions || []).join('\n'));
    setExclusionsText((target.exclusions || []).join('\n'));
    setNewImageUrl('');
  };

  const handleUploadServicePhoto = async (file?: File) => {
    if (!file || !editingService) return;
    try {
      const compressed = await compressPublicImage(file);
      const url = await uploadPublicMediaWithFallback(file, 'services', compressed);
      setEditingService({
        ...editingService,
        images: [...(editingService.images || []), url].slice(0, 10),
      });
      notify('Service photo added.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to upload image.', 'error');
    }
  };

  const handleReplaceServicePhoto = async (idx: number, file?: File) => {
    if (!file || !editingService) return;
    try {
      const compressed = await compressPublicImage(file);
      const url = await uploadPublicMediaWithFallback(file, 'services', compressed);
      const updated = [...(editingService.images || [])];
      updated[idx] = url;
      setEditingService({
        ...editingService,
        images: updated,
      });
      notify('Service photo replaced.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to replace image.', 'error');
    }
  };

  const handleSetMainServicePhoto = (idx: number) => {
    if (!editingService || idx <= 0 || idx >= (editingService.images || []).length) return;
    const next = [...editingService.images];
    const [picked] = next.splice(idx, 1);
    next.unshift(picked);
    setEditingService({
      ...editingService,
      images: next,
    });
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingService) return;
    if (editingService.name.trim().length < 2) {
      notify('Service name is required.', 'error');
      return;
    }

    setSavingService(true);
    try {
      const slug =
        editingService.slug.trim() ||
        editingService.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      const toSave: ServiceItem = {
        ...editingService,
        id: editingService.id || slug,
        slug,
        availableDates: datesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        timeSlots: slotsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        inclusions: inclusionsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        exclusions: exclusionsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      await adminSaveService(toSave);
      await onRefreshSite();
      setEditingService(null);
      notify(`Saved "${toSave.name}" successfully.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save service.', 'error');
    } finally {
      setSavingService(false);
    }
  };

  const handleDeleteService = async (svc: ServiceItem) => {
    setConfirmDeleteKey(null);
    try {
      await adminDeleteService(svc.id);
      await onRefreshSite();
      notify(`Deleted "${svc.name}".`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete service.', 'error');
    }
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPkg) return;
    if (!hasDbServices) {
      notify('Initialize the core services in Firestore first before saving packages.', 'error');
      return;
    }
    if (editingPkg.name.trim().length < 2) {
      notify('Package name is required.', 'error');
      return;
    }

    setSavingPkg(true);
    try {
      await adminSavePackage(editingPkg);
      await onRefreshSite();
      setEditingPkg(null);
      notify(`Saved package "${editingPkg.name}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save package.', 'error');
    } finally {
      setSavingPkg(false);
    }
  };

  const handleDeletePackage = async (pkg: ServicePackage) => {
    setConfirmDeleteKey(null);
    try {
      await adminDeletePackage(pkg.id);
      await onRefreshSite();
      notify('Package deleted.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete package.', 'error');
    }
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOffer) return;
    if (editingOffer.code.trim().length < 3 || editingOffer.title.trim().length < 2) {
      notify('Offer code (min 3 characters) and title are required.', 'error');
      return;
    }
    setSavingOffer(true);
    try {
      await adminSaveOffer(editingOffer);
      await onRefreshSite();
      setEditingOffer(null);
      notify(`Offer ${editingOffer.code.toUpperCase()} saved.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save offer.', 'error');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleDeleteOffer = async (offer: Offer) => {
    setConfirmDeleteKey(null);
    try {
      await adminDeleteOffer(offer.id);
      await onRefreshSite();
      notify(`Offer ${offer.code} removed.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete offer.', 'error');
    }
  };

  if (mode === 'offers') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">Offers & Promo Codes</h2>
            <p className="text-xs text-slate-500 mt-1">
              Active offers automatically apply in the customer booking price calculator and live storefront banner.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditingOffer(emptyOffer())}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            Create Offer
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {offers.length === 0 ? (
            <div className="col-span-full bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No promotional offers created yet. Click &ldquo;Create Offer&rdquo; to publish your first discount code.
            </div>
          ) : (
            offers.map((offer) => (
              <div key={offer.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-sm font-bold text-[#0B4F6C] inline-flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5" />
                      {offer.code}
                    </span>
                    <span className={`text-xs font-medium ${offer.active ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {offer.active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <h3 className="font-semibold text-slate-900 mt-2">{offer.title}</h3>
                  {offer.description && <p className="text-xs text-slate-600 mt-1">{offer.description}</p>}
                  <p className="text-xs text-slate-500 mt-3 font-mono-tabular">
                    Discount:{' '}
                    <strong className="text-slate-900">
                      {offer.discountType === 'percentage'
                        ? `${offer.discountValue}%`
                        : formatINR(offer.discountValue)}
                    </strong>{' '}
                    · Min: {formatINR(offer.minBookingAmount)} · Scope: {offer.applicableCategory}
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingOffer({ ...offer })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  {confirmDeleteKey === `offer:${offer.id}` ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteOffer(offer)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="px-2 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(`offer:${offer.id}`)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Offer Editor Modal */}
        {editingOffer && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={(e) => void handleSaveOffer(e)}
              className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  {editingOffer.id ? 'Edit Offer' : 'Create Promotional Offer'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingOffer(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Promo Code *</label>
                  <input
                    type="text"
                    required
                    value={editingOffer.code}
                    onChange={(e) =>
                      setEditingOffer({ ...editingOffer, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })
                    }
                    placeholder="e.g. GANGA10"
                    maxLength={30}
                    className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category Scope</label>
                  <select
                    value={editingOffer.applicableCategory}
                    onChange={(e) =>
                      setEditingOffer({
                        ...editingOffer,
                        applicableCategory: e.target.value as Offer['applicableCategory'],
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">All Services</option>
                    <option value="adventure">Adventure Only</option>
                    <option value="spiritual">Spiritual & Yatra Only</option>
                    <option value="transport">Travel & Transport Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Offer Title *</label>
                <input
                  type="text"
                  required
                  value={editingOffer.title}
                  onChange={(e) => setEditingOffer({ ...editingOffer, title: e.target.value })}
                  placeholder="e.g. Early Bird Group Rafting Offer"
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingOffer.description || ''}
                  onChange={(e) => setEditingOffer({ ...editingOffer, description: e.target.value })}
                  maxLength={500}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Discount Type</label>
                  <select
                    value={editingOffer.discountType}
                    onChange={(e) =>
                      setEditingOffer({ ...editingOffer, discountType: e.target.value as 'percentage' | 'flat' })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="flat">Flat Amount (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Value *</label>
                  <input
                    type="number"
                    min={0}
                    value={editingOffer.discountValue}
                    onChange={(e) => setEditingOffer({ ...editingOffer, discountValue: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min Order (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingOffer.minBookingAmount}
                    onChange={(e) =>
                      setEditingOffer({ ...editingOffer, minBookingAmount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Valid Until (optional)</label>
                  <input
                    type="date"
                    value={editingOffer.validUntil || ''}
                    onChange={(e) => setEditingOffer({ ...editingOffer, validUntil: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingOffer.active}
                    onChange={(e) => setEditingOffer({ ...editingOffer, active: e.target.checked })}
                    className="h-4 w-4 accent-[#0B4F6C]"
                  />
                  Offer Active
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingOffer(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingOffer}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-50 cursor-pointer"
                >
                  {savingOffer ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Offer
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900">Services, Pricing & Packages</h2>
          <p className="text-xs text-slate-500 mt-1">
            All live customer pricing, packages, dates, time slots, and photos are controlled here.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!hasDbServices && (
            <button
              type="button"
              disabled={initializing}
              onClick={() => void handleInitCatalog()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937] disabled:opacity-60 cursor-pointer"
            >
              {initializing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
              Initialize 12 Core Services in Firestore
            </button>
          )}
          <button
            type="button"
            onClick={() => openServiceEditor()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add New Service
          </button>
        </div>
      </div>

      {!hasDbServices && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
          <strong>First-Time Setup Notice:</strong> Your Firestore database currently has no saved services yet, so the public site is showing structural templates without prices. Click <strong>Initialize 12 Core Services in Firestore</strong> above, then set your real business prices and packages for each activity.
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Base Rate</th>
                <th className="py-3 px-4 text-center">Packages</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {services.map((svc) => {
                const svcPkgs = packages.filter((p) => p.serviceId === svc.id);
                return (
                  <tr key={svc.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{svc.name}</p>
                      <p className="text-xs text-slate-500">{svc.duration || svc.formType}</p>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-600">{svc.category}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-xs whitespace-nowrap">
                      {svc.basePrice > 0 ? (
                        <span className="font-semibold text-slate-900">
                          {formatINR(svc.basePrice)} / {pricingUnitLabel(svc.pricingUnit)}
                        </span>
                      ) : (
                        <span className="text-amber-700">Set rate</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono-tabular text-xs">{svcPkgs.length}</td>
                    <td className="py-3 px-4 text-xs">
                      <span className={svc.active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {svc.active ? 'Active' : 'Hidden'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setManagingPackagesFor(svc)}
                          className="px-2.5 py-1.5 text-xs font-medium text-[#0B4F6C] border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          Packages ({svcPkgs.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => openServiceEditor(svc)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          Edit
                        </button>
                        {hasDbServices &&
                          (confirmDeleteKey === `service:${svc.id}` ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteService(svc)}
                                className="px-2 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="px-2 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(`service:${svc.id}`)}
                              className="p-1.5 text-red-600 border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                              aria-label={`Delete ${svc.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Service Editor Modal */}
      {editingService && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveService(e)}
            className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl"
          >
            <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingService.id ? `Edit ${editingService.name}` : 'Create New Service'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingService(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service Name *</label>
                  <input
                    type="text"
                    required
                    value={editingService.name}
                    onChange={(e) => setEditingService({ ...editingService, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={editingService.category}
                    onChange={(e) =>
                      setEditingService({ ...editingService, category: e.target.value as ServiceCategory })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="adventure">Adventure</option>
                    <option value="spiritual">Spiritual & Yatra</option>
                    <option value="transport">Travel & Transport</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Booking Form Type</label>
                  <select
                    value={editingService.formType}
                    onChange={(e) =>
                      setEditingService({ ...editingService, formType: e.target.value as ServiceFormType })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="standard">Standard</option>
                    <option value="scooty">Scooty Rental</option>
                    <option value="chardham">Chardham Yatra</option>
                    <option value="ticket">Train/Flight/Bus Ticket</option>
                    <option value="guide">Local Guide</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Base Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editingService.basePrice}
                    onChange={(e) =>
                      setEditingService({ ...editingService, basePrice: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Pricing Unit</label>
                  <select
                    value={editingService.pricingUnit}
                    onChange={(e) =>
                      setEditingService({ ...editingService, pricingUnit: e.target.value as PricingUnit })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="per_person">Per Person</option>
                    <option value="per_day">Per Day</option>
                    <option value="per_package">Per Package</option>
                    <option value="per_hour">Per Hour</option>
                    <option value="service_charge">Service Charge</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Duration</label>
                  <input
                    type="text"
                    value={editingService.duration}
                    onChange={(e) => setEditingService({ ...editingService, duration: e.target.value })}
                    placeholder="e.g. 3 Hours"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Location (shown on Service Details Page)
                  </label>
                  <input
                    type="text"
                    value={editingService.location || ''}
                    onChange={(e) => setEditingService({ ...editingService, location: e.target.value })}
                    placeholder="e.g. Shivpuri / Laxman Jhula, Rishikesh"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Service Video URL (optional MP4/WebM)
                  </label>
                  <input
                    type="url"
                    value={editingService.videoUrl || ''}
                    onChange={(e) => setEditingService({ ...editingService, videoUrl: e.target.value })}
                    placeholder="https://... (optional preview video)"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Short Description</label>
                <input
                  type="text"
                  value={editingService.shortDescription}
                  onChange={(e) => setEditingService({ ...editingService, shortDescription: e.target.value })}
                  maxLength={280}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Description</label>
                <textarea
                  rows={3}
                  value={editingService.description}
                  onChange={(e) => setEditingService({ ...editingService, description: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Min Age</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editingService.minAge}
                    onChange={(e) => setEditingService({ ...editingService, minAge: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Daily Booking Limit</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={editingService.maxDailyBookings}
                    onChange={(e) =>
                      setEditingService({ ...editingService, maxDailyBookings: Number(e.target.value) || 20 })
                    }
                    className="w-full px-3 py-2 font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2 pt-6 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingService.active}
                    onChange={(e) => setEditingService({ ...editingService, active: e.target.checked })}
                    className="h-4 w-4 accent-[#0B4F6C]"
                  />
                  <span className="text-sm font-medium text-slate-800">Active on Storefront</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Time Slots (comma separated)
                  </label>
                  <input
                    type="text"
                    value={slotsText}
                    onChange={(e) => setSlotsText(e.target.value)}
                    placeholder="08:00 AM, 10:30 AM, 02:00 PM"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Specific Available Dates (optional, YYYY-MM-DD comma separated)
                  </label>
                  <input
                    type="text"
                    value={datesText}
                    onChange={(e) => setDatesText(e.target.value)}
                    placeholder="Leave empty for open daily dates"
                    className="w-full px-3 py-2 font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Instructions</label>
                  <textarea
                    rows={2}
                    value={editingService.instructions}
                    onChange={(e) => setEditingService({ ...editingService, instructions: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Safety Requirements</label>
                  <textarea
                    rows={2}
                    value={editingService.safetyRequirements}
                    onChange={(e) => setEditingService({ ...editingService, safetyRequirements: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Itinerary</label>
                  <textarea
                    rows={2}
                    value={editingService.itinerary}
                    onChange={(e) => setEditingService({ ...editingService, itinerary: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Booking Conditions (shown on Service Details Page)
                  </label>
                  <textarea
                    rows={2}
                    value={editingService.bookingConditions || ''}
                    onChange={(e) =>
                      setEditingService({ ...editingService, bookingConditions: e.target.value })
                    }
                    placeholder="Reporting time, ID proof, weather & cancellation conditions..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Inclusions (1 per line)</label>
                  <textarea
                    rows={3}
                    value={inclusionsText}
                    onChange={(e) => setInclusionsText(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Exclusions (1 per line)</label>
                  <textarea
                    rows={3}
                    value={exclusionsText}
                    onChange={(e) => setExclusionsText(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Document Requirement Toggles */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-900">Document Requirements (Only collect when required)</p>
                <div className="flex flex-wrap gap-5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingService.requiresIdProof}
                      onChange={(e) => setEditingService({ ...editingService, requiresIdProof: e.target.checked })}
                      className="h-4 w-4 accent-[#0B4F6C]"
                    />
                    Require Government ID Proof
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingService.requiresDrivingLicence}
                      onChange={(e) =>
                        setEditingService({ ...editingService, requiresDrivingLicence: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#0B4F6C]"
                    />
                    Require Driving Licence
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingService.requiresParticipantPhoto}
                      onChange={(e) =>
                        setEditingService({ ...editingService, requiresParticipantPhoto: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#0B4F6C]"
                    />
                    Require Participant Photo
                  </label>
                </div>
                <input
                  type="text"
                  value={editingService.idRequirementReason}
                  onChange={(e) => setEditingService({ ...editingService, idRequirementReason: e.target.value })}
                  placeholder="Explain clearly to customers why ID or photo is collected"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>

              {/* Service Images (Main, Replace, Delete) */}
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-800">
                  Service Photos (up to 10) — First photo is Main Photo
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(editingService.images || []).map((img, i) => (
                    <div
                      key={`${img.slice(0, 24)}-${i}`}
                      className={`rounded-xl overflow-hidden border-2 bg-slate-50 ${
                        i === 0 ? 'border-[#F5B700]' : 'border-slate-200'
                      }`}
                    >
                      <div className="relative h-20 bg-slate-100">
                        <img src={img} alt="Service" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        {i === 0 && (
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-[#0B2545] text-[#F5B700] text-[10px] font-bold inline-flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            Main
                          </span>
                        )}
                      </div>
                      <div className="p-1 flex items-center justify-between gap-1 bg-white">
                        {i > 0 ? (
                          <button
                            type="button"
                            onClick={() => handleSetMainServicePhoto(i)}
                            className="px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Star className="w-2.5 h-2.5" />
                            Main
                          </button>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400 px-1">Cover</span>
                        )}
                        <div className="flex items-center gap-1">
                          <label className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer">
                            <RefreshCw className="w-2.5 h-2.5" />
                            Replace
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => void handleReplaceServicePhoto(i, e.target.files?.[0])}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingService({
                                ...editingService,
                                images: editingService.images.filter((_, idx) => idx !== i),
                              })
                            }
                            aria-label="Delete service photo"
                            className="w-5 h-5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0B4F6C] border border-[#0B4F6C] rounded-lg hover:bg-[#0B4F6C] hover:text-white cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUploadServicePhoto(e.target.files?.[0])}
                    />
                  </label>
                  <input
                    type="url"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Or paste HTTPS image URL..."
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newImageUrl.trim()) return;
                      setEditingService({
                        ...editingService,
                        images: [...(editingService.images || []), newImageUrl.trim()].slice(0, 10),
                      });
                      setNewImageUrl('');
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Add URL
                  </button>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-6 py-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingService(null)}
                className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingService}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-50 cursor-pointer"
              >
                {savingService ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Service
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Packages Manager Modal */}
      {managingPackagesFor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Packages for {managingPackagesFor.name}
                </h3>
                <p className="text-xs text-slate-500">Add or edit real ₹ tariffs for this service.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManagingPackagesFor(null);
                  setEditingPkg(null);
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {packages
                .filter((p) => p.serviceId === managingPackagesFor.id)
                .map((pkg) => (
                  <div
                    key={pkg.id}
                    className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-slate-900">
                        {pkg.name}{' '}
                        <span className="font-mono-tabular text-[#0B4F6C] ml-1">
                          {formatINR(pkg.price)} ({pricingUnitLabel(pkg.pricingUnit)})
                        </span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">{pkg.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingPkg({ ...pkg })}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                      >
                        Edit
                      </button>
                      {confirmDeleteKey === `pkg:${pkg.id}` ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeletePackage(pkg)}
                            className="px-2 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-2 py-1.5 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(`pkg:${pkg.id}`)}
                          className="p-1.5 text-red-600 border border-red-200 rounded-md cursor-pointer"
                          aria-label={`Delete ${pkg.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>

            {!editingPkg ? (
              <button
                type="button"
                onClick={() => setEditingPkg(emptyPackage(managingPackagesFor.id))}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Package
              </button>
            ) : (
              <form onSubmit={(e) => void handleSavePackage(e)} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <h4 className="text-xs font-semibold text-slate-900">
                  {editingPkg.id ? 'Edit Package' : 'New Package'}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Package Name *</label>
                    <input
                      type="text"
                      required
                      value={editingPkg.name}
                      onChange={(e) => setEditingPkg({ ...editingPkg, name: e.target.value })}
                      placeholder="e.g. Shivpuri 16 KM Rafting"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Duration</label>
                    <input
                      type="text"
                      value={editingPkg.duration || ''}
                      onChange={(e) => setEditingPkg({ ...editingPkg, duration: e.target.value })}
                      placeholder="e.g. 3 Hours"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Price (₹) *</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={editingPkg.price}
                      onChange={(e) => setEditingPkg({ ...editingPkg, price: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Additional Charges (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingPkg.additionalCharges}
                      onChange={(e) =>
                        setEditingPkg({ ...editingPkg, additionalCharges: Number(e.target.value) || 0 })
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Pricing Unit</label>
                    <select
                      value={editingPkg.pricingUnit}
                      onChange={(e) =>
                        setEditingPkg({ ...editingPkg, pricingUnit: e.target.value as PricingUnit })
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="per_person">Per Person</option>
                      <option value="per_day">Per Day</option>
                      <option value="per_package">Per Package</option>
                      <option value="per_hour">Per Hour</option>
                      <option value="service_charge">Service Charge</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingPkg.active}
                      onChange={(e) => setEditingPkg({ ...editingPkg, active: e.target.checked })}
                      className="h-4 w-4 accent-[#0B4F6C]"
                    />
                    Package Active
                  </label>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Description *</label>
                  <textarea
                    rows={2}
                    required
                    value={editingPkg.description}
                    onChange={(e) => setEditingPkg({ ...editingPkg, description: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPkg(null)}
                    className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPkg}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#0B4F6C] rounded-lg cursor-pointer"
                  >
                    {savingPkg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Save Package
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
