import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  Text,
  TextInput,
  View,
  TouchableOpacity,
  Image,
  StyleSheet,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Eye, EyeOff } from 'lucide-react-native';
import Button from '../src/components/Button';
import { LoginScreenStyles } from '../src/Styles';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../src/lib/supabase';
import {
  ACTIVE_USER_KEY,
  ADMIN_ACCOUNT_KEY,
  safeParseJson,
  updateUserProfile,
} from '../src/services/userAuthService';

const AVATARS_BUCKET = 'users';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isLocalUri(uri) {
  return (
    typeof uri === 'string' &&
    /^(file|content|ph|assets-library):\/\//i.test(uri.trim())
  );
}

function base64ToUint8Array(base64) {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  let bufferLength = (len * 3) / 4;
  if (clean[len - 1] === '=') bufferLength--;
  if (clean[len - 2] === '=') bufferLength--;

  const bytes = new Uint8Array(bufferLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const encoded1 = chars.indexOf(clean[i]);
    const encoded2 = chars.indexOf(clean[i + 1]);
    const encoded3 = chars.indexOf(clean[i + 2]);
    const encoded4 = chars.indexOf(clean[i + 3]);

    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (clean[i + 2] !== '=') {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (clean[i + 3] !== '=') {
      bytes[p++] = ((encoded3 & 3) << 6) | encoded4;
    }
  }

  return bytes;
}

async function uploadAvatarToStorage(
  userKey,
  localUri,
  base64Data,
  ext = 'jpg',
  mime = 'image/jpeg'
) {
  if (!supabase || !localUri || !isLocalUri(localUri)) {
    return { url: null, error: null };
  }

  try {
    if (!base64Data) {
      return {
        url: null,
        error: 'Could not read image data. Please pick the picture again.',
      };
    }

    const fileBytes = base64ToUint8Array(base64Data);
    if (!fileBytes || fileBytes.byteLength === 0) {
      return { url: null, error: 'Selected image file is empty.' };
    }

    const safeExt =
      ext === 'png' || ext === 'webp' || ext === 'jpg' ? ext : 'jpg';
    const safeMime =
      safeExt === 'png'
        ? 'image/png'
        : safeExt === 'webp'
          ? 'image/webp'
          : mime || 'image/jpeg';

    const safeId = String(userKey || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `${safeId}.${safeExt}`;

    const { error: uploadError } = await supabase.storage
      .from(AVATARS_BUCKET)
      .upload(filePath, fileBytes, {
        contentType: safeMime,
        upsert: true,
      });

    if (uploadError) {
      return { url: null, error: uploadError.message };
    }

    const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(filePath);
    const publicUrl = data?.publicUrl ? `${data.publicUrl}?v=${Date.now()}` : null;
    return { url: publicUrl, error: null };
  } catch (err) {
    return { url: null, error: err?.message || 'Error uploading avatar.' };
  }
}

function parseIsoDate(dateString) {
  if (!DATE_REGEX.test(String(dateString || '').trim())) return null;
  const [year, month, day] = dateString.trim().split('-').map(Number);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day, date: dt };
}

function calculateAgeFromBirthdate(birthdate) {
  const parsed = parseIsoDate(birthdate);
  if (!parsed) return null;

  const { year, month, day, date: dt } = parsed;
  const today = new Date();
  if (dt > today) return null;

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age--;
  }
  return age >= 0 ? age : null;
}

function approximateBirthdateFromAge(ageInput) {
  const numAge = Number(String(ageInput || '').trim());
  if (!Number.isInteger(numAge) || numAge < 0 || numAge > 130) return null;
  const today = new Date();
  const birthYear = today.getFullYear() - numAge;
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${birthYear}-${month}-${day}`;
}

function buildCalendarCells(year, month1Indexed) {
  const firstDayOfWeek = new Date(year, month1Indexed - 1, 1).getDay();
  const daysInMonth = new Date(year, month1Indexed, 0).getDate();
  const cells = [];

  for (let i = 0; i < firstDayOfWeek; i++) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(d);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export default function UpdateProfileScreen() {
  const [user, setUser] = useState(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [hideConfirmPassword, setHideConfirmPassword] = useState(true);
  const [hideBackupPassword, setHideBackupPassword] = useState(true);
  const [email, setEmail] = useState('');
  const [birthdate, setBirthdate] = useState('');
  const [age, setAge] = useState('');
  const [favoriteMovieCategory, setFavoriteMovieCategory] = useState('');
  const [profileImage, setProfileImage] = useState(null);
  const [profileImageBase64, setProfileImageBase64] = useState(null);
  const [profileImageExt, setProfileImageExt] = useState('jpg');
  const [profileImageMime, setProfileImageMime] = useState('image/jpeg');
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState({});

  const today = useMemo(() => new Date(), []);
  const minYear = today.getFullYear() - 110;
  const maxYear = today.getFullYear();

  const [calendarVisible, setCalendarVisible] = useState(false);
  const [viewYear, setViewYear] = useState(2005);
  const [viewMonth, setViewMonth] = useState(1);

  const isAdmin = user?.role === 'admin';

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const openCalendar = () => {
    const parsed = parseIsoDate(birthdate);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    } else {
      setViewYear(Math.min(2005, maxYear));
      setViewMonth(1);
    }
    setCalendarVisible(true);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      if (viewYear > minYear) {
        setViewYear((y) => y - 1);
        setViewMonth(12);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (
      viewYear === today.getFullYear() &&
      viewMonth === today.getMonth() + 1
    ) {
      return;
    }
    if (viewMonth === 12) {
      if (viewYear < maxYear) {
        setViewYear((y) => y + 1);
        setViewMonth(1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleStepYear = (delta) => {
    const nextY = Math.min(maxYear, Math.max(minYear, viewYear + delta));
    setViewYear(nextY);
    if (nextY === today.getFullYear() && viewMonth > today.getMonth() + 1) {
      setViewMonth(today.getMonth() + 1);
    }
  };

  const isFutureDay = (day) => {
    if (!day) return true;
    const candidate = new Date(viewYear, viewMonth - 1, day);
    const endOfToday = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate(),
      23,
      59,
      59,
      999
    );
    return candidate > endOfToday;
  };

  const handleSelectCalendarDay = (day) => {
    if (!day || isFutureDay(day)) return;
    const mm = String(viewMonth).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    const nextIso = `${viewYear}-${mm}-${dd}`;
    setBirthdate(nextIso);
    clearError('birthdate');
    clearError('age');
    const computed = calculateAgeFromBirthdate(nextIso);
    if (computed !== null) {
      setAge(String(computed));
    }
    setCalendarVisible(false);
  };

  const calendarCells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const canGoNextMonth = !(
    viewYear === today.getFullYear() && viewMonth === today.getMonth() + 1
  );

  const chooseProfileImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert('Permission required', 'Please allow photo access.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });

    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      const cleanUri = String(asset.uri || '').split('?')[0].toLowerCase();
      const detectedMime = asset.mimeType || 'image/jpeg';
      const detectedExt =
        detectedMime.includes('png') || cleanUri.endsWith('.png')
          ? 'png'
          : detectedMime.includes('webp') || cleanUri.endsWith('.webp')
            ? 'webp'
            : 'jpg';

      setProfileImage(asset.uri || null);
      setProfileImageBase64(asset.base64 || null);
      setProfileImageExt(detectedExt);
      setProfileImageMime(detectedMime);
    }
  };

  useEffect(() => {
    const loadUser = async () => {
      const [storedUser, storedAdmin] = await Promise.all([
        AsyncStorage.getItem(ACTIVE_USER_KEY),
        AsyncStorage.getItem(ADMIN_ACCOUNT_KEY),
      ]);
      const parsedActive = safeParseJson(storedUser, null);
      const parsedAdmin = safeParseJson(storedAdmin, null);

      const activeUser =
        parsedActive?.role === 'admin'
          ? { ...parsedAdmin, ...parsedActive, role: 'admin' }
          : parsedActive;

      if (!activeUser) return;

      const existingPassword = activeUser.password || '';
      const computedAge = activeUser.birthdate
        ? calculateAgeFromBirthdate(activeUser.birthdate) ?? activeUser.age
        : activeUser.age;

      let resolvedBackupCode =
        activeUser.backupPassword || activeUser.backup_pass_hash || '';

      // Fallback to Supabase if backup code wasn't cached locally
      if (!resolvedBackupCode && supabase) {
        try {
          const accountKey = activeUser.userId || activeUser.id;
          const accountName = activeUser.name || activeUser.username;

          if (activeUser.role === 'admin') {
            let adminQuery = supabase
              .from('users')
              .select('backup_pass_hash')
              .eq('role', 'admin');

            if (accountKey) {
              adminQuery = adminQuery.eq('id', accountKey);
            } else if (accountName) {
              adminQuery = adminQuery.ilike(
                'username',
                String(accountName).trim()
              );
            }

            const { data: adminRow } = await adminQuery.maybeSingle();
            if (adminRow) {
              resolvedBackupCode = adminRow.backup_pass_hash || '';
            }
          } else if (accountKey || activeUser.email) {
            let userQuery = supabase
              .from('users')
              .select('backup_pass_hash');

            if (accountKey) {
              userQuery = userQuery.eq('id', accountKey);
            } else if (activeUser.email) {
              userQuery = userQuery.eq(
                'email',
                String(activeUser.email).trim().toLowerCase()
              );
            }

            const { data: userRow } = await userQuery.maybeSingle();
            if (userRow) {
              resolvedBackupCode = userRow.backup_pass_hash || '';
            }
          }
        } catch (err) {
          console.log('Could not hydrate backup code from Supabase:', err);
        }
      }

      setUser(activeUser);
      setName(activeUser.name || activeUser.username || '');
      setPassword(existingPassword);
      setConfirmPassword(activeUser.confirmPassword || existingPassword);
      setBackupPassword(resolvedBackupCode);
      setHidePassword(true);
      setHideConfirmPassword(true);
      setHideBackupPassword(true);
      setEmail(activeUser.email || '');
      setBirthdate(activeUser.birthdate || '');
      setAge(
        computedAge !== null && computedAge !== undefined ? String(computedAge) : ''
      );
      setFavoriteMovieCategory(activeUser.favoriteMovieCategory || '');
      setProfileImage(
        activeUser.profileImage ||
          activeUser.profilePic ||
          activeUser.avatar_url ||
          null
      );
      setProfileImageBase64(null);
      setProfileImageExt('jpg');
      setProfileImageMime('image/jpeg');
    };

    loadUser();
  }, []);

  const handleAgeChange = (text) => {
    const digitsOnly = text.replace(/[^0-9]/g, '');
    setAge(digitsOnly);
    clearError('age');

    const approxBirthdate = approximateBirthdateFromAge(digitsOnly);
    if (approxBirthdate) {
      setBirthdate(approxBirthdate);
      clearError('birthdate');
    }
  };

  const handleUpdate = async () => {
    if (!user || isSaving) return;

    const trimmedName = name.trim();
    const trimmedPassword = password.trim();
    const trimmedConfirmPassword = confirmPassword.trim();
    const trimmedBackupPassword = backupPassword.trim();
    const trimmedEmail = email.trim();
    const trimmedBirthdate = birthdate.trim();
    const trimmedAge = age.trim();
    const trimmedCategory = favoriteMovieCategory.trim();

    const nextErrors = {};

    if (isAdmin) {
      if (!trimmedName) nextErrors.name = true;
      if (!trimmedPassword || trimmedPassword.length < 6) {
        nextErrors.password = true;
      }
      if (!trimmedConfirmPassword || trimmedPassword !== trimmedConfirmPassword) {
        nextErrors.confirmPassword = true;
      }
      if (!trimmedBackupPassword || trimmedBackupPassword.length < 4) {
        nextErrors.backupPassword = true;
      }

      setErrors(nextErrors);

      if (
        !trimmedName ||
        !trimmedPassword ||
        !trimmedConfirmPassword ||
        !trimmedBackupPassword
      ) {
        Alert.alert('Error', 'Please fill in all highlighted required fields.');
        return;
      }

      if (trimmedPassword.length < 6) {
        Alert.alert('Weak Password', 'Password must be at least 6 characters.');
        return;
      }

      if (trimmedPassword !== trimmedConfirmPassword) {
        Alert.alert('Mismatch', 'Password and confirm password do not match.');
        return;
      }

      if (trimmedBackupPassword.length < 4) {
        Alert.alert(
          'Weak Backup Code',
          'Backup code must be at least 4 characters long.'
        );
        return;
      }

      if (trimmedBackupPassword === trimmedPassword) {
        setErrors((prev) => ({ ...prev, backupPassword: true }));
        Alert.alert(
          'Use a Different Code',
          'Backup code should be different from your admin password.'
        );
        return;
      }
    } else {
      if (!trimmedName) nextErrors.name = true;
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
        nextErrors.email = true;
      }
      if (!trimmedBirthdate && !trimmedAge) {
        nextErrors.birthdate = true;
        nextErrors.age = true;
      }
      if (!trimmedCategory) nextErrors.favoriteMovieCategory = true;
      if (!trimmedBackupPassword || trimmedBackupPassword.length < 4) {
        nextErrors.backupPassword = true;
      }

      setErrors(nextErrors);

      if (
        !trimmedName ||
        !trimmedEmail ||
        (!trimmedBirthdate && !trimmedAge) ||
        !trimmedCategory ||
        !trimmedBackupPassword
      ) {
        Alert.alert(
          'Missing Required Fields',
          'Please complete all highlighted fields before saving.'
        );
        return;
      }

      if (nextErrors.email) {
        Alert.alert('Invalid Email', 'Please enter a valid email address.');
        return;
      }

      if (trimmedBackupPassword.length < 4) {
        Alert.alert(
          'Weak Backup Code',
          'Backup code must be at least 4 characters long.'
        );
        return;
      }

      if (trimmedPassword && trimmedBackupPassword === trimmedPassword) {
        setErrors((prev) => ({ ...prev, backupPassword: true }));
        Alert.alert(
          'Use a Different Code',
          'Backup code should be different from your main password.'
        );
        return;
      }
    }

    setIsSaving(true);

    try {
      const stableUserId = user.userId || user.id || `user-${Date.now()}`;
      let resolvedAvatar = profileImage;

      if (profileImage && isLocalUri(profileImage)) {
        const { url: uploadedUrl, error: uploadErr } = await uploadAvatarToStorage(
          stableUserId,
          profileImage,
          profileImageBase64,
          profileImageExt,
          profileImageMime
        );

        if (uploadErr || !uploadedUrl) {
          setIsSaving(false);
          Alert.alert(
            'Avatar Upload Failed',
            uploadErr || 'Could not upload profile picture to Supabase Storage.'
          );
          return;
        }

        resolvedAvatar = uploadedUrl;
      }

      const computedFromBirthdate = calculateAgeFromBirthdate(trimmedBirthdate);
      let resolvedBirthdate =
        computedFromBirthdate !== null ? trimmedBirthdate : null;

      if (!resolvedBirthdate && trimmedAge) {
        resolvedBirthdate = approximateBirthdateFromAge(trimmedAge);
      }

      const finalAge = resolvedBirthdate
        ? calculateAgeFromBirthdate(resolvedBirthdate)
        : trimmedAge
          ? Number(trimmedAge)
          : '';

      const result = await updateUserProfile({
        currentUser: user,
        name: trimmedName,
        email: trimmedEmail,
        birthdate: resolvedBirthdate || trimmedBirthdate,
        age: finalAge !== '' && finalAge !== null ? String(finalAge) : trimmedAge,
        favoriteMovieCategory: trimmedCategory,
        backupPassword: trimmedBackupPassword,
        password: trimmedPassword || undefined,
        profilePicUrl:
          resolvedAvatar && /^https?:\/\//i.test(String(resolvedAvatar))
            ? resolvedAvatar
            : undefined,
      });

      setIsSaving(false);

      if (!result.ok) {
        Alert.alert('Error', result.message);
        return;
      }

      if (isAdmin) {
        const mergedAdmin = {
          ...(result.user || user),
          name: trimmedName,
          username: trimmedName,
          backupPassword: trimmedBackupPassword,
          backup_pass_hash: trimmedBackupPassword,
          role: 'admin',
        };
        await Promise.all([
          AsyncStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(mergedAdmin)),
          AsyncStorage.setItem(ADMIN_ACCOUNT_KEY, JSON.stringify(mergedAdmin)),
        ]);
      }

      const destination = isAdmin ? '/(admin)/adminProfile' : '/(tabs)/profile';

      Alert.alert(
        'Success',
        isAdmin
          ? 'Admin profile updated successfully.'
          : 'Profile updated successfully.',
        [
          {
            text: 'OK',
            onPress: () => router.replace(destination),
          },
        ]
      );
    } catch (error) {
      setIsSaving(false);
      Alert.alert(
        'Error',
        error?.message || 'Could not update profile in Supabase.'
      );
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: '#101010' }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        padding: 20,
        paddingBottom: 60,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={LoginScreenStyles.container}>
        <TouchableOpacity
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/LoginScreen');
            }
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            gap: 6,
            marginBottom: 14,
          }}
        >
          <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>

        <Text style={LoginScreenStyles.title}>
          {isAdmin ? 'Update Admin Profile' : 'Update Profile'}
        </Text>

        <TouchableOpacity
          onPress={chooseProfileImage}
          style={{ alignItems: 'center' }}
        >
          <Image
            source={
              profileImage
                ? { uri: profileImage }
                : require('../assets/def-pfp.jpg')
            }
            style={{
              width: 120,
              height: 120,
              borderRadius: 60,
              marginBottom: 12,
            }}
          />

          <Text style={{ color: '#FFFFFF', marginBottom: 20 }}>
            Change Profile Picture
          </Text>
        </TouchableOpacity>

        <Text style={LoginScreenStyles.label}>Name </Text>
        <TextInput
          style={[LoginScreenStyles.field, errors.name && localStyles.errorField]}
          value={name}
          onChangeText={(t) => {
            setName(t);
            clearError('name');
          }}
          placeholder="Enter name"
        />

        {isAdmin ? (
          <>
            <Text style={LoginScreenStyles.label}>Password </Text>
            <View style={localStyles.passwordWrap}>
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  localStyles.passwordInput,
                  errors.password && localStyles.errorField,
                ]}
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  clearError('password');
                }}
                secureTextEntry={hidePassword}
                autoCapitalize="none"
                placeholder="Enter password"
              />
              <TouchableOpacity
                onPress={() => setHidePassword((prev) => !prev)}
                style={localStyles.eyeBtn}
              >
                {hidePassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <Text style={LoginScreenStyles.label}>Confirm Password </Text>
            <View style={localStyles.passwordWrap}>
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  localStyles.passwordInput,
                  errors.confirmPassword && localStyles.errorField,
                ]}
                value={confirmPassword}
                onChangeText={(t) => {
                  setConfirmPassword(t);
                  clearError('confirmPassword');
                }}
                secureTextEntry={hideConfirmPassword}
                autoCapitalize="none"
                placeholder="Confirm password"
              />
              <TouchableOpacity
                onPress={() => setHideConfirmPassword((prev) => !prev)}
                style={localStyles.eyeBtn}
              >
                {hideConfirmPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <Text style={LoginScreenStyles.label}>Admin Backup Code </Text>
            <View style={localStyles.passwordWrap}>
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  localStyles.passwordInput,
                  errors.backupPassword && localStyles.errorField,
                ]}
                value={backupPassword}
                onChangeText={(t) => {
                  setBackupPassword(t);
                  clearError('backupPassword');
                }}
                secureTextEntry={hideBackupPassword}
                autoCapitalize="none"
                placeholder="Enter admin backup code for recovery"
              />
              <TouchableOpacity
                onPress={() => setHideBackupPassword((prev) => !prev)}
                style={localStyles.eyeBtn}
              >
                {hideBackupPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <Text style={LoginScreenStyles.label}>Email *</Text>
            <TextInput
              style={[
                LoginScreenStyles.field,
                errors.email && localStyles.errorField,
              ]}
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                clearError('email');
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Enter email"
            />

            <Text style={LoginScreenStyles.label}>Birthdate *</Text>
            <TouchableOpacity
              style={[
                LoginScreenStyles.field,
                localStyles.calendarTrigger,
                errors.birthdate && localStyles.errorField,
              ]}
              onPress={openCalendar}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  localStyles.calendarTriggerText,
                  !birthdate && { color: 'gray' },
                ]}
              >
                {birthdate || 'Select birthdate from calendar'}
              </Text>
              <Ionicons name="calendar-outline" size={20} color="#111111" />
            </TouchableOpacity>

            <Text style={LoginScreenStyles.label}>Age *</Text>
            <TextInput
              style={[
                LoginScreenStyles.field,
                errors.age && localStyles.errorField,
              ]}
              value={age}
              onChangeText={handleAgeChange}
              keyboardType="numeric"
              placeholder="Enter age"
            />

            <Text style={LoginScreenStyles.label}>Favorite Movie Category *</Text>
            <TextInput
              style={[
                LoginScreenStyles.field,
                errors.favoriteMovieCategory && localStyles.errorField,
              ]}
              value={favoriteMovieCategory}
              onChangeText={(t) => {
                setFavoriteMovieCategory(t);
                clearError('favoriteMovieCategory');
              }}
              placeholder="Enter favorite category"
            />

            <Text style={LoginScreenStyles.label}>Backup Code *</Text>
            <View style={localStyles.passwordWrap}>
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  localStyles.passwordInput,
                  errors.backupPassword && localStyles.errorField,
                ]}
                value={backupPassword}
                onChangeText={(t) => {
                  setBackupPassword(t);
                  clearError('backupPassword');
                }}
                secureTextEntry={hideBackupPassword}
                autoCapitalize="none"
                placeholder="Enter backup code for recovery"
              />
              <TouchableOpacity
                onPress={() => setHideBackupPassword((prev) => !prev)}
                style={localStyles.eyeBtn}
              >
                {hideBackupPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>
          </>
        )}

        <Button
          title={isSaving ? 'Saving...' : 'Save Changes'}
          onPress={handleUpdate}
          disabled={isSaving}
        />
      </View>

      <Modal
        visible={calendarVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View style={localStyles.modalBackdrop}>
          <View style={localStyles.calendarCard}>
            <View style={localStyles.calendarHeader}>
              <TouchableOpacity
                style={localStyles.navBtn}
                onPress={handlePrevMonth}
              >
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
              </TouchableOpacity>

              <Text style={localStyles.calendarMonthTitle}>
                {MONTH_NAMES[viewMonth - 1]} {viewYear}
              </Text>

              <TouchableOpacity
                style={[
                  localStyles.navBtn,
                  !canGoNextMonth && localStyles.navBtnDisabled,
                ]}
                onPress={handleNextMonth}
                disabled={!canGoNextMonth}
              >
                <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={localStyles.yearJumpRow}>
              <TouchableOpacity
                style={localStyles.yearStepBtn}
                onPress={() => handleStepYear(-10)}
              >
                <Text style={localStyles.yearStepText}>-10 yrs</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={localStyles.yearStepBtn}
                onPress={() => handleStepYear(-1)}
              >
                <Text style={localStyles.yearStepText}>-1 yr</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={localStyles.yearStepBtn}
                onPress={() => handleStepYear(1)}
              >
                <Text style={localStyles.yearStepText}>+1 yr</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={localStyles.yearStepBtn}
                onPress={() => handleStepYear(10)}
              >
                <Text style={localStyles.yearStepText}>+10 yrs</Text>
              </TouchableOpacity>
            </View>

            <View style={localStyles.weekRow}>
              {WEEKDAYS.map((dayName) => (
                <Text key={dayName} style={localStyles.weekLabel}>
                  {dayName}
                </Text>
              ))}
            </View>

            <View style={localStyles.daysGrid}>
              {calendarCells.map((day, idx) => {
                if (!day) {
                  return <View key={`empty-${idx}`} style={localStyles.dayCell} />;
                }

                const disabled = isFutureDay(day);
                const cellIso = `${viewYear}-${String(viewMonth).padStart(
                  2,
                  '0'
                )}-${String(day).padStart(2, '0')}`;
                const isSelected = birthdate === cellIso;

                return (
                  <TouchableOpacity
                    key={`day-${day}`}
                    style={[
                      localStyles.dayCell,
                      isSelected && localStyles.dayCellSelected,
                      disabled && localStyles.dayCellDisabled,
                    ]}
                    disabled={disabled}
                    onPress={() => handleSelectCalendarDay(day)}
                  >
                    <Text
                      style={[
                        localStyles.dayText,
                        isSelected && localStyles.dayTextSelected,
                        disabled && localStyles.dayTextDisabled,
                      ]}
                    >
                      {day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={localStyles.closeCalendarBtn}
              onPress={() => setCalendarVisible(false)}
            >
              <Text style={localStyles.closeCalendarText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  errorField: {
    borderWidth: 2,
    borderColor: '#D62828',
    backgroundColor: '#FFF5F5',
    shadowColor: '#D62828',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
    elevation: 8,
  },
  calendarTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  calendarTriggerText: {
    color: '#111111',
    fontSize: 15,
    fontWeight: '600',
  },
  passwordWrap: {
    width: '90%',
    maxWidth: 360,
    alignSelf: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  passwordInput: {
    width: '100%',
    maxWidth: '100%',
    marginTop: 0,
    paddingRight: 44,
  },
  eyeBtn: {
    position: 'absolute',
    right: 10,
    padding: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#2E2E2E',
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  calendarMonthTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  navBtn: {
    backgroundColor: '#2A2A2A',
    padding: 8,
    borderRadius: 8,
  },
  navBtnDisabled: {
    opacity: 0.35,
  },
  yearJumpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 12,
  },
  yearStepBtn: {
    flex: 1,
    backgroundColor: '#262626',
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
  },
  yearStepText: {
    color: '#E5E7EB',
    fontSize: 12,
    fontWeight: '600',
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekLabel: {
    width: '14.2857%',
    textAlign: 'center',
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '700',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    marginVertical: 1,
  },
  dayCellSelected: {
    backgroundColor: '#D62828',
  },
  dayCellDisabled: {
    opacity: 0.25,
  },
  dayText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  dayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  dayTextDisabled: {
    color: '#9CA3AF',
  },
  closeCalendarBtn: {
    marginTop: 14,
    backgroundColor: '#334155',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  closeCalendarText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
