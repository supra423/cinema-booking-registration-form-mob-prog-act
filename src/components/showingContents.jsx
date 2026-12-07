import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Text,
    View,
    ScrollView,
    Image,
    TouchableOpacity,
    useWindowDimensions,
    StyleSheet
} from 'react-native';
import { usePathname } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { ShowingScreenStyles } from '../Styles';
import { cinemas, loadCinemas } from '../models/cinema';
import { getShowtime } from '../models/showtimes';
import { loadShowtimes } from '../services/showtimeStorage';

const MAX_CAROUSEL_MOVIES = 6;
const SEAT_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const SEATS_PER_ROW = 10;
const SEATS_PER_SCREENING = SEAT_ROWS.length * SEATS_PER_ROW;

function isBareImageBaseUrl(url) {
    if (!url || typeof url !== 'string') return true;
    const normalized = url.trim().replace(/\/+$/, '');
    return (
        normalized === 'https://image.tmdb.org/t/p/original' ||
        normalized === 'https://image.tmdb.org/t/p/w500' ||
        normalized === 'https://image.tmdb.org/t/p/w342' ||
        normalized === 'https://image.tmdb.org/t/p/w185' ||
        normalized === 'https://image.tmdb.org/t/p/w780'
    );
}

function formatFirstSchedule(scheduleValue, movie) {
    if (scheduleValue) {
        const parsed = new Date(scheduleValue);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
            });
        }
        return String(scheduleValue);
    }

    if (typeof movie?.getFormattedDate === 'function') {
        try {
            return String(movie.getFormattedDate());
        } catch {
            return 'Showing Today';
        }
    }

    return 'Showing Today';
}

function getScreeningsForMovie(movie, customShowtimes, cinemaList, bookings) {
    const movieIdStr = String(movie?.movieId ?? '').trim();
    const activeCinemas = Array.isArray(cinemaList) && cinemaList.length > 0 ? cinemaList : cinemas;
    const screenings = [];
    const seen = new Set();

    const addScreening = (cinemaId, schedule) => {
        const cId = String(cinemaId ?? '').trim();
        const sched = schedule !== undefined && schedule !== null ? String(schedule).trim() : '';
        if (!cId) return;
        const key = `${cId}::${sched}`;
        if (!seen.has(key)) {
            seen.add(key);
            screenings.push({ cinemaId: cId, schedule: sched });
        }
    };

    (Array.isArray(customShowtimes) ? customShowtimes : []).forEach((item) => {
        if (String(item?.movieId ?? '').trim() === movieIdStr) {
            addScreening(item?.cinemaId, item?.schedule);
        }
    });

    (Array.isArray(activeCinemas) ? activeCinemas : []).forEach((cinema) => {
        const cinemaIdStr = String(cinema?.cinemaId ?? '').trim();
        if (!cinemaIdStr || !movieIdStr) return;

        const scheduleObj = getShowtime(movieIdStr, cinemaIdStr, movie?.showSchedule);
        if (Array.isArray(scheduleObj?.schedules) && scheduleObj.schedules.length > 0) {
            scheduleObj.schedules.forEach((sched) => addScreening(cinemaIdStr, sched));
        } else if (Array.isArray(movie?.showSchedule)) {
            movie.showSchedule.forEach((sched) => addScreening(cinemaIdStr, sched));
        }
    });

    (Array.isArray(bookings) ? bookings : []).forEach((booking) => {
        if (String(booking?.movieId ?? '').trim() === movieIdStr) {
            addScreening(booking?.cinemaId, booking?.schedule);
        }
    });

    return screenings;
}

function countValidOccupiedSeats(seats) {
    const uniqueSeats = new Set(Array.isArray(seats) ? seats : []);
    let count = 0;
    uniqueSeats.forEach((seat) => {
        const str = String(seat ?? '').trim();
        const row = str.charAt(0);
        const col = Number(str.slice(1));
        if (SEAT_ROWS.includes(row) && col >= 1 && col <= SEATS_PER_ROW) {
            count += 1;
        }
    });
    return count;
}

function getCinemaRemainingInfo(movie, targetCinemaId, customShowtimes, cinemaList, bookings) {
    const movieIdStr = String(movie?.movieId ?? '').trim();
    const cId = String(targetCinemaId ?? '').trim();
    if (!movieIdStr || !cId) return null;

    const activeCinemas = Array.isArray(cinemaList) && cinemaList.length > 0 ? cinemaList : cinemas;
    const cinemaObj = activeCinemas.find(
        (c) => String(c?.cinemaId ?? '').trim() === cId
    );
    const shortBranch = String(cinemaObj?.name || cId)
        .replace(/^SB Cinema\s*/i, '')
        .replace(/\s*Branch$/i, '');

    const allScreenings = getScreeningsForMovie(movie, customShowtimes, cinemaList, bookings);
    const branchScreenings = allScreenings.filter((s) => s.cinemaId === cId);

    if (branchScreenings.length === 0) {
        return {
            cinemaId: cId,
            shortBranch,
            schedule: null,
            remainingTickets: null,
            notShowingAtBranch: true,
        };
    }

    const datedScreenings = branchScreenings
        .filter((s) => s.schedule && !Number.isNaN(new Date(s.schedule).getTime()))
        .sort((a, b) => new Date(a.schedule).getTime() - new Date(b.schedule).getTime());

    const targetScreening = datedScreenings[0] || branchScreenings[0];
    const safeBookings = Array.isArray(bookings) ? bookings : [];

    const occupiedForBranchScreening = safeBookings
        .filter((booking) => {
            const sameMovie = String(booking?.movieId ?? '').trim() === movieIdStr;
            const sameCinema = String(booking?.cinemaId ?? '').trim() === cId;
            const sameSchedule = targetScreening.schedule
                ? String(booking?.schedule ?? '').trim() === targetScreening.schedule
                : true;
            return sameMovie && sameCinema && sameSchedule;
        })
        .flatMap((booking) => booking?.seats || []);

    const occupiedCount = countValidOccupiedSeats(occupiedForBranchScreening);
    const remainingTickets = Math.max(0, SEATS_PER_SCREENING - occupiedCount);

    return {
        cinemaId: cId,
        shortBranch,
        schedule: targetScreening.schedule,
        remainingTickets,
        notShowingAtBranch: false,
    };
}

export default function ShowingContent({ onMoviePress, currentUser, movies = [] }) {
    const { width } = useWindowDimensions();
    const pathname = usePathname();

    const [customShowtimes, setCustomShowtimes] = useState([]);
    const [cinemaList, setCinemaList] = useState(Array.isArray(cinemas) ? cinemas : []);
    const [cinemaIndex, setCinemaIndex] = useState(0);
    const [bookings, setBookings] = useState([]);

    const safeMovies = Array.isArray(movies) ? movies : [];
    const displayedMovies = useMemo(
        () => safeMovies.slice(0, MAX_CAROUSEL_MOVIES),
        [safeMovies]
    );

    const refreshData = useCallback(async () => {
        try {
            const [storedShowtimes, storedCinemas, storedBookingsRaw] = await Promise.all([
                loadShowtimes(),
                loadCinemas(),
                AsyncStorage.getItem('@bookings'),
            ]);

            setCustomShowtimes(Array.isArray(storedShowtimes) ? storedShowtimes : []);

            if (Array.isArray(storedCinemas) && storedCinemas.length > 0) {
                setCinemaList(storedCinemas);
                setCinemaIndex((prev) => (prev < storedCinemas.length ? prev : 0));
            }

            const parsedBookings = storedBookingsRaw ? JSON.parse(storedBookingsRaw) : [];
            setBookings(Array.isArray(parsedBookings) ? parsedBookings : []);
        } catch (err) {
            console.error('Error loading schedules or bookings for showing content:', err);
        }
    }, []);

    useEffect(() => {
        refreshData();
    }, [refreshData, pathname, displayedMovies.length]);

    const activeCinemaId = cinemaList[cinemaIndex]?.cinemaId ?? cinemas[0]?.cinemaId;

    const cycleCinema = (delta) => {
        if (cinemaList.length === 0) return;
        setCinemaIndex((prev) => (prev + delta + cinemaList.length) % cinemaList.length);
    };

    const safeUserName =
        typeof currentUser?.name === 'string' && currentUser.name.trim().length > 0
            ? currentUser.name
            : 'Guest';

    const cinemaInfoByMovieKey = useMemo(() => {
        const map = new Map();
        displayedMovies.forEach((movie, index) => {
            const key = String(movie?.movieId ?? index);
            map.set(
                key,
                getCinemaRemainingInfo(
                    movie,
                    activeCinemaId,
                    customShowtimes,
                    cinemaList,
                    bookings
                )
            );
        });
        return map;
    }, [displayedMovies, activeCinemaId, customShowtimes, cinemaList, bookings]);

    return (
        <View style={ShowingScreenStyles.mainContainer}>
            <Text style={ShowingScreenStyles.welcomeMessage}>
                {currentUser
                    ? `Welcome to SB Cinema ${safeUserName}!`
                    : 'Welcome to SB Cinema, Guest!'}
            </Text>

            <ScrollView
                horizontal={true}
                pagingEnabled={true}
                decelerationRate="fast"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={ShowingScreenStyles.scrollView}
            >
                {displayedMovies.map((movie, index) => {
                    const isFirst = index === 0;
                    const isLast = index === displayedMovies.length - 1;

                    const rawPoster =
                        movie?.poster || movie?.posterUrl || movie?.poster_uri || movie?.poster_url || movie?.image || '';
                    const trimmedPoster =
                        typeof rawPoster === 'object' && rawPoster !== null && rawPoster.uri
                            ? String(rawPoster.uri).trim()
                            : typeof rawPoster === 'string'
                                ? rawPoster.trim()
                                : '';

                    const resolvedPosterSource =
                        trimmedPoster.length > 0 && !isBareImageBaseUrl(trimmedPoster)
                            ? { uri: trimmedPoster }
                            : require('../../assets/dummy-img.png');

                    const movieKey = String(movie?.movieId ?? index);
                    const cinemaInfo = cinemaInfoByMovieKey.get(movieKey);
                    const formattedStartingTime = cinemaInfo?.notShowingAtBranch
                        ? 'No schedule at this branch'
                        : formatFirstSchedule(cinemaInfo?.schedule, movie);
                    const totalRemaining = cinemaInfo?.remainingTickets;
                    const displayTitle =
                        typeof movie?.title === 'string' && movie.title.trim().length > 0
                            ? movie.title
                            : 'Untitled Movie';
                    const displayPrice =
                        movie?.ticketPrice !== undefined && movie?.ticketPrice !== null
                            ? String(movie.ticketPrice)
                            : '—';

                    const remainingValueText =
                        cinemaInfo?.notShowingAtBranch || totalRemaining === null || totalRemaining === undefined
                            ? '—'
                            : totalRemaining === 0
                                ? 'Sold Out (0)'
                                : `${totalRemaining}`;

                    return (
                        <View
                            key={movie?.movieId ?? index}
                            style={[ShowingScreenStyles.showingScreenContainer, { width }]}
                        >
                            <View style={ShowingScreenStyles.imageTouchableWrapper}>
                                <TouchableOpacity
                                    style={ShowingScreenStyles.imageTouchable}
                                    onPress={() => onMoviePress?.(movie, activeCinemaId)}
                                >
                                    <Image
                                        source={resolvedPosterSource}
                                        style={[
                                            isFirst || isLast
                                                ? ShowingScreenStyles.imageEdge
                                                : ShowingScreenStyles.imageMiddle,
                                        ]}
                                        onError={(e) =>
                                            console.log(
                                                'Image loading error:',
                                                displayTitle,
                                                trimmedPoster || 'FALLBACK_ASSET',
                                                e.nativeEvent?.error
                                            )
                                        }
                                    />
                                </TouchableOpacity>
                            </View>

                            <View style={{ width: '100%', alignItems: 'center', marginTop: 12, paddingHorizontal: 10, paddingBottom: 40 }}>
                                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 16, textAlign: 'center', marginBottom: 4 }}>
                                    {displayTitle}
                                </Text>
                                <Text style={{ color: '#aaa', fontSize: 14, marginBottom: 2 }}>
                                    Starting price: ₱{displayPrice}
                                </Text>
                                <Text style={{ color: '#aaa', fontSize: 14 }}>
                                    Starting Time: {formattedStartingTime}
                                </Text>

                                <View style={inlineSwitcherStyles.row}>
                                    <Text style={{ color: '#aaa', fontSize: 14 }}>
                                        Tickets remaining:{' '}
                                        <Text style={{ color: '#fff', fontWeight: '600' }}>
                                            {remainingValueText}
                                        </Text>
                                    </Text>
                                    <View style={inlineSwitcherStyles.pill}>
                                        <TouchableOpacity
                                            onPress={() => cycleCinema(-1)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 6 }}
                                        >
                                            <Ionicons name="chevron-back" size={14} color="#ccc" />
                                        </TouchableOpacity>
                                        <Text style={inlineSwitcherStyles.branchText} numberOfLines={1}>
                                            {cinemaInfo?.shortBranch || 'Branch'}
                                        </Text>
                                        <TouchableOpacity
                                            onPress={() => cycleCinema(1)}
                                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                                        >
                                            <Ionicons name="chevron-forward" size={14} color="#ccc" />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            </View>
                        </View>
                    );
                })}
            </ScrollView>
        </View>
    );
}

const inlineSwitcherStyles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 6,
        marginTop: 4,
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#1E1E1E',
        borderWidth: 1,
        borderColor: '#383838',
        borderRadius: 12,
        paddingHorizontal: 6,
        paddingVertical: 2,
        gap: 4,
    },
    branchText: {
        color: '#E5E7EB',
        fontSize: 12,
        fontWeight: '600',
        maxWidth: 110,
    },
});