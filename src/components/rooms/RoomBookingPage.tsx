import React, { useMemo, useState } from 'react';
import {
  BedDouble,
  Building2,
  CalendarDays,
  Check,
  Eye,
  MapPin,
  MessageCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type {
  Offer,
  RoomCategory,
  RoomDateAllocation,
  RoomItem,
  WebsiteSettings,
} from '../../types/models';
import { ASSET_IMAGES } from '../../lib/defaults';
import {
  ALL_ROOM_CATEGORIES,
  computeRoomAvailabilityForRange,
  getEnabledFacilityLabels,
  ROOM_CATEGORY_LABELS,
} from '../../lib/roomService';
import { buildWhatsAppLink as buildWhatsAppUrl, formatINR, todayIsoDate as todayIso } from '../../lib/utils';
import { RoomBookingFlow } from './RoomBookingFlow';

interface RoomBookingPageProps {
  rooms: RoomItem[];
  allocations: RoomDateAllocation[];
  offers: Offer[];
  settings: WebsiteSettings;
  initialSelectedRoomId?: string | null;
  onRefreshRooms: () => Promise<void> | void;
  onGoToTrack: (bookingId?: string) => void;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function RoomBookingPage({
  rooms,
  allocations,
  offers,
  settings,
  initialSelectedRoomId,
  onRefreshRooms,
  onGoToTrack,
}: RoomBookingPageProps) {
  const minDate = todayIso();
  const [checkInDate, setCheckInDate] = useState(minDate);
  const [checkOutDate, setCheckOutDate] = useState(addDaysIso(minDate, 1));
  const [guests, setGuests] = useState(2);
  const [roomsNeeded, setRoomsNeeded] = useState(1);
  const [selectedCategory, setSelectedCategory] = useState<'all' | RoomCategory>('all');
  const [onlyAvailable, setOnlyAvailable] = useState(true);

  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialSelectedRoomId || null);

  const activeRoom = useMemo(
    () => (activeRoomId ? rooms.find((r) => r.id === activeRoomId) || null : null),
    [activeRoomId, rooms],
  );

  // Compute real live availability for every active room
  const roomCards = useMemo(() => {
    return rooms
      .filter((r) => r.active)
      .map((room) => {
        const availability = computeRoomAvailabilityForRange(
          room,
          allocations,
          checkInDate,
          checkOutDate,
          roomsNeeded,
        );
        const fitsGuests = guests <= room.maxGuestsPerRoom * Math.max(roomsNeeded, 1);
        return {
          room,
          availability,
          fitsGuests,
        };
      })
      .filter(({ room, availability }) => {
        if (selectedCategory !== 'all') {
          if (selectedCategory === 'ac_room') {
            if (!(room.category === 'ac_room' || room.facilities.ac)) return false;
          } else if (selectedCategory === 'non_ac_room') {
            if (!(room.category === 'non_ac_room' || !room.facilities.ac)) return false;
          } else if (room.category !== selectedCategory) {
            return false;
          }
        }
        if (onlyAvailable && !availability.isAvailable) {
          return false;
        }
        return true;
      });
  }, [rooms, allocations, checkInDate, checkOutDate, roomsNeeded, guests, selectedCategory, onlyAvailable]);

  if (activeRoom) {
    return (
      <div className="min-h-screen bg-[#F4F8FC]">
        <RoomBookingFlow
          room={activeRoom}
          allocations={allocations}
          offers={offers}
          settings={settings}
          initialCheckIn={checkInDate}
          initialCheckOut={checkOutDate}
          initialGuests={Math.min(guests, activeRoom.maxGuestsPerRoom * roomsNeeded)}
          initialRoomsBooked={roomsNeeded}
          onBack={() => {
            setActiveRoomId(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onBookingCreated={onRefreshRooms}
          onGoToTrack={(id) => onGoToTrack(id)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F8FC] pb-16">
      {/* ================================================================= */}
      {/* ROOM BOOKING HERO BANNER                                          */}
      {/* ================================================================= */}
      <section className="relative overflow-hidden bg-[#0B2545] text-white">
        <div className="absolute inset-0">
          <img
            src={ASSET_IMAGES.roomsHero}
            alt="Rishikesh Ganga view hotel room near Laxman Jhula"
            className="w-full h-full object-cover opacity-45"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#071B33] via-[#0B2545]/75 to-[#0B2545]/45" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 sm:pt-14 sm:pb-20">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F5B700]/20 border border-[#F5B700]/40 text-[#F5B700] text-[11px] font-extrabold uppercase tracking-[0.18em]">
              <Building2 className="w-3.5 h-3.5" />
              Riddhi Siddhi Yatra Club • Room Booking
            </span>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] mt-4">
              FIND YOUR PERFECT STAY IN RISHIKESH
            </h1>
            <p className="text-sm sm:text-lg text-blue-100 mt-3 max-w-2xl leading-relaxed">
              Comfortable Rooms, Beautiful Views &amp; Easy Booking. Live date-wise availability near Laxman Jhula — zero login, instant Booking ID.
            </p>
          </div>

          {/* Live Date & Guest Availability Filter Bar */}
          <div className="mt-7 bg-white rounded-3xl p-4 sm:p-5 shadow-2xl border border-white/20 text-[#0B2545]">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Check-in
                </label>
                <input
                  type="date"
                  min={minDate}
                  value={checkInDate}
                  onChange={(e) => {
                    const nextIn = e.target.value;
                    setCheckInDate(nextIn);
                    if (nextIn && checkOutDate <= nextIn) {
                      setCheckOutDate(addDaysIso(nextIn, 1));
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Check-out
                </label>
                <input
                  type="date"
                  min={addDaysIso(checkInDate || minDate, 1)}
                  value={checkOutDate}
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Guests
                </label>
                <select
                  value={guests}
                  onChange={(e) => setGuests(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none"
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} Guest{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Rooms
                </label>
                <select
                  value={roomsNeeded}
                  onChange={(e) => setRoomsNeeded(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} Room{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 lg:col-span-1 flex items-center justify-between lg:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onGoToTrack()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0B2545] hover:bg-[#133A6B] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#F5B700]" />
                  Track Room ID
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* CATEGORY FILTER BAR & LIVE AVAILABILITY LISTING                   */}
      {/* ================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          {/* Category Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#0B2545] text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              All Rooms
            </button>
            {ALL_ROOM_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-4 py-2 rounded-2xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#0B2545] text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {ROOM_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          {/* Toggle Available Only */}
          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2545] bg-white px-3.5 py-2 rounded-2xl border border-slate-200 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
              className="rounded accent-[#0B2545]"
            />
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#D99B16]" />
            Only available for selected dates
          </label>
        </div>

        {/* Room Cards Grid */}
        {roomCards.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
            <BedDouble className="w-10 h-10 text-slate-400 mx-auto" />
            <h2 className="font-display text-xl font-extrabold text-[#0B2545]">
              No Rooms Available for These Filters
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Try changing your check-in/check-out dates, selecting &ldquo;All Rooms&rdquo;, or unchecking &ldquo;Only available&rdquo; to inspect full room details.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setOnlyAvailable(false);
                }}
                className="px-5 py-2.5 rounded-2xl bg-[#0B2545] text-white text-xs font-bold cursor-pointer"
              >
                Show All Rooms
              </button>
              <a
                href={buildWhatsAppUrl(
                  settings.whatsappNumber,
                  `Hello Riddhi Siddhi Yatra Club, I need a room in Rishikesh from ${checkInDate} to ${checkOutDate} for ${guests} guests.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="px-5 py-2.5 rounded-2xl bg-[#25D366] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                Ask on WhatsApp
              </a>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {roomCards.map(({ room, availability, fitsGuests }) => {
              const facilities = getEnabledFacilityLabels(room.facilities);
              const mainPhoto =
                room.images[0] || ASSET_IMAGES.roomsHero;

              return (
                <article
                  key={room.id}
                  className="bg-white rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-xl transition-all overflow-hidden flex flex-col"
                >
                  {/* Main Room Photo */}
                  <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                    <img
                      src={mainPhoto}
                      alt={room.name}
                      className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                      loading="lazy"
                    />
                    <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-1.5">
                      <span className="px-2.5 py-1 rounded-xl bg-[#0B2545]/90 text-white text-[11px] font-bold backdrop-blur-xs">
                        {ROOM_CATEGORY_LABELS[room.category]}
                      </span>
                      {room.specialDiscountPercent && room.specialDiscountPercent > 0 ? (
                        <span className="px-2.5 py-1 rounded-xl bg-[#F5B700] text-[#0B2545] text-[11px] font-extrabold shadow-xs">
                          {room.specialDiscountPercent}% OFF
                        </span>
                      ) : null}
                    </div>
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold shadow-xs ${
                          availability.isAvailable
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {availability.isAvailable
                          ? `${availability.availableRooms} Room${availability.availableRooms > 1 ? 's' : ''} Available`
                          : availability.reason || 'Unavailable'}
                      </span>
                      {room.images.length > 1 && (
                        <span className="px-2 py-1 rounded-lg bg-black/60 text-white text-[10px] font-bold">
                          {room.images.length} Photos
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-display text-lg font-extrabold text-[#0B2545] leading-snug">
                          {room.name}
                        </h2>
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-1 truncate">
                          <MapPin className="w-3.5 h-3.5 text-[#D99B16] shrink-0" />
                          {room.location}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xl font-extrabold text-[#0B2545]">
                          {formatINR(
                            room.seasonalPriceActive && room.seasonalPrice && room.seasonalPrice > 0
                              ? room.seasonalPrice
                              : room.pricePerNight,
                          )}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500">
                          {room.seasonalPriceActive && room.seasonalPrice ? 'seasonal / night' : 'per night'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 mt-3 text-xs font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <BedDouble className="w-3.5 h-3.5 text-[#0B2545]" />
                        {room.bedDetails}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#0B2545]" />
                        Up to {room.maxGuestsPerRoom} guests
                      </span>
                    </div>

                    {!fitsGuests && availability.isAvailable && (
                      <p className="mt-2 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                        Fits {room.maxGuestsPerRoom} guests/room — select multiple rooms for {guests} guests.
                      </p>
                    )}

                    {/* Enabled Facilities ONLY */}
                    {facilities.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-3.5">
                        {facilities.slice(0, 4).map((f) => (
                          <span
                            key={f.key}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4F8FC] border border-blue-100 text-[11px] font-bold text-[#0B2545]"
                          >
                            <Check className="w-3 h-3 text-emerald-600" />
                            {f.shortLabel}
                          </span>
                        ))}
                        {facilities.length > 4 && (
                          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-bold text-slate-600">
                            +{facilities.length - 4} more
                          </span>
                        )}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="mt-auto pt-5 grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRoomId(room.id);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="py-2.5 px-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View Room
                      </button>
                      <button
                        type="button"
                        disabled={!availability.isAvailable}
                        onClick={() => {
                          setActiveRoomId(room.id);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="py-2.5 px-3 rounded-2xl bg-[#D99B16] hover:bg-[#c58a10] disabled:bg-slate-200 disabled:text-slate-500 text-[#0B2545] font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CalendarDays className="w-3.5 h-3.5" />
                        {availability.isAvailable ? 'Book Now' : 'Unavailable'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Transparent Trust & Direct Desk Help Strip */}
        <div className="mt-10 rounded-3xl bg-[#0B2545] text-white p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F5B700]">
              <ShieldCheck className="w-4 h-4" />
              Direct Rishikesh Desk • Transparent Pricing
            </span>
            <h3 className="font-display text-xl font-extrabold">
              Need group rooms, Chardham stay, or early check-in?
            </h3>
            <p className="text-xs sm:text-sm text-blue-100 max-w-xl">
              Chat directly with {settings.ownerName || 'Prem Sagar Kushwaha'} &amp; our Laxman Jhula team on WhatsApp for real-time room assistance.
            </p>
          </div>
          <a
            href={buildWhatsAppUrl(
              settings.whatsappNumber,
              'Hello Riddhi Siddhi Yatra Club, I want information about Room Booking in Rishikesh.',
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-3 rounded-2xl bg-[#25D366] hover:bg-[#1fb959] text-white font-display font-extrabold text-sm inline-flex items-center gap-2 shrink-0 shadow-md"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp Room Desk
          </a>
        </div>
      </section>
    </div>
  );
}
