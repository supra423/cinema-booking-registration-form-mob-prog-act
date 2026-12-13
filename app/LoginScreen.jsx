import React, { useState } from 'react';
import { Link } from 'expo-router';
import {
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  StyleSheet,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { LoginScreenStyles } from '../src/Styles';
import { MoveLeft, Eye, EyeOff } from 'lucide-react-native';
import {
  signInWithSupabase,
  resetPasswordViaBackupCode,
} from '../src/services/userAuthService';

export default function LoginScreen() {
  const params = useLocalSearchParams();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginErrors, setLoginErrors] = useState({});

  // Forgot / Reset Password via Backup Code state
  const [forgotModalVisible, setForgotModalVisible] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [backupCodeInput, setBackupCodeInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [hideBackupCode, setHideBackupCode] = useState(true);
  const [hideNewPassword, setHideNewPassword] = useState(true);
  const [hideConfirmNewPassword, setHideConfirmNewPassword] = useState(true);
  const [isResetting, setIsResetting] = useState(false);
  const [resetErrors, setResetErrors] = useState({});

  const clearLoginError = (field) => {
    setLoginErrors((prev) =>
      prev[field] ? { ...prev, [field]: false } : prev
    );
  };

  const clearResetError = (field) => {
    setResetErrors((prev) =>
      prev[field] ? { ...prev, [field]: false } : prev
    );
  };

  const handleLogin = async () => {
    if (isLoggingIn) return;
    const trimmedIdentifier = identifier.trim();

    const nextErrors = {};
    if (!trimmedIdentifier) nextErrors.identifier = true;
    if (!password) nextErrors.password = true;
    setLoginErrors(nextErrors);

    if (!trimmedIdentifier || !password) {
      Alert.alert('Error', 'Please fill in both email/username and password.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const result = await signInWithSupabase({
        identifier: trimmedIdentifier,
        password,
      });

      if (!result.ok) {
        setIsLoggingIn(false);
        setLoginErrors({ identifier: true, password: true });
        Alert.alert('Login Failed', result.message);
        return;
      }

      setLoginErrors({});
      const activeUser = result.user;
      const targetPath =
        activeUser.role === 'admin'
          ? params?.movieId
            ? '/ViewMovie'
            : '/(admin)'
          : params?.movieId
            ? params?.cinemaId && params?.schedule
              ? '/TicketSelectionScreen'
              : '/ViewMovie'
            : '/(tabs)';

      Alert.alert('Success', `Welcome back, ${activeUser.name}!`, [
        {
          text: 'OK',
          onPress: () => {
            setIsLoggingIn(false);
            router.replace({
              pathname: targetPath,
              params: {
                movieId: params?.movieId ?? '',
                cinemaId: params?.cinemaId ?? '',
                schedule: params?.schedule ?? '',
                ticketPrice: params?.ticketPrice ?? '',
                quantity: params?.quantity ?? '',
                selectedSeats: params?.selectedSeats ?? '',
                user: JSON.stringify(activeUser),
              },
            });
          },
        },
      ]);
    } catch (error) {
      console.log('Login error:', error);
      setIsLoggingIn(false);
      Alert.alert(
        'Error',
        error?.message || 'Failed to read login data from Supabase.'
      );
    }
  };

  const openForgotModal = () => {
    setResetIdentifier(identifier.trim());
    setBackupCodeInput('');
    setNewPassword('');
    setConfirmNewPassword('');
    setHideBackupCode(true);
    setHideNewPassword(true);
    setHideConfirmNewPassword(true);
    setResetErrors({});
    setForgotModalVisible(true);
  };

  const handleResetPassword = async () => {
    if (isResetting) return;
    const normalized = resetIdentifier.trim().toLowerCase();
    const trimmedBackup = backupCodeInput.trim();

    const nextErrors = {};
    if (!normalized) nextErrors.resetIdentifier = true;
    if (!trimmedBackup) nextErrors.backupCodeInput = true;
    if (!newPassword || newPassword.length < 6) nextErrors.newPassword = true;
    if (!confirmNewPassword || newPassword !== confirmNewPassword) {
      nextErrors.confirmNewPassword = true;
    }
    setResetErrors(nextErrors);

    if (!normalized || !trimmedBackup || !newPassword || !confirmNewPassword) {
      Alert.alert(
        'Error',
        'Please enter your account, backup code, new password, and confirmation.'
      );
      return;
    }

    if (newPassword.length < 6) {
      Alert.alert('Weak Password', 'New password must be at least 6 characters.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      Alert.alert('Mismatch', 'New password and confirmation do not match.');
      return;
    }

    setIsResetting(true);
    try {
      const result = await resetPasswordViaBackupCode({
        identifier: normalized,
        backupCode: trimmedBackup,
        newPassword,
      });

      setIsResetting(false);

      if (!result.ok) {
        setResetErrors((prev) => ({ ...prev, backupCodeInput: true }));
        Alert.alert('Verification Failed', result.message);
        return;
      }

      if (identifier.trim().toLowerCase() === normalized) {
        setPassword('');
        clearLoginError('password');
      }

      setResetErrors({});
      setForgotModalVisible(false);
      Alert.alert(
        'Password Updated',
        'Your password has been reset using your backup code. You can now log in.'
      );
    } catch (error) {
      console.log('Password reset error:', error);
      setIsResetting(false);
      Alert.alert('Error', error?.message || 'Failed to reset password.');
    }
  };

  return (
    <View style={LoginScreenStyles.container}>
      <TouchableOpacity
        style={LoginScreenStyles.backButton}
        onPress={() => router.replace('/(tabs)')}
      >
        <MoveLeft size={32} color="#ffffff" />
      </TouchableOpacity>

      <Text style={LoginScreenStyles.title}>Login</Text>

      <Text style={LoginScreenStyles.label}>Email or Username</Text>
      <TextInput
        style={[
          LoginScreenStyles.field,
          loginErrors.identifier && localStyles.errorField,
        ]}
        placeholder="Enter your email or username"
        placeholderTextColor="gray"
        value={identifier}
        onChangeText={(text) => {
          setIdentifier(text);
          clearLoginError('identifier');
        }}
        autoCapitalize="none"
        autoCorrect={false}
      />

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
          secureTextEntry={hidePassword}
          textContentType="password"
          style={[
            LoginScreenStyles.field,
            { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
            loginErrors.password && localStyles.errorField,
          ]}
          placeholder="Enter your password"
          placeholderTextColor="gray"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            clearLoginError('password');
          }}
        />
        <TouchableOpacity
          onPress={() => setHidePassword(!hidePassword)}
          accessibilityLabel={hidePassword ? 'Show password' : 'Hide password'}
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

      <TouchableOpacity
        onPress={openForgotModal}
        style={{
          width: '90%',
          maxWidth: 360,
          alignSelf: 'center',
          alignItems: 'flex-start',
          marginTop: 8,
        }}
      >
        <Text style={{ color: '#CCCCCC', textDecorationLine: 'underline' }}>
          Forgot Password?
        </Text>
      </TouchableOpacity>

      <Link href="/RegisterScreen" style={{ marginTop: 20, color: 'white' }}>
        <Text style={{ textDecorationLine: 'underline' }}>
          Don't have an account? Register here
        </Text>
      </Link>

      <TouchableOpacity
        onPress={handleLogin}
        disabled={isLoggingIn}
        style={LoginScreenStyles.button_design}
      >
        <Text style={LoginScreenStyles.buttonText}>
          {isLoggingIn ? 'Logging in...' : 'Login'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => router.push('/adminLoginScreen')}
        style={LoginScreenStyles.button_design}
      >
        <Text style={LoginScreenStyles.buttonText}>Login as Admin</Text>
      </TouchableOpacity>

      <Modal
        visible={forgotModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setForgotModalVisible(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.75)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 20,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 380,
              backgroundColor: '#1E1E1E',
              borderRadius: 12,
              padding: 20,
            }}
          >
            <Text
              style={[LoginScreenStyles.title, { fontSize: 22, marginBottom: 12 }]}
            >
              Reset Password
            </Text>

            <Text style={LoginScreenStyles.label}>
              Registered Email or Username *
            </Text>
            <TextInput
              style={[
                LoginScreenStyles.field,
                { width: '100%', maxWidth: '100%' },
                resetErrors.resetIdentifier && localStyles.errorField,
              ]}
              placeholder="Enter email or username"
              placeholderTextColor="gray"
              value={resetIdentifier}
              onChangeText={(text) => {
                setResetIdentifier(text);
                clearResetError('resetIdentifier');
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={LoginScreenStyles.label}>Backup Code *</Text>
            <View
              style={{
                width: '100%',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                secureTextEntry={hideBackupCode}
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                  resetErrors.backupCodeInput && localStyles.errorField,
                ]}
                placeholder="Enter your backup code"
                placeholderTextColor="gray"
                value={backupCodeInput}
                onChangeText={(text) => {
                  setBackupCodeInput(text);
                  clearResetError('backupCodeInput');
                }}
                autoCapitalize="none"
              />
              <TouchableOpacity
                onPress={() => setHideBackupCode(!hideBackupCode)}
                accessibilityLabel={
                  hideBackupCode ? 'Show backup code' : 'Hide backup code'
                }
                style={{ position: 'absolute', right: 10, padding: 6 }}
              >
                {hideBackupCode ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <Text style={LoginScreenStyles.label}>New Password *</Text>
            <View
              style={{
                width: '100%',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                secureTextEntry={hideNewPassword}
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                  resetErrors.newPassword && localStyles.errorField,
                ]}
                placeholder="Enter new password"
                placeholderTextColor="gray"
                value={newPassword}
                onChangeText={(text) => {
                  setNewPassword(text);
                  clearResetError('newPassword');
                }}
                autoCapitalize="none"
              />
              <TouchableOpacity
                onPress={() => setHideNewPassword(!hideNewPassword)}
                accessibilityLabel={
                  hideNewPassword ? 'Show new password' : 'Hide new password'
                }
                style={{ position: 'absolute', right: 10, padding: 6 }}
              >
                {hideNewPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <Text style={LoginScreenStyles.label}>Confirm New Password *</Text>
            <View
              style={{
                width: '100%',
                justifyContent: 'center',
                marginTop: 6,
              }}
            >
              <TextInput
                secureTextEntry={hideConfirmNewPassword}
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
                  resetErrors.confirmNewPassword && localStyles.errorField,
                ]}
                placeholder="Confirm new password"
                placeholderTextColor="gray"
                value={confirmNewPassword}
                onChangeText={(text) => {
                  setConfirmNewPassword(text);
                  clearResetError('confirmNewPassword');
                }}
                autoCapitalize="none"
              />
              <TouchableOpacity
                onPress={() => setHideConfirmNewPassword(!hideConfirmNewPassword)}
                accessibilityLabel={
                  hideConfirmNewPassword
                    ? 'Show confirm new password'
                    : 'Hide confirm new password'
                }
                style={{ position: 'absolute', right: 10, padding: 6 }}
              >
                {hideConfirmNewPassword ? (
                  <EyeOff size={22} color="#111111" />
                ) : (
                  <Eye size={22} color="#111111" />
                )}
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={handleResetPassword}
              disabled={isResetting}
              style={[
                LoginScreenStyles.button_design,
                { width: '100%', maxWidth: '100%', marginTop: 16 },
              ]}
            >
              <Text style={LoginScreenStyles.buttonText}>
                {isResetting ? 'Saving...' : 'Save New Password'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setForgotModalVisible(false)}
              style={{ marginTop: 12, alignItems: 'center', padding: 8,  backgroundColor: '#D62828' }}
            >
              <Text style={LoginScreenStyles.buttonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const localStyles = StyleSheet.create({
  errorField: {
    borderWidth: 2,
    borderColor: '#D62828',
    backgroundColor: '#FFF5F5',
  },
});