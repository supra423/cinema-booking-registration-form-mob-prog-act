import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { loadBookings } from '../../src/services/bookingStorage';

function formatBookedAt(isoString) {
  if (!isoString) return '';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return String(isoString);
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export default function AdminBookings() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchList = useCallback(async (isPullToRefresh = false) => {
    if (isPullToRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const list = await loadBookings();
      setBookings(list);
    } catch (err) {
      console.warn('Failed to load bookings:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchList(false);
    }, [fetchList])
  );

  const totalRevenue = bookings.reduce(
    (sum, item) => sum + (Number(item?.total) || 0),
    0
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>All Bookings ({bookings.length})</Text>
          <Text style={styles.subtitle}>
            Total Recorded: ₱{totalRevenue.toLocaleString()}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.refreshBtn}
          onPress={() => fetchList(true)}
          activeOpacity={0.8}
        >
          <Text style={styles.refreshText}>Sync</Text>
        </TouchableOpacity>
      </View>

      {loading && bookings.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#D62828" />
        </View>
      ) : (
        <FlatList
          data={bookings}
          keyExtractor={(item, idx) =>
            String(item.id || item.bookingId || idx)
          }
          contentContainerStyle={{ paddingBottom: 140, gap: 10 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchList(true)}
              tintColor="#D62828"
            />
          }
          ListEmptyComponent={
            <Text style={styles.empty}>No bookings saved yet.</Text>
          }
          renderItem={({ item }) => {
            const customerLabel =
              item.userEmail || item.userName || 'Guest';
            const cinemaLabel = item.cinemaId || 'Default Cinema';
            const seatDisplay =
              item.seats?.length > 0
                ? item.seats.join(', ')
                : item.seatNumber || 'General';

            return (
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.movieTitle}>{item.movieTitle}</Text>
                  <Text style={styles.statusTag}>
                    {(item.status || 'confirmed').toUpperCase()} •{' '}
                    {(item.paymentStatus || 'pending').toUpperCase()}
                  </Text>
                </View>

                <Text style={styles.meta}>
                  User: {customerLabel} • Cinema: {cinemaLabel}
                </Text>
                <Text style={styles.meta}>
                  Qty: {item.quantity} @ ₱{Number(item.ticketPrice || 0)} •
                  Total: ₱{Number(item.total || 0)}
                </Text>
                <Text style={styles.meta}>Seats: {seatDisplay}</Text>

                {(item.schedule || item.bookedAt) && (
                  <Text style={styles.subMeta}>
                    {item.schedule
                      ? `Showtime: ${formatBookedAt(item.schedule)}`
                      : ''}
                    {item.schedule && item.bookedAt ? ' • ' : ''}
                    {item.bookedAt
                      ? `Booked: ${formatBookedAt(item.bookedAt)}`
                      : ''}
                  </Text>
                )}
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101010', padding: 16 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: { color: '#fff', fontSize: 26, fontWeight: '700' },
  subtitle: { color: '#aaa', fontSize: 13, marginTop: 2 },
  refreshBtn: {
    backgroundColor: '#D62828',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 6,
  },
  refreshText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  empty: { color: '#aaa', textAlign: 'center', marginTop: 24 },
  card: {
    backgroundColor: '#1A1A1A',
    borderLeftWidth: 4,
    borderLeftColor: '#D62828',
    padding: 12,
    borderRadius: 8,
    gap: 4,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  movieTitle: { color: '#fff', fontSize: 15, fontWeight: '700', flex: 1 },
  statusTag: { color: '#38BDF8', fontSize: 11, fontWeight: '700' },
  meta: { color: '#ccc', fontSize: 13 },
  subMeta: { color: '#888', fontSize: 11, marginTop: 2 },
});