export const DEFAULT_CAPACITY_PER_SLOT = 50;

function buildUpcomingSlots(cinemaId, baseDate = new Date()) {
  const parsedBase = new Date(baseDate);
  const startMs =
    (Number.isNaN(parsedBase.getTime())
      ? Date.now()
      : Math.max(parsedBase.getTime(), Date.now())) +
    60 * 60 * 1000;

  const firstSlot = new Date(startMs);
  if (firstSlot.getMinutes() > 0) {
    firstSlot.setHours(firstSlot.getHours() + 1);
  }
  firstSlot.setMinutes(0, 0, 0);

  if (firstSlot.getHours() >= 22) {
    firstSlot.setDate(firstSlot.getDate() + 1);
    firstSlot.setHours(13, 0, 0, 0);
  } else if (firstSlot.getHours() < 10) {
    firstSlot.setHours(13, 0, 0, 0);
  }

  if (cinemaId === 'sb-central') {
    firstSlot.setHours(firstSlot.getHours() + 1);
    if (firstSlot.getHours() >= 23) {
      firstSlot.setDate(firstSlot.getDate() + 1);
      firstSlot.setHours(14, 0, 0, 0);
    }
  }

  const secondSlot = new Date(firstSlot.getTime() + 3 * 60 * 60 * 1000);
  return [firstSlot.toISOString(), secondSlot.toISOString()];
}

export const showtimes = [];

export function getShowtime(movieId, cinemaId, fallbackDate = new Date()) {
  const nowMs = Date.now();
  const existingSchedule = showtimes.find(
    (item) =>
      String(item.movieId) === String(movieId) &&
      String(item.cinemaId) === String(cinemaId)
  );

  const upcomingSchedules = Array.isArray(existingSchedule?.schedules)
    ? existingSchedule.schedules.filter((iso) => {
        const ts = new Date(iso).getTime();
        return !Number.isNaN(ts) && ts > nowMs;
      })
    : [];

  const finalSchedules =
    upcomingSchedules.length > 0
      ? upcomingSchedules
      : buildUpcomingSlots(cinemaId, fallbackDate);

  return {
    movieId: String(movieId),
    cinemaId: String(cinemaId),
    ticketPrice:
      existingSchedule?.ticketPrice ?? (cinemaId === 'sb-central' ? 280 : 250),
    totalSeatsPerSlot: existingSchedule?.totalSeatsPerSlot ?? DEFAULT_CAPACITY_PER_SLOT,
    schedules: finalSchedules,
  };
}