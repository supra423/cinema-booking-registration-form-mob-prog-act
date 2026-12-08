import React, { useCallback, useState } from 'react';
import {
  Alert,
  ScrollView,
  Text,
  View,
  ActivityIndicator,
  Image,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, router } from 'expo-router';
import { TabScreenStyles } from '../../src/Styles';
import Button from '../../src/components/Button';
import * as userAuthService from '../../src/services/userAuthService';

const ACTIVE_USER_KEY = '@active_user';
const SELECTED_CINEMA_KEY = '@selected_cinema';
const BOOKINGS_KEY = '@bookings';
const USERS_LIST_KEY = '@users_list';

function parseJsonSafe(raw, fallback = null) {
  if (typeof userAuthService?.safeParseJson === 'function') {
    return userAuthService.safeParseJson(raw, fallback);
  }
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getAgeSafe(birthdate, fallbackAge) {
  if (typeof userAuthService?.calculateAgeFromBirthdate === 'function') {
    const computed = userAuthService.calculateAgeFromBirthdate(birthdate);
    if (computed !== null && computed !== undefined) return computed;
  }
  if (!birthdate) return fallbackAge;
  const parsed = new Date(birthdate);
  if (Number.isNaN(parsed.getTime())) return fallbackAge;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) age--;
  return age;
}

function belongsToUser(booking, targetUser) {
  if (!booking || !targetUser) return false;

  if (targetUser.userId && booking.userId) {
    return String(booking.userId) === String(targetUser.userId);
  }

  const bookingEmail = String(booking.userEmail ?? '').trim().toLowerCase();
  const targetEmail = String(targetUser.email ?? '').trim().toLowerCase();
  return Boolean(targetEmail) && bookingEmail === targetEmail;
}

export default function Profile() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedCinema, setSelectedCinema] = useState(null);
  const [bookingCount, setBookingCount] = useState(0);
  const [recentBookings, setRecentBookings] = useState([]);

  useFocusEffect(
    useCallback(() => {
      const loadUser = async () => {
        try {
          const userData = await AsyncStorage.getItem(ACTIVE_USER_KEY);
          const cinemaData = await AsyncStorage.getItem(SELECTED_CINEMA_KEY);
          const bookings = await AsyncStorage.getItem(BOOKINGS_KEY);
          const parsedBookings = parseJsonSafe(bookings, []);
          const storedBookings = Array.isArray(parsedBookings) ? parsedBookings : [];
          const parsedUser = parseJsonSafe(userData, null);

          setUser(parsedUser);
          setSelectedCinema(parseJsonSafe(cinemaData, null));

          const userBookings = parsedUser
            ? storedBookings.filter((booking) => belongsToUser(booking, parsedUser))
            : [];
          setBookingCount(userBookings.length);
          setRecentBookings(userBookings.slice(0, 3));
        } catch (error) {
          console.error('Error fetching user data:', error);
        } finally {
          setLoading(false);
        }
      };

      loadUser();
    }, [])
  );

  if (loading) {
    return (
      <SafeAreaView style={TabScreenStyles.container}>
        <View style={TabScreenStyles.centerContent}>
          <ActivityIndicator size="large" color="#38BDF8" />
        </View>
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={TabScreenStyles.container}>
        <View style={TabScreenStyles.centerContent}>
          <Text style={TabScreenStyles.titleText}>
            No user is currently logged in.
          </Text>
          <Button title="Log In" onPress={() => router.push('/LoginScreen')} />
          <Button title="Sign Up" onPress={() => router.push('/RegisterScreen')} />
        </View>
      </SafeAreaView>
    );
  }

  const displayAge = getAgeSafe(user.birthdate, user.age);
  const avatarUri = user.profileImage || user.profilePic || user.avatar_url;

  const confirmLogout = () => {
    Alert.alert('Log out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.removeItem(ACTIVE_USER_KEY);
          setUser(null);
          router.replace('/LoginScreen');
        },
      },
    ]);
  };

  const deleteAccount = () => {
    Alert.alert(
      'Delete account',
      'This permanently removes your account from local app storage.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (typeof userAuthService?.deleteUserAccount === 'function') {
                await userAuthService.deleteUserAccount(user);
              } else {
                const targetEmail = String(user.email ?? '').trim().toLowerCase();
                const users = parseJsonSafe(
                  await AsyncStorage.getItem(USERS_LIST_KEY),
                  []
                );
                const remainingUsers = Array.isArray(users)
                  ? users.filter((item) => {
                      if (user.userId && item?.userId) {
                        return String(item.userId) !== String(user.userId);
                      }
                      return (
                        String(item?.email ?? '').trim().toLowerCase() !== targetEmail
                      );
                    })
                  : [];

                const bookings = parseJsonSafe(
                  await AsyncStorage.getItem(BOOKINGS_KEY),
                  []
                );
                const remainingBookings = Array.isArray(bookings)
                  ? bookings.filter((booking) => !belongsToUser(booking, user))
                  : [];

                await AsyncStorage.setItem(
                  USERS_LIST_KEY,
                  JSON.stringify(remainingUsers)
                );
                await AsyncStorage.setItem(
                  BOOKINGS_KEY,
                  JSON.stringify(remainingBookings)
                );
                await AsyncStorage.removeItem(ACTIVE_USER_KEY);
              }
              setUser(null);
              router.replace('/RegisterScreen');
            } catch (error) {
              console.log('Delete account error:', error);
              Alert.alert('Error', error?.message || 'Failed to delete account.');
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={TabScreenStyles.container}>
      <ScrollView contentContainerStyle={profileStyles.content}>
        <View style={profileStyles.header}>
        <Image
          key={avatarUri || 'default'}
          source={
            avatarUri ? { uri: avatarUri } : require('../../assets/def-pfp.jpg')
          }
          style={profileStyles.avatar}
          onError={(e) => {
          console.warn('Profile avatar failed to load:', avatarUri, e?.nativeEvent?.error);
        }}
        />
          <Text style={profileStyles.title}>My Profile</Text>
          <Text style={profileStyles.email}>{user.email}</Text>
          <Text style={profileStyles.role}>
            {user.role === 'admin' ? 'ADMIN' : 'MEMBER'}
          </Text>
        </View>

        <View style={profileStyles.statsRow}>
          <View style={profileStyles.stat}>
            <Text style={profileStyles.statValue}>{bookingCount}</Text>
            <Text style={profileStyles.statLabel}>Bookings</Text>
          </View>
        </View>

        {user.role === 'admin' && (
          <View style={profileStyles.section}>
            <Text style={profileStyles.sectionTitle}>Admin tools</Text>
            <Text style={profileStyles.value}>
              Manage the movies in the catalogue.
            </Text>
            <Pressable
              style={profileStyles.secondaryButton}
              onPress={() => router.push('/AdminMovieManagementScreen')}
            >
              <Text style={profileStyles.secondaryButtonText}>Manage Movies</Text>
            </Pressable>
          </View>
        )}

        <View style={profileStyles.section}>
          <Text style={profileStyles.sectionTitle}>Account details</Text>
          <Text style={profileStyles.label}>Name</Text>
          <Text style={profileStyles.value}>{user.name}</Text>
          <Text style={profileStyles.label}>Age</Text>
          <Text style={profileStyles.value}>{displayAge}</Text>
          <Text style={profileStyles.label}>Birthday</Text>
          <Text style={profileStyles.value}>{user.birthdate}</Text>
          <Text style={profileStyles.label}>Favorite Movie Category</Text>
          <Text style={profileStyles.value}>{user.favoriteMovieCategory}</Text>
        </View>

        <View style={profileStyles.section}>
          <Text style={profileStyles.sectionTitle}>Cinema preference</Text>
          <Text style={profileStyles.value}>
            {selectedCinema ? selectedCinema.name : 'No cinema selected'}
          </Text>
          <Pressable
            style={profileStyles.secondaryButton}
            onPress={() => router.push('/(tabs)/cinemas')}
          >
            <Text style={profileStyles.secondaryButtonText}>Choose Cinema</Text>
          </Pressable>
        </View>

        <View style={profileStyles.section}>
          <Text style={profileStyles.sectionTitle}>Recent bookings</Text>
          {recentBookings.length > 0 ? (
            recentBookings.map((booking) => (
              <View key={booking.bookingId} style={profileStyles.activityRow}>
                <Text style={profileStyles.value}>{booking.movieTitle}</Text>
                <Text style={profileStyles.activityMeta}>
                  {booking.quantity} ticket(s) | ₱{booking.total}
                </Text>
                <Text style={profileStyles.activityMeta}>
                  Payment:{' '}
                  {booking.paymentMethod === 'in_person'
                    ? 'In person payment (pending...)'
                    : booking.paymentMethod === 'cashless'
                      ? 'Cashless'
                      : 'undefined'}
                </Text>
                {!['in_person', 'cashless'].includes(booking.paymentMethod) && (
                  <Pressable
                    style={profileStyles.secondaryButton}
                    onPress={() =>
                      router.push({
                        pathname: '/PaymentScreen',
                        params: { bookingId: String(booking.bookingId) },
                      })
                    }
                  >
                    <Text style={profileStyles.secondaryButtonText}>
                      Choose Payment Method
                    </Text>
                  </Pressable>
                )}
                {booking.seats?.length > 0 && (
                  <Text style={profileStyles.activityMeta}>
                    Seats: {booking.seats.join(', ')}
                  </Text>
                )}
              </View>
            ))
          ) : (
            <Text style={profileStyles.value}>No bookings yet</Text>
          )}
        </View>

        <View style={profileStyles.buttonsContainer}>
          <Button
            style={profileStyles.actionButton}
            title="Update Profile"
            onPress={() => router.push('/UpdateProfileScreen')}
          />
          <Button
            style={profileStyles.actionButton}
            title="Change Password"
            onPress={() => router.push('/ChangePasswordScreen')}
          />
          <Button
            style={profileStyles.actionButton}
            title="Log Out"
            onPress={confirmLogout}
          />
        </View>
        <Pressable onPress={deleteAccount} style={profileStyles.deleteButton}>
          <Text style={profileStyles.deleteText}>Delete Account</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const profileStyles = {
  content: { padding: 20, paddingBottom: 140 },
  header: { alignItems: 'center', marginBottom: 24 },
  avatar: { width: 120, height: 120, borderRadius: 60, marginBottom: 14 },
  title: { color: '#FFFFFF', fontSize: 28, fontWeight: 'bold' },
  email: { color: '#AAAAAA', fontSize: 14, marginTop: 6 },
  role: { color: '#38BDF8', fontSize: 12, fontWeight: 'bold', marginTop: 8 },
  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  stat: {
    flex: 1,
    backgroundColor: '#1A1A1A',
    padding: 16,
    alignItems: 'center',
    borderRadius: 6,
  },
  statValue: { color: '#FFFFFF', fontSize: 24, fontWeight: 'bold' },
  statLabel: { color: '#AAAAAA', fontSize: 12, marginTop: 4 },
  section: {
    backgroundColor: '#1A1A1A',
    padding: 16,
    borderRadius: 6,
    marginBottom: 16,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 6,
  },
  label: {
    color: '#D62828',
    fontSize: 14,
    fontWeight: 'bold',
    marginTop: 16,
  },
  value: {
    color: '#FFFFFF',
    fontSize: 18,
    marginTop: 4,
  },
  secondaryButton: {
    backgroundColor: '#333333',
    padding: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  secondaryButtonText: { color: '#FFFFFF', fontWeight: 'bold' },
  activityRow: {
    borderTopWidth: 1,
    borderTopColor: '#333333',
    paddingVertical: 10,
  },
  activityMeta: { color: '#AAAAAA', fontSize: 13, marginTop: 4 },
  buttonsContainer: {
    width: '100%',
    alignItems: 'center',
    gap: 12,
  },
  actionButton: {
    width: '100%',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 0,
  },
  deleteButton: { alignItems: 'center', padding: 14, marginTop: 8 },
  deleteText: { color: '#F87171', fontWeight: 'bold' },
};