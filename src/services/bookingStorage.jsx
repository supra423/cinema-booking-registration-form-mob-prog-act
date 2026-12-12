import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

export const BOOKINGS_STORAGE_KEY = '@bookings';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeParseArray(raw) {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toValidUuidOrNull(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function parseSeatsList(seatNumberValue, seatsArrayValue) {
  if (Array.isArray(seatsArrayValue) && seatsArrayValue.length > 0) {
    return seatsArrayValue
      .map((s) => String(s || '').trim())
      .filter(Boolean);
  }
  if (typeof seatNumberValue === 'string' && seatNumberValue.trim()) {
    return seatNumberValue
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function generateBookingRef() {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `BK-${Date.now()}-${rand}`;
}

export function normalizeBookingRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const seats = parseSeatsList(raw.seat_number ?? raw.seatNumber, raw.seats);
  const seatNumberStr =
    String(raw.seat_number ?? raw.seatNumber ?? '').trim() ||
    seats.join(', ') ||
    'General';

  const quantity = Math.max(
    1,
    Math.floor(toFiniteNumber(raw.quantity, seats.length || 1))
  );
  const ticketPrice = Math.max(
    0,
    toFiniteNumber(raw.ticket_price ?? raw.ticketPrice, 250)
  );
  const computedDefaultTotal = quantity * ticketPrice;
  const total = Math.max(
    0,
    toFiniteNumber(raw.total, computedDefaultTotal)
  );

  const dbUuid = toValidUuidOrNull(raw.id);
  const rawShowtimeId =
    raw.showtime_id ?? raw.showtimeId ?? raw.showtimeUuid ?? null;
  const normalizedShowtimeId =
    rawShowtimeId !== undefined &&
    rawShowtimeId !== null &&
    String(rawShowtimeId).trim() !== ''
      ? String(rawShowtimeId).trim()
      : null;
  const showtimeUuid = toValidUuidOrNull(normalizedShowtimeId);

  const bookingId =
    String(raw.booking_id ?? raw.bookingId ?? dbUuid ?? '').trim() ||
    generateBookingRef();

  const userName =
    String(
      raw.user_name ??
        raw.userName ??
        (typeof raw.user_email === 'string' && raw.user_email.includes('@')
          ? raw.user_email.split('@')[0]
          : '')
    ).trim() || 'Guest';

  const userEmail = String(raw.user_email ?? raw.userEmail ?? '')
    .trim()
    .toLowerCase();

  const bookedAt =
    raw.booked_at ?? raw.bookedAt ?? raw.created_at ?? new Date().toISOString();
  const updatedAt = raw.updated_at ?? raw.updatedAt ?? bookedAt;

  return {
    id: dbUuid || raw.id || null,
    bookingId,
    booking_id: bookingId,
    showtimeId: normalizedShowtimeId,
    showtime_id: showtimeUuid || normalizedShowtimeId,
    movieId:
      raw.movie_id !== undefined && raw.movie_id !== null
        ? String(raw.movie_id)
        : raw.movieId !== undefined && raw.movieId !== null
          ? String(raw.movieId)
          : '',
    movie_id:
      raw.movie_id !== undefined && raw.movie_id !== null
        ? String(raw.movie_id)
        : raw.movieId !== undefined && raw.movieId !== null
          ? String(raw.movieId)
          : null,
    movieTitle:
      String(raw.movie_title ?? raw.movieTitle ?? '').trim() || 'Untitled Movie',
    movie_title:
      String(raw.movie_title ?? raw.movieTitle ?? '').trim() || 'Untitled Movie',
    cinemaId:
      raw.cinema_id !== undefined && raw.cinema_id !== null && raw.cinema_id !== ''
        ? String(raw.cinema_id)
        : raw.cinemaId !== undefined && raw.cinemaId !== null && raw.cinemaId !== ''
          ? String(raw.cinemaId)
          : null,
    cinema_id:
      raw.cinema_id !== undefined && raw.cinema_id !== null && raw.cinema_id !== ''
        ? String(raw.cinema_id)
        : raw.cinemaId !== undefined && raw.cinemaId !== null && raw.cinemaId !== ''
          ? String(raw.cinemaId)
          : null,
    schedule: String(raw.schedule ?? '').trim(),
    seats,
    seatNumber: seatNumberStr,
    seat_number: seatNumberStr,
    quantity,
    ticketPrice,
    ticket_price: ticketPrice,
    total,
    userId:
      raw.user_id !== undefined && raw.user_id !== null && raw.user_id !== ''
        ? String(raw.user_id)
        : raw.userId !== undefined && raw.userId !== null && raw.userId !== ''
          ? String(raw.userId)
          : null,
    user_id:
      raw.user_id !== undefined && raw.user_id !== null && raw.user_id !== ''
        ? String(raw.user_id)
        : raw.userId !== undefined && raw.userId !== null && raw.userId !== ''
          ? String(raw.userId)
          : null,
    userName,
    user_name: userName,
    userEmail,
    user_email: userEmail || null,
    paymentStatus: String(raw.payment_status ?? raw.paymentStatus ?? 'pending')
      .trim()
      .toLowerCase(),
    payment_status: String(raw.payment_status ?? raw.paymentStatus ?? 'pending')
      .trim()
      .toLowerCase(),
    status: String(raw.status ?? 'confirmed').trim().toLowerCase(),
    bookedAt,
    booked_at: bookedAt,
    updatedAt,
    updated_at: updatedAt,
  };
}

async function resolveShowtimeUuid(norm) {
  const candidates = [norm.showtime_id, norm.showtimeId];
  for (const val of candidates) {
    const valid = toValidUuidOrNull(val);
    if (valid) return valid;
  }

  if (!supabase) {
    throw new Error('Supabase client is unavailable to resolve showtime UUID.');
  }

  const lookupKey = norm.showtimeId || norm.showtime_id;
  if (lookupKey) {
    const { data: byCustomId, error: customErr } = await supabase
      .from('showtimes')
      .select('id')
      .or(`client_showtime_id.eq.${lookupKey},showtime_id.eq.${lookupKey}`)
      .limit(1)
      .maybeSingle();

    if (customErr) throw customErr;
    const foundUuid = toValidUuidOrNull(byCustomId?.id);
    if (foundUuid) return foundUuid;
  }

  if (norm.movie_id && norm.schedule) {
    let query = supabase
      .from('showtimes')
      .select('id')
      .eq('movie_id', String(norm.movie_id))
      .eq('start_time', norm.schedule);

    if (norm.cinema_id) {
      query = query.eq('cinema_id', String(norm.cinema_id));
    }

    const { data: bySlot, error: slotErr } = await query.limit(1).maybeSingle();
    if (slotErr) throw slotErr;
    const slotUuid = toValidUuidOrNull(bySlot?.id);
    if (slotUuid) return slotUuid;
  }

  throw new Error(
    `Could not resolve a valid showtime UUID for "${lookupKey || 'selected showtime'}".`
  );
}

async function toDbInsertPayload(record) {
  const norm = normalizeBookingRecord(record);
  const resolvedShowtimeUuid = await resolveShowtimeUuid(norm);

  return {
    showtime_id: resolvedShowtimeUuid,
    seat_number: norm.seat_number,
    user_name: norm.user_name,
    booked_at: norm.booked_at,
    movie_id: norm.movie_id,
    booking_id: norm.booking_id,
    movie_title: norm.movie_title,
    cinema_id: norm.cinema_id,
    schedule: norm.schedule || null,
    quantity: norm.quantity,
    ticket_price: norm.ticket_price,
    total: norm.total,
    user_id: norm.user_id,
    user_email: norm.user_email,
    payment_status: norm.payment_status,
    status: norm.status,
    updated_at: new Date().toISOString(),
  };
}

function mergeBookingsLists(remoteList = [], localList = []) {
  const merged = [];
  const seenKeys = new Set();

  const addItem = (item) => {
    const norm = normalizeBookingRecord(item);
    if (!norm) return;
    const keys = [
      norm.id ? `uuid:${norm.id}` : null,
      norm.bookingId ? `ref:${norm.bookingId}` : null,
    ].filter(Boolean);

    if (keys.some((k) => seenKeys.has(k))) return;
    keys.forEach((k) => seenKeys.add(k));
    merged.push(norm);
  };

  remoteList.forEach(addItem);
  localList.forEach(addItem);

  merged.sort((a, b) => {
    const tA = new Date(a.bookedAt || 0).getTime();
    const tB = new Date(b.bookedAt || 0).getTime();
    return (Number.isNaN(tB) ? 0 : tB) - (Number.isNaN(tA) ? 0 : tA);
  });

  return merged;
}

export async function readCachedBookings() {
  const raw = await AsyncStorage.getItem(BOOKINGS_STORAGE_KEY);
  return safeParseArray(raw).map(normalizeBookingRecord).filter(Boolean);
}

export async function writeCachedBookings(list) {
  const normalized = (Array.isArray(list) ? list : [])
    .map(normalizeBookingRecord)
    .filter(Boolean);
  await AsyncStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export async function loadBookings() {
  const cached = await readCachedBookings();

  if (!supabase) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .order('booked_at', { ascending: false });

    if (error) throw error;

    const remoteNormalized = (data || [])
      .map(normalizeBookingRecord)
      .filter(Boolean);
    const combined = mergeBookingsLists(remoteNormalized, cached);
    await writeCachedBookings(combined);
    return combined;
  } catch (err) {
    console.warn('Supabase bookings load fallback to local cache:', err);
    return cached;
  }
}

export async function createBooking(input) {
  const candidate = normalizeBookingRecord({
    ...input,
    bookingId: input?.bookingId || input?.booking_id || generateBookingRef(),
    bookedAt: input?.bookedAt || input?.booked_at || new Date().toISOString(),
    status: input?.status || 'confirmed',
    paymentStatus: input?.paymentStatus || input?.payment_status || 'pending',
  });

  let savedRecord = candidate;

  if (supabase) {
    const payload = await toDbInsertPayload(candidate);
    const { data, error } = await supabase
      .from('bookings')
      .insert([payload])
      .select('*')
      .single();

    if (error) throw error;
    savedRecord = normalizeBookingRecord(data);
  }

  const currentCache = await readCachedBookings();
  const updatedList = mergeBookingsLists([savedRecord], currentCache);
  await writeCachedBookings(updatedList);

  return savedRecord;
}

export async function updateBookingStatus(bookingIdOrUuid, patch = {}) {
  const currentCache = await readCachedBookings();
  const target = currentCache.find(
    (b) =>
      String(b.id || '') === String(bookingIdOrUuid) ||
      String(b.bookingId || '') === String(bookingIdOrUuid)
  );

  const nextStatus = patch.status ?? target?.status ?? 'confirmed';
  const nextPaymentStatus =
    patch.paymentStatus ??
    patch.payment_status ??
    target?.paymentStatus ??
    'pending';
  const nowIso = new Date().toISOString();

  let updatedRecord = normalizeBookingRecord({
    ...(target || {}),
    ...patch,
    status: nextStatus,
    paymentStatus: nextPaymentStatus,
    payment_status: nextPaymentStatus,
    updatedAt: nowIso,
    updated_at: nowIso,
  });

  if (supabase && (target?.id || toValidUuidOrNull(bookingIdOrUuid))) {
    const rowUuid = target?.id || toValidUuidOrNull(bookingIdOrUuid);
    const { data, error } = await supabase
      .from('bookings')
      .update({
        status: updatedRecord.status,
        payment_status: updatedRecord.payment_status,
        updated_at: nowIso,
      })
      .eq('id', rowUuid)
      .select('*')
      .single();

    if (error) throw error;
    updatedRecord = normalizeBookingRecord(data);
  }

  const nextCache = currentCache.map((item) => {
    const matches =
      (target?.id && item.id === target.id) ||
      (target?.bookingId && item.bookingId === target.bookingId) ||
      String(item.bookingId) === String(bookingIdOrUuid) ||
      String(item.id) === String(bookingIdOrUuid);
    return matches ? updatedRecord : item;
  });

  await writeCachedBookings(nextCache);
  return updatedRecord;
}

export async function clearAllBookings() {
  if (supabase) {
    const { error } = await supabase
      .from('bookings')
      .delete()
      .not('id', 'is', null);
    if (error) throw error;
  }

  await AsyncStorage.removeItem(BOOKINGS_STORAGE_KEY);
}