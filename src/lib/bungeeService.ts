import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { ASSET_IMAGES } from './defaults';
import type { BungeeActivityItem, BungeeConfig } from '../types/models';

export const DEFAULT_BUNGEE_CONFIG: BungeeConfig = {
  heroImageUrl: ASSET_IMAGES.bungeeHero,
  pickupHeadline: 'COMPLIMENTARY PICKUP & DROP',
  pickupDetails:
    'Pickup and drop cab service is complimentary from Tapovan Office to the Jump Site.',
  cabDepartureSlots: ['9:00 AM', '11:00 AM', '1:00 PM', '3:00 PM'],
  openDaysHeadline: 'OPEN ALL SEVEN DAYS',
  openDaysDetails:
    'The activity is available seven days a week, subject to actual availability and weather/operator conditions.',
  blockedDates: [],
};

export const DEFAULT_BUNGEE_ACTIVITIES: BungeeActivityItem[] = [
  // ── INDIVIDUAL ACTIVITIES ──
  {
    id: 'bungee-jump',
    name: 'Bungee Jump',
    category: 'individual',
    price: 4500,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Leap from a fixed Himalayan jump platform above Rishikesh’s emerald river gorge under certified jump-master supervision.',
    imageUrl: ASSET_IMAGES.bungeeHero,
    highlightLabel: 'Signature Jump',
    active: true,
    sortOrder: 1,
  },
  {
    id: 'valley-rope-jump',
    name: 'Valley Rope Jump',
    category: 'individual',
    price: 4500,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Experience a heart-racing free-fall followed by a giant pendulum swing sweeping across the pine-clad Himalayan canyon.',
    imageUrl: ASSET_IMAGES.valleyRopeJump,
    highlightLabel: 'Canyon Swing',
    active: true,
    sortOrder: 2,
  },
  {
    id: 'flying-fox-tandem',
    name: 'Flying Fox (Tandem or Triple Ride)',
    category: 'individual',
    price: 2500,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Soar side-by-side in tandem or triple harnesses high above the Rishikesh river valley at thrilling zipline speeds.',
    imageUrl: ASSET_IMAGES.flyingFox,
    highlightLabel: 'Group Favourite',
    active: true,
    sortOrder: 3,
  },
  {
    id: 'flying-fox-solo',
    name: 'Flying Fox (Solo)',
    category: 'individual',
    price: 4000,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Fly solo across the Himalayan gorge in an exclusive horizontal harness flight with panoramic valley views.',
    imageUrl: ASSET_IMAGES.flyingFox,
    highlightLabel: 'Solo Flight',
    active: true,
    sortOrder: 4,
  },

  // ── SPECIAL ADVENTURE COMBO PACKAGES ──
  {
    id: 'combo-bungee-valley',
    name: 'Bungee Jump + Valley Rope Jump',
    category: 'combo',
    price: 7000,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Double the adrenaline with both Rishikesh’s iconic Bungee Jump and Valley Rope Jump in a single value combo.',
    imageUrl: ASSET_IMAGES.bungeeHero,
    highlightLabel: 'Save ₹2,000',
    active: true,
    sortOrder: 5,
  },
  {
    id: 'combo-bungee-fox',
    name: 'Bungee Jump + Flying Fox (Tandem)',
    category: 'combo',
    price: 7000,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Combine the iconic Himalayan Bungee leap with a high-speed tandem Flying Fox flight across the valley.',
    imageUrl: ASSET_IMAGES.bungeeHero,
    highlightLabel: 'Popular Combo',
    active: true,
    sortOrder: 6,
  },
  {
    id: 'combo-valley-fox',
    name: 'Valley Rope Jump + Flying Fox (Tandem)',
    category: 'combo',
    price: 7000,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'Swing across the Himalayan gorge on the Valley Rope Jump and glide high above the river on Flying Fox Tandem.',
    imageUrl: ASSET_IMAGES.valleyRopeJump,
    highlightLabel: 'Valley Duo',
    active: true,
    sortOrder: 7,
  },
  {
    id: 'combo-valley-couple',
    name: 'Valley Rope Jump (Couple)',
    category: 'combo',
    price: 7000,
    pricingType: 'couple',
    includesText: 'Video & Cab',
    description:
      'Special couple package price for two guests jumping together on the Valley Rope Jump with HD video and complimentary cab.',
    imageUrl: ASSET_IMAGES.valleyRopeJump,
    highlightLabel: 'Couple Package (2 Guests)',
    active: true,
    sortOrder: 8,
  },
  {
    id: 'combo-triple-thrill',
    name: 'Bungee Jump + Valley Rope Jump + Flying Fox (Tandem)',
    category: 'combo',
    price: 9000,
    pricingType: 'per_person',
    includesText: 'Video & Cab',
    description:
      'The ultimate Rishikesh adventure trifecta — conquer all three signature Himalayan aerial stunts in one power-packed combo.',
    imageUrl: ASSET_IMAGES.flyingFox,
    highlightLabel: 'Ultimate 3-in-1 Combo',
    active: true,
    sortOrder: 9,
  },
];

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export interface PublicBungeeData {
  activities: BungeeActivityItem[];
  config: BungeeConfig;
  hasDbItems: boolean;
}

export async function fetchPublicBungeeData(): Promise<PublicBungeeData> {
  try {
    const [actSnap, cfgSnap] = await Promise.all([
      getDocs(query(collection(db, 'bungee_activities'), limit(60))),
      getDoc(doc(db, 'bungee_config', 'main')),
    ]);

    const dbActivities: BungeeActivityItem[] = actSnap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BungeeActivityItem, 'id'>),
      }))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    const config: BungeeConfig = cfgSnap.exists()
      ? {
          ...DEFAULT_BUNGEE_CONFIG,
          ...(cfgSnap.data() as Partial<BungeeConfig>),
          cabDepartureSlots:
            Array.isArray(cfgSnap.data().cabDepartureSlots) &&
            cfgSnap.data().cabDepartureSlots.length > 0
              ? (cfgSnap.data().cabDepartureSlots as string[])
              : DEFAULT_BUNGEE_CONFIG.cabDepartureSlots,
          blockedDates: Array.isArray(cfgSnap.data().blockedDates)
            ? (cfgSnap.data().blockedDates as string[])
            : [],
        }
      : DEFAULT_BUNGEE_CONFIG;

    const hasDbItems = dbActivities.length > 0;
    const activities = hasDbItems
      ? dbActivities.filter((a) => a.active)
      : DEFAULT_BUNGEE_ACTIVITIES.filter((a) => a.active);

    return { activities, config, hasDbItems };
  } catch (err) {
    console.warn('Using official Bungee price list defaults:', err);
    return {
      activities: DEFAULT_BUNGEE_ACTIVITIES,
      config: DEFAULT_BUNGEE_CONFIG,
      hasDbItems: false,
    };
  }
}

export async function fetchAdminBungeeData(): Promise<{
  activities: BungeeActivityItem[];
  config: BungeeConfig;
  hasDbItems: boolean;
}> {
  try {
    const [actSnap, cfgSnap] = await Promise.all([
      getDocs(query(collection(db, 'bungee_activities'), limit(80))),
      getDoc(doc(db, 'bungee_config', 'main')),
    ]);

    const dbActivities: BungeeActivityItem[] = actSnap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BungeeActivityItem, 'id'>),
      }))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    const config: BungeeConfig = cfgSnap.exists()
      ? {
          ...DEFAULT_BUNGEE_CONFIG,
          ...(cfgSnap.data() as Partial<BungeeConfig>),
          cabDepartureSlots:
            Array.isArray(cfgSnap.data().cabDepartureSlots) &&
            cfgSnap.data().cabDepartureSlots.length > 0
              ? (cfgSnap.data().cabDepartureSlots as string[])
              : DEFAULT_BUNGEE_CONFIG.cabDepartureSlots,
          blockedDates: Array.isArray(cfgSnap.data().blockedDates)
            ? (cfgSnap.data().blockedDates as string[])
            : [],
        }
      : DEFAULT_BUNGEE_CONFIG;

    return {
      activities: dbActivities.length > 0 ? dbActivities : DEFAULT_BUNGEE_ACTIVITIES,
      config,
      hasDbItems: dbActivities.length > 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bungee_activities');
  }
}

export async function adminInitializeBungeeDefaults(): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const item of DEFAULT_BUNGEE_ACTIVITIES) {
      batch.set(
        doc(db, 'bungee_activities', item.id),
        stripUndefined({
          name: item.name,
          category: item.category,
          price: item.price,
          pricingType: item.pricingType,
          includesText: item.includesText,
          description: item.description,
          imageUrl: item.imageUrl,
          highlightLabel: item.highlightLabel || undefined,
          active: item.active,
          sortOrder: item.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    batch.set(
      doc(db, 'bungee_config', 'main'),
      stripUndefined({
        heroImageUrl: DEFAULT_BUNGEE_CONFIG.heroImageUrl,
        pickupHeadline: DEFAULT_BUNGEE_CONFIG.pickupHeadline,
        pickupDetails: DEFAULT_BUNGEE_CONFIG.pickupDetails,
        cabDepartureSlots: DEFAULT_BUNGEE_CONFIG.cabDepartureSlots,
        openDaysHeadline: DEFAULT_BUNGEE_CONFIG.openDaysHeadline,
        openDaysDetails: DEFAULT_BUNGEE_CONFIG.openDaysDetails,
        blockedDates: DEFAULT_BUNGEE_CONFIG.blockedDates,
        updatedAt: serverTimestamp(),
      })
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bungee_activities');
  }
}

export async function adminSaveBungeeActivity(
  item: Omit<BungeeActivityItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const safeId =
    (item.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 60) || `bungee_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const docRef = doc(db, 'bungee_activities', safeId);
  try {
    const existing = await getDoc(docRef);
    const payload = stripUndefined({
      name: item.name.trim().slice(0, 140),
      category: item.category === 'combo' ? 'combo' : 'individual',
      price: Math.max(1, Math.min(500000, Math.round(Number(item.price) || 1))),
      pricingType: item.pricingType === 'couple' ? 'couple' : 'per_person',
      includesText: (item.includesText || 'Video & Cab').trim().slice(0, 160),
      description: (item.description || '').trim().slice(0, 1200),
      imageUrl: (item.imageUrl || '').trim().slice(0, 700000) || undefined,
      highlightLabel: (item.highlightLabel || '').trim().slice(0, 60) || undefined,
      active: Boolean(item.active),
      sortOrder: Math.max(0, Math.min(999, Math.round(Number(item.sortOrder) || 0))),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(docRef, payload);
    return safeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `bungee_activities/${safeId}`);
  }
}

export async function adminDeleteBungeeActivity(activityId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bungee_activities', activityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bungee_activities/${activityId}`);
  }
}

export async function adminSaveBungeeConfig(config: BungeeConfig): Promise<void> {
  const cleanSlots = (config.cabDepartureSlots || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 16);
  const cleanBlocked = Array.from(
    new Set(
      (config.blockedDates || [])
        .map((d) => d.trim())
        .filter((d) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d))
    )
  )
    .sort()
    .slice(0, 120);

  try {
    await setDoc(
      doc(db, 'bungee_config', 'main'),
      stripUndefined({
        heroImageUrl: (config.heroImageUrl || ASSET_IMAGES.bungeeHero).trim().slice(0, 700000),
        pickupHeadline: (config.pickupHeadline || DEFAULT_BUNGEE_CONFIG.pickupHeadline)
          .trim()
          .slice(0, 120),
        pickupDetails: (config.pickupDetails || DEFAULT_BUNGEE_CONFIG.pickupDetails)
          .trim()
          .slice(0, 500),
        cabDepartureSlots:
          cleanSlots.length > 0 ? cleanSlots : DEFAULT_BUNGEE_CONFIG.cabDepartureSlots,
        openDaysHeadline: (config.openDaysHeadline || DEFAULT_BUNGEE_CONFIG.openDaysHeadline)
          .trim()
          .slice(0, 120),
        openDaysDetails: (config.openDaysDetails || DEFAULT_BUNGEE_CONFIG.openDaysDetails)
          .trim()
          .slice(0, 500),
        blockedDates: cleanBlocked,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bungee_config/main');
  }
}
