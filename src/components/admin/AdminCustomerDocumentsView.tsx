import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PrivateDocumentRecord, RentalPrivateDocumentRecord } from '../../types/models';
import { fetchAllPrivateDocumentsAdmin } from '../../lib/firestoreService';
import { fetchAllRentalPrivateDocumentsAdmin } from '../../lib/bikeRentalService';
import { getPrivateDocumentDownloadUrlAdmin } from '../../lib/firebase';
import { formatFileSize, formatFirestoreDate } from '../../lib/utils';
import { useToast } from '../Toast';

interface UnifiedDocumentItem {
  id: string;
  source: 'service' | 'bike_rental';
  bookingId: string;
  category: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  storagePath?: string;
  uploadedAt?: unknown;
}

const CATEGORY_LABELS: Record<string, string> = {
  id_proof: 'Customer ID Proof',
  driving_licence: 'Driving Licence',
  driving_licence_front: 'Driving Licence (Front)',
  driving_licence_back: 'Driving Licence (Back)',
  additional_id_proof: 'Additional ID Proof',
  customer_live_photo: 'Customer Live Photo',
  passport: 'Passport',
  medical_declaration: 'Medical Declaration',
  payment_proof: 'Payment Proof',
  other: 'Other Document',
};

export function AdminCustomerDocumentsView() {
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<UnifiedDocumentItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'service' | 'bike_rental'>('all');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<{
    item: UnifiedDocumentItem;
    resolvedUrl: string;
  } | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const [serviceDocs, rentalDocs] = await Promise.all([
        fetchAllPrivateDocumentsAdmin(),
        fetchAllRentalPrivateDocumentsAdmin(),
      ]);

      const merged: UnifiedDocumentItem[] = [
        ...serviceDocs.map((d: PrivateDocumentRecord) => ({
          id: `svc_${d.id}`,
          source: 'service' as const,
          bookingId: d.bookingId,
          category: d.category,
          fileName: d.fileName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes || 0,
          dataUrl: d.dataUrl,
          storagePath: d.storagePath,
          uploadedAt: d.createdAt,
        })),
        ...rentalDocs.map((d: RentalPrivateDocumentRecord) => ({
          id: `bike_${d.id}`,
          source: 'bike_rental' as const,
          bookingId: d.bookingId,
          category: d.category,
          fileName: d.fileName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes || 0,
          dataUrl: d.dataUrl,
          storagePath: d.storagePath,
          uploadedAt: d.createdAt,
        })),
      ];

      setItems(merged);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load private customer documents.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        item.bookingId.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, sourceFilter]);

  const openDocument = async (item: UnifiedDocumentItem) => {
    if (item.dataUrl) {
      setPreviewItem({ item, resolvedUrl: item.dataUrl });
      return;
    }
    if (!item.storagePath) {
      notify('This document has no stored preview or Storage path.', 'error');
      return;
    }
    setResolvingId(item.id);
    try {
      const signedUrl = await getPrivateDocumentDownloadUrlAdmin(item.storagePath);
      setPreviewItem({ item, resolvedUrl: signedUrl });
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Unable to fetch secure Storage URL for this document.',
        'error'
      );
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Security Notice Banner */}
      <div className="rounded-2xl bg-[#0B2545] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F5B700] text-[#0B2545] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#F5B700]">
              Restricted Admin-Only Vault
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
              Customer Private Documents ({items.length})
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Driving licences, ID proofs, and verification files uploaded across all services and bike rentals. Never exposed publicly.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadDocuments()}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Vault
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Booking ID (RSSC / RSBR), filename, or category..."
            className="w-full min-h-[42px] pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
          />
        </div>
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
          {(
            [
              { id: 'all', label: `All (${items.length})` },
              {
                id: 'service',
                label: `Services (${items.filter((i) => i.source === 'service').length})`,
              },
              {
                id: 'bike_rental',
                label: `Bike Rental (${items.filter((i) => i.source === 'bike_rental').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                sourceFilter === tab.id
                  ? 'bg-[#0B2545] text-[#F5B700]'
                  : 'text-slate-600 hover:text-[#0B2545]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Documents List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-12 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0B2545]" />
            Loading encrypted customer documents...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-[#0B2545]">No private customer documents found</p>
            <p className="text-xs text-slate-500">
              Driving licences and ID proofs uploaded during Scooty or Bike Rental bookings will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#EFF6FF] text-xs font-bold text-[#0B2545]">
                  <th className="py-3.5 px-4">Booking ID</th>
                  <th className="py-3.5 px-4">Document Type</th>
                  <th className="py-3.5 px-4">File Details</th>
                  <th className="py-3.5 px-4">Storage</th>
                  <th className="py-3.5 px-4">Uploaded</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => {
                  const isPdf = item.mimeType === 'application/pdf';
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFD] transition-colors">
                      <td className="py-3.5 px-4 font-mono-tabular text-xs font-bold text-[#0B2545] whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {item.source === 'bike_rental' && (
                            <Bike className="w-3.5 h-3.5 text-[#D99B16]" />
                          )}
                          {item.bookingId}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {CATEGORY_LABELS[item.category] || item.category}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2 min-w-0">
                          {isPdf ? (
                            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-blue-600 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0B2545] truncate max-w-[220px]">
                              {item.fileName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatFileSize(item.sizeBytes)} • {item.mimeType}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        {item.storagePath ? (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold text-[11px]">
                            Firebase Storage
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-semibold text-[11px]">
                            Firestore Vault
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {formatFirestoreDate(item.uploadedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={resolvingId === item.id}
                          onClick={() => void openDocument(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] disabled:opacity-60 cursor-pointer"
                        >
                          {resolvingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#F5B700]" />
                          )}
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Secure Lightbox */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[70] bg-[#071B33]/85 flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0B2545] truncate">
                  {previewItem.item.fileName}
                </p>
                <p className="text-[11px] text-slate-500">
                  {CATEGORY_LABELS[previewItem.item.category] || previewItem.item.category} •{' '}
                  {previewItem.item.bookingId} • {formatFileSize(previewItem.item.sizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewItem.resolvedUrl}
                  download={previewItem.item.fileName}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5B700] text-[#0B2545] text-xs font-bold hover:bg-[#ffca2c]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#071B33] flex items-center justify-center max-h-[75vh] overflow-auto">
              {previewItem.item.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewItem.resolvedUrl}
                  title={previewItem.item.fileName}
                  className="w-full h-[65vh] bg-white rounded-lg"
                />
              ) : (
                <img
                  src={previewItem.resolvedUrl}
                  alt={previewItem.item.fileName}
                  className="max-h-[68vh] w-auto object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
