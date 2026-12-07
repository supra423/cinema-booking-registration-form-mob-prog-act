import AsyncStorage from '@react-native-async-storage/async-storage';
import { Movie, movies as defaultMovies } from '../models/movie';
import { supabase } from '../lib/supabase';

const MOVIES_KEY = '@movies_list';
const DELETED_MOVIES_KEY = '@deleted_movie_ids';
const POSTERS_BUCKET = 'posters';

function extractUriString(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'object' && typeof raw.uri === 'string') return raw.uri.trim();
  return '';
}

function isRemoteHttpUrl(uri) {
  return typeof uri === 'string' && /^https?:\/\//i.test(uri.trim());
}

function isLocalFileUri(uri) {
  return typeof uri === 'string' && /^(file|content|ph|assets-library):\/\//i.test(uri.trim());
}

function guessExtensionAndMime(uri) {
  const clean = String(uri || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return { ext: 'png', mime: 'image/png' };
  if (clean.endsWith('.webp')) return { ext: 'webp', mime: 'image/webp' };
  return { ext: 'jpg', mime: 'image/jpeg' };
}

/**
 * Uploads a local gallery image (file:// or content://) to Supabase Storage
 * and returns its public https:// URL. Returns null if upload fails or offline.
 */
export async function uploadMoviePosterToStorage(movieId, localUri) {
  const uri = extractUriString(localUri);
  if (!uri || !isLocalFileUri(uri) || !supabase) return null;

  try {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;

    const { ext, mime } = guessExtensionAndMime(uri);
    const safeId = String(movieId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `movies/${safeId}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from(POSTERS_BUCKET)
      .upload(filePath, arrayBuffer, {
        contentType: mime,
        upsert: true,
      });

    if (uploadError) {
      console.warn('Supabase poster upload failed:', uploadError.message);
      return null;
    }

    const { data } = supabase.storage
      .from(POSTERS_BUCKET)
      .getPublicUrl(filePath);

    if (!data?.publicUrl) return null;
    return `${data.publicUrl}?v=${Date.now()}`;
  } catch (err) {
    console.warn('Error uploading movie poster to storage:', err);
    return null;
  }
}

function toRemotePosterUri(poster) {
  const uri = extractUriString(poster);
  if (!uri || uri.startsWith('data:image')) return null;
  if (isRemoteHttpUrl(uri)) return uri;
  // Never store device-local gallery URIs in the shared cloud database column
  if (isLocalFileUri(uri)) return null;
  return uri;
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
  if (typeof rawPoster === 'number') {
    return rawPoster;
  }

  const uri = extractUriString(rawPoster);
  if (!uri || uri.startsWith('data:image')) return undefined;
  return { uri };
}

function pickBestPoster(primaryPoster, secondaryPoster) {
  const primaryUri = extractUriString(primaryPoster);
  if (isRemoteHttpUrl(primaryUri)) return { uri: primaryUri };
  if (typeof primaryPoster === 'number') return primaryPoster;
  if (primaryUri) return { uri: primaryUri };

  const secondaryUri = extractUriString(secondaryPoster);
  if (isRemoteHttpUrl(secondaryUri)) return { uri: secondaryUri };
  if (typeof secondaryPoster === 'number') return secondaryPoster;
  if (secondaryUri) return { uri: secondaryUri };

  return undefined;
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
  const posterCandidate = pickBestPoster(movie?.poster, movie?.poster_uri);
  return {
    movie_id: String(movie.movieId),
    title: movie.title ?? 'Untitled Movie',
    ticket_price: Number(movie.ticketPrice) > 0 ? Number(movie.ticketPrice) : 250,
    show_schedule: toIsoSchedule(movie.showSchedule),
    poster_uri: toRemotePosterUri(posterCandidate),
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
  const resolvedPoster = pickBestPoster(
    row?.poster_uri ? { uri: row.poster_uri } : undefined,
    fallbackMovie?.poster ?? fallbackMovie?.poster_uri
  );

  return normalizeMovie({
    movieId: row.movie_id,
    title: row.title,
    ticketPrice: row.ticket_price,
    showSchedule: row.show_schedule,
    poster: resolvedPoster,
    poster_uri: row?.poster_uri ?? extractUriString(resolvedPoster),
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

  const showSchedule = new Date(item.showSchedule || item.show_schedule || Date.now());
  const cast = Array.isArray(item.cast)
    ? item.cast
    : Array.isArray(item.cast_list)
      ? item.cast_list
      : Array.isArray(item.casts)
        ? item.casts.map((actor) => actor?.name ?? actor).filter(Boolean)
        : [];

  const category = Array.isArray(item.genres)
    ? item.genres.map((genre) => genre?.name ?? genre).filter(Boolean).join(', ')
    : item.category ?? item.genre ?? 'Uncategorized';

  const poster = sanitizePoster(
    item.poster ??
      item.poster_uri ??
      item.posterUrl ??
      item.poster_url ??
      item.poster_path
  );

  const parsedPrice = Number(item.ticketPrice ?? item.ticket_price ?? 250);
  const ticketPrice =
    Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 250;

  const apiData = buildApiData(item);

  const normalized = new Movie(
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

  const uriStr = extractUriString(poster);
  if (uriStr) {
    normalized.poster_uri = uriStr;
  }

  return normalized;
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

export async function saveMovies(movieList, { syncRemote = true, uploadLocalPosters = true } = {}) {
  const deletedIds = await loadDeletedMovieIds();
  const list = Array.isArray(movieList)
    ? movieList.filter((m) => !deletedIds.has(String(m?.movieId ?? m?.movie_id)))
    : [];

  const preparedList = [];
  for (const movie of list) {
    let poster = sanitizePoster(
      movie?.poster ?? movie?.poster_uri ?? movie?.posterUrl ?? movie?.poster_url
    );
    const currentUri = extractUriString(poster);

    if (uploadLocalPosters && isLocalFileUri(currentUri)) {
      const uploadedUrl = await uploadMoviePosterToStorage(
        movie?.movieId ?? movie?.movie_id,
        currentUri
      );
      if (uploadedUrl) {
        poster = { uri: uploadedUrl };
      }
    }

    preparedList.push({
      ...movie,
      poster,
      poster_uri: extractUriString(poster) || null,
    });
  }

  const serialized = preparedList.map((movie) => {
    const apiData = buildApiData(movie);
    const posterVal = sanitizePoster(movie.poster);

    return {
      movieId: String(movie.movieId ?? movie.movie_id),
      title: movie.title,
      ticketPrice: Number(movie.ticketPrice) > 0 ? Number(movie.ticketPrice) : 250,
      showSchedule: toIsoSchedule(movie.showSchedule),
      poster: posterVal,
      poster_uri: extractUriString(posterVal) || null,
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

  if (syncRemote && supabase && serialized.length > 0) {
    const rows = serialized.map((m) => serializeMovieForDb(m, false));
    const { error } = await supabase
      .from('movies')
      .upsert(rows, { onConflict: 'movie_id' });
    if (error) console.warn('Supabase save sync failed:', error.message);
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
    [...defaultMovies, ...(Array.isArray(localMovies) ? localMovies : [])].map((m) => [
      String(m?.movieId ?? m?.movie_id),
      m,
    ])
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

  // Never overwrite non-empty local/default movies with an empty remote active list
  if (remoteActiveMovies.length === 0) {
    const fallbackList =
      Array.isArray(localMovies) && localMovies.length > 0
        ? localMovies
            .filter((m) => !deletedIds.has(String(m?.movieId ?? m?.movie_id)))
            .map(normalizeMovie)
        : defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    return fallbackList;
  }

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
  return Array.isArray(synced) && synced.length > 0 ? synced : localList;
}

export async function fetchMoviesFromApi(page = 1, pageSize = 6) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(1, Number(pageSize) || 6);
  const allMovies = await loadMovies();
  const startIndex = (safePage - 1) * safePageSize;
  return allMovies.slice(startIndex, startIndex + safePageSize);
}