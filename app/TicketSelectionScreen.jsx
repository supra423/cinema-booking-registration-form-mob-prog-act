import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  createBooking,
  loadBookings,
} from '../src/services/bookingStorage';
import {
  fetchMoviesFromApi,
  loadMovies,
  saveMovies,
} from '../src/services/movieStorage';

const SEAT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const SEATS_PER_ROW = 10;
const TOTAL_SEATS = SEAT_ROWS.length * SEATS_PER_ROW;
const MAX_TICKETS_PER_BOOKING = 12;

function formatScreeningTime(value) {
  if (!value) return 'No schedule selected';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }

  return parsed.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function getOccupiedSeatsForScreening(
  bookings,
  targetMovieId,
  targetCinemaId,
  targetSchedule,
  targetShowtimeId
) {
  const occupied = (Array.isArray(bookings) ? bookings : [])
    .filter((booking) => {
      if (String(booking?.status || '').toLowerCase() === 'cancelled') {
        return false;
      }

      const bookingShowtimeId = String(
        booking?.showtimeId ?? booking?.showtime_id ?? ''
      ).trim();
      if (targetShowtimeId && bookingShowtimeId) {
        return bookingShowtimeId === String(targetShowtimeId).trim();
      }

      const sameMovie =
        String(booking?.movieId ?? booking?.movie_id ?? '') ===
        String(targetMovieId ?? '');
      const sameCinema =
        !targetCinemaId ||
        String(booking?.cinemaId ?? booking?.cinema_id ?? '') ===
          String(targetCinemaId);
      const sameSchedule =
        !targetSchedule ||
        String(booking?.schedule ?? '') === String(targetSchedule);
      return sameMovie && sameCinema && sameSchedule;
    })
    .flatMap((booking) => {
      if (Array.isArray(booking?.seats) && booking.seats.length > 0) {
        return booking.seats;
      }
      const seatStr = String(booking?.seatNumber ?? booking?.seat_number ?? '');
      return seatStr
        ? seatStr
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    });

  return [...new Set(occupied)];
}

export default function TicketSelectionScreen() {
  const router = useRouter();
  const {
    movieId,
    cinemaId,
    schedule,
    showtimeId,
    ticketPrice,
    quantity: quantityParam,
    selectedSeats: selectedSeatsParam,
  } = useLocalSearchParams();
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [occupiedSeats, setOccupiedSeats] = useState([]);

  useEffect(() => {
    const requestedQuantity = Number(quantityParam);
    if (Number.isInteger(requestedQuantity) && requestedQuantity > 0) {
      setQuantity(requestedQuantity);
    }

    if (typeof selectedSeatsParam === 'string' && selectedSeatsParam) {
      setSelectedSeats(
        selectedSeatsParam
          .split(',')
          .map((seat) => seat.trim())
          .filter(Boolean)
      );
    }

    const loadSelectedMovie = async () => {
      try {
        let storedMovies = await loadMovies();
        let selectedMovie = storedMovies.find(
          (item) => String(item.movieId) === String(movieId)
        );

        if (!selectedMovie) {
          const apiMovies = await fetchMoviesFromApi();
          selectedMovie = apiMovies.find(
            (item) => String(item.movieId) === String(movieId)
          );

          if (apiMovies.length > 0) {
            await saveMovies(apiMovies);
          }
        }

        setMovie(selectedMovie || null);

        const bookings = await loadBookings();
        setOccupiedSeats(
          getOccupiedSeatsForScreening(
            bookings,
            movieId,
            cinemaId,
            schedule,
            showtimeId
          )
        );
      } catch (error) {
        setMovie(null);
      } finally {
        setLoading(false);
      }
    };

    loadSelectedMovie();
  }, [movieId, cinemaId, schedule, showtimeId, quantityParam, selectedSeatsParam]);

  const validOccupiedCount = occupiedSeats.filter((seat) => {
    const row = seat.charAt(0);
    const col = Number(seat.slice(1));
    return SEAT_ROWS.includes(row) && col >= 1 && col <= SEATS_PER_ROW;
  }).length;

  const remainingTickets = Math.max(0, TOTAL_SEATS - validOccupiedCount);
  const maxSelectableTickets = Math.min(
    MAX_TICKETS_PER_BOOKING,
    remainingTickets
  );
  const isSoldOut = remainingTickets === 0;

  useEffect(() => {
    if (loading) return;

    setSelectedSeats((current) =>
      current
        .filter((seat) => !occupiedSeats.includes(seat))
        .slice(0, maxSelectableTickets)
    );

    setQuantity((current) => {
      if (maxSelectableTickets === 0) return 0;
      return Math.max(1, Math.min(maxSelectableTickets, current));
    });
  }, [loading, occupiedSeats, maxSelectableTickets]);

  if (loading) {
    return (
      <View style={[styles.container, styles.loadingState]}>
        <Text style={styles.title}>Loading movie...</Text>
      </View>
    );
  }

  if (!movie) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Movie Not Found</Text>
      </ScrollView>
    );
  }

  const resolvedParamPrice = Number(ticketPrice);
  const resolvedMoviePrice = Number(movie.ticketPrice);
  const price =
    Number.isFinite(resolvedParamPrice) && resolvedParamPrice > 0
      ? resolvedParamPrice
      : Number.isFinite(resolvedMoviePrice) && resolvedMoviePrice > 0
        ? resolvedMoviePrice
        : 250;
  const total = quantity * price;

  const changeQuantity = (nextQuantity) => {
    if (maxSelectableTickets === 0) {
      setQuantity(0);
      setSelectedSeats([]);
      return;
    }

    const safeQuantity = Math.max(
      1,
      Math.min(maxSelectableTickets, nextQuantity)
    );
    setQuantity(safeQuantity);
    setSelectedSeats((current) => current.slice(0, safeQuantity));
  };

  const toggleSeat = (seatCode) => {
    if (occupiedSeats.includes(seatCode) || isSoldOut || submitting) return;

    setSelectedSeats((current) => {
      if (current.includes(seatCode)) {
        return current.filter((seat) => seat !== seatCode);
      }
      if (current.length >= quantity) {
        Alert.alert(
          'Seat limit reached',
          `Select exactly ${quantity} seat${quantity === 1 ? '' : 's'} for this booking.`
        );
        return current;
      }
      return [...current, seatCode];
    });
  };

  const proceedToPayment = async () => {
    if (submitting) return;
    setSubmitting(true);

    try {
      const activeUser = await AsyncStorage.getItem('@active_user');

      if (!activeUser) {
        Alert.alert(
          'Login Required',
          'Please log in or register an account to complete your booking.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Log In / Register',
              onPress: () =>
                router.push({
                  pathname: '/LoginScreen',
                  params: {
                    movieId: movie.movieId,
                    cinemaId,
                    schedule,
                    showtimeId: showtimeId || '',
                    ticketPrice: price.toString(),
                    quantity: quantity.toString(),
                    total: total.toString(),
                    movieTitle: movie.title,
                    selectedSeats: selectedSeats.join(','),
                  },
                }),
            },
          ]
        );
        return;
      }

      const user = JSON.parse(activeUser);
      const latestBookings = await loadBookings();
      const latestOccupied = getOccupiedSeatsForScreening(
        latestBookings,
        movie.movieId,
        cinemaId,
        schedule,
        showtimeId
      );
      const conflictingSeat = latestOccupied.find((seat) =>
        selectedSeats.includes(seat)
      );

      if (conflictingSeat) {
        setOccupiedSeats(latestOccupied);
        Alert.alert(
          'Seat unavailable',
          `Seat ${conflictingSeat} was just booked. Please choose another seat.`
        );
        return;
      }

      const resolvedShowtimeId = showtimeId ? String(showtimeId).trim() : null;

      const savedBooking = await createBooking({
        showtimeId: resolvedShowtimeId,
        showtime_id: resolvedShowtimeId,
        userId: user.userId || user.id || null,
        user_id: user.userId || user.id || null,
        userName: user.name || user.username || 'Guest',
        userEmail: user.email,
        movieId: movie.movieId,
        movieTitle: movie.title,
        cinemaId: cinemaId || null,
        schedule: schedule || null,
        quantity,
        ticketPrice: price,
        total,
        seats: selectedSeats,
        seatNumber: selectedSeats.join(', '),
        paymentStatus: 'pending',
        status: 'confirmed',
        bookedAt: new Date().toISOString(),
      });

      router.push({
        pathname: '/PaymentScreen',
        params: { bookingId: savedBooking.bookingId },
      });
    } catch (error) {
      Alert.alert(
        'Booking Error',
        error?.message || 'Failed to save booking and proceed to payment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBookTickets = () => {
    if (submitting) return;

    if (isSoldOut || quantity <= 0) {
      Alert.alert(
        'Sold Out',
        'There are no tickets or seats left for this screening.'
      );
      return;
    }

    if (selectedSeats.length !== quantity) {
      Alert.alert(
        'Choose seats',
        `Please select ${quantity} seat${quantity === 1 ? '' : 's'} before booking.`
      );
      return;
    }

    Alert.alert(
      'Confirm Booking',
      `Are you sure you want to book ${quantity} ticket${quantity === 1 ? '' : 's'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Continue', onPress: proceedToPayment },
      ]
    );
  };

  const handleBackPress = () => {
    router.back();
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <TouchableOpacity onPress={handleBackPress} style={{ marginBottom: 16 }}>
        <Ionicons name="arrow-back" size={28} color="#fff" />
      </TouchableOpacity>

      <Text style={styles.title}>Select Tickets</Text>
      <Text style={styles.movie}>{movie.title}</Text>
      <Text style={styles.schedule}>{formatScreeningTime(schedule)}</Text>
      <Text style={styles.remainingTickets}>
        {isSoldOut
          ? '0 tickets left (Sold Out)'
          : `${remainingTickets} of ${TOTAL_SEATS} tickets left`}
      </Text>

      <Text style={styles.label}>Number of tickets</Text>
      <View style={styles.counter}>
        <TouchableOpacity
          style={[
            styles.control,
            (isSoldOut || submitting || quantity <= 1) && styles.controlDisabled,
          ]}
          disabled={isSoldOut || submitting || quantity <= 1}
          onPress={() => changeQuantity(quantity - 1)}
        >
          <Text style={styles.controlText}>-</Text>
        </TouchableOpacity>
        <Text style={styles.quantity}>{quantity}</Text>
        <TouchableOpacity
          style={[
            styles.control,
            (isSoldOut || submitting || quantity >= maxSelectableTickets) &&
              styles.controlDisabled,
          ]}
          disabled={isSoldOut || submitting || quantity >= maxSelectableTickets}
          onPress={() => changeQuantity(quantity + 1)}
        >
          <Text style={styles.controlText}>+</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.seatLabel}>
        Choose {quantity} seat{quantity === 1 ? '' : 's'}
      </Text>
      <Text style={styles.selectedSeats}>
        {selectedSeats.length > 0
          ? `Selected: ${selectedSeats.join(', ')}`
          : 'No seats selected'}
      </Text>

      <View style={styles.screen}>
        <Text style={styles.screenText}>SCREEN</Text>
      </View>

      <View style={styles.seatGrid}>
        {SEAT_ROWS.map((row) => (
          <View key={row} style={styles.seatRow}>
            {Array.from({ length: SEATS_PER_ROW }, (_, index) => {
              const seatCode = `${row}${index + 1}`;
              const occupied = occupiedSeats.includes(seatCode);
              const selected = selectedSeats.includes(seatCode);
              return (
                <TouchableOpacity
                  key={seatCode}
                  disabled={occupied || isSoldOut || submitting}
                  onPress={() => toggleSeat(seatCode)}
                  style={[
                    styles.seat,
                    occupied && styles.seatOccupied,
                    selected && styles.seatSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.seatText,
                      occupied && styles.seatTextMuted,
                      selected && styles.seatTextSelected,
                    ]}
                  >
                    {seatCode}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>

      <Text style={styles.price}>Price per ticket: ₱{price}</Text>
      <Text style={styles.total}>Total: ₱{total}</Text>

      <TouchableOpacity
        style={[
          styles.bookButton,
          (isSoldOut || submitting) && styles.controlDisabled,
        ]}
        disabled={isSoldOut || submitting}
        onPress={handleBookTickets}
      >
        <Text style={styles.bookButtonText}>
          {isSoldOut ? 'Sold Out' : submitting ? 'Saving...' : 'Book Tickets'}
        </Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101010' },
  content: { padding: 20, paddingBottom: 140 },
  loadingState: { padding: 20, justifyContent: 'center', alignItems: 'center' },
  title: { color: '#fff', fontSize: 28, fontWeight: '700' },
  movie: { color: '#fff', fontSize: 21, marginTop: 24 },
  schedule: { color: '#aaa', marginTop: 6 },
  remainingTickets: {
    color: '#38BDF8',
    fontSize: 15,
    fontWeight: '600',
    marginTop: 8,
  },
  label: { color: '#ddd', fontSize: 16, marginTop: 32 },
  counter: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  seatLabel: { color: '#fff', fontSize: 17, fontWeight: '700', marginTop: 24 },
  selectedSeats: { color: '#38BDF8', marginTop: 6, minHeight: 18 },
  screen: {
    height: 24,
    backgroundColor: '#334155',
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  screenText: { color: '#CBD5E1', fontSize: 11, letterSpacing: 2 },
  seatGrid: { marginTop: 14, gap: 8 },
  seatRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  seat: {
    width: '9%',
    aspectRatio: 1,
    maxWidth: 34,
    maxHeight: 34,
    borderRadius: 5,
    backgroundColor: '#475569',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatOccupied: { backgroundColor: '#374151', opacity: 0.55 },
  seatSelected: { backgroundColor: '#D62828' },
  seatText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  seatTextMuted: { color: '#9CA3AF' },
  seatTextSelected: { color: '#FFFFFF' },
  control: {
    width: 48,
    height: 48,
    backgroundColor: '#d62828',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  controlDisabled: { opacity: 0.4 },
  controlText: { color: '#fff', fontSize: 28 },
  quantity: { color: '#fff', fontSize: 24, width: 64, textAlign: 'center' },
  price: { color: '#bbb', fontSize: 16, marginTop: 30 },
  total: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: 10 },
  bookButton: {
    backgroundColor: '#d62828',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 40,
  },
  bookButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
});
