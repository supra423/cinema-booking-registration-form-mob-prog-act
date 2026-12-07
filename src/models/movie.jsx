function ensureDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  const parsed = value ? new Date(value) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export class Movie {
  constructor(movieId, title, ticketPrice, showSchedule, details = {}) {
    const scheduleDate = ensureDate(showSchedule);

    this.movieId = movieId;
    this.title = title;
    this.ticketPrice = ticketPrice;
    this.showSchedule = scheduleDate;
    this.poster = details.poster || require('../../assets/dummy-img.png');
    this.runtime = details.runtime || '2h 00m';
    this.releaseDate =
      details.releaseDate || scheduleDate.toLocaleDateString('en-US');
    this.category = details.category || 'Uncategorized';
    this.rating = details.rating || 'PG-13';
    this.cast = details.cast || ['Featured Cast'];
    this.synopsis = details.synopsis || 'Movie details will be available soon.';
    this.apiData = details.apiData || null;
    this.popularity = details.popularity ?? null;
    this.voteAverage = details.voteAverage ?? null;
  }

  getFormattedDate() {
    return ensureDate(this.showSchedule).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
  }
}

export const movies = [
  new Movie('m-hg-sotr', 'The Hunger Games: Sunrise on the Reaping', 280, new Date('2026-12-07T15:35:00'), {
    poster: require('../../assets/dummy-img.png'),
    runtime: '2h 38m',
    releaseDate: '2026-11-20',
    category: 'Action, Sci-Fi, Drama',
    rating: 'R-13',
    popularity: 94.6,
    voteAverage: 8.4,
    cast: ['Joseph Zada', 'Whitney Peak', 'Mckenna Grace', 'Ralph Fiennes', 'Jesse Plemons', 'Elle Fanning'],
    synopsis: 'Revisit Panem 24 years before the original Hunger Games on the morning of the 50th Hunger Games.',
  }),
  new Movie('m-hexed', 'Hexed', 260, new Date('2026-12-07T14:30:00'), {
    poster: require('../../assets/dummy-img.png'),
    trailerId: 'KXO21xZdUaM',
    runtime: '1h 43m',
    releaseDate: '2026-11-25',
    category: 'Comedy, Fantasy, Family',
    rating: 'PG',
    popularity: 86.2,
    voteAverage: 7.8,
    cast: ['Hailee Steinfeld', 'Rashida Jones', 'Jodie Foster', 'Walton Goggins', 'Henry Winkler'],
    synopsis: 'An impulsive teenage girl and her mother discover secret magical abilities that lead them into a realm of witches.',
  }),
  new Movie('m-ebenezer', 'Ebenezer', 260, new Date('2026-12-07T17:00:00'), {
    poster: require('../../assets/dummy-img.png'),
    runtime: '1h 55m',
    releaseDate: '2026-12-02',
    category: 'Fantasy, Drama',
    rating: 'PG',
    popularity: 81.9,
    voteAverage: 7.6,
    cast: ['Johnny Depp', 'Rupert Grint', 'Andrea Riseborough', 'Sam Claflin', 'Daisy Ridley', 'Ian McKellen'],
    synopsis: 'A supernatural ghost story inspired by Dickensian London following Ebenezer Scrooge on a journey toward redemption.',
  }),
  new Movie('m-violent-night-2', 'Violent Night 2', 280, new Date('2026-12-07T19:00:00'), {
    poster: require('../../assets/dummy-img.png'),
    trailerId: 'QA4w-wzNZ20',
    runtime: '1h 50m',
    releaseDate: '2026-12-02',
    category: 'Action, Comedy',
    rating: 'R-16',
    popularity: 89.4,
    voteAverage: 8.1,
    cast: ['David Harbour', 'Kristen Bell', 'Jared Harris', 'Daniela Melchior', 'Andrew Bachelor', 'Joe Pantoliano'],
    synopsis: 'Santa Claus faces off against a ruthless crime boss and his crew taking over a holiday mall.',
  }),
  new Movie('m-apol-of-my-ai', 'Apol of My Ai', 250, new Date('2026-12-07T13:00:00'), {
    poster: require('../../assets/dummy-img.png'),
    trailerId: 'tfWqxUYZrCo',
    runtime: '1h 33m',
    releaseDate: '2026-12-02',
    category: 'Drama, Comedy',
    rating: 'PG',
    popularity: 84.0,
    voteAverage: 8.5,
    cast: ['Zion Cruz', 'Zanjoe Marudo', 'Rochelle Pangilinan', 'Jacob Kawagdan', 'Kat Galang', 'Madeleine Nicolas'],
    synopsis: 'A young boy navigates first crushes, grief, and reconnecting with his returning OFW father.',
  }),
];