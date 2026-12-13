import React, { useCallback, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { loadMovies, saveMovies } from '../../src/services/movieStorage';
import { RegisterScreenStyles } from '../../src/Styles';
import RuntimeClockPicker from '../../src/components/RuntimeClock';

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

export default function AddMovieScreen() {
  const [movies, setMovies] = useState([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [rating, setRating] = useState('PG');
  const [ticketPrice, setTicketPrice] = useState('');
  const [popularity, setPopularity] = useState('');
  const [voteAverage, setVoteAverage] = useState('');
  const [castInput, setCastInput] = useState('');
  const [runtime, setRuntime] = useState('2h 00m');
  const [posterUri, setPosterUri] = useState('');
  const [posterFailed, setPosterFailed] = useState(false);
  const [synopsis, setSynopsis] = useState('');
  const [errors, setErrors] = useState({});

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isRatingDropdownOpen, setIsRatingDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useFocusEffect(
    useCallback(() => {
      loadMovies().then((list) => setMovies(Array.isArray(list) ? list : []));
    }, [])
  );

  const clearError = (field) => {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: false } : prev));
  };

  const filteredCategories = MOVIE_CATEGORIES.filter((item) =>
    item.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  const handleCategorySearch = (text) => {
    setSearchQuery(text);
    setCategory(text);
    clearError('category');
    setIsRatingDropdownOpen(false);
    if (!isDropdownOpen) setIsDropdownOpen(true);
  };

  const handleSelectCategory = (selectedCategory) => {
    setCategory(selectedCategory);
    setSearchQuery(selectedCategory);
    clearError('category');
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
      });

      if (!result.canceled && result.assets?.[0]?.uri) {
        setPosterFailed(false);
        setPosterUri(result.assets[0].uri);
        clearError('posterUri');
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
    clearError('posterUri');
  };

  const trimmedPoster = posterUri.trim();
  const resolvedImageSource =
    trimmedPoster && !posterFailed ? { uri: trimmedPoster } : DEFAULT_POSTER;

  const handleCreateMovie = async () => {
    setIsDropdownOpen(false);
    setIsRatingDropdownOpen(false);

    const trimmedTitle = title.trim();
    const trimmedPrice = ticketPrice.trim();
    const parsedPrice = Number(trimmedPrice);
    const trimmedPopularity = popularity.trim();
    const parsedPopularity = Number(trimmedPopularity);
    const trimmedVoteAverage = voteAverage.trim();
    const parsedVoteAverage = Number(trimmedVoteAverage);
    const finalCategory = (category || searchQuery).trim();
    const trimmedCast = castInput.trim();
    const parsedCast = trimmedCast
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    const trimmedSynopsis = synopsis.trim();

    const nextErrors = {};
    if (trimmedPoster && posterFailed) nextErrors.posterUri = true;
    if (!trimmedTitle) nextErrors.title = true;
    if (!finalCategory) nextErrors.category = true;
    if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      nextErrors.ticketPrice = true;
    }
    if (
      !trimmedPopularity ||
      !Number.isFinite(parsedPopularity) ||
      parsedPopularity < 0
    ) {
      nextErrors.popularity = true;
    }
    if (
      !trimmedVoteAverage ||
      !Number.isFinite(parsedVoteAverage) ||
      parsedVoteAverage < 0 ||
      parsedVoteAverage > 10
    ) {
      nextErrors.voteAverage = true;
    }
    if (!trimmedCast || parsedCast.length === 0) nextErrors.castInput = true;
    if (!trimmedSynopsis) nextErrors.synopsis = true;

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      Alert.alert(
        'Missing or Invalid Fields',
        'Please fill out all highlighted red text inputs with valid values before creating a movie.'
      );
      return;
    }

    const normalizedTitle = trimmedTitle.toLowerCase();
    const isDuplicate = movies.some(
      (m) => m.title?.trim().toLowerCase() === normalizedTitle
    );

    if (isDuplicate) {
      setErrors((prev) => ({ ...prev, title: true }));
      Alert.alert(
        'Failed to Add Movie',
        `"${trimmedTitle}" already exists in the movie list.`
      );
      return;
    }

    const finalRating = MTRCB_RATINGS.includes(rating) ? rating : 'PG';
    const nowIso = new Date().toISOString();
    const hasCustomPoster = Boolean(trimmedPoster && !posterFailed);

    const newMovie = {
      movieId: String(Date.now()),
      title: trimmedTitle,
      category: finalCategory,
      rating: finalRating,
      ticketPrice: parsedPrice,
      popularity: parsedPopularity,
      voteAverage: parsedVoteAverage,
      showSchedule: nowIso,
      releaseDate: nowIso.slice(0, 10),
      runtime: runtime.trim() || '2h 00m',
      synopsis: trimmedSynopsis,
      cast: parsedCast,
      poster: hasCustomPoster ? trimmedPoster : DEFAULT_POSTER,
      posterUrl: hasCustomPoster ? trimmedPoster : '',
    };

    try {
      const updated = [newMovie, ...movies];
      await saveMovies(updated);
      setMovies(updated);

      setTitle('');
      setCategory('');
      setSearchQuery('');
      setRating('PG');
      setTicketPrice('');
      setPopularity('');
      setVoteAverage('');
      setCastInput('');
      setRuntime('2h 00m');
      setPosterUri('');
      setPosterFailed(false);
      setSynopsis('');
      setErrors({});

      Alert.alert(
        'Movie Added Successfully',
        `"${trimmedTitle}" (${finalRating}) has been saved to the movie list.`,
        [
          {
            text: 'View in Dashboard',
            onPress: () => router.replace('/(admin)'),
          },
          { text: 'Add Another', style: 'cancel' },
        ]
      );
    } catch (error) {
      Alert.alert(
        'Failed to Add Movie',
        error?.message || 'An unexpected error occurred while saving the movie.'
      );
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>Add New Movie</Text>
        <Text style={styles.subtitle}>
          Create a screening entry for SB Cinema
        </Text>

        <View style={styles.form}>
          <View style={styles.posterPreviewWrap}>
            <Image
              source={resolvedImageSource}
              style={styles.posterPreview}
              resizeMode="cover"
              onError={() => {
                if (trimmedPoster) {
                  setPosterFailed(true);
                  setErrors((prev) => ({ ...prev, posterUri: true }));
                }
              }}
            />
            <Text style={styles.posterHint}>
              {trimmedPoster && !posterFailed
                ? 'Custom poster active'
                : 'Default poster (dummy-img.png)'}
            </Text>
          </View>

          <Text style={styles.label}>Movie Poster (Image URL or Device)</Text>
          <View style={styles.rowInputs}>
            <TextInput
              style={[
                styles.input,
                { flex: 1 },
                errors.posterUri && styles.inputError,
              ]}
              placeholder="Paste image URL or pick photo (optional)"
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
                  setPosterFailed(false);
                  clearError('posterUri');
                }}
              >
                <Text style={styles.btnText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.label}>Movie Title *</Text>
          <TextInput
            style={[styles.input, errors.title && styles.inputError]}
            placeholder="Enter movie title"
            placeholderTextColor="#888"
            value={title}
            onChangeText={(t) => {
              setTitle(t);
              clearError('title');
            }}
          />

          <Text style={styles.label}>Category & MTRCB Rating *</Text>
          <View style={styles.rowInputs}>
            <View style={{ flex: 1, zIndex: 1000 }}>
              <TextInput
                style={[styles.input, errors.category && styles.inputError]}
                placeholder="Type or select category"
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
                        onPress={() =>
                          handleSelectCategory(`Others (${searchQuery})`)
                        }
                      >
                        <Text style={RegisterScreenStyles.othersText}>
                          Others (Use: "{searchQuery}")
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
            style={[styles.input, errors.ticketPrice && styles.inputError]}
            placeholder="e.g. 250"
            placeholderTextColor="#888"
            keyboardType="numeric"
            value={ticketPrice}
            onChangeText={(t) => {
              setTicketPrice(t);
              clearError('ticketPrice');
            }}
          />

          <Text style={styles.label}>Popularity & Vote Average *</Text>
          <View style={styles.rowInputs}>
            <View style={{ flex: 1 }}>
              <Text style={styles.subLabel}>Popularity *</Text>
              <TextInput
                style={[styles.input, errors.popularity && styles.inputError]}
                placeholder="e.g. 85.5"
                placeholderTextColor="#888"
                keyboardType="decimal-pad"
                value={popularity}
                onChangeText={(t) => {
                  setPopularity(t);
                  clearError('popularity');
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.subLabel}>Vote Average (0–10) *</Text>
              <TextInput
                style={[styles.input, errors.voteAverage && styles.inputError]}
                placeholder="e.g. 8.2"
                placeholderTextColor="#888"
                keyboardType="decimal-pad"
                value={voteAverage}
                onChangeText={(t) => {
                  setVoteAverage(t);
                  clearError('voteAverage');
                }}
              />
            </View>
          </View>

          <Text style={styles.label}>Cast List (comma-separated) *</Text>
          <TextInput
            style={[styles.input, errors.castInput && styles.inputError]}
            placeholder="e.g. Actor One, Actor Two, Actor Three"
            placeholderTextColor="#888"
            value={castInput}
            onChangeText={(t) => {
              setCastInput(t);
              clearError('castInput');
            }}
          />

          <Text style={styles.label}>Running Time</Text>
          <RuntimeClockPicker value={runtime} onChange={setRuntime} />

          <Text style={styles.label}>Synopsis *</Text>
          <TextInput
            style={[
              styles.input,
              styles.textArea,
              errors.synopsis && styles.inputError,
            ]}
            placeholder="Enter movie description"
            placeholderTextColor="#888"
            multiline
            numberOfLines={3}
            value={synopsis}
            onChangeText={(t) => {
              setSynopsis(t);
              clearError('synopsis');
            }}
          />

          <Pressable style={styles.submitBtn} onPress={handleCreateMovie}>
            <Text style={styles.btnText}>Create Movie</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#101010' },
  content: { padding: 16, paddingBottom: 130, gap: 10 },
  title: { color: '#fff', fontSize: 26, fontWeight: '700' },
  subtitle: { color: '#aaa', fontSize: 14, marginBottom: 6 },
  form: {
    backgroundColor: '#1A1A1A',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  posterPreviewWrap: {
    alignItems: 'center',
    marginBottom: 6,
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
    shadowColor: '#D62828',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
    elevation: 8,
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
  submitBtn: {
    backgroundColor: '#D62828',
    padding: 13,
    borderRadius: 6,
    alignItems: 'center',
    marginTop: 8,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});