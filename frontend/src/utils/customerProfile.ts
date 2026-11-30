/**
 * Local customer profile + saved addresses.
 * Supports logged-in users and guest sessions so addresses persist across orders.
 */

export interface SavedAddress {
  id: string;
  label?: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  isDefault?: boolean;
}

export interface CustomerProfile {
  name: string;
  phone: string;
  email: string;
}

const GLOBAL_ADDRESSES_KEY = 'tws_saved_addresses';
const profileKey = (userId: string) => `tws_profile_${userId}`;
const addressesKey = (userId: string) => `tws_addresses_${userId}`;

export function loadCustomerProfile(userId: string): CustomerProfile | null {
  try {
    const raw = localStorage.getItem(profileKey(userId));
    if (!raw) return null;
    return JSON.parse(raw) as CustomerProfile;
  } catch {
    return null;
  }
}

export function saveCustomerProfile(userId: string, profile: CustomerProfile): void {
  localStorage.setItem(profileKey(userId), JSON.stringify(profile));
}

/**
 * Normalizes address for deduplication
 */
function normalizeAddressKey(addr: Partial<SavedAddress>): string {
  const p = (addr.phone || '').replace(/\D/g, '').slice(-10);
  const a = (addr.address || '').trim().toLowerCase();
  const pin = (addr.pincode || '').replace(/\D/g, '').slice(0, 6);
  return `${p}|${a}|${pin}`;
}

/**
 * Load saved addresses for a user or guest.
 * Merges user-scoped list and global store-wide saved addresses.
 */
export function loadSavedAddresses(userId?: string): SavedAddress[] {
  const results: SavedAddress[] = [];
  const seenKeys = new Set<string>();

  const tryLoad = (key: string) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.address && item.pincode) {
            const norm = normalizeAddressKey(item);
            if (!seenKeys.has(norm)) {
              seenKeys.add(norm);
              results.push(item);
            }
          }
        }
      }
    } catch {}
  };

  // 1. User specific key first if logged in
  if (userId) {
    tryLoad(addressesKey(userId));
  }

  // 2. Global saved addresses
  tryLoad(GLOBAL_ADDRESSES_KEY);

  return results;
}

/**
 * Save addresses list
 */
export function saveSavedAddresses(userId: string | undefined, addresses: SavedAddress[]): void {
  try {
    const json = JSON.stringify(addresses);
    localStorage.setItem(GLOBAL_ADDRESSES_KEY, json);
    if (userId) {
      localStorage.setItem(addressesKey(userId), json);
    }
  } catch {}
}

/**
 * Save an address after placing an order.
 * Ensures the address is immediately remembered for future checkouts.
 */
export function addOrderAddress(
  addr: Omit<SavedAddress, 'id'> & { id?: string },
  userId?: string
): SavedAddress {
  const existing = loadSavedAddresses(userId);
  const normKey = normalizeAddressKey(addr);

  const matchedIndex = existing.findIndex((item) => normalizeAddressKey(item) === normKey);

  let updatedList: SavedAddress[];
  let savedItem: SavedAddress;

  if (matchedIndex >= 0) {
    // Update existing
    savedItem = {
      ...existing[matchedIndex],
      ...addr,
      id: existing[matchedIndex].id || `addr_${Date.now()}`,
    };
    updatedList = [savedItem, ...existing.filter((_, idx) => idx !== matchedIndex)];
  } else {
    // Add new to top
    savedItem = {
      ...addr,
      id: addr.id || `addr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label: addr.label || 'Home / Delivery',
    };
    updatedList = [savedItem, ...existing];
  }

  saveSavedAddresses(userId, updatedList);
  return savedItem;
}

export function getDefaultAddress(userId?: string): SavedAddress | null {
  const list = loadSavedAddresses(userId);
  return list.find((a) => a.isDefault) || list[0] || null;
}

/**
 * Auto-lookup city/district and state from an Indian 6-digit PIN code.
 */
export async function lookupPincode(pincode: string): Promise<{ city: string; state: string } | null> {
  const clean = (pincode || '').replace(/\D/g, '').slice(0, 6);
  if (clean.length !== 6) return null;

  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${clean}`);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data[0]?.Status === 'Success' && Array.isArray(data[0]?.PostOffice)) {
        const po = data[0].PostOffice[0];
        if (po) {
          const city = po.District || po.Division || po.Block || po.Circle || '';
          const state = po.State || '';
          if (city || state) {
            return { city, state };
          }
        }
      }
    }
  } catch (err) {
    console.warn('[Pincode Lookup Notice]', err);
  }

  return null;
}
