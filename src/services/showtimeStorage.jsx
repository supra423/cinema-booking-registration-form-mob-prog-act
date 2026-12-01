import AsyncStorage from '@react-native-async-storage/async-storage';

const SHOWTIMES_KEY = '@custom_showtimes';
const BOOKINGS_KEY = '@bookings';
export const DEFAULT_SHOWTIME_CAPACITY = 50;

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

export async function loadShowtimes({ upcomingOnly = false } = {}) {
  try {
    const raw = await AsyncStorage.getItem(SHOWTIMES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const normalized = Array.isArray(list)
      ? list.map((item) => ({
          ...item,
          totalSeats:
            Number.isFinite(Number(item?.totalSeats)) && Number(item.totalSeats) > 0
              ? Number(item.totalSeats)
              : DEFAULT_SHOWTIME_CAPACITY,
        }))
      : [];

    if (!upcomingOnly) return normalized;
    const nowMs = Date.now();
    return normalized.filter((item) => isUpcomingSchedule(item.schedule, nowMs));
  } catch (error) {
    console.error('Error loading showtimes:', error);
    return [];
  }
}

export async function saveShowtimes(list) {
  await AsyncStorage.setItem(SHOWTIMES_KEY, JSON.stringify(list));
}

export async function createShowtime({
  movieId,
  cinemaId = '',
  dateStr,
  timeStr,
  ticketPrice,
  totalSeats = DEFAULT_SHOWTIME_CAPACITY,
}) {
  const dt = parseDateTimeInputs(dateStr, timeStr);
  assertFutureSchedule(dt);

  const existing = await loadShowtimes();
  const isoSchedule = dt.toISOString();

  const duplicate = existing.some(
    (item) =>
      String(item.movieId) === String(movieId) &&
      String(item.cinemaId || '') === String(cinemaId || '') &&
      item.schedule === isoSchedule
  );
  if (duplicate) {
    throw new Error('That exact screening time already exists for this selection.');
  }

  const parsedSeats = Number(totalSeats);
  const entry = {
    showtimeId: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    movieId: String(movieId),
    cinemaId: cinemaId ? String(cinemaId) : '',
    schedule: isoSchedule,
    totalSeats:
      Number.isFinite(parsedSeats) && parsedSeats > 0
        ? Math.floor(parsedSeats)
        : DEFAULT_SHOWTIME_CAPACITY,
    ticketPrice:
      ticketPrice !== undefined && ticketPrice !== '' && Number(ticketPrice) > 0
        ? Number(ticketPrice)
        : undefined,
  };

  const updated = [entry, ...existing];
  await saveShowtimes(updated);
  return updated;
}

export async function updateShowtime(showtimeId, patch) {
  if (patch?.schedule !== undefined) {
    assertFutureSchedule(patch.schedule);
  }

  const existing = await loadShowtimes();
  const updated = existing.map((item) =>
    item.showtimeId === showtimeId
      ? {
          ...item,
          ...patch,
          schedule: patch?.schedule
            ? new Date(patch.schedule).toISOString()
            : item.schedule,
        }
      : item
  );
  await saveShowtimes(updated);
  return updated;
}

export async function deleteShowtime(showtimeId) {
  const existing = await loadShowtimes();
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

export async function getBookedTicketsForShowtime(movieId, showtimeIdOrSchedule, cinemaId = '') {
  const bookings = await loadBookingsSafe();
  return bookings.reduce((sum, b) => {
    if (String(b?.status || '').toLowerCase() === 'cancelled') return sum;
    if (String(b?.movieId ?? '') !== String(movieId)) return sum;

    const matchesShowtimeId =
      b?.showtimeId && showtimeIdOrSchedule && String(b.showtimeId) === String(showtimeIdOrSchedule);
    const matchesSchedule =
      b?.schedule && showtimeIdOrSchedule && String(b.schedule) === String(showtimeIdOrSchedule);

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
    loadShowtimes(),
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
      if (slot.cinemaId && b?.cinemaId && String(b.cinemaId) !== String(slot.cinemaId)) {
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