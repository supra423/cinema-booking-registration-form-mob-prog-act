import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { cinemas } from '../models/cinema';

const SHOWTIMES_KEY = '@custom_showtimes';
const BOOKINGS_KEY = '@bookings';
export const DEFAULT_SHOWTIME_CAPACITY = 50;
export const DEFAULT_RUNTIME_MINUTES = 120;

export function parseRuntimeToMinutes(runtimeValue, fallbackMinutes = DEFAULT_RUNTIME_MINUTES) {
  if (typeof runtimeValue === 'number' && Number.isFinite(runtimeValue) && runtimeValue > 0) {
    return Math.round(runtimeValue);
  }
  const str = String(runtimeValue || '').trim().toLowerCase();
  if (!str) return fallbackMinutes;

  const hourMatch = str.match(/(\d+)\s*h/);
  const minMatch = str.match(/(\d+)\s*m/);
  const hours = hourMatch ? Number(hourMatch[1]) : 0;
  const mins = minMatch ? Number(minMatch[1]) : 0;

  if (hours > 0 || mins > 0) {
    return hours * 60 + mins;
  }

  const numericOnly = Number(str);
  return Number.isFinite(numericOnly) && numericOnly > 0
    ? Math.round(numericOnly)
    : fallbackMinutes;
}

export function computeEndTimeIso(startIsoOrDate, runtimeMinutes = DEFAULT_RUNTIME_MINUTES) {
  const startDt = startIsoOrDate instanceof Date ? startIsoOrDate : new Date(startIsoOrDate);
  if (Number.isNaN(startDt.getTime())) {
    return new Date(Date.now() + runtimeMinutes * 60 * 1000).toISOString();
  }
  const safeMins =
    Number.isFinite(Number(runtimeMinutes)) && Number(runtimeMinutes) > 0
      ? Number(runtimeMinutes)
      : DEFAULT_RUNTIME_MINUTES;
  return new Date(startDt.getTime() + safeMins * 60 * 1000).toISOString();
}

export function formatHHMM(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) {
    return '13:00';
  }
  const hr = String(dateObj.getHours()).padStart(2, '0');
  const min = String(dateObj.getMinutes()).padStart(2, '0');
  return `${hr}:${min}`;
}

export function parseDateTimeInputs(dateStr, timeStr) {
  const cleanDate = String(dateStr || '').trim();
  const cleanTime = String(timeStr || '').trim();
  const dateMatch = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = cleanTime.match(/^(\d{1,2}):(\d{2})$/);

  if (!dateMatch || !timeMatch) {
    throw new Error('Use YYYY-MM-DD for date and HH:MM (24-hour) for time.');
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    throw new Error('Invalid screening date or time.');
  }

  return dt;
}

export function assertFutureSchedule(isoOrDate) {
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) {
    throw new Error('Invalid screening schedule.');
  }
  if (dt.getTime() <= Date.now()) {
    throw new Error('Showtime must be scheduled in the future.');
  }
  return dt;
}

export function isUpcomingSchedule(isoOrDate, nowMs = Date.now()) {
  const dt = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return !Number.isNaN(dt.getTime()) && dt.getTime() > nowMs;
}

function normalizeShowtimeItem(item) {
  const scheduleIso = new Date(
    item?.start_time ?? item?.schedule ?? Date.now()
  ).toISOString();

  const runtimeMinutes = parseRuntimeToMinutes(
    item?.runtime_minutes ?? item?.runtimeMinutes ?? item?.runtime,
    DEFAULT_RUNTIME_MINUTES
  );

  const endTimeIso = item?.end_time ?? item?.endTime
    ? new Date(item.end_time ?? item.endTime).toISOString()
    : computeEndTimeIso(scheduleIso, runtimeMinutes);

  const totalSeats =
    Number.isFinite(Number(item?.total_seats ?? item?.totalSeats)) &&
    Number(item?.total_seats ?? item?.totalSeats) > 0
      ? Number(item?.total_seats ?? item?.totalSeats)
      : DEFAULT_SHOWTIME_CAPACITY;

  const rawRemaining = item?.remaining_tickets ?? item?.remainingTickets;
  const remainingTickets =
    rawRemaining !== undefined &&
    rawRemaining !== null &&
    Number.isFinite(Number(rawRemaining))
      ? Math.max(0, Math.min(totalSeats, Number(rawRemaining)))
      : totalSeats;

  const parsedPrice = Number(item?.ticket_price ?? item?.ticketPrice);

  return {
    id: item?.id ?? null,
    showtimeId: String(
      item?.client_showtime_id ?? item?.showtimeId ?? item?.id ?? Date.now()
    ),
    movieId: String(item?.movie_id ?? item?.movieId ?? ''),
    cinemaId: String(item?.cinema_id ?? item?.cinemaId ?? ''),
    screenNumber: String(item?.screen_number ?? item?.screenNumber ?? 'Screen 1'),
    schedule: scheduleIso,
    startTime: scheduleIso,
    endTime: endTimeIso,
    runtimeMinutes,
    totalSeats,
    remainingTickets,
    ticketPrice:
      Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : undefined,
    isDeleted: Boolean(item?.is_deleted ?? item?.isDeleted ?? false),
  };
}

async function readLocalShowtimes() {
  try {
    const raw = await AsyncStorage.getItem(SHOWTIMES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.map(normalizeShowtimeItem).filter((s) => !s.isDeleted)
      : [];
  } catch (error) {
    console.error('Error reading local showtimes:', error);
    return [];
  }
}

export async function saveShowtimes(list) {
  await AsyncStorage.setItem(SHOWTIMES_KEY, JSON.stringify(list));
}

export async function loadShowtimes({ upcomingOnly = false, movieId = '' } = {}) {
  let list = await readLocalShowtimes();

  if (supabase) {
    try {
      let query = supabase
        .from('showtimes')
        .select('*')
        .order('start_time', { ascending: true });

      if (movieId) {
        query = query.eq('movie_id', String(movieId));
      }

      const { data, error } = await query;
      if (error) throw error;

      if (Array.isArray(data)) {
        const remoteActive = data
          .filter((row) => !row?.is_deleted)
          .map(normalizeShowtimeItem);

        if (movieId) {
          const others = list.filter(
            (item) => String(item.movieId) !== String(movieId)
          );
          list = [...remoteActive, ...others];
        } else {
          list = remoteActive;
        }
        await saveShowtimes(list);
      }
    } catch (err) {
      console.warn(
        'Using cached showtimes (Supabase read fallback):',
        err?.message || err
      );
    }
  }

  const filtered = movieId
    ? list.filter((item) => String(item.movieId) === String(movieId))
    : list;

  if (!upcomingOnly) return filtered;
  const nowMs = Date.now();
  return filtered.filter((item) => isUpcomingSchedule(item.schedule, nowMs));
}

export async function createShowtime({
  movieId,
  cinemaId = '',
  screenNumber = 'Screen 1',
  dateStr,
  timeStr = '',
  runtime = '2h 00m',
  ticketPrice,
  totalSeats = DEFAULT_SHOWTIME_CAPACITY,
}) {
  if (!cinemaId || !String(cinemaId).trim()) {
    throw new Error('Cinema is required to create a showtime.');
  }

  const normalizedCinemaId = String(cinemaId).trim();
  const matchedCinema = cinemas.find(
    (c) => String(c.cinemaId) === normalizedCinemaId
  );
  const dt = parseDateTimeInputs(dateStr, timeStr);
  assertFutureSchedule(dt);

  const isoSchedule = dt.toISOString();
  const runtimeMinutes = parseRuntimeToMinutes(runtime, DEFAULT_RUNTIME_MINUTES);
  const endTimeIso = computeEndTimeIso(dt, runtimeMinutes);
  const existing = await loadShowtimes();

  const duplicate = existing.some(
    (item) =>
      String(item.movieId) === String(movieId) &&
      String(item.cinemaId || '') === normalizedCinemaId &&
      item.schedule === isoSchedule
  );
  if (duplicate) {
    throw new Error(
      'That exact screening time already exists for this selection.'
    );
  }

  const parsedSeats = Number(totalSeats);
  const validSeats =
    Number.isFinite(parsedSeats) && parsedSeats > 0
      ? Math.floor(parsedSeats)
      : DEFAULT_SHOWTIME_CAPACITY;

  const parsedPrice =
    ticketPrice !== undefined && ticketPrice !== '' && Number(ticketPrice) > 0
      ? Number(ticketPrice)
      : 250;

  const clientShowtimeId = `st_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;

  const dbPayload = {
    client_showtime_id: clientShowtimeId,
    showtime_id: clientShowtimeId,
    movie_id: String(movieId),
    cinema_id: normalizedCinemaId,
    screen_number: String(screenNumber || 'Screen 1').trim() || 'Screen 1',
    start_time: isoSchedule,
    end_time: endTimeIso,
    runtime_minutes: runtimeMinutes,
    ticket_price: parsedPrice,
    total_seats: validSeats,
    remaining_tickets: validSeats,
    mall_opening_time: matchedCinema?.hours?.split('-')[0]?.trim() || '10:00:00',
    is_admin_slot: true,
    is_deleted: false,
    synced_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  let savedItem = normalizeShowtimeItem({
    ...dbPayload,
    showtimeId: clientShowtimeId,
  });

  if (supabase) {
    const { data, error } = await supabase
      .from('showtimes')
      .insert([dbPayload])
      .select('*')
      .single();
    if (error) throw error;
    savedItem = normalizeShowtimeItem(data);
  }

  const updated = [savedItem, ...existing];
  await saveShowtimes(updated);
  return updated;
}

export async function updateShowtime(showtimeId, patch) {
  if (patch?.schedule !== undefined) {
    assertFutureSchedule(patch.schedule);
  }

  const existing = await loadShowtimes();
  const current = existing.find((item) => item.showtimeId === showtimeId);
  if (!current) {
    throw new Error('Showtime not found.');
  }

  const nextSchedule = patch?.schedule
    ? new Date(patch.schedule).toISOString()
    : current.schedule;
  const nextRuntimeMinutes =
    patch?.runtime !== undefined || patch?.runtimeMinutes !== undefined
      ? parseRuntimeToMinutes(
          patch.runtimeMinutes ?? patch.runtime,
          current.runtimeMinutes || DEFAULT_RUNTIME_MINUTES
        )
      : current.runtimeMinutes || DEFAULT_RUNTIME_MINUTES;
  const nextEndTime = computeEndTimeIso(nextSchedule, nextRuntimeMinutes);

  const nextTotalSeats =
    patch?.totalSeats !== undefined && Number(patch.totalSeats) > 0
      ? Math.floor(Number(patch.totalSeats))
      : current.totalSeats;
  const nextRemaining =
    patch?.remainingTickets !== undefined
      ? Math.max(0, Math.min(nextTotalSeats, Number(patch.remainingTickets)))
      : Math.min(current.remainingTickets ?? nextTotalSeats, nextTotalSeats);

  const nextCinemaId =
    patch?.cinemaId !== undefined && String(patch.cinemaId).trim() !== ''
      ? String(patch.cinemaId).trim()
      : current.cinemaId;

  const dbPatch = {
    ...(patch?.movieId !== undefined ? { movie_id: String(patch.movieId) } : {}),
    ...(nextCinemaId ? { cinema_id: nextCinemaId } : {}),
    ...(patch?.screenNumber !== undefined
      ? { screen_number: String(patch.screenNumber) }
      : {}),
    start_time: nextSchedule,
    end_time: nextEndTime,
    runtime_minutes: nextRuntimeMinutes,
    total_seats: nextTotalSeats,
    remaining_tickets: nextRemaining,
    ...(patch?.ticketPrice !== undefined && Number(patch.ticketPrice) > 0
      ? { ticket_price: Number(patch.ticketPrice) }
      : {}),
    synced_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  let updatedItem = normalizeShowtimeItem({
    ...current,
    ...patch,
    cinemaId: nextCinemaId,
    start_time: nextSchedule,
    end_time: nextEndTime,
    runtime_minutes: nextRuntimeMinutes,
    total_seats: nextTotalSeats,
    remaining_tickets: nextRemaining,
  });

  if (supabase) {
    const query = supabase.from('showtimes').update(dbPatch);
    const { data, error } = await (current.id
      ? query.eq('id', current.id)
      : query.eq('client_showtime_id', showtimeId)
    )
      .select('*')
      .single();

    if (error) throw error;
    updatedItem = normalizeShowtimeItem(data);
  }

  const updated = existing.map((item) =>
    item.showtimeId === showtimeId ? updatedItem : item
  );
  await saveShowtimes(updated);
  return updated;
}

export async function deleteShowtime(showtimeId) {
  const existing = await readLocalShowtimes();
  const target = existing.find((item) => item.showtimeId === showtimeId);

  if (supabase) {
    const query = supabase.from('showtimes').delete();
    const { error } = await (target?.id
      ? query.eq('id', target.id)
      : query.eq('client_showtime_id', showtimeId));
    if (error) throw error;
  }

  const updated = existing.filter((item) => item.showtimeId !== showtimeId);
  await saveShowtimes(updated);
  return updated;
}

async function loadBookingsSafe() {
  try {
    const raw = await AsyncStorage.getItem(BOOKINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getBookedTicketsForShowtime(
  movieId,
  showtimeIdOrSchedule,
  cinemaId = ''
) {
  const bookings = await loadBookingsSafe();
  return bookings.reduce((sum, b) => {
    if (String(b?.status || '').toLowerCase() === 'cancelled') return sum;
    if (String(b?.movieId ?? '') !== String(movieId)) return sum;

    const matchesShowtimeId =
      b?.showtimeId &&
      showtimeIdOrSchedule &&
      String(b.showtimeId) === String(showtimeIdOrSchedule);
    const matchesSchedule =
      b?.schedule &&
      showtimeIdOrSchedule &&
      String(b.schedule) === String(showtimeIdOrSchedule);

    if (!matchesShowtimeId && !matchesSchedule) return sum;
    if (cinemaId && b?.cinemaId && String(b.cinemaId) !== String(cinemaId)) return sum;

    const qty = Number(b?.quantity);
    const seatCount = Array.isArray(b?.seats) ? b.seats.length : 0;
    return sum + (Number.isFinite(qty) && qty > 0 ? qty : seatCount);
  }, 0);
}

export async function getRemainingTicketsForShowtime(
  movieId,
  showtimeIdOrSchedule,
  cinemaId = '',
  totalSeats = DEFAULT_SHOWTIME_CAPACITY
) {
  const capacity =
    Number.isFinite(Number(totalSeats)) && Number(totalSeats) > 0
      ? Number(totalSeats)
      : DEFAULT_SHOWTIME_CAPACITY;
  const booked = await getBookedTicketsForShowtime(
    movieId,
    showtimeIdOrSchedule,
    cinemaId
  );
  return Math.max(0, capacity - booked);
}

export async function getRemainingTicketsForMovie(movieId, cinemaId = '') {
  const nowMs = Date.now();
  const [customShowtimes, bookings] = await Promise.all([
    loadShowtimes({ movieId }),
    loadBookingsSafe(),
  ]);

  const upcomingSlots = customShowtimes.filter(
    (s) =>
      String(s.movieId) === String(movieId) &&
      isUpcomingSchedule(s.schedule, nowMs) &&
      (!cinemaId || !s.cinemaId || String(s.cinemaId) === String(cinemaId))
  );

  if (upcomingSlots.length === 0) {
    return 0;
  }

  let totalRemaining = 0;
  for (const slot of upcomingSlots) {
    const cap =
      Number.isFinite(Number(slot.totalSeats)) && Number(slot.totalSeats) > 0
        ? Number(slot.totalSeats)
        : DEFAULT_SHOWTIME_CAPACITY;

    const bookedForSlot = bookings.reduce((sum, b) => {
      if (String(b?.status || '').toLowerCase() === 'cancelled') return sum;
      if (String(b?.movieId ?? '') !== String(movieId)) return sum;
      const sameSlot =
        (b?.showtimeId && String(b.showtimeId) === String(slot.showtimeId)) ||
        (b?.schedule && String(b.schedule) === String(slot.schedule));
      if (!sameSlot) return sum;
      if (
        slot.cinemaId &&
        b?.cinemaId &&
        String(b.cinemaId) !== String(slot.cinemaId)
      ) {
        return sum;
      }
      const qty = Number(b?.quantity);
      const seatCount = Array.isArray(b?.seats) ? b.seats.length : 0;
      return sum + (Number.isFinite(qty) && qty > 0 ? qty : seatCount);
    }, 0);

    totalRemaining += Math.max(0, cap - bookedForSlot);
  }

  return totalRemaining;
}