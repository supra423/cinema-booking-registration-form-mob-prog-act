import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Movie, movies as defaultMovies } from '../models/movie';
import { supabase } from '../lib/supabase';

const MOVIES_KEY = '@movies_list';
const DELETED_MOVIES_KEY = '@deleted_movie_ids';
const POSTERS_BUCKET = 'posters';
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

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
  return (
    typeof uri === 'string' &&
    /^(file|content|ph|assets-library):\/\//i.test(uri.trim())
  );
}

function guessExtensionAndMime(uri) {
  const clean = String(uri || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return { ext: 'png', mime: 'image/png' };
  if (clean.endsWith('.webp')) return { ext: 'webp', mime: 'image/webp' };
  return { ext: 'jpg', mime: 'image/jpeg' };
}

function base64ToUint8Array(base64) {
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);
  const len = clean.length;
  let bufferLength = (len * 3) / 4;
  if (clean[len - 1] === '=') bufferLength--;
  if (clean[len - 2] === '=') bufferLength--;

  const bytes = new Uint8Array(bufferLength);
  let p = 0;

  for (let i = 0; i < len; i += 4) {
    const e1 = BASE64_CHARS.indexOf(clean[i]);
    const e2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const e3 = BASE64_CHARS.indexOf(clean[i + 2]);
    const e4 = BASE64_CHARS.indexOf(clean[i + 3]);

    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (clean[i + 2] !== '=') {
      bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    }
    if (clean[i + 3] !== '=') {
      bytes[p++] = ((e3 & 3) << 6) | e4;
    }
  }

  return bytes;
}

const uploadedPosterCache = new Map();
const alertedPosterFailures = new Set();

async function uploadPosterInternal(movieId, localUri, base64Data = null) {
  if (!supabase) {
    return { url: null, error: 'Supabase is not configured in this build.' };
  }

  try {
    let bytes = null;
    if (base64Data) {
      bytes = base64ToUint8Array(base64Data);
    } else {
      const response = await fetch(localUri);
      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer && arrayBuffer.byteLength > 0) {
        bytes = new Uint8Array(arrayBuffer);
      }
    }

    if (!bytes || bytes.byteLength === 0) {
      return {
        url: null,
        error:
          'The picked image file could not be read. Pick the image again from your gallery.',
      };
    }

    const { ext, mime } = guessExtensionAndMime(localUri);
    const safeId = String(movieId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filePath = `movies/${safeId}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from(POSTERS_BUCKET)
      .upload(filePath, bytes, { contentType: mime, upsert: true });

    if (uploadError) {
      return { url: null, error: uploadError.message || 'Storage upload failed.' };
    }

    const { data } = supabase.storage.from(POSTERS_BUCKET).getPublicUrl(filePath);
    if (!data?.publicUrl) {
      return { url: null, error: 'Could not get a public URL for the poster.' };
    }

    return { url: `${data.publicUrl}?v=${Date.now()}`, error: null };
  } catch (err) {
    return { url: null, error: err?.message || String(err) };
  }
}

export async function uploadMoviePosterToStorage(movieId, localUri, base64Data = null) {
  const uri = extractUriString(localUri);
  if (!uri || !isLocalFileUri(uri)) return null;
  const { url } = await uploadPosterInternal(movieId, uri, base64Data);
  return url;
}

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
  if (typeof rawPoster === 'number') return undefined;
  const uri = extractUriString(rawPoster);
  if (!uri || uri.startsWith('data:image')) return undefined;
  return { uri };
}

function buildApiData(item) {
  const existing =
    item?.apiData && typeof item.apiData === 'object' ? item.apiData : {};

  const popularity =
    item?.popularity !== undefined && item?.popularity !== null
      ? item.popularity
      : existing.popularity ?? null;

  const voteAverage =
    item?.voteAverage !== undefined && item?.voteAverage !== null
      ? item.voteAverage
      : item?.vote_average !== undefined && item?.vote_average !== null
        ? item.vote_average
        : existing.vote_average ?? existing.voteAverage ?? null;

  const originalLanguage =
    item?.original_language ??
    item?.originalLanguage ??
    existing.original_language ??
    existing.originalLanguage ??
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
    ? item.genres
        .map((genre) => genre?.name ?? genre)
        .filter(Boolean)
        .join(', ')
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
  { syncRemote = true, uploadLocalPosters = true, posterBase64ByMovieId = {} } = {}
) {
  const deletedIds = await loadDeletedMovieIds();
  const dedupedById = new Map();
  for (const m of Array.isArray(movieList) ? movieList : []) {
    const id = String(m?.movieId ?? m?.movie_id ?? m?.id ?? '').trim();
    if (!id || deletedIds.has(id)) continue;
    dedupedById.set(id, { ...m, movieId: id });
  }
  const list = Array.from(dedupedById.values());

  const preparedList = [];
  for (const movie of list) {
    let poster = sanitizePoster(movie.poster);
    const currentUri = extractUriString(poster);
    const base64ForMovie = posterBase64ByMovieId?.[String(movie.movieId)] || null;

    if (uploadLocalPosters && supabase && isLocalFileUri(currentUri)) {
      const cacheKey = `${movie.movieId}|${currentUri}`;
      let uploadedUrl = uploadedPosterCache.get(cacheKey) || null;

      if (!uploadedUrl) {
        const result = await uploadPosterInternal(
          movie.movieId,
          currentUri,
          base64ForMovie
        );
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

  if (syncRemote && supabase && serialized.length > 0) {
    const rows = serialized.map((m) => serializeMovieForDb(m, false));
    const withPoster = rows.filter((r) => r.poster_uri);
    const withoutPoster = rows
      .filter((r) => !r.poster_uri)
      .map(({ poster_uri, ...rest }) => rest);

    for (const batch of [withPoster, withoutPoster]) {
      if (batch.length === 0) continue;
      const { error } = await supabase
        .from('movies')
        .upsert(batch, { onConflict: 'movie_id' });
      if (error) {
        console.warn('Supabase save sync failed:', error.message);
        throw error;
      }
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
    const initial = defaultMovies.filter(
      (m) => !deletedIds.has(String(m.movieId))
    );
    await saveMovies(initial, { syncRemote: true, uploadLocalPosters: false });
    return initial;
  }

  const remoteActiveMap = new Map();
  for (const row of data) {
    const id = String(row.movie_id ?? '').trim();
    if (!id || row.is_deleted || deletedIds.has(id)) continue;
    remoteActiveMap.set(id, rowToMovie(row, fallbackById.get(id)));
  }

  const remoteActiveMovies = Array.from(remoteActiveMap.values());
  await saveMovies(remoteActiveMovies, {
    syncRemote: false,
    uploadLocalPosters: false,
  });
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
      localList = defaultMovies.filter(
        (m) => !deletedIds.has(String(m.movieId))
      );
      await saveMovies(localList, {
        syncRemote: false,
        uploadLocalPosters: false,
      });
    } else {
      const parsed = JSON.parse(stored);
      localList = Array.isArray(parsed)
        ? parsed
            .filter(
              (item) =>
                !deletedIds.has(
                  String(item?.movieId ?? item?.movie_id ?? item?.id)
                )
            )
            .map(normalizeMovie)
        : defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    }
  } catch (error) {
    console.warn(
      'Failed to load @movies_list, resetting corrupted/oversized entry:',
      error
    );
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

