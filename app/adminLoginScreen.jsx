import React, { useState } from 'react';
import {
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Alert,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AdminScreenStyles, LoginScreenStyles } from '../src/Styles';
import { MoveLeft, Eye, EyeOff } from 'lucide-react-native';
import { signInWithSupabase } from '../src/services/userAuthService';

export default function AdminLoginScreen() {
  const params = useLocalSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const handleAdminLogin = async () => {
    if (isLoggingIn) return;
    const trimmedInput = username.trim();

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
        Alert.alert('Login Failed', result.message);
        return;
      }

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
      console.log('Admin login error:', error);
      setIsLoggingIn(false);
      Alert.alert(
        'Error',
        error?.message || 'Failed to verify admin login with Supabase.'
      );
    }
  };

  const handleAdminForgotPassword = () => {
    Alert.alert(
      'Admin Password Recovery',
      'Admin credentials are stored in Supabase (public.users with role = "admin") and can be updated from Supabase or Admin Profile settings.'
    );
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
        style={LoginScreenStyles.field}
        placeholder="Enter admin username"
        placeholderTextColor="gray"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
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
          ]}
          placeholder="Enter admin password"
          placeholderTextColor="gray"
          value={password}
          onChangeText={setPassword}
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
        onPress={handleAdminForgotPassword}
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
    </View>
  );
}