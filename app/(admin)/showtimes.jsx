import React, { useCallback, useMemo, useState } from 'react';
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

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultUpcomingTimeString() {
  const next = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const hr = String(next.getHours()).padStart(2, '0');
  const min = String(next.getMinutes()).padStart(2, '0');
  return `${hr}:${min}`;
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
  const [dateStr, setDateStr] = useState(getTodayDateString);
  const [timeStr, setTimeStr] = useState(getDefaultUpcomingTimeString);
  const [totalSeatsStr, setTotalSeatsStr] = useState(String(DEFAULT_SHOWTIME_CAPACITY));
  const [editingId, setEditingId] = useState(null);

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

    if (!selectedMovieId && validMovies.length > 0) {
      setSelectedMovieId(String(validMovies[0].movieId));
      setMovieSearchQuery(String(validMovies[0].title || ''));
    }
  }, [computeTicketCounts, selectedMovieId]);

  useFocusEffect(
    useCallback(() => {
      refreshData();
    }, [refreshData])
  );

  const resetForm = () => {
    setEditingId(null);
    setShowSearchMatches(false);
    setDateStr(getTodayDateString());
    setTimeStr(getDefaultUpcomingTimeString());
    setTotalSeatsStr(String(DEFAULT_SHOWTIME_CAPACITY));
  };

  const handleMovieSearchChange = (text) => {
    setMovieSearchQuery(text);
    setShowSearchMatches(true);

    const trimmed = text.trim().toLowerCase();
    if (!trimmed) {
      setSelectedMovieId('');
      return;
    }

    const exact = movies.find(
      (m) => String(m.title || '').trim().toLowerCase() === trimmed
    );
    if (exact) {
      setSelectedMovieId(String(exact.movieId));
      return;
    }

    const firstMatch = movies.find((m) =>
      String(m.title || '').toLowerCase().includes(trimmed)
    );
    setSelectedMovieId(firstMatch ? String(firstMatch.movieId) : '');
  };

  const matchingMovies = useMemo(() => {
    const trimmed = movieSearchQuery.trim().toLowerCase();
    if (!trimmed) return movies;
    return movies.filter((m) =>
      String(m.title || '').toLowerCase().includes(trimmed)
    );
  }, [movies, movieSearchQuery]);

  const handleSaveShowtime = async () => {
    const resolvedMovieId =
      selectedMovieId ||
      (matchingMovies.length === 1 ? String(matchingMovies[0].movieId) : '');

    if (!resolvedMovieId) {
      Alert.alert(
        'Failed to Save Showtime',
        movies.length === 0
          ? 'Add a movie first before creating a showtime.'
          : 'Type and pick a valid existing movie first.'
      );
      return;
    }

    try {
      const dt = parseDateTimeInputs(dateStr, timeStr);
      assertFutureSchedule(dt);

      const parsedSeats = Number(totalSeatsStr);
      const validSeats =
        Number.isFinite(parsedSeats) && parsedSeats > 0
          ? Math.floor(parsedSeats)
          : DEFAULT_SHOWTIME_CAPACITY;

      if (editingId) {
        await updateShowtime(editingId, {
          movieId: String(resolvedMovieId),
          cinemaId: selectedCinemaId ? String(selectedCinemaId) : '',
          schedule: dt.toISOString(),
          totalSeats: validSeats,
        });
        const upcoming = await loadShowtimes({ upcomingOnly: true });
        setShowtimes(upcoming);
        await computeTicketCounts(movies, upcoming);
        resetForm();
        Alert.alert('Showtime Updated', 'Screening schedule was updated.');
      } else {
        await createShowtime({
          movieId: resolvedMovieId,
          cinemaId: selectedCinemaId,
          dateStr,
          timeStr,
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
    setEditingId(item.showtimeId);
    setSelectedMovieId(String(item.movieId));
    setMovieSearchQuery(targetMovie?.title || '');
    setShowSearchMatches(false);
    setSelectedCinemaId(item.cinemaId ? String(item.cinemaId) : '');
    setTotalSeatsStr(String(item.totalSeats ?? DEFAULT_SHOWTIME_CAPACITY));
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

  const selectedMovieObj = movies.find(
    (m) => String(m.movieId) === String(selectedMovieId)
  );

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
          Create & manage upcoming screening schedules per movie
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>1. Select Movie (Type to Search)</Text>
          <TextInput
            style={styles.input}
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
                        setSelectedMovieId(idStr);
                        setMovieSearchQuery(String(m.title || ''));
                        setShowSearchMatches(false);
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
                  No matching movie for "{movieSearchQuery.trim()}"
                </Text>
              )}
            </View>
          )}

          {selectedMovieObj ? (
            <Text style={styles.summaryText}>
              Selected: [{getMovieInitial(selectedMovieObj.title)}] {selectedMovieObj.title} • {activeMovieRemaining} tickets left
            </Text>
          ) : null}

          <Text style={styles.label}>2. Cinema Scope (Optional)</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipRow}
          >
            <TouchableOpacity
              style={[styles.chip, selectedCinemaId === '' && styles.chipActive]}
              onPress={() => setSelectedCinemaId('')}
            >
              <Text
                style={[
                  styles.chipText,
                  selectedCinemaId === '' && styles.chipTextActive,
                ]}
              >
                All Cinemas
              </Text>
            </TouchableOpacity>
            {cinemaList.map((c) => {
              const active = String(c.cinemaId) === String(selectedCinemaId);
              return (
                <TouchableOpacity
                  key={String(c.cinemaId)}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedCinemaId(String(c.cinemaId))}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {c.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <Text style={styles.label}>3. Date (YYYY-MM-DD) & Time (HH:MM)</Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="2026-12-02"
              placeholderTextColor="#888"
              value={dateStr}
              onChangeText={setDateStr}
            />
            <TextInput
              style={[styles.input, { width: 100 }]}
              placeholder="14:00"
              placeholderTextColor="#888"
              value={timeStr}
              onChangeText={setTimeStr}
            />
          </View>

          <Text style={styles.label}>4. Seat Capacity</Text>
          <TextInput
            style={styles.input}
            placeholder="60"
            placeholderTextColor="#888"
            keyboardType="numeric"
            value={totalSeatsStr}
            onChangeText={setTotalSeatsStr}
          />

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
                  {formatSlot(item.schedule)} •{' '}
                  {cinemaObj ? cinemaObj.name : 'All Cinemas'}
                </Text>
                <Text style={styles.ticketMeta}>
                  Remaining Tickets: {rem} / {item.totalSeats ?? DEFAULT_SHOWTIME_CAPACITY}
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
  subtitle: { color: '#aaa', fontSize: 14, marginBottom: 4 },
  sectionTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginTop: 8 },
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
  chipText: { color: '#ccc', fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#fff', fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 },
  input: {
    backgroundColor: '#fff',
    color: '#111',
    padding: 10,
    borderRadius: 6,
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