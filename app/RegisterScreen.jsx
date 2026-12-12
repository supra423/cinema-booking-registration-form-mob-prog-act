import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ScrollView,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Alert,
  Platform,
  StyleSheet,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { RegisterScreenStyles } from '../src/Styles';
import Button from '../src/components/Button';
import { MoveLeft, Eye, EyeOff } from 'lucide-react-native';
import { supabase } from '../src/lib/supabase';

const MOVIE_CATEGORIES = [
  'Action',
  'Adventure',
  'Animation',
  'Anime',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'Horror',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Superhero',
  'Thriller',
  'Western',
];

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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

function calculateAgeFromBirthdate(dateString) {
  const parsed = parseIsoDate(dateString);
  if (!parsed) return null;

  const { year, month, day, date: birthDate } = parsed;
  const today = new Date();
  if (birthDate > today) return null;

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age--;
  }
  return age;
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

export default function RegisterScreen() {
  const [form, setForm] = useState({
    name: '',
    email: '',
    birthdate: '',
    password: '',
    confirmPassword: '',
    backupPassword: '',
    favoriteMovieCategory: '',
  });

  const today = useMemo(() => new Date(), []);
  const minYear = today.getFullYear() - 110;
  const maxYear = today.getFullYear();

  const [calendarVisible, setCalendarVisible] = useState(false);
  const [viewYear, setViewYear] = useState(2005);
  const [viewMonth, setViewMonth] = useState(1); // 1..12

  const [errors, setErrors] = useState({});
  const [registeredUser, setRegisteredUser] = useState(null);
  const [successModalVisible, setSuccessModalVisible] = useState(false);
  const [hidePassword, setHidePassword] = useState(true);
  const [hideConfirmPassword, setHideConfirmPassword] = useState(true);
  const [hideBackupPassword, setHideBackupPassword] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const scrollViewRef = useRef(null);
  const dropdownSectionRef = useRef(null);
  const redirectTimeoutRef = useRef(null);
  const scrollTimeoutRef = useRef(null);
  const hasNavigatedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (redirectTimeoutRef.current) clearTimeout(redirectTimeoutRef.current);
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const completeRegistrationRedirect = useRef((userObj) => {
    if (!userObj || hasNavigatedRef.current) return;
    hasNavigatedRef.current = true;

    if (redirectTimeoutRef.current) {
      clearTimeout(redirectTimeoutRef.current);
      redirectTimeoutRef.current = null;
    }
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = null;
    }

    setSuccessModalVisible(false);
    setForm({
      name: '',
      email: '',
      birthdate: '',
      password: '',
      confirmPassword: '',
      backupPassword: '',
      favoriteMovieCategory: '',
    });
    setSearchQuery('');
    setRegisteredUser(null);
    setIsSubmitting(false);

    router.replace({
      pathname: '/(tabs)',
      params: { user: JSON.stringify(userObj) },
    });
  }).current;

  const openCalendar = () => {
    const parsed = parseIsoDate(form.birthdate);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    } else {
      setViewYear(Math.min(2005, maxYear));
      setViewMonth(1);
    }
    setIsDropdownOpen(false);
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
    const iso = `${viewYear}-${mm}-${dd}`;
    setForm((prev) => ({ ...prev, birthdate: iso }));
    clearError('birthdate');
    setCalendarVisible(false);
  };

  const calendarCells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const canGoNextMonth = !(
    viewYear === today.getFullYear() && viewMonth === today.getMonth() + 1
  );

  const filteredCategories = MOVIE_CATEGORIES.filter((category) =>
    category.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  const handleChange = (field) => (value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    clearError(field);
  };

  const handleCategorySearch = (text) => {
    setSearchQuery(text);
    setForm((prev) => ({ ...prev, favoriteMovieCategory: text }));
    clearError('favoriteMovieCategory');
    if (!isDropdownOpen) setIsDropdownOpen(true);
  };

  const handleSelectCategory = (category) => {
    setForm((prev) => ({ ...prev, favoriteMovieCategory: category }));
    setSearchQuery(category);
    clearError('favoriteMovieCategory');
    setIsDropdownOpen(false);
  };

  const scrollToDropdown = () => {
    if (!dropdownSectionRef.current || !scrollViewRef.current) return;

    dropdownSectionRef.current.measureLayout(
      scrollViewRef.current,
      (x, y) => {
        scrollViewRef.current?.scrollTo({
          y: Math.max(0, y - 20),
          animated: true,
        });
      },
      () => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }
    );
  };

  const handleAddUser = async () => {
    if (isSubmitting) return;

    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim().toLowerCase();
    const trimmedBirthdate = form.birthdate.trim();
    const trimmedBackupPassword = form.backupPassword.trim();
    const trimmedCategory = form.favoriteMovieCategory.trim();

    const nextErrors = {};
    if (!trimmedName) nextErrors.name = true;
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) nextErrors.email = true;
    if (!trimmedBirthdate || !DATE_REGEX.test(trimmedBirthdate)) {
      nextErrors.birthdate = true;
    }
    if (!form.password || form.password.length < 6) nextErrors.password = true;
    if (!form.confirmPassword || form.password !== form.confirmPassword) {
      nextErrors.confirmPassword = true;
    }
    if (!trimmedBackupPassword || trimmedBackupPassword.length < 4) {
      nextErrors.backupPassword = true;
    }
    if (!trimmedCategory) nextErrors.favoriteMovieCategory = true;

    setErrors(nextErrors);

    if (
      !trimmedName ||
      !trimmedEmail ||
      !trimmedBirthdate ||
      !form.password ||
      !form.confirmPassword ||
      !trimmedBackupPassword ||
      !trimmedCategory
    ) {
      Alert.alert('Error', 'Please fill in all highlighted required fields.');
      return;
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      Alert.alert(
        'Invalid Email',
        'Please enter a valid email address (e.g., name@example.com).'
      );
      return;
    }

    const computedAge = calculateAgeFromBirthdate(trimmedBirthdate);
    if (computedAge === null || computedAge < 1 || computedAge > 120) {
      setErrors((prev) => ({ ...prev, birthdate: true }));
      Alert.alert('Invalid Birthdate', 'Please select a valid birthdate.');
      return;
    }

    if (form.password.length < 6) {
      Alert.alert(
        'Weak Password',
        'Password must be at least 6 characters long.'
      );
      return;
    }

    if (form.password !== form.confirmPassword) {
      Alert.alert('Error', 'Passwords do not match.');
      return;
    }

    if (trimmedBackupPassword.length < 4) {
      Alert.alert(
        'Weak Backup Code',
        'Backup password/code must be at least 4 characters long.'
      );
      return;
    }

    if (trimmedBackupPassword === form.password) {
      setErrors((prev) => ({ ...prev, backupPassword: true }));
      Alert.alert(
        'Use a Different Code',
        'Backup password/code should be different from your main password.'
      );
      return;
    }

    setIsSubmitting(true);
    hasNavigatedRef.current = false;

    try {
      const { data: existingUser, error: lookupError } = await supabase
        .from('users')
        .select('id')
        .eq('email', trimmedEmail)
        .maybeSingle();

      if (lookupError) {
        throw lookupError;
      }

      if (existingUser) {
        setIsSubmitting(false);
        setErrors((prev) => ({ ...prev, email: true }));
        Alert.alert('Error', 'An account with this email already exists.');
        return;
      }

      const { data: insertedRow, error: insertError } = await supabase
        .from('users')
        .insert([
          {
            username: trimmedName,
            email: trimmedEmail,
            password_hash: form.password,
            backup_pass_hash: trimmedBackupPassword,
            birthdate: trimmedBirthdate,
            age: computedAge,
            favorite_category: [trimmedCategory],
            role: 'user',
          },
        ])
        .select()
        .single();

      if (insertError) {
        throw insertError;
      }

      const createdUser = {
        userId: String(insertedRow.id),
        name: insertedRow.username,
        email: insertedRow.email,
        birthdate: insertedRow.birthdate,
        age: String(insertedRow.age ?? computedAge),
        favoriteMovieCategory:
          insertedRow.favorite_category?.[0] || trimmedCategory,
        favoriteCategory: insertedRow.favorite_category || [trimmedCategory],
        profilePic: insertedRow.profile_pic,
        role: insertedRow.role || 'user',
      };

      const existingData = await AsyncStorage.getItem('@users_list');
      const parsedUsers = existingData ? JSON.parse(existingData) : [];
      const usersList = Array.isArray(parsedUsers) ? parsedUsers : [];
      const updatedList = [...usersList, createdUser];

      await AsyncStorage.setItem('@users_list', JSON.stringify(updatedList));
      await AsyncStorage.setItem('@active_user', JSON.stringify(createdUser));

      // All requirements and persistence succeeded: show success pop-up
      setRegisteredUser(createdUser);
      setSuccessModalVisible(true);

      scrollTimeoutRef.current = setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 100);

      redirectTimeoutRef.current = setTimeout(() => {
        completeRegistrationRedirect(createdUser);
      }, 5000);
    } catch (error) {
      setIsSubmitting(false);
      setSuccessModalVisible(false);
      Alert.alert(
        'Error',
        error?.message || 'Failed to save registration data.'
      );
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: '#101010' }}
      ref={scrollViewRef}
      showsVerticalScrollIndicator={true}
      contentContainerStyle={{ flexGrow: 1, paddingBottom: 200 }}
      keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => {
        if (registeredUser) {
          scrollViewRef.current?.scrollToEnd({ animated: true });
        }
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <View style={RegisterScreenStyles.container}>
          <TouchableOpacity
            style={RegisterScreenStyles.backButton}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/LoginScreen');
              }
            }}
          >
            <MoveLeft size={32} color="#ffffff" />
          </TouchableOpacity>
          <Text style={RegisterScreenStyles.title}>Register</Text>

          <Text style={RegisterScreenStyles.label}>Name: </Text>
          <TextInput
            style={[
              RegisterScreenStyles.field,
              errors.name && localStyles.errorField,
            ]}
            placeholder="Enter Name"
            placeholderTextColor="gray"
            value={form.name}
            onChangeText={handleChange('name')}
          />

          <Text style={RegisterScreenStyles.label}>Email: </Text>
          <TextInput
            style={[
              RegisterScreenStyles.field,
              errors.email && localStyles.errorField,
            ]}
            placeholder="Enter Email (e.g. name@example.com)"
            placeholderTextColor="gray"
            value={form.email}
            onChangeText={handleChange('email')}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Text style={RegisterScreenStyles.label}>Birthdate: </Text>
          <TouchableOpacity
            style={[
              RegisterScreenStyles.field,
              localStyles.calendarTrigger,
              errors.birthdate && localStyles.errorField,
            ]}
            onPress={openCalendar}
            activeOpacity={0.8}
          >
            <Text
              style={[
                localStyles.calendarTriggerText,
                !form.birthdate && { color: 'gray' },
              ]}
            >
              {form.birthdate || 'Select birthdate from calendar'}
            </Text>
            <Ionicons name="calendar-outline" size={20} color="#111111" />
          </TouchableOpacity>

          <Text style={RegisterScreenStyles.label}>Password: </Text>
          <View style={localStyles.passwordWrap}>
            <TextInput
              style={[
                RegisterScreenStyles.field,
                localStyles.passwordInput,
                errors.password && localStyles.errorField,
              ]}
              placeholder="Enter Password (min. 6 chars)"
              placeholderTextColor="gray"
              value={form.password}
              onChangeText={handleChange('password')}
              secureTextEntry={hidePassword}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setHidePassword(!hidePassword)}
              style={localStyles.eyeBtn}
            >
              {hidePassword ? (
                <EyeOff size={22} color="#111111" />
              ) : (
                <Eye size={22} color="#111111" />
              )}
            </TouchableOpacity>
          </View>

          <Text style={RegisterScreenStyles.label}>Confirm Password: </Text>
          <View style={localStyles.passwordWrap}>
            <TextInput
              style={[
                RegisterScreenStyles.field,
                localStyles.passwordInput,
                errors.confirmPassword && localStyles.errorField,
              ]}
              placeholder="Re-enter Password"
              placeholderTextColor="gray"
              value={form.confirmPassword}
              onChangeText={handleChange('confirmPassword')}
              secureTextEntry={hideConfirmPassword}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setHideConfirmPassword(!hideConfirmPassword)}
              style={localStyles.eyeBtn}
            >
              {hideConfirmPassword ? (
                <EyeOff size={22} color="#111111" />
              ) : (
                <Eye size={22} color="#111111" />
              )}
            </TouchableOpacity>
          </View>

          <Text style={RegisterScreenStyles.label}>Backup Code / Password: </Text>
          <View style={localStyles.passwordWrap}>
            <TextInput
              style={[
                RegisterScreenStyles.field,
                localStyles.passwordInput,
                errors.backupPassword && localStyles.errorField,
              ]}
              placeholder="Enter backup code for password recovery"
              placeholderTextColor="gray"
              value={form.backupPassword}
              onChangeText={handleChange('backupPassword')}
              secureTextEntry={hideBackupPassword}
              autoCapitalize="none"
            />
            <TouchableOpacity
              onPress={() => setHideBackupPassword(!hideBackupPassword)}
              style={localStyles.eyeBtn}
            >
              {hideBackupPassword ? (
                <EyeOff size={22} color="#111111" />
              ) : (
                <Eye size={22} color="#111111" />
              )}
            </TouchableOpacity>
          </View>

          <Text style={RegisterScreenStyles.label}>Favorite Movie Category: </Text>
          <View
            ref={dropdownSectionRef}
            collapsable={false}
            style={{
              width: '90%',
              maxWidth: 360,
              alignSelf: 'center',
              zIndex: 1000,
            }}
          >
            <TextInput
              style={[
                RegisterScreenStyles.field,
                { width: '100%', maxWidth: '100%' },
                errors.favoriteMovieCategory && localStyles.errorField,
              ]}
              placeholder="Type or select a category"
              placeholderTextColor="gray"
              value={searchQuery}
              onChangeText={handleCategorySearch}
              onFocus={() => {
                setIsDropdownOpen(true);
                setTimeout(scrollToDropdown, 150);
              }}
            />

            {isDropdownOpen && (
              <View style={RegisterScreenStyles.dropdownContainer}>
                <ScrollView nestedScrollEnabled={true} style={{ maxHeight: 150 }}>
                  {filteredCategories.length > 0 ? (
                    filteredCategories.map((item, index) => (
                      <TouchableOpacity
                        key={index}
                        style={RegisterScreenStyles.dropdownItem}
                        onPress={() => handleSelectCategory(item)}
                      >
                        <Text style={RegisterScreenStyles.itemText}>{item}</Text>
                      </TouchableOpacity>
                    ))
                  ) : (
                    <TouchableOpacity
                      style={RegisterScreenStyles.dropdownItem}
                      onPress={() =>
                        handleSelectCategory(`Others (${searchQuery.trim()})`)
                      }
                    >
                      <Text style={RegisterScreenStyles.othersText}>
                        Others (Use: &quot;{searchQuery.trim()}&quot;)
                      </Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </View>
            )}
          </View>

          <View style={RegisterScreenStyles.box_distance}>
            <Button
              title={isSubmitting ? 'Creating Account...' : 'Create Account'}
              onPress={handleAddUser}
              disabled={isSubmitting}
            />
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Success Pop-Up Modal (shown only when validation & account creation succeed) */}
      <Modal
        visible={successModalVisible && Boolean(registeredUser)}
        transparent
        animationType="fade"
        onRequestClose={() => completeRegistrationRedirect(registeredUser)}
      >
        <View style={localStyles.modalBackdrop}>
          <View style={localStyles.successCard}>
            <Ionicons name="checkmark-circle" size={52} color="#22C55E" />
            <Text style={localStyles.successTitle}>Account Created!</Text>
            <Text style={localStyles.successMessage}>
              Welcome, {registeredUser?.name || 'User'}! Your account is ready.
            </Text>

            <TouchableOpacity
              style={localStyles.successActionBtn}
              activeOpacity={0.85}
              onPress={() => completeRegistrationRedirect(registeredUser)}
            >
              <Text style={localStyles.successActionText}>Continue to Home</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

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
                const isSelected = form.birthdate === cellIso;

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
  successCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#1A1A1A',
    borderRadius: 12,
    padding: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2E2E2E',
  },
  successTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    marginTop: 10,
  },
  successMessage: {
    color: '#D1D5DB',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 18,
  },
  successActionBtn: {
    width: '100%',
    backgroundColor: '#D62828',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  successActionText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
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