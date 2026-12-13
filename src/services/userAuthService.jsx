import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

export const ADMIN_ACCOUNT_KEY = '@admin_account';
export const ACTIVE_USER_KEY = '@active_user';
export const USERS_LIST_KEY = '@users_list';
export const BOOKINGS_KEY = '@bookings';

const AUTH_TIMEOUT_MS = 6000;

function withTimeout(promise, ms = AUTH_TIMEOUT_MS, label = 'Request') {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms.`));
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
}

export function safeParseJson(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function calculateAgeFromBirthdate(birthdate) {
  if (!birthdate) return null;
  const parsed = new Date(birthdate);
  if (Number.isNaN(parsed.getTime())) return null;

  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsed.getDate())) {
    age--;
  }
  return age;
}

export function normalizeDbUser(row, fallbackPassword = '') {
  if (!row) return null;
  const computedAge = row.birthdate
    ? calculateAgeFromBirthdate(row.birthdate)
    : row.age;
  const categories = Array.isArray(row.favorite_category)
    ? row.favorite_category
    : row.favorite_category
      ? [row.favorite_category]
      : [];

  return {
    id: row.id,
    userId: String(row.id),
    username: row.username || '',
    name: row.username || '',
    email: row.email || '',
    birthdate: row.birthdate || '',
    age: computedAge !== null && computedAge !== undefined ? String(computedAge) : '',
    password: fallbackPassword || row.password_hash || '',
    confirmPassword: fallbackPassword || row.password_hash || '',
    backupPassword: row.backup_pass_hash || '',
    favoriteMovieCategory: categories[0] || '',
    favoriteCategory: categories,
    profilePic: row.profile_pic || '',
    profileImage: row.profile_pic || '',
    avatar_url: row.profile_pic || '',
    role: row.role || 'user',
    createdAt: row.created_at || null,
  };
}

async function findCachedUserByIdentifier(trimmed) {
  const keysToCheck = [USERS_LIST_KEY, ADMIN_ACCOUNT_KEY, ACTIVE_USER_KEY];
  const entries = await AsyncStorage.multiGet(keysToCheck);
  const candidates = [];

  for (const [, raw] of entries) {
    const parsed = safeParseJson(raw, null);
    if (Array.isArray(parsed)) {
      candidates.push(...parsed);
    } else if (parsed && typeof parsed === 'object') {
      candidates.push(parsed);
    }
  }

  return (
    candidates.find(
      (u) =>
        String(u?.email || '').trim().toLowerCase() === trimmed ||
        String(u?.username || '').trim().toLowerCase() === trimmed ||
        String(u?.name || '').trim().toLowerCase() === trimmed
    ) || null
  );
}

async function syncLocalUsersCache(normalizedUser) {
  if (!normalizedUser) return;
  try {
    const raw = await AsyncStorage.getItem(USERS_LIST_KEY);
    const list = safeParseJson(raw, []);
    const safeList = Array.isArray(list) ? list : [];

    const filtered = safeList.filter(
      (item) =>
        String(item?.userId || item?.id || '') !== String(normalizedUser.userId) &&
        String(item?.email || '').trim().toLowerCase() !==
          String(normalizedUser.email || '').trim().toLowerCase()
    );

    await AsyncStorage.setItem(
      USERS_LIST_KEY,
      JSON.stringify([...filtered, normalizedUser])
    );
  } catch (err) {
    console.warn('Local users cache sync warning:', err);
  }
}

export async function fetchAllSupabaseUsersCount() {
  if (!supabase) return null;

  const { count, error } = await withTimeout(
    supabase.from('users').select('*', { count: 'exact', head: true }),
    AUTH_TIMEOUT_MS,
    'Users count lookup'
  );

  if (error) throw error;
  return typeof count === 'number' ? count : null;
}

export async function findUserByIdentifier(identifier) {
  const trimmed = String(identifier || '').trim().toLowerCase();
  if (!trimmed) return null;

  if (!supabase) {
    return findCachedUserByIdentifier(trimmed);
  }

  try {
    const query = trimmed.includes('@')
      ? supabase.from('users').select('*').eq('email', trimmed).maybeSingle()
      : supabase
          .from('users')
          .select('*')
          .or(`email.eq.${trimmed},username.ilike.${trimmed}`)
          .limit(1)
          .maybeSingle();

    const { data, error } = await withTimeout(
      query,
      AUTH_TIMEOUT_MS,
      'User lookup'
    );

    if (error) throw error;
    return data || null;
  } catch (err) {
    const cached = await findCachedUserByIdentifier(trimmed);
    if (cached) {
      return {
        ...cached,
        id: cached.id ?? cached.userId,
        password_hash: cached.password_hash ?? cached.password ?? '',
        backup_pass_hash:
          cached.backup_pass_hash ?? cached.backupPassword ?? '',
        favorite_category: cached.favorite_category ?? cached.favoriteCategory,
        profile_pic: cached.profile_pic ?? cached.profilePic ?? '',
      };
    }
    throw err;
  }
}

export async function signInWithSupabase({
  identifier,
  password,
  requiredRole = null,
}) {
  const row = await findUserByIdentifier(identifier);

  if (!row || String(row.password_hash ?? '') !== String(password)) {
    return {
      ok: false,
      message:
        requiredRole === 'admin'
          ? 'Invalid admin credentials.'
          : 'Invalid email/username or password.',
    };
  }

  const userRole = String(row.role || 'user').toLowerCase();
  if (requiredRole && userRole !== requiredRole.toLowerCase()) {
    return {
      ok: false,
      message:
        requiredRole === 'admin'
          ? 'This account does not have admin privileges.'
          : 'Please use the Admin Login screen for admin accounts.',
    };
  }

  const sessionUser = normalizeDbUser(row, password);
  const storageWrites = [
    AsyncStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(sessionUser)),
    syncLocalUsersCache(sessionUser),
  ];

  if (sessionUser.role === 'admin') {
    storageWrites.push(
      AsyncStorage.setItem(ADMIN_ACCOUNT_KEY, JSON.stringify(sessionUser))
    );
  }

  await Promise.all(storageWrites);

  return { ok: true, user: sessionUser };
}

export async function resetPasswordViaBackupCode({
  identifier,
  backupCode,
  newPassword,
}) {
  const row = await findUserByIdentifier(identifier);
  if (!row) {
    return {
      ok: false,
      message: 'No registered account found with that email or username.',
    };
  }

  const storedBackup = String(row.backup_pass_hash || '').trim();
  if (!storedBackup || storedBackup !== String(backupCode || '').trim()) {
    return {
      ok: false,
      message: 'Backup code is incorrect or not set for this account.',
    };
  }

  if (!supabase) {
    return { ok: false, message: 'Supabase client is not configured.' };
  }

  const { data: updatedRow, error } = await withTimeout(
    supabase
      .from('users')
      .update({ password_hash: newPassword })
      .eq('id', row.id)
      .select('*')
      .single(),
    AUTH_TIMEOUT_MS,
    'Password reset'
  );

  if (error) throw error;

  const updatedUser = normalizeDbUser(updatedRow, newPassword);
  const storageWrites = [syncLocalUsersCache(updatedUser)];

  const activeRaw = await AsyncStorage.getItem(ACTIVE_USER_KEY);
  const activeParsed = safeParseJson(activeRaw, null);
  if (
    activeParsed &&
    String(activeParsed?.userId || activeParsed?.id) === String(row.id)
  ) {
    storageWrites.push(
      AsyncStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(updatedUser))
    );
  }

  if (updatedUser.role === 'admin') {
    storageWrites.push(
      AsyncStorage.setItem(ADMIN_ACCOUNT_KEY, JSON.stringify(updatedUser))
    );
  }

  await Promise.all(storageWrites);

  return { ok: true, user: updatedUser };
}

export async function changeUserPassword({
  currentUser,
  currentPassword,
  newPassword,
}) {
  if (!currentUser) {
    return { ok: false, message: 'No active user session found.' };
  }

  const dbRow =
    supabase && currentUser.id
      ? (
          await withTimeout(
            supabase
              .from('users')
              .select('*')
              .eq('id', currentUser.id)
              .maybeSingle(),
            AUTH_TIMEOUT_MS,
            'User verification'
          )
        ).data
      : await findUserByIdentifier(currentUser.email || currentUser.username);

  const storedHash = dbRow?.password_hash ?? currentUser.password ?? '';
  if (String(storedHash) !== String(currentPassword)) {
    return { ok: false, message: 'Current password is incorrect.' };
  }

  if (!supabase) {
    return { ok: false, message: 'Supabase client is not configured.' };
  }

  const targetId = dbRow?.id ?? currentUser.id;
  const { data: updatedRow, error } = await withTimeout(
    supabase
      .from('users')
      .update({ password_hash: newPassword })
      .eq('id', targetId)
      .select('*')
      .single(),
    AUTH_TIMEOUT_MS,
    'Password update'
  );

  if (error) throw error;

  const updatedUser = normalizeDbUser(updatedRow, newPassword);
  const storageWrites = [
    AsyncStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(updatedUser)),
    syncLocalUsersCache(updatedUser),
  ];

  if (updatedUser.role === 'admin') {
    storageWrites.push(
      AsyncStorage.setItem(ADMIN_ACCOUNT_KEY, JSON.stringify(updatedUser))
    );
  }

  await Promise.all(storageWrites);

  return { ok: true, user: updatedUser };
}

export async function updateUserProfile({
  currentUser,
  name,
  email,
  birthdate,
  age,
  favoriteMovieCategory,
  backupPassword,
  password,
  profilePicUrl,
}) {
  if (!supabase) {
    return { ok: false, message: 'Supabase client is not configured.' };
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const previousEmail = String(currentUser?.email || '').trim().toLowerCase();

  if (normalizedEmail && normalizedEmail !== previousEmail) {
    const { data: existingEmailRow, error: dupError } = await withTimeout(
      supabase
        .from('users')
        .select('id')
        .eq('email', normalizedEmail)
        .maybeSingle(),
      AUTH_TIMEOUT_MS,
      'Email availability check'
    );

    if (dupError) throw dupError;
    if (
      existingEmailRow &&
      String(existingEmailRow.id) !== String(currentUser?.id || '')
    ) {
      return {
        ok: false,
        message: 'An account with this email already exists.',
      };
    }
  }

  let resolvedBirthdate = currentUser?.birthdate || null;
  if (birthdate && /^\d{4}-\d{2}-\d{2}$/.test(birthdate.trim())) {
    resolvedBirthdate = birthdate.trim();
  } else if (!resolvedBirthdate && age && !Number.isNaN(Number(age))) {
    const approxYear = new Date().getFullYear() - Number(age);
    resolvedBirthdate = `${approxYear}-01-01`;
  }

  const categories = Array.isArray(favoriteMovieCategory)
    ? favoriteMovieCategory
    : favoriteMovieCategory
      ? [String(favoriteMovieCategory).trim()]
      : currentUser?.favoriteCategory || [];

  const profileFields = {
    username: String(name || '').trim(),
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    ...(resolvedBirthdate ? { birthdate: resolvedBirthdate } : {}),
    favorite_category: categories,
    ...(backupPassword !== undefined
      ? { backup_pass_hash: String(backupPassword).trim() }
      : {}),
    ...(password ? { password_hash: password } : {}),
    ...(profilePicUrl ? { profile_pic: profilePicUrl } : {}),
  };

  let existingDbRow = null;
  if (currentUser?.id && !String(currentUser.id).startsWith('user-')) {
    const { data, error } = await withTimeout(
      supabase
        .from('users')
        .select('*')
        .eq('id', currentUser.id)
        .maybeSingle(),
      AUTH_TIMEOUT_MS,
      'Profile lookup'
    );
    if (error) throw error;
    existingDbRow = data;
  }

  if (!existingDbRow && previousEmail) {
    const { data, error } = await withTimeout(
      supabase
        .from('users')
        .select('*')
        .eq('email', previousEmail)
        .maybeSingle(),
      AUTH_TIMEOUT_MS,
      'Profile email lookup'
    );
    if (error) throw error;
    existingDbRow = data;
  }

  let savedRow;
  if (existingDbRow) {
    const { data: updatedRow, error } = await withTimeout(
      supabase
        .from('users')
        .update(profileFields)
        .eq('id', existingDbRow.id)
        .select('*')
        .single(),
      AUTH_TIMEOUT_MS,
      'Profile update'
    );
    if (error) throw error;
    savedRow = updatedRow;
  } else {
    const insertPayload = {
      username: String(name || '').trim(),
      email: normalizedEmail,
      password_hash: password || currentUser?.password || 'changeme123',
      backup_pass_hash:
        backupPassword !== undefined
          ? String(backupPassword).trim()
          : currentUser?.backupPassword || 'backup123',
      birthdate: resolvedBirthdate || '2000-01-01',
      favorite_category: categories,
      role: currentUser?.role || 'user',
      ...(profilePicUrl ? { profile_pic: profilePicUrl } : {}),
    };

    const { data: insertedRow, error } = await withTimeout(
      supabase
        .from('users')
        .insert([insertPayload])
        .select('*')
        .single(),
      AUTH_TIMEOUT_MS,
      'Profile creation'
    );
    if (error) throw error;
    savedRow = insertedRow;
  }

  const updatedUser = normalizeDbUser(
    savedRow,
    password || currentUser?.password || ''
  );

  const storageWrites = [
    AsyncStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(updatedUser)),
    syncLocalUsersCache(updatedUser),
  ];

  if (updatedUser.role === 'admin') {
    storageWrites.push(
      AsyncStorage.setItem(ADMIN_ACCOUNT_KEY, JSON.stringify(updatedUser))
    );
  }

  if (normalizedEmail && previousEmail && normalizedEmail !== previousEmail) {
    const rawBookings = await AsyncStorage.getItem(BOOKINGS_KEY);
    const bookings = safeParseJson(rawBookings, []);
    if (Array.isArray(bookings)) {
      const migrated = bookings.map((booking) =>
        String(booking?.userEmail || '').trim().toLowerCase() === previousEmail
          ? { ...booking, userEmail: normalizedEmail, userId: updatedUser.userId }
          : booking
      );
      storageWrites.push(
        AsyncStorage.setItem(BOOKINGS_KEY, JSON.stringify(migrated))
      );
    }
  }

  await Promise.all(storageWrites);

  return { ok: true, user: updatedUser };
}

export async function deleteUserAccount(targetUser) {
  if (!targetUser) return;

  if (supabase) {
    if (targetUser.id) {
      const { error } = await withTimeout(
        supabase.from('users').delete().eq('id', targetUser.id),
        AUTH_TIMEOUT_MS,
        'Account deletion'
      );
      if (error) throw error;
    } else if (targetUser.email) {
      const { error } = await withTimeout(
        supabase
          .from('users')
          .delete()
          .eq('email', String(targetUser.email).trim().toLowerCase()),
        AUTH_TIMEOUT_MS,
        'Account deletion'
      );
      if (error) throw error;
    }
  }

  const targetEmail = String(targetUser.email || '').trim().toLowerCase();
  const [rawUsers, rawBookings] = await AsyncStorage.multiGet([
    USERS_LIST_KEY,
    BOOKINGS_KEY,
  ]);

  const users = safeParseJson(rawUsers?.[1], []);
  const bookings = safeParseJson(rawBookings?.[1], []);
  const cleanupWrites = [AsyncStorage.removeItem(ACTIVE_USER_KEY)];

  if (Array.isArray(users)) {
    const remaining = users.filter((item) => {
      if (targetUser.userId && item?.userId) {
        return String(item.userId) !== String(targetUser.userId);
      }
      return String(item?.email || '').trim().toLowerCase() !== targetEmail;
    });
    cleanupWrites.push(
      AsyncStorage.setItem(USERS_LIST_KEY, JSON.stringify(remaining))
    );
  }

  if (Array.isArray(bookings)) {
    const remainingBookings = bookings.filter((booking) => {
      if (targetUser.userId && booking?.userId) {
        return String(booking.userId) !== String(targetUser.userId);
      }
      const bookingEmail = String(booking?.userEmail || '')
        .trim()
        .toLowerCase();
      return !(targetEmail && bookingEmail === targetEmail);
    });
    cleanupWrites.push(
      AsyncStorage.setItem(BOOKINGS_KEY, JSON.stringify(remainingBookings))
    );
  }

  await Promise.all(cleanupWrites);
}