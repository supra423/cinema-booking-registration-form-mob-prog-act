import React, { useState } from 'react';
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
import { AdminScreenStyles, LoginScreenStyles } from '../src/Styles';
import { MoveLeft, Eye, EyeOff } from 'lucide-react-native';
import { supabase } from '../src/lib/supabase';
import {
  signInWithSupabase,
  resetPasswordViaBackupCode,
} from '../src/services/userAuthService';

export default function AdminLoginScreen() {
  const params = useLocalSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [errors, setErrors] = useState({});

  // Forgot / Reset Admin Password via Backup Code state
  const [forgotModalVisible, setForgotModalVisible] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [backupCodeInput, setBackupCodeInput] = useState('');
  const [isBackupVerified, setIsBackupVerified] = useState(false);
  const [isVerifyingBackup, setIsVerifyingBackup] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [hideBackupCode, setHideBackupCode] = useState(true);
  const [hideNewPassword, setHideNewPassword] = useState(true);
  const [hideConfirmNewPassword, setHideConfirmNewPassword] = useState(true);
  const [isResetting, setIsResetting] = useState(false);
  const [resetErrors, setResetErrors] = useState({});

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const clearResetError = (field) => {
    setResetErrors((prev) =>
      prev[field] ? { ...prev, [field]: false } : prev
    );
  };

  const handleAdminLogin = async () => {
    if (isLoggingIn) return;
    const trimmedInput = username.trim();

    const nextErrors = {};
    if (!trimmedInput) nextErrors.username = true;
    if (!password) nextErrors.password = true;
    setErrors(nextErrors);

    if (!trimmedInput || !password) {
      Alert.alert('Error', 'Please fill in both admin username and password.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const result = await signInWithSupabase({
        identifier: trimmedInput,
        password,
        requiredRole: 'admin',
      });

      if (!result.ok) {
        setIsLoggingIn(false);
        setErrors({ username: true, password: true });
        Alert.alert('Login Failed', result.message);
        return;
      }

      setErrors({});
      const activeAdminSession = result.user;
      const targetPath = params?.movieId ? '/ViewMovie' : '/(admin)';

      Alert.alert('Success', `Welcome back, ${activeAdminSession.name}!`, [
        {
          text: 'OK',
          onPress: () => {
            setIsLoggingIn(false);
            router.replace({
              pathname: targetPath,
              params: {
                movieId: params?.movieId ?? '',
                user: JSON.stringify(activeAdminSession),
              },
            });
          },
        },
      ]);
    } catch (error) {
      setIsLoggingIn(false);
      Alert.alert(
        'Error',
        error?.message || 'Failed to verify admin login with Supabase.'
      );
    }
  };

  const openForgotModal = () => {
    setResetIdentifier(username.trim());
    setBackupCodeInput('');
    setIsBackupVerified(false);
    setNewPassword('');
    setConfirmNewPassword('');
    setHideBackupCode(true);
    setHideNewPassword(true);
    setHideConfirmNewPassword(true);
    setResetErrors({});
    setForgotModalVisible(true);
  };

  const handleVerifyAdminBackupCode = async () => {
    if (isVerifyingBackup) return;
    const normalized = resetIdentifier.trim();
    const trimmedBackup = backupCodeInput.trim();

    const nextErrors = {};
    if (!normalized) nextErrors.resetIdentifier = true;
    if (!trimmedBackup) nextErrors.backupCodeInput = true;
    setResetErrors(nextErrors);

    if (!normalized || !trimmedBackup) {
      Alert.alert('Error', 'Please enter your admin username and backup code.');
      return;
    }

    setIsVerifyingBackup(true);
    try {
      let query = supabase
        .from('users')
        .select('id, username, role, backup_pass_hash')
        .eq('role', 'admin');

      if (normalized.includes('@')) {
        query = query.eq('email', normalized.toLowerCase());
      } else {
        query = query.ilike('username', normalized);
      }

      const { data: adminRow, error } = await query.maybeSingle();

      if (error) {
        throw error;
      }

      const storedCode = String(adminRow?.backup_pass_hash ?? '').trim();

      if (!adminRow || !storedCode || storedCode !== trimmedBackup) {
        setIsVerifyingBackup(false);
        setIsBackupVerified(false);
        setResetErrors({
          resetIdentifier: !adminRow,
          backupCodeInput: true,
        });
        Alert.alert(
          'Verification Failed',
          'Invalid admin username or backup code.'
        );
        return;
      }

      setIsVerifyingBackup(false);
      setIsBackupVerified(true);
      setResetErrors({});
    } catch (error) {
      console.log('Backup code verification error:', error);
      setIsVerifyingBackup(false);
      setIsBackupVerified(false);
      Alert.alert(
        'Error',
        error?.message || 'Could not verify admin backup code.'
      );
    }
  };

  const handleResetAdminPassword = async () => {
    if (!isBackupVerified || isResetting) return;

    const normalized = resetIdentifier.trim();
    const trimmedBackup = backupCodeInput.trim();

    const nextErrors = {};
    if (!newPassword || newPassword.length < 6) nextErrors.newPassword = true;
    if (!confirmNewPassword || newPassword !== confirmNewPassword) {
      nextErrors.confirmNewPassword = true;
    }
    setResetErrors(nextErrors);

    if (!newPassword || !confirmNewPassword) {
      Alert.alert('Error', 'Please enter and confirm your new password.');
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
        requiredRole: 'admin',
      });

      setIsResetting(false);

      if (!result.ok) {
        setIsBackupVerified(false);
        setResetErrors((prev) => ({ ...prev, backupCodeInput: true }));
        Alert.alert('Verification Failed', result.message);
        return;
      }

      if (username.trim().toLowerCase() === normalized.toLowerCase()) {
        setPassword('');
        clearError('password');
      }

      setResetErrors({});
      setIsBackupVerified(false);
      setForgotModalVisible(false);
      Alert.alert(
        'Password Updated',
        'Your admin password has been reset. You can now log in.'
      );
    } catch (error) {
      console.log('Admin password reset error:', error);
      setIsResetting(false);
      Alert.alert('Error', error?.message || 'Failed to reset admin password.');
    }
  };

  return (
    <View style={LoginScreenStyles.container}>
      <TouchableOpacity
        style={LoginScreenStyles.backButton}
        onPress={() => router.replace('/LoginScreen')}
      >
        <MoveLeft size={32} color="#ffffff" />
      </TouchableOpacity>

      <View style={AdminScreenStyles.badge}>
        <Text style={AdminScreenStyles.badgeText}>ADMIN PORTAL</Text>
      </View>

      <Text style={LoginScreenStyles.title}>Admin Login</Text>

      <Text style={LoginScreenStyles.label}>Admin Username</Text>
      <TextInput
        style={[
          LoginScreenStyles.field,
          errors.username && localStyles.errorField,
        ]}
        placeholder="Enter admin username"
        placeholderTextColor="gray"
        value={username}
        onChangeText={(t) => {
          setUsername(t);
          clearError('username');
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
            errors.password && localStyles.errorField,
          ]}
          placeholder="Enter admin password"
          placeholderTextColor="gray"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            clearError('password');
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

      <TouchableOpacity
        onPress={handleAdminLogin}
        disabled={isLoggingIn}
        style={LoginScreenStyles.button_design}
        activeOpacity={0.8}
      >
        <Text style={LoginScreenStyles.buttonText}>
          {isLoggingIn ? 'Logging in...' : 'Login as Admin'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        onPress={() => router.replace('/LoginScreen')}
        style={[
          AdminScreenStyles.secondaryButton,
          { marginTop: 12, width: '90%', maxWidth: 360, minHeight: 48 },
        ]}
        activeOpacity={0.8}
      >
        <Text style={LoginScreenStyles.buttonText}>Back to User Login</Text>
      </TouchableOpacity>

      <Modal
        visible={forgotModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setForgotModalVisible(false)}
      >
        <View style={localStyles.modalBackdrop}>
          <View style={localStyles.modalCard}>
            <Text
              style={[LoginScreenStyles.title, { fontSize: 22, marginBottom: 12 }]}
            >
              Admin Recovery
            </Text>

            {/* Step 1 Card: Verify Admin Username + Backup Code */}
            <View style={localStyles.stepCard}>
              <Text style={localStyles.stepTitle}>
                Step 1: Verify Backup Code
              </Text>

              <Text style={LoginScreenStyles.label}>Admin Username *</Text>
              <TextInput
                editable={!isBackupVerified}
                style={[
                  LoginScreenStyles.field,
                  { width: '100%', maxWidth: '100%' },
                  isBackupVerified && localStyles.lockedField,
                  resetErrors.resetIdentifier && localStyles.errorField,
                ]}
                placeholder="Enter admin username"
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
                  editable={!isBackupVerified}
                  secureTextEntry={hideBackupCode}
                  style={[
                    LoginScreenStyles.field,
                    {
                      width: '100%',
                      maxWidth: '100%',
                      marginTop: 0,
                      paddingRight: 44,
                    },
                    isBackupVerified && localStyles.lockedField,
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

              {!isBackupVerified ? (
                <TouchableOpacity
                  onPress={handleVerifyAdminBackupCode}
                  disabled={isVerifyingBackup}
                  style={[
                    LoginScreenStyles.button_design,
                    { width: '100%', maxWidth: '100%', marginTop: 14 },
                  ]}
                >
                  <Text style={LoginScreenStyles.buttonText}>
                    {isVerifyingBackup ? 'Verifying...' : 'Verify Backup Code'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={localStyles.verifiedRow}>
                  <Text style={localStyles.verifiedBadge}>
                    Backup code verified
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setIsBackupVerified(false);
                      setNewPassword('');
                      setConfirmNewPassword('');
                      setResetErrors({});
                    }}
                  >
                    <Text style={localStyles.reverifyText}>Change</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Step 2 Card: Shown ONLY after backup code is verified */}
            {isBackupVerified && (
              <View style={[localStyles.stepCard, localStyles.passwordCard]}>
                <Text style={localStyles.stepTitle}>
                  Step 2: Set New Admin Password
                </Text>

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
                      {
                        width: '100%',
                        maxWidth: '100%',
                        marginTop: 0,
                        paddingRight: 44,
                      },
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
                      {
                        width: '100%',
                        maxWidth: '100%',
                        marginTop: 0,
                        paddingRight: 44,
                      },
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
                    onPress={() =>
                      setHideConfirmNewPassword(!hideConfirmNewPassword)
                    }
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
                  onPress={handleResetAdminPassword}
                  disabled={isResetting}
                  style={[
                    LoginScreenStyles.button_design,
                    { width: '100%', maxWidth: '100%', marginTop: 14 },
                  ]}
                >
                  <Text style={LoginScreenStyles.buttonText}>
                    {isResetting ? 'Saving...' : 'Save New Password'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              onPress={() => {
                setIsBackupVerified(false);
                setForgotModalVisible(false);
              }}
              style={{ marginTop: 12, alignItems: 'center', padding: 8 }}
            >
              <Text style={{ color: '#CCCCCC' }}>Cancel</Text>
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
    shadowColor: '#D62828',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
    elevation: 8,
  },
  lockedField: {
    backgroundColor: '#E5E7EB',
    opacity: 0.85,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    padding: 20,
  },
  stepCard: {
    backgroundColor: '#141414',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#2D2D2D',
  },
  passwordCard: {
    marginTop: 14,
    borderColor: '#D62828',
  },
  stepTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 8,
  },
  verifiedRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  verifiedBadge: {
    color: '#4ADE80',
    fontSize: 13,
    fontWeight: '700',
  },
  reverifyText: {
    color: '#93C5FD',
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
