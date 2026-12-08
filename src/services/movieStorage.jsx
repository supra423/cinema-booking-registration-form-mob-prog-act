import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Movie, movies as defaultMovies } from '../models/movie';
import { supabase } from '../lib/supabase';

const MOVIES_KEY = '@movies_list';
const DELETED_MOVIES_KEY = '@deleted_movie_ids';

// Name of the PUBLIC Supabase Storage bucket that holds poster images.
// Change this if your bucket is called something else.
const POSTERS_BUCKET = 'posters';

// ---------------------------------------------------------------------------
// Poster helpers
// ---------------------------------------------------------------------------

function extractUriString(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'object' && typeof raw.uri === 'string') return raw.uri.trim();
  return '';
}

function isRemoteHttpUrl(uri) {
  return typeof uri === 'string' && /^https?:\/\//i.test(uri.trim());
}

// Pictures picked from the phone gallery live at file:// or content:// paths.
// Those paths exist ONLY on that one phone (and inside that one app).
function isLocalFileUri(uri) {
  return typeof uri === 'string' && /^(file|content|ph|assets-library):\/\//i.test(uri.trim());
}

function guessExtensionAndMime(uri) {
  const clean = String(uri || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return { ext: 'png', mime: 'image/png' };
  if (clean.endsWith('.webp')) return { ext: 'webp', mime: 'image/webp' };
  return { ext: 'jpg', mime: 'image/jpeg' };
}

// Remember uploads/alerts for this app session so the same picture is not
// uploaded (or complained about) again on every save.
const uploadedPosterCache = new Map();
const alertedPosterFailures = new Set();

async function uploadPosterInternal(movieId, localUri) {
  if (!supabase) return { url: null, error: 'Supabase is not configured in this build.' };

  try {
    const response = await fetch(localUri);
    const arrayBuffer = await response.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      return { url: null, error: 'The picked image file could not be read (it may have been cleared from the cache). Pick it again.' };
    }

    const { ext, mime } = guessExtensionAndMime(localUri);
    const safeId = String(movieId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `movies/${safeId}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from(POSTERS_BUCKET)
      .upload(filePath, arrayBuffer, { contentType: mime, upsert: true });

    if (uploadError) {
      return { url: null, error: uploadError.message || 'Storage upload failed.' };
    }

    const { data } = supabase.storage.from(POSTERS_BUCKET).getPublicUrl(filePath);
    if (!data?.publicUrl) return { url: null, error: 'Could not get a public URL for the poster.' };

    // ?v= makes phones fetch the new picture when a poster is replaced.
    return { url: `${data.publicUrl}?v=${Date.now()}`, error: null };
  } catch (err) {
    return { url: null, error: err?.message || String(err) };
  }
}

/**
 * Uploads a gallery image (file:// or content://) to Supabase Storage and
 * returns its public https:// URL, or null on failure.
 */
export async function uploadMoviePosterToStorage(movieId, localUri) {
  const uri = extractUriString(localUri);
  if (!uri || !isLocalFileUri(uri)) return null;
  const { url } = await uploadPosterInternal(movieId, uri);
  return url;
}

// Only real https URLs may go into the shared cloud column.
// Device-local paths (file://...) are useless to every other phone.
function toRemotePosterUri(poster) {
  const uri = extractUriString(poster);
  return isRemoteHttpUrl(uri) ? uri : null;
}

function toIsoSchedule(value) {
  if (!value) return new Date().toISOString();
  if (typeof value.toISOString === 'function') return value.toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? new Date().toISOString()
    : parsed.toISOString();
}

function sanitizePoster(rawPoster) {
  // A number is the id of the bundled dummy-img.png. That id is NOT stable
  // between builds, so it must never be written to AsyncStorage. Returning
  // undefined makes the Movie constructor use the dummy image at runtime.
  if (typeof rawPoster === 'number') return undefined;

  const uri = extractUriString(rawPoster);
  if (!uri || uri.startsWith('data:image')) return undefined;
  return { uri };
}

function buildApiData(item) {
  const existing = item?.apiData && typeof item.apiData === 'object' ? item.apiData : {};

  const popularity = existing.popularity ?? item?.popularity ?? null;

  const voteAverage =
    existing.vote_average ??
    existing.voteAverage ??
    item?.vote_average ??
    item?.voteAverage ??
    null;

  const originalLanguage =
    existing.original_language ??
    existing.originalLanguage ??
    item?.original_language ??
    item?.originalLanguage ??
    null;

  return {
    ...existing,
    popularity,
    vote_average: voteAverage,
    original_language: originalLanguage,
  };
}

function serializeMovieForDb(movie, isDeleted = false) {
  const apiData = buildApiData(movie);
  return {
    movie_id: String(movie.movieId),
    title: movie.title ?? 'Untitled Movie',
    ticket_price: Number(movie.ticketPrice) > 0 ? Number(movie.ticketPrice) : 250,
    show_schedule: toIsoSchedule(movie.showSchedule),
    poster_uri: toRemotePosterUri(movie.poster),
    runtime: movie.runtime ?? '2h 00m',
    release_date: movie.releaseDate ?? null,
    category: movie.category ?? 'Uncategorized',
    rating: movie.rating ?? 'PG',
    cast_list: Array.isArray(movie.cast) ? movie.cast : [],
    synopsis: movie.synopsis ?? '',
    api_data: apiData,
    popularity: apiData.popularity,
    vote_average: apiData.vote_average,
    is_deleted: isDeleted,
    updated_at: new Date().toISOString(),
  };
}

function rowToMovie(row, fallbackMovie) {
  // Only trust a real https URL from the cloud. A file:// path saved there by an
  // older version of the app cannot exist on this phone, so ignore it and keep
  // whatever poster this device already has.
  const remoteUri = isRemoteHttpUrl(row.poster_uri) ? row.poster_uri.trim() : null;

  return normalizeMovie({
    movieId: row.movie_id,
    title: row.title,
    ticketPrice: row.ticket_price,
    showSchedule: row.show_schedule,
    poster: remoteUri ? { uri: remoteUri } : fallbackMovie?.poster,
    runtime: row.runtime,
    releaseDate: row.release_date,
    category: row.category,
    rating: row.rating,
    cast: Array.isArray(row.cast_list) ? row.cast_list : [],
    synopsis: row.synopsis,
    apiData: row.api_data ?? {},
    popularity: row.popularity,
    voteAverage: row.vote_average,
  });
}

export function normalizeMovie(item) {
  if (!item || typeof item !== 'object') {
    return new Movie(String(Date.now()), 'Untitled Movie', 250, new Date());
  }

  const showSchedule = new Date(item.showSchedule || Date.now());
  const cast = Array.isArray(item.cast)
    ? item.cast
    : Array.isArray(item.casts)
      ? item.casts.map((actor) => actor?.name ?? actor).filter(Boolean)
      : [];

  const category = Array.isArray(item.genres)
    ? item.genres.map((genre) => genre?.name ?? genre).filter(Boolean).join(', ')
    : item.category ?? item.genre ?? 'Uncategorized';

  const poster = sanitizePoster(
    item.poster ?? item.posterUrl ?? item.poster_url ?? item.poster_path
  );

  const parsedPrice = Number(item.ticketPrice ?? 250);
  const ticketPrice =
    Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 250;

  const apiData = buildApiData(item);

  return new Movie(
    String(item.movieId ?? item.movie_id ?? item.id ?? Date.now()),
    item.title ?? item.original_title ?? item.name ?? 'Untitled Movie',
    ticketPrice,
    showSchedule,
    {
      poster,
      runtime: item.runtime ?? '2h 00m',
      releaseDate:
        item.releaseDate ??
        item.release_date ??
        showSchedule.toISOString().slice(0, 10),
      category,
      rating: item.rating ?? 'PG',
      cast,
      synopsis:
        typeof item.synopsis === 'string'
          ? item.synopsis
          : typeof item.overview === 'string'
            ? item.overview
            : '',
      apiData,
      popularity: apiData.popularity,
      voteAverage: apiData.vote_average,
    }
  );
}

export async function loadDeletedMovieIds() {
  try {
    const raw = await AsyncStorage.getItem(DELETED_MOVIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch (error) {
    console.warn('Failed to load @deleted_movie_ids:', error);
    return new Set();
  }
}

export async function addDeletedMovieId(movieId) {
  const targetId = String(movieId ?? '').trim();
  if (!targetId) return;

  const ids = await loadDeletedMovieIds();
  ids.add(targetId);
  await AsyncStorage.setItem(DELETED_MOVIES_KEY, JSON.stringify([...ids]));

  if (supabase) {
    const { error } = await supabase
      .from('movies')
      .upsert(
        {
          movie_id: targetId,
          title: 'Deleted Movie',
          show_schedule: new Date().toISOString(),
          is_deleted: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'movie_id' }
      );
    if (error) console.warn('Supabase delete sync failed:', error.message);
  }
}

export async function removeDeletedMovieId(movieId) {
  const targetId = String(movieId ?? '').trim();
  if (!targetId) return;

  const ids = await loadDeletedMovieIds();
  if (ids.delete(targetId)) {
    await AsyncStorage.setItem(DELETED_MOVIES_KEY, JSON.stringify([...ids]));
  }

  if (supabase) {
    const { error } = await supabase
      .from('movies')
      .update({ is_deleted: false, updated_at: new Date().toISOString() })
      .eq('movie_id', targetId);
    if (error) console.warn('Supabase restore sync failed:', error.message);
  }
}

export async function saveMovies(
  movieList,
  { syncRemote = true, uploadLocalPosters = true } = {}
) {
  const deletedIds = await loadDeletedMovieIds();
  const list = Array.isArray(movieList)
    ? movieList.filter((m) => !deletedIds.has(String(m?.movieId)))
    : [];

  // 1) Gallery pictures -> upload to Supabase Storage, keep the public URL.
  const preparedList = [];
  for (const movie of list) {
    let poster = sanitizePoster(movie.poster);
    const currentUri = extractUriString(poster);

    if (uploadLocalPosters && supabase && isLocalFileUri(currentUri)) {
      const cacheKey = `${movie.movieId}|${currentUri}`;
      let uploadedUrl = uploadedPosterCache.get(cacheKey) || null;

      if (!uploadedUrl) {
        const result = await uploadPosterInternal(movie.movieId, currentUri);
        uploadedUrl = result.url;
        if (uploadedUrl) {
          uploadedPosterCache.set(cacheKey, uploadedUrl);
        } else if (!alertedPosterFailures.has(cacheKey)) {
          alertedPosterFailures.add(cacheKey);
          Alert.alert(
            'Poster not uploaded',
            `The poster for "${movie.title ?? 'this movie'}" is only on this phone, so other phones will not see it.\n\nReason: ${result.error}`
          );
        }
      }

      if (uploadedUrl) poster = { uri: uploadedUrl };
    }

    preparedList.push({ ...movie, poster });
  }

  const serialized = preparedList.map((movie) => {
    const apiData = buildApiData(movie);

    return {
      movieId: String(movie.movieId),
      title: movie.title,
      ticketPrice: Number(movie.ticketPrice) > 0 ? Number(movie.ticketPrice) : 250,
      showSchedule: toIsoSchedule(movie.showSchedule),
      poster: sanitizePoster(movie.poster),
      runtime: movie.runtime ?? '2h 00m',
      releaseDate: movie.releaseDate,
      category: movie.category,
      rating: movie.rating,
      cast: Array.isArray(movie.cast) ? movie.cast : [],
      synopsis: movie.synopsis ?? '',
      apiData,
      popularity: apiData.popularity,
      voteAverage: apiData.vote_average,
    };
  });

  await AsyncStorage.setItem(MOVIES_KEY, JSON.stringify(serialized));

  // 2) Push to the cloud table.
  if (syncRemote && supabase && serialized.length > 0) {
    const rows = serialized.map((m) => serializeMovieForDb(m, false));

    // A row with no usable https poster must NOT send poster_uri at all.
    // Sending null would erase the poster URL already stored in Supabase
    // (for example when a phone saved before it had finished downloading them).
    const withPoster = rows.filter((r) => r.poster_uri);
    const withoutPoster = rows
      .filter((r) => !r.poster_uri)
      .map(({ poster_uri, ...rest }) => rest);

    for (const batch of [withPoster, withoutPoster]) {
      if (batch.length === 0) continue;
      const { error } = await supabase
        .from('movies')
        .upsert(batch, { onConflict: 'movie_id' });
      if (error) console.warn('Supabase save sync failed:', error.message);
    }
  }
}

export async function syncMoviesFromSupabase(localMovies = []) {
  if (!supabase) return null;

  const { data, error } = await supabase.from('movies').select('*');
  if (error || !Array.isArray(data)) {
    if (error) console.warn('Supabase pull failed:', error.message);
    return null;
  }

  const deletedIds = await loadDeletedMovieIds();
  const fallbackById = new Map(
    [...defaultMovies, ...localMovies].map((m) => [String(m.movieId), m])
  );

  for (const row of data) {
    if (row.is_deleted) {
      deletedIds.add(String(row.movie_id));
    }
  }
  await AsyncStorage.setItem(DELETED_MOVIES_KEY, JSON.stringify([...deletedIds]));

  if (data.length === 0) {
    const initial = defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    await saveMovies(initial, { syncRemote: true, uploadLocalPosters: false });
    return initial;
  }

  const remoteActiveMovies = data
    .filter((row) => !row.is_deleted && !deletedIds.has(String(row.movie_id)))
    .map((row) => rowToMovie(row, fallbackById.get(String(row.movie_id))));

  await saveMovies(remoteActiveMovies, { syncRemote: false, uploadLocalPosters: false });
  return remoteActiveMovies;
}

export async function loadMovies() {
  let localList = [];

  try {
    const [stored, deletedIds] = await Promise.all([
      AsyncStorage.getItem(MOVIES_KEY),
      loadDeletedMovieIds(),
    ]);

    if (!stored) {
      localList = defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
      await saveMovies(localList, { syncRemote: false, uploadLocalPosters: false });
    } else {
      const parsed = JSON.parse(stored);
      localList = Array.isArray(parsed)
        ? parsed
            .filter((item) => !deletedIds.has(String(item?.movieId ?? item?.movie_id ?? item?.id)))
            .map(normalizeMovie)
        : defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    }
  } catch (error) {
    console.warn('Failed to load @movies_list, resetting corrupted/oversized entry:', error);
    try {
      await AsyncStorage.removeItem(MOVIES_KEY);
    } catch (_) {
      // ignore cleanup error
    }
    localList = defaultMovies;
  }

  const synced = await syncMoviesFromSupabase(localList);
  return Array.isArray(synced) ? synced : localList;
}

export async function fetchMoviesFromApi(page = 1, pageSize = 6) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(1, Number(pageSize) || 6);
  const allMovies = await loadMovies();
  const startIndex = (safePage - 1) * safePageSize;
  return allMovies.slice(startIndex, startIndex + safePageSize);
}
