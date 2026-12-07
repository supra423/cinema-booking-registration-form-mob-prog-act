import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import Button from '../src/components/Button';
import { LoginScreenStyles } from '../src/Styles';

export default function ChangePasswordScreen() {
  const [user, setUser] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [hideCurrentPassword, setHideCurrentPassword] = useState(true);
  const [hideNewPassword, setHideNewPassword] = useState(true);
  const [hideConfirmPassword, setHideConfirmPassword] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem('@active_user').then((storedUser) => {
      setUser(storedUser ? JSON.parse(storedUser) : null);
    });
  }, []);

  const handleChangePassword = async () => {
    if (!user || !currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Please complete all fields.');
      return;
    }

    if (user.password !== currentPassword) {
      Alert.alert('Error', 'Current password is incorrect.');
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

    const updatedUser = { ...user, password: newPassword, confirmPassword: newPassword };
    const storedUsers = await AsyncStorage.getItem('@users_list');
    const users = storedUsers ? JSON.parse(storedUsers) : [];
    const updatedUsers = users.map((item) =>
      item.email === user.email ? updatedUser : item
    );

    await AsyncStorage.setItem('@active_user', JSON.stringify(updatedUser));
    await AsyncStorage.setItem('@users_list', JSON.stringify(updatedUsers));

    Alert.alert('Success', 'Password changed successfully.', [
      { text: 'OK', onPress: () => router.replace('/(tabs)/profile') },
    ]);
  };

  return (
    <ScrollView
      style={{ backgroundColor: '#101010' }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }}
    >
      <View style={LoginScreenStyles.container}>
        <Text style={LoginScreenStyles.title}>Change Password</Text>

        <Text style={LoginScreenStyles.label}>Current Password</Text>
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
            secureTextEntry={hideCurrentPassword}
            style={[
              LoginScreenStyles.field,
              { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
            ]}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="Enter current password"
            placeholderTextColor="gray"
          />
          <TouchableOpacity
            onPress={() => setHideCurrentPassword((prev) => !prev)}
            accessibilityLabel={
              hideCurrentPassword ? 'Show current password' : 'Hide current password'
            }
            style={{ position: 'absolute', right: 10, padding: 6 }}
          >
            {hideCurrentPassword ? (
              <Eye size={22} color="#111111" />
            ) : (
              <EyeOff size={22} color="#111111" />
            )}
          </TouchableOpacity>
        </View>

        <Text style={LoginScreenStyles.label}>New Password</Text>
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
            secureTextEntry={hideNewPassword}
            style={[
              LoginScreenStyles.field,
              { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
            ]}
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="Enter new password"
            placeholderTextColor="gray"
          />
          <TouchableOpacity
            onPress={() => setHideNewPassword((prev) => !prev)}
            accessibilityLabel={
              hideNewPassword ? 'Show new password' : 'Hide new password'
            }
            style={{ position: 'absolute', right: 10, padding: 6 }}
          >
            {hideNewPassword ? (
              <Eye size={22} color="#111111" />
            ) : (
              <EyeOff size={22} color="#111111" />
            )}
          </TouchableOpacity>
        </View>

        <Text style={LoginScreenStyles.label}>Confirm New Password</Text>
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
            secureTextEntry={hideConfirmPassword}
            style={[
              LoginScreenStyles.field,
              { width: '100%', maxWidth: '100%', marginTop: 0, paddingRight: 44 },
            ]}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Confirm new password"
            placeholderTextColor="gray"
          />
          <TouchableOpacity
            onPress={() => setHideConfirmPassword((prev) => !prev)}
            accessibilityLabel={
              hideConfirmPassword ? 'Show confirm new password' : 'Hide confirm new password'
            }
            style={{ position: 'absolute', right: 10, padding: 6 }}
          >
            {hideConfirmPassword ? (
              <Eye size={22} color="#111111" />
            ) : (
              <EyeOff size={22} color="#111111" />
            )}
          </TouchableOpacity>
        </View>

        <Button title="Save Password" onPress={handleChangePassword} />
        <Button title="Cancel" onPress={() => router.back()} />
      </View>
    </ScrollView>
  );
}