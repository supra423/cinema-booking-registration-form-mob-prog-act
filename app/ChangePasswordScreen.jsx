import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import Button from '../src/components/Button';
import { LoginScreenStyles } from '../src/Styles';
import {
  ACTIVE_USER_KEY,
  safeParseJson,
  changeUserPassword,
} from '../src/services/userAuthService';

export default function ChangePasswordScreen() {
  const [user, setUser] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState({});

  const [hideCurrentPassword, setHideCurrentPassword] = useState(true);
  const [hideNewPassword, setHideNewPassword] = useState(true);
  const [hideConfirmPassword, setHideConfirmPassword] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(ACTIVE_USER_KEY).then((storedUser) => {
      setUser(safeParseJson(storedUser, null));
    });
  }, []);

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const handleChangePassword = async () => {
    if (isSaving) return;

    const nextErrors = {};
    if (!currentPassword) nextErrors.currentPassword = true;
    if (!newPassword || newPassword.length < 6) nextErrors.newPassword = true;
    if (!confirmPassword || newPassword !== confirmPassword) {
      nextErrors.confirmPassword = true;
    }
    setErrors(nextErrors);

    if (!user || !currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Please complete all highlighted fields.');
      return;
    }

    if (newPassword.length < 6) {
      Alert.alert('Error', 'New password must be at least 6 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New passwords do not match.');
      return;
    }

    setIsSaving(true);
    try {
      const result = await changeUserPassword({
        currentUser: user,
        currentPassword,
        newPassword,
      });

      setIsSaving(false);

      if (!result.ok) {
        const msg = String(result.message || '').toLowerCase();
        const isCurrentWrong =
          msg.includes('current') ||
          msg.includes('incorrect') ||
          msg.includes('wrong') ||
          msg.includes('invalid') ||
          msg.includes('password');

        setErrors((prev) => ({
          ...prev,
          currentPassword: isCurrentWrong ? true : prev.currentPassword,
        }));
        Alert.alert('Error', result.message);
        return;
      }

      const destination =
        result.user?.role === 'admin' ? '/(admin)/adminProfile' : '/(tabs)/profile';

      Alert.alert('Success', 'Password changed successfully.', [
        { text: 'OK', onPress: () => router.replace(destination) },
      ]);
    } catch (error) {
      setIsSaving(false);
      Alert.alert(
        'Error',
        error?.message || 'Could not update password in Supabase.'
      );
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: '#101010' }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
    >
      <View style={LoginScreenStyles.container}>
        <Text style={LoginScreenStyles.title}>Change Password</Text>

        <Text style={LoginScreenStyles.label}>Current Password *</Text>
        <View style={localStyles.passwordWrap}>
          <TextInput
            secureTextEntry={hideCurrentPassword}
            style={[
              LoginScreenStyles.field,
              localStyles.passwordInput,
              errors.currentPassword && localStyles.errorField,
            ]}
            value={currentPassword}
            onChangeText={(t) => {
              setCurrentPassword(t);
              clearError('currentPassword');
            }}
            placeholder="Enter current password"
            placeholderTextColor="gray"
          />
          <TouchableOpacity
            onPress={() => setHideCurrentPassword((prev) => !prev)}
            style={localStyles.eyeBtn}
          >
            {hideCurrentPassword ? (
              <EyeOff size={22} color="#111111" />
            ) : (
              <Eye size={22} color="#111111" />
            )}
          </TouchableOpacity>
        </View>

        <Text style={LoginScreenStyles.label}>New Password *</Text>
        <View style={localStyles.passwordWrap}>
          <TextInput
            secureTextEntry={hideNewPassword}
            style={[
              LoginScreenStyles.field,
              localStyles.passwordInput,
              errors.newPassword && localStyles.errorField,
            ]}
            value={newPassword}
            onChangeText={(t) => {
              setNewPassword(t);
              clearError('newPassword');
            }}
            placeholder="Enter new password"
            placeholderTextColor="gray"
          />
          <TouchableOpacity
            onPress={() => setHideNewPassword((prev) => !prev)}
            style={localStyles.eyeBtn}
          >
            {hideNewPassword ? (
              <EyeOff size={22} color="#111111" />
            ) : (
              <Eye size={22} color="#111111" />
            )}
          </TouchableOpacity>
        </View>

        <Text style={LoginScreenStyles.label}>Confirm New Password *</Text>
        <View style={localStyles.passwordWrap}>
          <TextInput
            secureTextEntry={hideConfirmPassword}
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
            placeholder="Confirm new password"
            placeholderTextColor="gray"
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

        <Button
          title={isSaving ? 'Saving...' : 'Save Password'}
          onPress={handleChangePassword}
          disabled={isSaving}
        />
        <Button title="Cancel" onPress={() => router.back()} />
      </View>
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
});