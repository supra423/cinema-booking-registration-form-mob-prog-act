import AsyncStorage from '@react-native-async-storage/async-storage';
import { Movie, movies as defaultMovies } from '../models/movie';

const MOVIES_KEY = '@movies_list';
const DELETED_MOVIES_KEY = '@deleted_movie_ids';
export const MOVIES_API_BASE_URL = 'https://jsonfakery.com/movies/paginated';
const API_TIMEOUT_MS = 4000;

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

  if (rawPoster && typeof rawPoster === 'object' && typeof rawPoster.uri === 'string') {
    const uri = rawPoster.uri.trim();
    if (!uri || uri.startsWith('data:image')) return undefined;
    return { uri };
  }

  if (typeof rawPoster === 'string') {
    const trimmed = rawPoster.trim();
    if (!trimmed || trimmed.startsWith('data:image')) return undefined;
    return { uri: trimmed };
  }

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
      trailerId: item.trailerId ?? '',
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
}

export async function removeDeletedMovieId(movieId) {
  const targetId = String(movieId ?? '').trim();
  if (!targetId) return;
  const ids = await loadDeletedMovieIds();
  if (ids.delete(targetId)) {
    await AsyncStorage.setItem(DELETED_MOVIES_KEY, JSON.stringify([...ids]));
  }
}

export async function saveMovies(movieList) {
  const deletedIds = await loadDeletedMovieIds();
  const list = Array.isArray(movieList)
    ? movieList.filter((m) => !deletedIds.has(String(m?.movieId)))
    : [];

  const serialized = list.map((movie) => {
    const apiData = buildApiData(movie);

    return {
      movieId: String(movie.movieId),
      title: movie.title,
      ticketPrice: Number(movie.ticketPrice) > 0 ? Number(movie.ticketPrice) : 250,
      showSchedule: toIsoSchedule(movie.showSchedule),
      poster: sanitizePoster(movie.poster),
      trailerId: movie.trailerId ?? '',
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
}

export async function loadMovies() {
  try {
    const [stored, deletedIds] = await Promise.all([
      AsyncStorage.getItem(MOVIES_KEY),
      loadDeletedMovieIds(),
    ]);

    if (!stored) {
      return defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    }

    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) {
      return defaultMovies.filter((m) => !deletedIds.has(String(m.movieId)));
    }

    return parsed
      .filter((item) => !deletedIds.has(String(item?.movieId ?? item?.movie_id ?? item?.id)))
      .map(normalizeMovie);
  } catch (error) {
    console.warn('Failed to load @movies_list, resetting corrupted/oversized entry:', error);
    try {
      await AsyncStorage.removeItem(MOVIES_KEY);
    } catch (_) {
      // ignore cleanup error
    }
    return defaultMovies;
  }
}

export async function fetchMoviesFromApi(page = 1, pageSize = 6) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(1, Number(pageSize) || 6);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  try {
    const url = `${MOVIES_API_BASE_URL}?page=${safePage}&limit=${safePageSize}`;
    const response = await fetch(url, { signal: controller.signal });

    if (!response.ok) {
      throw new Error(`Movie API request failed: ${response.status}`);
    }

    const payload = await response.json();
    const rawItems = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];

    const deletedIds = await loadDeletedMovieIds();
    const normalized = rawItems
      .filter((item) => !item?.adult)
      .map(normalizeMovie)
      .filter((movie) => !deletedIds.has(String(movie.movieId)));

    // Slice to requested pageSize in case the upstream API ignores limit
    return normalized.slice(0, safePageSize);
  } finally {
    clearTimeout(timeoutId);
  }
}