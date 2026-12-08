import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  Text,
  TextInput,
  View,
  TouchableOpacity,
  Image,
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
  safeParseJson,
  updateUserProfile,
} from '../src/services/userAuthService';

const AVATARS_BUCKET = 'users';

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
      console.warn('Supabase avatar upload failed:', {
        message: uploadError.message,
        statusCode: uploadError.statusCode,
        bucket: AVATARS_BUCKET,
        filePath,
      });
      return { url: null, error: uploadError.message };
    }

    const { data } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(filePath);
    const publicUrl = data?.publicUrl ? `${data.publicUrl}?v=${Date.now()}` : null;
    return { url: publicUrl, error: null };
  } catch (err) {
    console.warn('Error uploading avatar to storage:', err);
    return { url: null, error: err?.message || 'Error uploading avatar.' };
  }
}

function calculateAgeFromBirthdate(birthdate) {
  if (!birthdate || !/^\d{4}-\d{2}-\d{2}$/.test(birthdate.trim())) return null;
  const [y, m, d] = birthdate.trim().split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }

  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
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

  const isAdmin = user?.role === 'admin';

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
      const storedUser = await AsyncStorage.getItem(ACTIVE_USER_KEY);
      const activeUser = safeParseJson(storedUser, null);

      if (activeUser) {
        const existingPassword = activeUser.password || '';
        const computedAge = activeUser.birthdate
          ? calculateAgeFromBirthdate(activeUser.birthdate) ?? activeUser.age
          : activeUser.age;

        setUser(activeUser);
        setName(activeUser.name || activeUser.username || '');
        setPassword(existingPassword);
        setConfirmPassword(activeUser.confirmPassword || existingPassword);
        setBackupPassword(activeUser.backupPassword || '');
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
      }
    };

    loadUser();
  }, []);

  const handleBirthdateChange = (text) => {
    setBirthdate(text);
    const computed = calculateAgeFromBirthdate(text);
    if (computed !== null) {
      setAge(String(computed));
    }
  };

  const handleAgeChange = (text) => {
    const digitsOnly = text.replace(/[^0-9]/g, '');
    setAge(digitsOnly);

    const approxBirthdate = approximateBirthdateFromAge(digitsOnly);
    if (approxBirthdate) {
      setBirthdate(approxBirthdate);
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

    if (isAdmin) {
      if (!trimmedName || !trimmedPassword || !trimmedConfirmPassword) {
        Alert.alert('Error', 'Please complete all fields.');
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
    } else {
      if (
        !trimmedName ||
        !trimmedEmail ||
        (!trimmedBirthdate && !trimmedAge) ||
        !trimmedCategory ||
        !trimmedBackupPassword
      ) {
        Alert.alert(
          'Error',
          'Please complete all fields, including birthdate/age and your backup code.'
        );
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
      let resolvedBirthdate = computedFromBirthdate !== null ? trimmedBirthdate : null;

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
        backupPassword: isAdmin ? undefined : trimmedBackupPassword,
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
      console.log('Update profile error:', error);
      setIsSaving(false);
      Alert.alert('Error', error?.message || 'Could not update profile in Supabase.');
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: '#101010' }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        padding: 20,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={LoginScreenStyles.container}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            gap: 6,
            marginBottom: 14,
          }}
        >
          <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '600' }}>
            Back
          </Text>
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

        <Text style={LoginScreenStyles.label}>Name</Text>
        <TextInput
          style={LoginScreenStyles.field}
          value={name}
          onChangeText={setName}
          placeholder="Enter name"
        />

        {isAdmin ? (
          <>
            <Text style={LoginScreenStyles.label}>Password</Text>
            <View
              style={{
                width: '90%',
                maxWidth: 360,
                alignSelf: 'center',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                ]}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={hidePassword}
                autoCapitalize="none"
                placeholder="Enter password"
              />
              <TouchableOpacity
                onPress={() => setHidePassword((prev) => !prev)}
                accessibilityLabel={
                  hidePassword ? 'Show password' : 'Hide password'
                }
                style={{
                  position: 'absolute',
                  right: 10,
                  padding: 6,
                }}
              >
                {hidePassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <Text style={LoginScreenStyles.label}>Confirm Password</Text>
            <View
              style={{
                width: '90%',
                maxWidth: 360,
                alignSelf: 'center',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                ]}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry={hideConfirmPassword}
                autoCapitalize="none"
                placeholder="Confirm password"
              />
              <TouchableOpacity
                onPress={() => setHideConfirmPassword((prev) => !prev)}
                accessibilityLabel={
                  hideConfirmPassword
                    ? 'Show confirm password'
                    : 'Hide confirm password'
                }
                style={{
                  position: 'absolute',
                  right: 10,
                  padding: 6,
                }}
              >
                {hideConfirmPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <Text style={LoginScreenStyles.label}>Email</Text>
            <TextInput
              style={LoginScreenStyles.field}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Enter email"
            />

            <Text style={LoginScreenStyles.label}>Birthdate (YYYY-MM-DD)</Text>
            <TextInput
              style={LoginScreenStyles.field}
              value={birthdate}
              onChangeText={handleBirthdateChange}
              placeholder="YYYY-MM-DD"
              placeholderTextColor="gray"
              maxLength={10}
            />

            <Text style={LoginScreenStyles.label}>Age</Text>
            <TextInput
              style={LoginScreenStyles.field}
              value={age}
              onChangeText={handleAgeChange}
              keyboardType="numeric"
              placeholder="Enter age"
            />

            <Text style={LoginScreenStyles.label}>
              Favorite Movie Category
            </Text>

            <TextInput
              style={LoginScreenStyles.field}
              value={favoriteMovieCategory}
              onChangeText={setFavoriteMovieCategory}
              placeholder="Enter favorite category"
            />

            <Text style={LoginScreenStyles.label}>Backup Code</Text>
            <View
              style={{
                width: '90%',
                maxWidth: 360,
                alignSelf: 'center',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                ]}
                value={backupPassword}
                onChangeText={setBackupPassword}
                secureTextEntry={hideBackupPassword}
                autoCapitalize="none"
                placeholder="Enter backup code for recovery"
              />
              <TouchableOpacity
                onPress={() => setHideBackupPassword((prev) => !prev)}
                accessibilityLabel={
                  hideBackupPassword ? 'Show backup code' : 'Hide backup code'
                }
                style={{
                  position: 'absolute',
                  right: 10,
                  padding: 6,
                }}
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
    </ScrollView>
  );
}