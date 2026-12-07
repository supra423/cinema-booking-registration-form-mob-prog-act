import React, { useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, useFocusEffect } from 'expo-router';
import ShowingContent from '../../src/components/showingContents';
import { loadMovies, saveMovies } from '../../src/services/movieStorage';
import { movies as defaultMovies } from '../../src/models/movie';

function parseStoredUser(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export default function HomeTab() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState(null);
  const [movies, setMovies] = useState(
    Array.isArray(defaultMovies) ? defaultMovies : []
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;

      AsyncStorage.getItem('@active_user')
        .then((raw) => {
          if (!active) return;
          setCurrentUser(parseStoredUser(raw));
        })
        .catch((err) => {
          console.error('Failed to load active user:', err);
          if (active) setCurrentUser(null);
        });

      loadMovies()
        .then((loadedMovies) => {
          if (!active) return;
          if (Array.isArray(loadedMovies) && loadedMovies.length > 0) {
            setMovies(loadedMovies);
            return;
          }

          const fallback = Array.isArray(defaultMovies) ? defaultMovies : [];
          setMovies(fallback);
          if (fallback.length > 0) {
            saveMovies(fallback, { syncRemote: false, uploadLocalPosters: false }).catch(
              () => {}
            );
          }
        })
        .catch((err) => {
          if (err?.name !== 'AbortError') {
            console.warn('Failed to load movies:', err);
          }
          if (active && Array.isArray(defaultMovies) && defaultMovies.length > 0) {
            setMovies(defaultMovies);
          }
        });

      return () => {
        active = false;
      };
    }, [])
  );

  const handleMoviePress = (movie) => {
    router.push({
      pathname: currentUser ? '/ViewMovie' : '/LoginScreen',
      params: { movieId: movie?.movieId },
    });
  };

  return (
    <ShowingContent
      movies={movies}
      currentUser={currentUser}
      onMoviePress={handleMoviePress}
    />
  );
}