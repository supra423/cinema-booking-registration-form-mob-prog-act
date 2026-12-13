import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  addDeletedMovieId,
  fetchMoviesFromApi,
  loadDeletedMovieIds,
  loadMovies,
  removeDeletedMovieId,
  saveMovies,
} from '../../src/services/movieStorage';
import { getRemainingTicketsForMovie } from '../../src/services/showtimeStorage';
import { RegisterScreenStyles } from '../../src/Styles';
import RuntimeClockPicker from '../../src/components/RuntimeClock';

const PAGE_SIZE = 6;
const DEFAULT_POSTER = require('../../assets/dummy-img.png');
const MTRCB_RATINGS = ['G', 'PG', 'R-13', 'R-16', 'R-18'];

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

function extractPosterString(movie) {
  if (typeof movie?.posterUrl === 'string' && movie.posterUrl.trim()) {
    return movie.posterUrl.trim();
  }
  if (typeof movie?.poster === 'string' && movie.poster.trim()) {
    return movie.poster.trim();
  }
  if (
    movie?.poster &&
    typeof movie.poster === 'object' &&
    typeof movie.poster.uri === 'string'
  ) {
    return movie.poster.uri.trim();
  }
  return '';
}

const AdminMovieRow = React.memo(function AdminMovieRow({
  movie,
  remaining,
  onEdit,
  onDelete,
}) {
  return (
    <View style={styles.card}>
      <View style={{ flex: 1 }}>
        <Text style={styles.movieTitle}>{movie.title}</Text>
        <Text style={styles.meta}>
          {movie.category || 'Uncategorized'} • {movie.rating || 'N/A'} • ₱
          {movie.ticketPrice ?? 250}
        </Text>
        <Text style={styles.remainingText}>
          Remaining Tickets: {remaining}
        </Text>
      </View>
      <View style={styles.actions}>
        <Pressable style={styles.editBtn} onPress={() => onEdit(movie)}>
          <Text style={styles.btnText}>Edit</Text>
        </Pressable>
        <Pressable
          style={styles.delBtn}
          onPress={() => onDelete(movie.movieId)}
        >
          <Text style={styles.btnText}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );
});

export default function AdminMovies() {
  const [movies, setMovies] = useState([]);
  const [allMoviesPool, setAllMoviesPool] = useState([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(true);
  const [remainingByMovie, setRemainingByMovie] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [movieSearchQuery, setMovieSearchQuery] = useState('');

  const [editingMovieId, setEditingMovieId] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Action');
  const [rating, setRating] = useState('PG');
  const [ticketPrice, setTicketPrice] = useState('250');
  const [popularity, setPopularity] = useState('0');
  const [voteAverage, setVoteAverage] = useState('0');
  const [castInput, setCastInput] = useState('');
  const [runtime, setRuntime] = useState('2h 00m');
  const [posterUri, setPosterUri] = useState('');
  const [posterBase64, setPosterBase64] = useState(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [synopsis, setSynopsis] = useState('');
  const [editErrors, setEditErrors] = useState({});

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isRatingDropdownOpen, setIsRatingDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('Action');

  const clearEditError = (field) => {
    setEditErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const filteredCategories = MOVIE_CATEGORIES.filter((item) =>
    item.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  const visibleMovies = useMemo(() => {
    const trimmed = movieSearchQuery.trim().toLowerCase();
    if (!trimmed) {
      return movies.slice(0, PAGE_SIZE);
    }
    return allMoviesPool.filter((m) =>
      String(m?.title ?? '').trim().toLowerCase().startsWith(trimmed)
    );
  }, [movies, allMoviesPool, movieSearchQuery]);

  const hydrateRemainingTickets = useCallback(async (list) => {
    const uniqueIds = Array.from(
      new Set((list || []).map((m) => String(m?.movieId || '')).filter(Boolean))
    );
    const entries = await Promise.all(
      uniqueIds.map(async (id) => {
        const rem = await getRemainingTicketsForMovie(id);
        return [id, rem];
      })
    );
    setRemainingByMovie((prev) => ({
      ...prev,
      ...Object.fromEntries(entries),
    }));
  }, []);

   const loadAdminMovies = useCallback(
    async (targetPage = 1, isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const [cachedMovies, deletedIds] = await Promise.all([
          loadMovies(),
          loadDeletedMovieIds(),
        ]);

        const uniqueMap = new Map();
        for (const m of Array.isArray(cachedMovies) ? cachedMovies : []) {
          const id = String(m?.movieId ?? '').trim();
          if (!id || deletedIds.has(id) || uniqueMap.has(id)) continue;
          uniqueMap.set(id, { ...m, movieId: id });
        }

        const allUniquePool = Array.from(uniqueMap.values());
        const totalPages = Math.max(1, Math.ceil(allUniquePool.length / PAGE_SIZE));
        const safePage = Math.min(Math.max(1, targetPage), totalPages);
        const startIdx = (safePage - 1) * PAGE_SIZE;
        const pageSlice = allUniquePool.slice(startIdx, startIdx + PAGE_SIZE);

        setPage(safePage);
        setMovies(pageSlice);
        setAllMoviesPool(allUniquePool);
        setHasNextPage(startIdx + PAGE_SIZE < allUniquePool.length);
        await hydrateRemainingTickets(allUniquePool);
      } catch (error) {
        console.error('Error loading admin movies:', error);
        const cachedMovies = await loadMovies();
        const safeCached = Array.isArray(cachedMovies) ? cachedMovies : [];
        const slice = safeCached.slice(0, PAGE_SIZE);
        setPage(1);
        setMovies(slice);
        setAllMoviesPool(safeCached);
        setHasNextPage(safeCached.length > PAGE_SIZE);
        await hydrateRemainingTickets(safeCached);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [hydrateRemainingTickets]
  );

  useFocusEffect(
    useCallback(() => {
      loadAdminMovies(page, false);
    }, [loadAdminMovies, page])
  );

  const resetEditForm = useCallback(() => {
    setEditingMovieId(null);
    setTitle('');
    setCategory('Action');
    setSearchQuery('Action');
    setRating('PG');
    setTicketPrice('250');
    setPopularity('0');
    setVoteAverage('0');
    setCastInput('');
    setRuntime('2h 00m');
    setPosterUri('');
    setPosterBase64(null);
    setPosterFailed(false);
    setSynopsis('');
    setEditErrors({});
    setIsDropdownOpen(false);
    setIsRatingDropdownOpen(false);
  }, []);

  const handleCategorySearch = (text) => {
    setSearchQuery(text);
    setCategory(text);
    clearEditError('category');
    setIsRatingDropdownOpen(false);
    if (!isDropdownOpen) setIsDropdownOpen(true);
  };

  const handleSelectCategory = (selectedCategory) => {
    setCategory(selectedCategory);
    setSearchQuery(selectedCategory);
    clearEditError('category');
    setIsDropdownOpen(false);
  };

  const handleSelectRating = (selectedRating) => {
    setRating(selectedRating);
    setIsRatingDropdownOpen(false);
  };

  const handlePickDeviceImage = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Gallery Access Failed',
          'Permission is required to pick a poster image from your device.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [2, 3],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets?.[0]?.uri) {
        setPosterFailed(false);
        setPosterUri(result.assets[0].uri);
        setPosterBase64(result.assets[0].base64 || null);
      }
    } catch (error) {
      Alert.alert(
        'Image Picker Failed',
        error?.message || 'Could not open device gallery.'
      );
    }
  };

  const handlePosterInputChange = (text) => {
    setPosterFailed(false);
    setPosterUri(text);
    setPosterBase64(null);
  };

  const handleStartEdit = useCallback((movie) => {
    const currentCategory = movie.category || 'Action';
    const currentRating = MTRCB_RATINGS.includes(movie.rating)
      ? movie.rating
      : movie.rating || 'PG';
    const existingCast = Array.isArray(movie.cast)
      ? movie.cast
      : Array.isArray(movie.cast_list)
        ? movie.cast_list
        : [];

    setEditingMovieId(String(movie.movieId));
    setTitle(movie.title || '');
    setCategory(currentCategory);
    setSearchQuery(currentCategory);
    setRating(currentRating);
    setTicketPrice(String(movie.ticketPrice ?? 250));
    setPopularity(String(movie.popularity ?? movie.apiData?.popularity ?? 0));
    setVoteAverage(
      String(
        movie.voteAverage ??
          movie.vote_average ??
          movie.apiData?.vote_average ??
          0
      )
    );
    setCastInput(existingCast.join(', '));
    setRuntime(movie.runtime || '2h 00m');
    setPosterUri(extractPosterString(movie));
    setPosterBase64(null);
    setPosterFailed(false);
    setSynopsis(movie.synopsis || '');
    setEditErrors({});
    setIsDropdownOpen(false);
    setIsRatingDropdownOpen(false);
  }, []);

  const handleUpdateMovie = async () => {
    if (!editingMovieId) return;

    setIsDropdownOpen(false);
    setIsRatingDropdownOpen(false);

    const trimmedTitle = title.trim();
    const finalCategory = (category || searchQuery).trim();
    const parsedPrice = Number(ticketPrice);
    const trimmedPopularity = popularity.trim();
    const parsedPopularity =
      trimmedPopularity === '' ? 0 : Number(trimmedPopularity);
    const trimmedVoteAverage = voteAverage.trim();
    const parsedVoteAverage =
      trimmedVoteAverage === '' ? 0 : Number(trimmedVoteAverage);

    const nextErrors = {};
    if (!trimmedTitle) nextErrors.title = true;
    if (!finalCategory) nextErrors.category = true;
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      nextErrors.ticketPrice = true;
    }
    if (!Number.isFinite(parsedPopularity) || parsedPopularity < 0) {
      nextErrors.popularity = true;
    }
    if (
      !Number.isFinite(parsedVoteAverage) ||
      parsedVoteAverage < 0 ||
      parsedVoteAverage > 10
    ) {
      nextErrors.voteAverage = true;
    }

    setEditErrors(nextErrors);

    if (!trimmedTitle) {
      Alert.alert('Missing title', 'Please enter a movie title.');
      return;
    }

    if (!finalCategory) {
      Alert.alert('Missing category', 'Please select or enter a movie category.');
      return;
    }

    const allStored = await loadMovies();
    const normalizedTitle = trimmedTitle.toLowerCase();

    const isDuplicate = allStored.some(
      (m) =>
        m.title?.trim().toLowerCase() === normalizedTitle &&
        String(m.movieId) !== String(editingMovieId)
    );

    if (isDuplicate) {
      setEditErrors((prev) => ({ ...prev, title: true }));
      Alert.alert(
        'Duplicate Movie',
        `"${trimmedTitle}" already exists in the movie list.`
      );
      return;
    }

    if (nextErrors.ticketPrice) {
      Alert.alert(
        'Invalid Price',
        'Please enter a valid ticket price greater than 0.'
      );
      return;
    }

    if (nextErrors.popularity) {
      Alert.alert(
        'Invalid Popularity',
        'Please enter a valid non-negative popularity number.'
      );
      return;
    }

    if (nextErrors.voteAverage) {
      Alert.alert(
        'Invalid Vote Average',
        'Please enter a valid vote average between 0 and 10.'
      );
      return;
    }

    const parsedCast = castInput
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);

    const finalRating = rating.trim() || 'PG';
    const trimmedPoster = posterUri.trim();
    const hasCustomPoster = Boolean(trimmedPoster && !posterFailed);

    try {
      await removeDeletedMovieId(editingMovieId);

      const targetExists = allStored.some(
        (m) => String(m.movieId) === String(editingMovieId)
      );

      let updated;
      if (targetExists) {
        updated = allStored.map((m) => {
          if (String(m.movieId) !== String(editingMovieId)) return m;

          const nextPoster = hasCustomPoster
            ? trimmedPoster
            : typeof m.poster === 'number'
              ? m.poster
              : DEFAULT_POSTER;

          return {
            ...m,
            title: trimmedTitle,
            category: finalCategory,
            rating: finalRating,
            ticketPrice: parsedPrice,
            popularity: parsedPopularity,
            voteAverage: parsedVoteAverage,
            cast: parsedCast,
            runtime: runtime.trim() || '2h 00m',
            synopsis: synopsis.trim(),
            poster: nextPoster,
            posterUrl: hasCustomPoster ? trimmedPoster : '',
            showSchedule: m.showSchedule || new Date().toISOString(),
          };
        });
      } else {
        const currentItem = movies.find(
          (m) => String(m.movieId) === String(editingMovieId)
        );
        const nextPoster = hasCustomPoster
          ? trimmedPoster
          : typeof currentItem?.poster === 'number'
            ? currentItem.poster
            : DEFAULT_POSTER;

        updated = [
          {
            ...(currentItem || {}),
            movieId: String(editingMovieId),
            title: trimmedTitle,
            category: finalCategory,
            rating: finalRating,
            ticketPrice: parsedPrice,
            popularity: parsedPopularity,
            voteAverage: parsedVoteAverage,
            cast: parsedCast,
            runtime: runtime.trim() || '2h 00m',
            synopsis: synopsis.trim(),
            poster: nextPoster,
            posterUrl: hasCustomPoster ? trimmedPoster : '',
            showSchedule: currentItem?.showSchedule || new Date().toISOString(),
          },
          ...allStored,
        ];
      }

      await saveMovies(updated, {
        posterBase64ByMovieId: posterBase64
          ? { [String(editingMovieId)]: posterBase64 }
          : {},
      });
      await loadAdminMovies(page, false);
      resetEditForm();
      Alert.alert('Movie Updated', `"${trimmedTitle}" changes have been saved.`);
    } catch (error) {
      Alert.alert('Update Error', error?.message || 'Could not update movie.');
    }
  };

  const handleDeleteMovie = useCallback(
    (movieId) => {
      Alert.alert('Delete Movie', 'Remove this movie from the list?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await addDeletedMovieId(movieId);
            const allStored = await loadMovies();
            const remainingAll = allStored.filter(
              (m) => String(m.movieId) !== String(movieId)
            );
            await saveMovies(remainingAll);

            if (String(editingMovieId) === String(movieId)) {
              resetEditForm();
            }
            await loadAdminMovies(page, false);
          },
        },
      ]);
    },
    [editingMovieId, loadAdminMovies, page, resetEditForm]
  );

  const renderMovieItem = useCallback(
    ({ item }) => (
      <AdminMovieRow
        movie={item}
        remaining={remainingByMovie[String(item.movieId)] ?? 0}
        onEdit={handleStartEdit}
        onDelete={handleDeleteMovie}
      />
    ),
    [handleDeleteMovie, handleStartEdit, remainingByMovie]
  );

  const trimmedPoster = posterUri.trim();
  const existingTarget = movies.find(
    (m) => String(m.movieId) === String(editingMovieId)
  );
  const fallbackPoster =
    typeof existingTarget?.poster === 'number'
      ? existingTarget.poster
      : DEFAULT_POSTER;
  const resolvedImageSource =
    trimmedPoster && !posterFailed ? { uri: trimmedPoster } : fallbackPoster;

  const renderEditForm = () => {
    if (!editingMovieId) return null;

    return (
      <View style={styles.form}>
        <Text style={styles.formHeader}>Edit Movie Details</Text>

        <View style={styles.posterPreviewWrap}>
          <Image
            source={resolvedImageSource}
            style={styles.posterPreview}
            resizeMode="cover"
            onError={() => {
              if (trimmedPoster) setPosterFailed(true);
            }}
          />
          <Text style={styles.posterHint}>
            {trimmedPoster && !posterFailed
              ? 'Custom poster active'
              : 'Default / existing poster'}
          </Text>
        </View>

        <Text style={styles.label}>Movie Poster (Image URL or Device)</Text>
        <View style={styles.rowInputs}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Paste image URL or pick photo"
            placeholderTextColor="#888"
            value={posterUri}
            onChangeText={handlePosterInputChange}
            autoCapitalize="none"
          />
          <Pressable style={styles.pickBtn} onPress={handlePickDeviceImage}>
            <Text style={styles.btnText}>Gallery</Text>
          </Pressable>
          {trimmedPoster ? (
            <Pressable
              style={styles.clearBtn}
              onPress={() => {
                setPosterUri('');
                setPosterBase64(null);
                setPosterFailed(false);
              }}
            >
              <Text style={styles.btnText}>Clear</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.label}>Movie Title *</Text>
        <TextInput
          style={[styles.input, editErrors.title && styles.inputError]}
          placeholder="Movie title"
          placeholderTextColor="#888"
          value={title}
          onChangeText={(t) => {
            setTitle(t);
            clearEditError('title');
          }}
        />

        <Text style={styles.label}>Category &amp; MTRCB Rating *</Text>
        <View style={styles.rowInputs}>
          <View style={{ flex: 1, zIndex: 1000 }}>
            <TextInput
              style={[styles.input, editErrors.category && styles.inputError]}
              placeholder="Type or select a category"
              placeholderTextColor="#888"
              value={searchQuery}
              onChangeText={handleCategorySearch}
              onFocus={() => {
                setIsRatingDropdownOpen(false);
                setIsDropdownOpen(true);
              }}
            />

            {isDropdownOpen && (
              <View
                style={[
                  RegisterScreenStyles.dropdownContainer,
                  styles.dropdownOverride,
                ]}
              >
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
                      onPress={() => handleSelectCategory(`Others (${searchQuery})`)}
                    >
                      <Text style={RegisterScreenStyles.othersText}>
                        Others (Use: &quot;{searchQuery}&quot;)
                      </Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </View>
            )}
          </View>

          <View style={{ width: 112, zIndex: 1100 }}>
            <TouchableOpacity
              style={styles.ratingSelectBtn}
              onPress={() => {
                setIsDropdownOpen(false);
                setIsRatingDropdownOpen((prev) => !prev);
              }}
            >
              <Text style={styles.ratingSelectText}>{rating}</Text>
              <Text style={styles.ratingArrow}>
                {isRatingDropdownOpen ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>

            {isRatingDropdownOpen && (
              <View
                style={[
                  RegisterScreenStyles.dropdownContainer,
                  styles.dropdownOverride,
                ]}
              >
                {MTRCB_RATINGS.map((item) => (
                  <TouchableOpacity
                    key={item}
                    style={RegisterScreenStyles.dropdownItem}
                    onPress={() => handleSelectRating(item)}
                  >
                    <Text style={RegisterScreenStyles.itemText}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        <Text style={styles.label}>Ticket Price (₱) *</Text>
        <TextInput
          style={[styles.input, editErrors.ticketPrice && styles.inputError]}
          placeholder="250"
          placeholderTextColor="#888"
          keyboardType="numeric"
          value={ticketPrice}
          onChangeText={(t) => {
            setTicketPrice(t);
            clearEditError('ticketPrice');
          }}
        />

        <Text style={styles.label}>Popularity &amp; Vote Average</Text>
        <View style={styles.rowInputs}>
          <View style={{ flex: 1 }}>
            <Text style={styles.subLabel}>Popularity</Text>
            <TextInput
              style={[styles.input, editErrors.popularity && styles.inputError]}
              placeholder="e.g. 85.5"
              placeholderTextColor="#888"
              keyboardType="decimal-pad"
              value={popularity}
              onChangeText={(t) => {
                setPopularity(t);
                clearEditError('popularity');
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.subLabel}>Vote Average (0–10)</Text>
            <TextInput
              style={[styles.input, editErrors.voteAverage && styles.inputError]}
              placeholder="e.g. 8.2"
              placeholderTextColor="#888"
              keyboardType="decimal-pad"
              value={voteAverage}
              onChangeText={(t) => {
                setVoteAverage(t);
                clearEditError('voteAverage');
              }}
            />
          </View>
        </View>

        <Text style={styles.label}>Cast List (comma-separated)</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Actor One, Actor Two, Actor Three"
          placeholderTextColor="#888"
          value={castInput}
          onChangeText={setCastInput}
        />

        <Text style={styles.label}>Running Time</Text>
        <RuntimeClockPicker value={runtime} onChange={setRuntime} />

        <Text style={styles.label}>Synopsis</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Short movie description (optional)"
          placeholderTextColor="#888"
          multiline
          numberOfLines={3}
          value={synopsis}
          onChangeText={setSynopsis}
        />

        <View style={styles.rowInputs}>
          <Pressable
            style={[styles.saveBtn, { flex: 1 }]}
            onPress={handleUpdateMovie}
          >
            <Text style={styles.btnText}>Save Changes</Text>
          </Pressable>
          <Pressable style={styles.cancelBtn} onPress={resetEditForm}>
            <Text style={styles.btnText}>Cancel</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderPaginationFooter = () => (
    <View style={styles.paginationRow}>
      <Pressable
        style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
        disabled={page <= 1}
        onPress={() => loadAdminMovies(page - 1, false)}
      >
        <Text style={styles.btnText}>Prev</Text>
      </Pressable>
      <Text style={styles.pageIndicator}>
        Page {page} (Max {PAGE_SIZE})
      </Text>
      <Pressable
        style={[styles.pageBtn, !hasNextPage && styles.pageBtnDisabled]}
        disabled={!hasNextPage}
        onPress={() => loadAdminMovies(page + 1, false)}
      >
        <Text style={styles.btnText}>Next</Text>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.title}>Admin Dashboard</Text>
      <TextInput
        style={[styles.input, { marginBottom: 12 }]}
        placeholder="Search movie by starting letter..."
        placeholderTextColor="#888"
        value={movieSearchQuery}
        onChangeText={setMovieSearchQuery}
        autoCorrect={false}
      />

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color="#D62828" />
          <Text style={styles.loadingText}>Loading movies...</Text>
        </View>
      ) : (
        <FlatList
          data={visibleMovies}
          keyExtractor={(item, idx) => String(item.movieId || idx)}
          renderItem={renderMovieItem}
          initialNumToRender={PAGE_SIZE}
          maxToRenderPerBatch={PAGE_SIZE}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={renderEditForm()}
          ListFooterComponent={renderPaginationFooter()}
          contentContainerStyle={{ paddingBottom: 140, gap: 10 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadAdminMovies(page, true)}
              tintColor="#D62828"
              colors={['#D62828']}
            />
          }
          ListEmptyComponent={
            <Text style={styles.empty}>No movies available.</Text>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101010', padding: 16 },
  title: { color: '#fff', fontSize: 26, fontWeight: '700', marginBottom: 12 },
  form: {
    backgroundColor: '#1A1A1A',
    padding: 14,
    borderRadius: 8,
    gap: 8,
    marginBottom: 14,
  },
  formHeader: { color: '#fff', fontSize: 16, fontWeight: '700' },
  posterPreviewWrap: {
    alignItems: 'center',
    marginBottom: 4,
  },
  posterPreview: {
    width: 110,
    height: 155,
    borderRadius: 8,
    backgroundColor: '#262626',
  },
  posterHint: {
    color: '#aaa',
    fontSize: 12,
    marginTop: 6,
  },
  label: { color: '#ddd', fontSize: 13, fontWeight: '600', marginTop: 4 },
  subLabel: { color: '#bbb', fontSize: 12, marginBottom: 4 },
  rowInputs: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  input: {
    backgroundColor: '#fff',
    color: '#111',
    padding: 10,
    borderRadius: 6,
  },
  inputError: {
    borderWidth: 2,
    borderColor: '#D62828',
    backgroundColor: '#FFF5F5',
  },
  ratingSelectBtn: {
    backgroundColor: '#fff',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ratingSelectText: {
    color: '#111',
    fontWeight: '700',
    fontSize: 14,
  },
  ratingArrow: {
    color: '#333',
    fontSize: 11,
  },
  textArea: {
    minHeight: 76,
    textAlignVertical: 'top',
  },
  pickBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 6,
  },
  clearBtn: {
    backgroundColor: '#475569',
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderRadius: 6,
  },
  dropdownOverride: {
    position: 'relative',
    marginTop: 4,
    marginBottom: 4,
    width: '100%',
    zIndex: 2000,
  },
  saveBtn: {
    backgroundColor: '#2563EB',
    padding: 12,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 4,
  },
  cancelBtn: {
    backgroundColor: '#475569',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1A1A1A',
    padding: 12,
    borderRadius: 8,
    gap: 10,
  },
  movieTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  meta: { color: '#aaa', fontSize: 12, marginTop: 3 },
  remainingText: { color: '#38BDF8', fontSize: 12, fontWeight: '600', marginTop: 3 },
  actions: { flexDirection: 'row', gap: 6 },
  editBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
  },
  delBtn: {
    backgroundColor: '#444',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    gap: 10,
  },
  pageBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 6,
  },
  pageBtnDisabled: {
    backgroundColor: '#334155',
    opacity: 0.5,
  },
  pageIndicator: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '600',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: '#AAA',
    marginTop: 8,
  },
  empty: {
    color: '#AAA',
    textAlign: 'center',
    marginTop: 24,
  },
  btnText: { color: '#fff', fontWeight: '700' },
});
