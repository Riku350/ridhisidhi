import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowRight,
  Check,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Search,
} from 'lucide-react';
import type { WebsiteSettings } from '../types/models';
import { OFFICIAL_LOCATION } from '../lib/defaults';
import { buildTelLink, buildWhatsAppLink } from '../lib/utils';

interface LocationVisitSectionProps {
  settings: WebsiteSettings;
  variant?: 'home' | 'contact';
  onOpenTrackBooking?: () => void;
}

interface ResolvedLatLng {
  lat: number;
  lng: number;
}

// Transient in-memory session state only (never persisted to storage/database)
// Prevents duplicate Geocoding API calls across StrictMode remounts and page navigation
let sessionResolvedCoords: ResolvedLatLng | null = null;
let sessionGeocodeFailed = false;
let inFlightGeocode: Promise<ResolvedLatLng | null> | null = null;

function isQuotaError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return (
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('QuotaExceeded') ||
    text.includes('429')
  );
}

interface VerifiedMapCanvasProps {
  businessName: string;
}

function VerifiedMapCanvas({ businessName }: VerifiedMapCanvasProps) {
  const geocodingLib = useMapsLibrary('geocoding');
  const [coords, setCoords] = useState<ResolvedLatLng | null>(sessionResolvedCoords);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    sessionResolvedCoords ? 'ready' : sessionGeocodeFailed ? 'error' : 'loading'
  );
  const [infoOpen, setInfoOpen] = useState(true);
  const [markerRef, marker] = useAdvancedMarkerRef();

  useEffect(() => {
    if (sessionResolvedCoords) {
      setCoords(sessionResolvedCoords);
      setStatus('ready');
      return;
    }
    if (sessionGeocodeFailed || !geocodingLib) {
      return;
    }

    let cancelled = false;

    const runGeocode = async (): Promise<ResolvedLatLng | null> => {
      const geocoder = new geocodingLib.Geocoder();
      try {
        const res = await geocoder.geocode({
          address: OFFICIAL_LOCATION.plusCodeQuery,
          region: 'IN',
        });
        const loc = res.results?.[0]?.geometry?.location;
        if (loc) {
          return { lat: loc.lat(), lng: loc.lng() };
        }
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          throw err;
        }
        // Only try full street address if Plus Code lookup returned zero results / non-quota error
        const errText = err instanceof Error ? err.message : String(err ?? '');
        if (!errText.includes('ZERO_RESULTS')) {
          throw err;
        }
      }

      const fallbackRes = await geocoder.geocode({
        address: OFFICIAL_LOCATION.geocodeFallbackQuery,
        region: 'IN',
      });
      const fallbackLoc = fallbackRes.results?.[0]?.geometry?.location;
      if (fallbackLoc) {
        return { lat: fallbackLoc.lat(), lng: fallbackLoc.lng() };
      }
      return null;
    };

    if (!inFlightGeocode) {
      inFlightGeocode = runGeocode();
    }

    inFlightGeocode
      .then((resolved) => {
        if (resolved) {
          sessionResolvedCoords = resolved;
          if (!cancelled) {
            setCoords(resolved);
            setStatus('ready');
          }
        } else {
          sessionGeocodeFailed = true;
          if (!cancelled) {
            setStatus('error');
          }
        }
      })
      .catch((err) => {
        sessionGeocodeFailed = true;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!cancelled) {
          setStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [geocodingLib]);

  if (status === 'loading') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#F4F8FC] text-[#0B2545] px-6 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#D99B16]" />
        <div>
          <p className="font-display font-bold text-sm">Loading Interactive Google Map</p>
          <p className="text-xs text-slate-500 mt-0.5">{OFFICIAL_LOCATION.plusCode}</p>
        </div>
      </div>
    );
  }

  if (status === 'error' || !coords) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-4 bg-[#F4F8FC] px-6 py-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#0B2545] text-[#F5B700] flex items-center justify-center shadow-xs">
          <MapPin className="w-6 h-6" />
        </div>
        <div className="max-w-sm space-y-1.5">
          <p className="font-display font-bold text-base text-[#0B2545]">{businessName}</p>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            {OFFICIAL_LOCATION.address}
          </p>
          <p className="font-mono-tabular text-xs font-semibold text-[#0B2545]">
            Plus Code: {OFFICIAL_LOCATION.plusCode}
          </p>
        </div>
        <a
          href={OFFICIAL_LOCATION.directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs sm:text-sm font-bold transition-colors"
        >
          <Navigation className="w-4 h-4 text-[#F5B700]" />
          Open in Google Maps
        </a>
      </div>
    );
  }

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      defaultCenter={coords}
      defaultZoom={16}
      gestureHandling="cooperative"
      mapTypeControl={true}
      streetViewControl={true}
      fullscreenControl={true}
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      style={{ width: '100%', height: '100%' }}
    >
      <AdvancedMarker
        ref={markerRef}
        position={coords}
        title={`${businessName} — ${OFFICIAL_LOCATION.shortAddress}`}
        onClick={() => setInfoOpen((prev) => !prev)}
      >
        <Pin
          background="#0B2545"
          borderColor="#F5B700"
          glyphColor="#F5B700"
          scale={1.2}
        />
      </AdvancedMarker>

      {infoOpen && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={270}
          onCloseClick={() => setInfoOpen(false)}
        >
          <div className="p-1 text-left space-y-1.5">
            <p className="font-display text-sm font-bold text-[#0B2545] leading-snug">
              {businessName}
            </p>
            <p className="text-xs text-slate-700 leading-relaxed">
              {OFFICIAL_LOCATION.address}
            </p>
            <p className="text-[11px] font-mono-tabular font-semibold text-slate-600">
              Plus Code: {OFFICIAL_LOCATION.plusCode}
            </p>
            <div className="pt-1">
              <a
                href={OFFICIAL_LOCATION.directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B2545] hover:text-[#134074] underline"
              >
                <Navigation className="w-3.5 h-3.5 text-[#D99B16]" />
                Get Directions
              </a>
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
}

export function LocationVisitSection({
  settings,
  variant = 'home',
  onOpenTrackBooking,
}: LocationVisitSectionProps) {
  const [copiedField, setCopiedField] = useState<'address' | 'plus' | null>(null);
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
  const businessName = settings.businessName?.trim() || 'RIDDHI SIDDHI YATRA CLUB';

  const handleCopy = async (value: string, field: 'address' | 'plus') => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        window.setTimeout(() => {
          setCopiedField((curr) => (curr === field ? null : curr));
        }, 2000);
      }
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  return (
    <section
      aria-labelledby={`location-heading-${variant}`}
      className={
        variant === 'home'
          ? 'max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-12'
          : 'w-full'
      }
    >
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
        {/* Top Section Header Bar */}
        <div className="px-6 sm:px-8 pt-6 sm:pt-8 pb-5 border-b border-slate-100 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D99B16]">
              Location &amp; Visit Us
            </p>
            <h2
              id={`location-heading-${variant}`}
              className="font-display text-2xl sm:text-3xl font-bold text-[#0B2545] tracking-tight"
            >
              Visit {businessName} in Rishikesh
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Walk in directly for instant Rafting, Bungee, Camping, Room &amp; Bike Rental assistance in Tapovan.
            </p>
          </div>

          <a
            href={OFFICIAL_LOCATION.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] active:scale-[0.98] text-[#0B2545] text-sm font-extrabold transition-transform whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            <Navigation className="w-4 h-4 shrink-0" />
            Get Directions
          </a>
        </div>

        {/* Main Split Layout: Location Details + Live Interactive Google Map */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Column: Verified Address, Plus Code, Landmark & Quick Actions */}
          <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-6 bg-gradient-to-b from-white to-[#F8FAFD] border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="space-y-5">
              {/* Official Street Address */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#D99B16]" />
                    Official Office Address
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(OFFICIAL_LOCATION.address, 'address')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545] hover:text-[#134074] cursor-pointer"
                  >
                    {copiedField === 'address' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-sm sm:text-base font-semibold text-[#0B2545] leading-relaxed">
                  {OFFICIAL_LOCATION.address}
                </p>
              </div>

              {/* Google Plus Code */}
              <div className="rounded-2xl bg-[#F4F8FC] border border-slate-200/80 p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-[#0B2545]" />
                    Google Plus Code
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(OFFICIAL_LOCATION.plusCode, 'plus')}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B2545] hover:text-[#134074] cursor-pointer"
                  >
                    {copiedField === 'plus' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono-tabular text-sm sm:text-base font-bold text-[#0B2545]">
                  {OFFICIAL_LOCATION.plusCode}
                </p>
              </div>

              {/* Landmark & Desk Hours */}
              <div className="space-y-2 text-xs sm:text-sm text-slate-600">
                <p className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#D99B16] shrink-0" />
                  <span>Open All 7 Days • 7:00 AM – 10:00 PM IST</span>
                </p>
                <p className="text-xs text-slate-500 pl-6">
                  Landmark: Directly Opposite Anand Dham Ashram, Laxman Jhula Road, Tapovan.
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-3 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={OFFICIAL_LOCATION.directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs sm:text-sm font-bold transition-colors"
                >
                  <Navigation className="w-4 h-4 text-[#F5B700] shrink-0" />
                  Get Directions
                </a>
                <a
                  href={OFFICIAL_LOCATION.mapsSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0B2545] text-xs sm:text-sm font-bold transition-colors"
                >
                  <ExternalLink className="w-4 h-4 text-slate-500 shrink-0" />
                  Open in Maps
                </a>
              </div>

              {variant === 'home' && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <a
                    href={buildWhatsAppLink(settings.whatsappNumber)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs sm:text-sm font-bold transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    WhatsApp
                  </a>
                  <a
                    href={buildTelLink(settings.callNumber)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] text-xs sm:text-sm font-bold transition-colors"
                  >
                    <Phone className="w-4 h-4 text-[#D99B16] shrink-0" />
                    Call Desk
                  </a>
                </div>
              )}

              {variant === 'home' && onOpenTrackBooking && (
                <button
                  type="button"
                  onClick={onOpenTrackBooking}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:border-[#0B2545]/30 text-[#0B2545] text-xs font-bold inline-flex items-center justify-between transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-[#D99B16]" />
                    My Booking / Track Voucher Status
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#0B2545]" />
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Live Interactive Responsive Google Map */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="relative w-full h-[320px] sm:h-[380px] lg:h-[440px] bg-slate-100">
              {apiKey ? (
                <APIProvider
                  apiKey={apiKey}
                  libraries={['marker', 'geocoding']}
                  language="en"
                  region="IN"
                >
                  <VerifiedMapCanvas businessName={businessName} />
                </APIProvider>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-4 bg-[#F4F8FC] px-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-[#0B2545] text-[#F5B700] flex items-center justify-center">
                    <MapPin className="w-6 h-6" />
                  </div>
                  <div className="max-w-sm space-y-1">
                    <p className="font-display font-bold text-base text-[#0B2545]">{businessName}</p>
                    <p className="text-xs sm:text-sm text-slate-600">{OFFICIAL_LOCATION.address}</p>
                    <p className="font-mono-tabular text-xs font-semibold text-[#0B2545]">
                      Plus Code: {OFFICIAL_LOCATION.plusCode}
                    </p>
                  </div>
                  <a
                    href={OFFICIAL_LOCATION.directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] hover:bg-[#134074] text-white text-xs sm:text-sm font-bold"
                  >
                    <Navigation className="w-4 h-4 text-[#F5B700]" />
                    Get Directions on Google Maps
                  </a>
                </div>
              )}
            </div>

            {/* Subtle Interactive Map Caption Strip */}
            <div className="px-5 py-3 bg-[#F8FAFD] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <MapPin className="w-3.5 h-3.5 text-[#D99B16] shrink-0" />
                Tapovan, Laxman Jhula Road, Rishikesh – 249192
              </span>
              <span className="font-mono-tabular text-[11px] font-semibold text-slate-500">
                Plus Code: {OFFICIAL_LOCATION.plusCode}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
