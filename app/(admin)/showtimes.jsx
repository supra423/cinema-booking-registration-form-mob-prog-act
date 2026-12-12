import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { loadMovies } from '../../src/services/movieStorage';
import { cinemas, loadCinemas } from '../../src/models/cinema';
import {
  DEFAULT_SHOWTIME_CAPACITY,
  assertFutureSchedule,
  createShowtime,
  deleteShowtime,
  getRemainingTicketsForMovie,
  getRemainingTicketsForShowtime,
  loadShowtimes,
  parseDateTimeInputs,
  updateShowtime,
} from '../../src/services/showtimeStorage';

const DEFAULT_RUNTIME_MINUTES = 120;
const TURNOVER_BUFFER_MINUTES = 15;

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatSlot(isoString) {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function getMovieInitial(title) {
  const clean = String(title ?? '').trim();
  return clean ? clean.charAt(0).toUpperCase() : '#';
}

function parseClockPartToMinutes(partStr, fallbackMinutes) {
  const clean = String(partStr || '').trim();
  const match = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return fallbackMinutes;

  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const meridiem = (match[3] || '').toUpperCase();

  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;

  if (
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    hour > 23 ||
    minute > 59
  ) {
    return fallbackMinutes;
  }

  return hour * 60 + minute;
}

function parseCinemaOperatingWindow(cinema) {
  const rawHours = cinema?.hours || '10:00 AM - 10:00 PM';
  const parts = String(rawHours).split('-');
  const openMinutes = parseClockPartToMinutes(parts[0], 10 * 60);
  let closeMinutes = parseClockPartToMinutes(parts[1], 22 * 60);

  if (closeMinutes === 0 && openMinutes > 0) {
    closeMinutes = 24 * 60;
  }

  return { openMinutes, closeMinutes };
}

function formatMinutesTo12Hour(totalMinutes) {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

function extractMovieRuntimeMinutes(movie) {
  if (!movie) return DEFAULT_RUNTIME_MINUTES;
  const candidate =
    movie.runtimeMinutes ??
    movie.runtime_minutes ??
    movie.durationMinutes ??
    movie.duration_minutes ??
    movie.runtime ??
    movie.duration;

  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
    return Math.round(candidate);
  }

  const str = String(candidate || '');
  const hoursMatch = str.match(/(\d+)\s*h/i);
  const minsMatch = str.match(/(\d+)\s*m/i);
  const hours = hoursMatch ? Number(hoursMatch[1]) : 0;
  const mins = minsMatch ? Number(minsMatch[1]) : 0;
  const total = hours * 60 + mins;
  if (total > 0) return total;

  const numericOnly = Number(str.replace(/[^\d.]/g, ''));
  return Number.isFinite(numericOnly) && numericOnly > 0
    ? Math.round(numericOnly)
    : DEFAULT_RUNTIME_MINUTES;
}

function evaluateScheduleFit({
  dateStr,
  timeStr,
  cinema,
  movie,
  bufferMinutes = TURNOVER_BUFFER_MINUTES,
}) {
  const runtimeMinutes = extractMovieRuntimeMinutes(movie);
  if (!cinema) {
    return {
      valid: false,
      severity: 'neutral',
      runtimeMinutes,
      openText: '--:--',
      closeText: '--:--',
      startText: '--:--',
      endText: '--:--',
      message: 'Select a target cinema first to check operating hours.',
    };
  }

  const { openMinutes, closeMinutes } = parseCinemaOperatingWindow(cinema);

  try {
    const dt = parseDateTimeInputs(dateStr, timeStr);
    const startMinutes = dt.getHours() * 60 + dt.getMinutes();
    const finishWithBufferMinutes = startMinutes + runtimeMinutes + bufferMinutes;
    const movieOnlyEndMinutes = startMinutes + runtimeMinutes;

    const startsBeforeOpen = startMinutes < openMinutes;
    const exceedsClose = finishWithBufferMinutes > closeMinutes;
    const isPast = dt.getTime() <= Date.now();

    if (startsBeforeOpen) {
      return {
        valid: false,
        severity: 'error',
        runtimeMinutes,
        openText: formatMinutesTo12Hour(openMinutes),
        closeText: formatMinutesTo12Hour(closeMinutes),
        startText: formatMinutesTo12Hour(startMinutes),
        endText: formatMinutesTo12Hour(finishWithBufferMinutes),
        message: `Starts before ${cinema.name} opens (${formatMinutesTo12Hour(openMinutes)}).`,
      };
    }

    if (exceedsClose) {
      return {
        valid: false,
        severity: 'error',
        runtimeMinutes,
        openText: formatMinutesTo12Hour(openMinutes),
        closeText: formatMinutesTo12Hour(closeMinutes),
        startText: formatMinutesTo12Hour(startMinutes),
        endText: formatMinutesTo12Hour(finishWithBufferMinutes),
        message: `Finishes around ${formatMinutesTo12Hour(finishWithBufferMinutes)} (${runtimeMinutes}m runtime + ${bufferMinutes}m buffer), exceeding closing (${formatMinutesTo12Hour(closeMinutes)}).`,
      };
    }

    if (isPast) {
      return {
        valid: false,
        severity: 'warning',
        runtimeMinutes,
        openText: formatMinutesTo12Hour(openMinutes),
        closeText: formatMinutesTo12Hour(closeMinutes),
        startText: formatMinutesTo12Hour(startMinutes),
        endText: formatMinutesTo12Hour(finishWithBufferMinutes),
        message: 'Selected date and time is in the past.',
      };
    }

    return {
      valid: true,
      severity: 'ok',
      runtimeMinutes,
      openText: formatMinutesTo12Hour(openMinutes),
      closeText: formatMinutesTo12Hour(closeMinutes),
      startText: formatMinutesTo12Hour(startMinutes),
      endText: formatMinutesTo12Hour(finishWithBufferMinutes),
      message: `Fits ${cinema.name} (${formatMinutesTo12Hour(openMinutes)} – ${formatMinutesTo12Hour(closeMinutes)}) • Movie ends ~${formatMinutesTo12Hour(movieOnlyEndMinutes)}, clear by ~${formatMinutesTo12Hour(finishWithBufferMinutes)} (${runtimeMinutes}m + ${bufferMinutes}m buffer).`,
    };
  } catch {
    return {
      valid: false,
      severity: 'neutral',
      runtimeMinutes,
      openText: formatMinutesTo12Hour(openMinutes),
      closeText: formatMinutesTo12Hour(closeMinutes),
      startText: '--:--',
      endText: '--:--',
      message: `Enter valid YYYY-MM-DD and HH:MM to estimate fit (${formatMinutesTo12Hour(openMinutes)} – ${formatMinutesTo12Hour(closeMinutes)}).`,
    };
  }
}

export default function AdminShowtimesScreen() {
  const [movies, setMovies] = useState([]);
  const [cinemaList, setCinemaList] = useState([]);
  const [showtimes, setShowtimes] = useState([]);
  const [remainingByShowtime, setRemainingByShowtime] = useState({});
  const [remainingByMovie, setRemainingByMovie] = useState({});

  const [movieSearchQuery, setMovieSearchQuery] = useState('');
  const [showSearchMatches, setShowSearchMatches] = useState(false);
  const [selectedMovieId, setSelectedMovieId] = useState('');
  const [selectedCinemaId, setSelectedCinemaId] = useState('');
  const [screenNumber, setScreenNumber] = useState('Screen 1');
  const [dateStr, setDateStr] = useState(getTodayDateString);
  const [timeStr, setTimeStr] = useState('');
  const [totalSeatsStr, setTotalSeatsStr] = useState(
    String(DEFAULT_SHOWTIME_CAPACITY)
  );
  const [editingId, setEditingId] = useState(null);
  const [errors, setErrors] = useState({});

  const hasInitializedMovieRef = useRef(false);

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const computeTicketCounts = useCallback(async (movieList, showtimeList) => {
    const slotEntries = await Promise.all(
      (showtimeList || []).map(async (slot) => {
        const rem = await getRemainingTicketsForShowtime(
          slot.movieId,
          slot.showtimeId,
          slot.cinemaId,
          slot.totalSeats ?? DEFAULT_SHOWTIME_CAPACITY
        );
        return [slot.showtimeId, rem];
      })
    );

    const movieEntries = await Promise.all(
      (movieList || []).map(async (m) => {
        const rem = await getRemainingTicketsForMovie(m.movieId);
        return [String(m.movieId), rem];
      })
    );

    setRemainingByShowtime(Object.fromEntries(slotEntries));
    setRemainingByMovie(Object.fromEntries(movieEntries));
  }, []);

  const refreshData = useCallback(async () => {
    const [storedMovies, storedCinemas, storedShowtimes] = await Promise.all([
      loadMovies(),
      loadCinemas(),
      loadShowtimes({ upcomingOnly: true }),
    ]);
    const validMovies = storedMovies || [];
    const validCinemas = storedCinemas?.length ? storedCinemas : cinemas;

    setMovies(validMovies);
    setCinemaList(validCinemas);
    setShowtimes(storedShowtimes || []);
    await computeTicketCounts(validMovies, storedShowtimes || []);

    if (!hasInitializedMovieRef.current && validMovies.length > 0) {
      hasInitializedMovieRef.current = true;
      setSelectedMovieId(String(validMovies[0].movieId));
      setMovieSearchQuery(String(validMovies[0].title || ''));
    }

    setSelectedCinemaId((prev) => {
      if (prev && validCinemas.some((c) => String(c.cinemaId) === String(prev))) {
        return prev;
      }
      return validCinemas[0]?.cinemaId ? String(validCinemas[0].cinemaId) : '';
    });
  }, [computeTicketCounts]);

  useFocusEffect(
    useCallback(() => {
      refreshData();
    }, [refreshData])
  );

  const resetForm = () => {
    const today = getTodayDateString();
    const defaultCinemaId = (cinemaList.length ? cinemaList : cinemas)[0]?.cinemaId;
    setEditingId(null);
    setShowSearchMatches(false);
    setSelectedCinemaId(defaultCinemaId ? String(defaultCinemaId) : '');
    setScreenNumber('Screen 1');
    setDateStr(today);
    setTimeStr('');
    setTotalSeatsStr(String(DEFAULT_SHOWTIME_CAPACITY));
    setErrors({});
  };

  const handleSelectCinema = (cinemaId) => {
    setSelectedCinemaId(String(cinemaId));
    clearError('cinema');
    clearError('timeStr');
  };

  const handleDateChange = (nextDate) => {
    setDateStr(nextDate);
    clearError('dateStr');
  };

  const handleMovieSearchChange = (text) => {
    setMovieSearchQuery(text);
    setShowSearchMatches(true);
    clearError('movie');

    const trimmed = text.trim().toLowerCase();
    if (!trimmed) {
      setSelectedMovieId('');
      return;
    }

    const exact = movies.find(
      (m) => String(m.title || '').trim().toLowerCase() === trimmed
    );
    setSelectedMovieId(exact ? String(exact.movieId) : '');
  };

  const matchingMovies = useMemo(() => {
    const trimmed = movieSearchQuery.trim().toLowerCase();
    if (!trimmed) return movies;
    return movies.filter((m) =>
      String(m.title || '').toLowerCase().includes(trimmed)
    );
  }, [movies, movieSearchQuery]);

  const selectedMovieObj = useMemo(
    () => movies.find((m) => String(m.movieId) === String(selectedMovieId)),
    [movies, selectedMovieId]
  );

  const selectedCinemaObj = useMemo(
    () =>
      (cinemaList.length ? cinemaList : cinemas).find(
        (c) => String(c.cinemaId) === String(selectedCinemaId)
      ) || null,
    [cinemaList, selectedCinemaId]
  );

  const scheduleFit = useMemo(
    () =>
      evaluateScheduleFit({
        dateStr,
        timeStr,
        cinema: selectedCinemaObj,
        movie: selectedMovieObj,
        bufferMinutes: TURNOVER_BUFFER_MINUTES,
      }),
    [dateStr, timeStr, selectedCinemaObj, selectedMovieObj]
  );

  const handleSaveShowtime = async () => {
    const resolvedMovieId =
      selectedMovieId ||
      (matchingMovies.length === 1 ? String(matchingMovies[0].movieId) : '');

    const availableCinemas = cinemaList.length ? cinemaList : cinemas;
    const resolvedCinemaId = String(
      selectedCinemaId || availableCinemas[0]?.cinemaId || ''
    ).trim();

    const targetCinema = availableCinemas.find(
      (c) => String(c.cinemaId) === resolvedCinemaId
    );

    const nextErrors = {};
    if (!resolvedMovieId) nextErrors.movie = true;
    if (!resolvedCinemaId || !targetCinema) nextErrors.cinema = true;
    if (!dateStr.trim()) nextErrors.dateStr = true;
    if (!timeStr.trim()) nextErrors.timeStr = true;
    if (!screenNumber.trim()) nextErrors.screenNumber = true;

    const parsedSeats = Number(totalSeatsStr);
    if (!Number.isFinite(parsedSeats) || parsedSeats <= 0) {
      nextErrors.totalSeats = true;
    }

    setErrors(nextErrors);

    if (!resolvedMovieId) {
      Alert.alert(
        'Failed to Save Showtime',
        movies.length === 0
          ? 'Add a movie first before creating a showtime.'
          : 'Type and pick a valid existing movie first.'
      );
      return;
    }

    if (nextErrors.cinema) {
      Alert.alert(
        'Select Target Cinema',
        'Please pick a specific cinema branch before saving.'
      );
      return;
    }

    if (
      nextErrors.dateStr ||
      nextErrors.timeStr ||
      nextErrors.screenNumber ||
      nextErrors.totalSeats
    ) {
      Alert.alert(
        'Missing Required Fields',
        'Please fill in all highlighted fields.'
      );
      return;
    }

    try {
      const dt = parseDateTimeInputs(dateStr, timeStr);
      assertFutureSchedule(dt);

      const { openMinutes, closeMinutes } =
        parseCinemaOperatingWindow(targetCinema);
      const startMinutes = dt.getHours() * 60 + dt.getMinutes();
      const runtimeMinutes = extractMovieRuntimeMinutes(selectedMovieObj);
      const endWithBufferMinutes =
        startMinutes + runtimeMinutes + TURNOVER_BUFFER_MINUTES;

      if (startMinutes < openMinutes) {
        setErrors((prev) => ({ ...prev, timeStr: true }));
        Alert.alert(
          'Before Mall Opening',
          `Screening cannot start before ${targetCinema.name} opens (${formatMinutesTo12Hour(openMinutes)}).`
        );
        return;
      }

      if (endWithBufferMinutes > closeMinutes) {
        setErrors((prev) => ({ ...prev, timeStr: true }));
        Alert.alert(
          'Exceeds Mall Closing Time',
          `With a ${runtimeMinutes}-minute runtime + ${TURNOVER_BUFFER_MINUTES}-minute buffer, this screening finishes around ${formatMinutesTo12Hour(
            endWithBufferMinutes
          )}, past closing (${formatMinutesTo12Hour(closeMinutes)}).`
        );
        return;
      }

      const validSeats = Math.floor(parsedSeats);
      const resolvedPrice =
        Number(selectedMovieObj?.ticketPrice) > 0
          ? Number(selectedMovieObj.ticketPrice)
          : 250;

      if (editingId) {
        await updateShowtime(editingId, {
          movieId: String(resolvedMovieId),
          cinemaId: resolvedCinemaId,
          screenNumber: String(screenNumber || 'Screen 1').trim() || 'Screen 1',
          schedule: dt.toISOString(),
          runtimeMinutes,
          totalSeats: validSeats,
          ticketPrice: resolvedPrice,
        });
        const upcoming = await loadShowtimes({ upcomingOnly: true });
        setShowtimes(upcoming);
        await computeTicketCounts(movies, upcoming);
        resetForm();
        Alert.alert('Showtime Updated', 'Screening schedule was updated.');
      } else {
        await createShowtime({
          movieId: resolvedMovieId,
          cinemaId: resolvedCinemaId,
          screenNumber: String(screenNumber || 'Screen 1').trim() || 'Screen 1',
          dateStr,
          timeStr,
          runtime: runtimeMinutes,
          ticketPrice: resolvedPrice,
          totalSeats: validSeats,
        });
        const upcoming = await loadShowtimes({ upcomingOnly: true });
        setShowtimes(upcoming);
        await computeTicketCounts(movies, upcoming);
        resetForm();
        Alert.alert(
          'Showtime Created',
          'New upcoming screening schedule is now available.'
        );
      }
    } catch (error) {
      setErrors((prev) => ({ ...prev, dateStr: true, timeStr: true }));
      Alert.alert(
        'Failed to Save Showtime',
        error?.message || 'Could not save showtime.'
      );
    }
  };

  const handleStartEdit = (item) => {
    const dt = new Date(item.schedule);
    const targetMovie = movies.find(
      (m) => String(m.movieId) === String(item.movieId)
    );
    const availableCinemas = cinemaList.length ? cinemaList : cinemas;
    const validCinemaId =
      item.cinemaId &&
      availableCinemas.some((c) => String(c.cinemaId) === String(item.cinemaId))
        ? String(item.cinemaId)
        : String(availableCinemas[0]?.cinemaId || '');

    hasInitializedMovieRef.current = true;
    setEditingId(item.showtimeId);
    setSelectedMovieId(String(item.movieId));
    setMovieSearchQuery(targetMovie?.title || '');
    setShowSearchMatches(false);
    setSelectedCinemaId(validCinemaId);
    setScreenNumber(item.screenNumber || 'Screen 1');
    setTotalSeatsStr(String(item.totalSeats ?? DEFAULT_SHOWTIME_CAPACITY));
    setErrors({});
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      const hr = String(dt.getHours()).padStart(2, '0');
      const min = String(dt.getMinutes()).padStart(2, '0');
      setDateStr(`${y}-${m}-${d}`);
      setTimeStr(`${hr}:${min}`);
    }
  };

  const handleDelete = (showtimeId) => {
    Alert.alert('Delete Showtime', 'Remove this screening schedule?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteShowtime(showtimeId);
            const upcoming = await loadShowtimes({ upcomingOnly: true });
            setShowtimes(upcoming);
            await computeTicketCounts(movies, upcoming);
            if (editingId === showtimeId) resetForm();
            Alert.alert('Showtime Deleted', 'Screening schedule removed.');
          } catch (error) {
            Alert.alert(
              'Delete Failed',
              error?.message || 'Could not delete showtime.'
            );
          }
        },
      },
    ]);
  };

  const nowMs = Date.now();
  const filteredShowtimes = showtimes.filter((s) => {
    const isFuture = new Date(s.schedule).getTime() > nowMs;
    const matchesMovie =
      !selectedMovieId || String(s.movieId) === String(selectedMovieId);
    return isFuture && matchesMovie;
  });

  const activeMovieRemaining = selectedMovieId
    ? (remainingByMovie[String(selectedMovieId)] ?? 0)
    : 0;

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Showtime Tickets</Text>
        <Text style={styles.subtitle}>
          Admin-scheduled screenings only • Checked against mall hours &amp; runtime
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>1. Select Movie (Type to Search) *</Text>
          <TextInput
            style={[styles.input, errors.movie && styles.inputError]}
            placeholder="Type movie title or starting letter..."
            placeholderTextColor="#888"
            value={movieSearchQuery}
            onChangeText={handleMovieSearchChange}
            onFocus={() => setShowSearchMatches(true)}
            autoCorrect={false}
          />

          {showSearchMatches && (
            <View style={styles.searchResultsBox}>
              {matchingMovies.length > 0 ? (
                matchingMovies.map((m) => {
                  const idStr = String(m.movieId);
                  const active = idStr === String(selectedMovieId);
                  const movieRem = remainingByMovie[idStr] ?? 0;
                  const initial = getMovieInitial(m.title);

                  return (
                    <TouchableOpacity
                      key={idStr}
                      style={[
                        styles.searchItem,
                        active && styles.searchItemActive,
                      ]}
                      onPress={() => {
                        hasInitializedMovieRef.current = true;
                        setSelectedMovieId(idStr);
                        setMovieSearchQuery(String(m.title || ''));
                        setShowSearchMatches(false);
                        clearError('movie');
                      }}
                    >
                      <View style={styles.initialBadge}>
                        <Text style={styles.initialBadgeText}>{initial}</Text>
                      </View>
                      <Text style={styles.searchItemTitle} numberOfLines={1}>
                        {m.title}
                      </Text>
                      <Text style={styles.searchItemMeta}>{movieRem} left</Text>
                    </TouchableOpacity>
                  );
                })
              ) : (
                <Text style={styles.searchEmpty}>
                  No matching movie for &quot;{movieSearchQuery.trim()}&quot;
                </Text>
              )}
            </View>
          )}

          {selectedMovieObj ? (
            <Text style={styles.summaryText}>
              Selected: [{getMovieInitial(selectedMovieObj.title)}]{' '}
              {selectedMovieObj.title} • {scheduleFit.runtimeMinutes}m runtime •{' '}
              {activeMovieRemaining} tickets left
            </Text>
          ) : null}

          <Text style={styles.label}>2. Target Cinema *</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipRow}
          >
            {cinemaList.map((c) => {
              const active = String(c.cinemaId) === String(selectedCinemaId);
              return (
                <TouchableOpacity
                  key={String(c.cinemaId)}
                  style={[
                    styles.chip,
                    active && styles.chipActive,
                    errors.cinema && !active && styles.chipError,
                  ]}
                  onPress={() => handleSelectCinema(String(c.cinemaId))}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {c.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <Text style={styles.label}>
            3. Date (YYYY-MM-DD) &amp; Start Time (HH:MM, 24h) *
          </Text>
          <View style={styles.row}>
            <TextInput
              style={[
                styles.input,
                { flex: 1 },
                errors.dateStr && styles.inputError,
              ]}
              placeholder="2026-12-12"
              placeholderTextColor="#888"
              value={dateStr}
              onChangeText={handleDateChange}
            />
            <TextInput
              style={[
                styles.input,
                { width: 100 },
                errors.timeStr && styles.inputError,
              ]}
              placeholder="14:00"
              placeholderTextColor="#888"
              value={timeStr}
              onChangeText={(t) => {
                setTimeStr(t);
                clearError('timeStr');
              }}
            />
          </View>

          <View
            style={[
              styles.fitBox,
              scheduleFit.severity === 'ok' && styles.fitBoxOk,
              scheduleFit.severity === 'error' && styles.fitBoxError,
              scheduleFit.severity === 'warning' && styles.fitBoxWarning,
            ]}
          >
            <Text style={styles.fitTitle}>
              Schedule &amp; Runtime Estimate:{' '}
              {scheduleFit.severity === 'ok'
                ? 'Fits Mall Hours'
                : scheduleFit.severity === 'error'
                  ? 'Outside Mall Window'
                  : scheduleFit.severity === 'warning'
                    ? 'Past Time'
                    : 'Pending Input'}
            </Text>
            <Text style={styles.fitText}>{scheduleFit.message}</Text>
          </View>

          <Text style={styles.label}>4. Screen Number &amp; Seat Capacity *</Text>
          <View style={styles.row}>
            <TextInput
              style={[
                styles.input,
                { flex: 1 },
                errors.screenNumber && styles.inputError,
              ]}
              placeholder="Screen 1"
              placeholderTextColor="#888"
              value={screenNumber}
              onChangeText={(t) => {
                setScreenNumber(t);
                clearError('screenNumber');
              }}
            />
            <TextInput
              style={[
                styles.input,
                { width: 100 },
                errors.totalSeats && styles.inputError,
              ]}
              placeholder="50"
              placeholderTextColor="#888"
              keyboardType="numeric"
              value={totalSeatsStr}
              onChangeText={(t) => {
                setTotalSeatsStr(t);
                clearError('totalSeats');
              }}
            />
          </View>

          <View style={styles.row}>
            <Pressable style={styles.primaryBtn} onPress={handleSaveShowtime}>
              <Text style={styles.btnText}>
                {editingId ? 'Update Showtime' : '+ Create Showtime Ticket'}
              </Text>
            </Pressable>
            {editingId && (
              <Pressable style={styles.cancelBtn} onPress={resetForm}>
                <Text style={styles.btnText}>Cancel</Text>
              </Pressable>
            )}
          </View>
        </View>

        <Text style={styles.sectionTitle}>
          Upcoming Showtimes ({filteredShowtimes.length})
        </Text>

        {filteredShowtimes.map((item) => {
          const movieObj = movies.find(
            (m) => String(m.movieId) === String(item.movieId)
          );
          const cinemaObj = cinemaList.find(
            (c) => String(c.cinemaId) === String(item.cinemaId)
          );
          const rem =
            remainingByShowtime[item.showtimeId] ??
            item.totalSeats ??
            DEFAULT_SHOWTIME_CAPACITY;

          return (
            <View key={item.showtimeId} style={styles.ticketItem}>
              <View style={{ flex: 1 }}>
                <Text style={styles.ticketTitle}>
                  {movieObj?.title || `Movie #${item.movieId}`}
                </Text>
                <Text style={styles.ticketMeta}>
                  {formatSlot(item.schedule)} • {item.screenNumber || 'Screen 1'}
                  {cinemaObj ? ` - ${cinemaObj.name}` : ''}
                </Text>
                <Text style={styles.ticketMeta}>
                  Remaining Tickets: {rem} /{' '}
                  {item.totalSeats ?? DEFAULT_SHOWTIME_CAPACITY}
                </Text>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity
                  style={styles.editBadge}
                  onPress={() => handleStartEdit(item)}
                >
                  <Text style={styles.badgeText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.delBadge}
                  onPress={() => handleDelete(item.showtimeId)}
                >
                  <Text style={styles.badgeText}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101010' },
  content: { padding: 16, paddingBottom: 120, gap: 10 },
  title: { color: '#fff', fontSize: 26, fontWeight: '700' },
  subtitle: { color: '#aaa', fontSize: 13, marginBottom: 4 },
  sectionTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 8,
  },
  summaryText: { color: '#38BDF8', fontSize: 13, fontWeight: '600' },
  card: {
    backgroundColor: '#1A1A1A',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  label: { color: '#ddd', fontSize: 13, fontWeight: '600', marginTop: 4 },
  searchResultsBox: {
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: '#3B3B3B',
    borderRadius: 6,
    overflow: 'hidden',
  },
  searchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#303030',
  },
  searchItemActive: {
    backgroundColor: '#2E1818',
  },
  initialBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#D62828',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initialBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  searchItemTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  searchItemMeta: {
    color: '#bbb',
    fontSize: 12,
    fontWeight: '600',
  },
  searchEmpty: {
    color: '#aaa',
    fontSize: 13,
    padding: 10,
    textAlign: 'center',
  },
  chipRow: { flexDirection: 'row', marginVertical: 2 },
  chip: {
    backgroundColor: '#262626',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    marginRight: 8,
  },
  chipActive: { backgroundColor: '#D62828' },
  chipError: { borderWidth: 1, borderColor: '#D62828' },
  chipText: { color: '#ccc', fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 },
  input: {
    backgroundColor: '#fff',
    color: '#111',
    padding: 10,
    borderRadius: 6,
  },
  inputError: {
    borderWidth: 2,
    borderColor: '#D62828',
    backgroundColor: '#FFF5F5',
  },
  fitBox: {
    backgroundColor: '#222222',
    borderWidth: 1,
    borderColor: '#3A3A3A',
    borderRadius: 6,
    padding: 10,
    gap: 3,
  },
  fitBoxOk: {
    borderColor: '#16A34A',
    backgroundColor: '#112418',
  },
  fitBoxError: {
    borderColor: '#D62828',
    backgroundColor: '#2B1313',
  },
  fitBoxWarning: {
    borderColor: '#D97706',
    backgroundColor: '#291E0E',
  },
  fitTitle: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  fitText: {
    color: '#D1D5DB',
    fontSize: 12,
    lineHeight: 17,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: '#D62828',
    padding: 12,
    borderRadius: 6,
    alignItems: 'center',
  },
  cancelBtn: {
    backgroundColor: '#475569',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 6,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  ticketItem: {
    backgroundColor: '#1A1A1A',
    borderLeftWidth: 4,
    borderLeftColor: '#D62828',
    padding: 12,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ticketTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  ticketMeta: { color: '#bbb', fontSize: 12, marginTop: 3 },
  actions: { flexDirection: 'row', gap: 6 },
  editBadge: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  delBadge: {
    backgroundColor: '#991B1B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});