import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

const CINEMAS_STORAGE_KEY = '@sb_cinemas';

export const cinemas = [
  {
    cinemaId: 'sb-downtown',
    name: 'SB Cinema Downtown Premier',
    address: 'C.M. Recto Ave., Cagayan de Oro City',
    hours: '10:00 AM - 10:00 PM',
    latitude: 8.4856,
    longitude: 124.6562,
  },
  {
    cinemaId: 'sb-uptown',
    name: 'SB Cinema Uptown Branch',
    address: 'Mastersons Ave., Upper Carmen, Cagayan de Oro City',
    hours: '10:00 AM - 10:00 PM',
    latitude: 8.4423,
    longitude: 124.6238,
  },
  {
    cinemaId: 'sb-centrio',
    name: 'SB Cinema Centrio Branch',
    address: 'C.M. Recto Ave. cor. Corrales St., Cagayan de Oro City',
    hours: '10:00 AM - 10:00 PM',
    latitude: 8.4847,
    longitude: 124.6514,
  },
  {
    cinemaId: 'sb-bulua',
    name: 'SB Cinema Bulua Branch',
    address: 'National Highway, Bulua, Cagayan de Oro City',
    hours: '10:00 AM - 9:00 PM',
    latitude: 8.5042,
    longitude: 124.6147,
  },
];

function normalizeCinemaItem(item, fallback) {
  const rawId = String(item?.cinemaId ?? item?.cinema_id ?? fallback?.cinemaId ?? '').trim();
  if (!rawId) return null;

  const base = fallback || {
    cinemaId: rawId,
    name: 'SB Cinema Branch',
    address: 'Cagayan de Oro City',
    hours: '10:00 AM - 10:00 PM',
    latitude: 8.4772,
    longitude: 124.6459,
  };

  const lat = Number(item?.latitude);
  const lng = Number(item?.longitude);

  return {
    cinemaId: rawId,
    name: String(item?.name ?? base.name).trim() || base.name,
    address: String(item?.address ?? base.address).trim() || base.address,
    hours: String(item?.hours ?? base.hours).trim() || base.hours,
    latitude: Number.isFinite(lat) ? lat : base.latitude,
    longitude: Number.isFinite(lng) ? lng : base.longitude,
  };
}

function mergeWithDefaultCinemas(list) {
  const defaultById = new Map(cinemas.map((c) => [c.cinemaId, c]));
  const mergedById = new Map();

  for (const def of cinemas) {
    mergedById.set(def.cinemaId, { ...def });
  }

  for (const item of Array.isArray(list) ? list : []) {
    const id = String(item?.cinemaId ?? item?.cinema_id ?? '').trim();
    if (!id) continue;
    const normalized = normalizeCinemaItem(item, defaultById.get(id));
    if (normalized) {
      mergedById.set(id, normalized);
    }
  }

  return Array.from(mergedById.values());
}

function serializeCinemaForDb(cinema) {
  return {
    cinema_id: String(cinema.cinemaId),
    name: String(cinema.name ?? '').trim(),
    address: String(cinema.address ?? '').trim(),
    hours: String(cinema.hours ?? '').trim(),
    latitude: Number(cinema.latitude),
    longitude: Number(cinema.longitude),
    is_deleted: false,
    updated_at: new Date().toISOString(),
  };
}

function rowToCinema(row) {
  const id = String(row.cinema_id ?? '').trim();
  const defaultMatch = cinemas.find((c) => c.cinemaId === id);
  return normalizeCinemaItem(
    {
      cinemaId: id,
      name: row.name,
      address: row.address,
      hours: row.hours,
      latitude: row.latitude,
      longitude: row.longitude,
    },
    defaultMatch
  );
}

export async function saveCinemas(cinemaList = cinemas, { syncRemote = true } = {}) {
  const merged = mergeWithDefaultCinemas(cinemaList);
  await AsyncStorage.setItem(CINEMAS_STORAGE_KEY, JSON.stringify(merged));

  if (syncRemote && supabase) {
    const rows = merged.map(serializeCinemaForDb);
    const { error } = await supabase
      .from('cinemas')
      .upsert(rows, { onConflict: 'cinema_id' });
    if (error) {
      console.warn('Supabase cinema sync failed:', error.message);
    }
  }

  return merged;
}

export async function syncCinemasFromSupabase(localList = cinemas) {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('cinemas')
    .select('*')
    .neq('is_deleted', true);

  if (error || !Array.isArray(data)) {
    if (error) console.warn('Supabase cinema pull failed:', error.message);
    return null;
  }

  const remoteList = data.map(rowToCinema).filter(Boolean);
  const combined = mergeWithDefaultCinemas([...localList, ...remoteList]);

  if (remoteList.length < combined.length) {
    return saveCinemas(combined, { syncRemote: true });
  }

  await AsyncStorage.setItem(CINEMAS_STORAGE_KEY, JSON.stringify(combined));
  return combined;
}

export async function loadCinemas() {
  let localList = cinemas;

  try {
    const raw = await AsyncStorage.getItem(CINEMAS_STORAGE_KEY);
    if (!raw) {
      localList = await saveCinemas(cinemas, { syncRemote: false });
    } else {
      localList = mergeWithDefaultCinemas(JSON.parse(raw));
      await AsyncStorage.setItem(CINEMAS_STORAGE_KEY, JSON.stringify(localList));
    }
  } catch (error) {
    console.warn('Error loading cinemas from AsyncStorage:', error);
    localList = cinemas;
  }

  const synced = await syncCinemasFromSupabase(localList);
  return Array.isArray(synced) && synced.length > 0 ? synced : localList;
}

export async function addCinema({
  name,
  address,
  openingTime,
  closingTime,
  latitude = 8.4772,
  longitude = 124.6459,
}) {
  const current = await loadCinemas();
  const cleanName = String(name ?? '').trim();
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  const newCinema = {
    cinemaId: slug
      ? `${slug}-${Date.now().toString().slice(-4)}`
      : `sb-${Date.now()}`,
    name: cleanName || 'New SB Cinema Branch',
    address: String(address ?? '').trim() || 'Cagayan de Oro City',
    hours: `${String(openingTime ?? '').trim() || '10:00 AM'} - ${
      String(closingTime ?? '').trim() || '10:00 PM'
    }`,
    latitude: Number.isFinite(Number(latitude)) ? Number(latitude) : 8.4772,
    longitude: Number.isFinite(Number(longitude)) ? Number(longitude) : 124.6459,
  };

  return saveCinemas([...current, newCinema], { syncRemote: true });
}