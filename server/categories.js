// What a round is about, told to everyone before its first picture: the TV shows `title` with its icon,
// the host says it, and the phones ask `question`. `themes` only help the writer to vary.
const category = (what, icon, question, themes) => ({ what, title: `It’s ${what}!`, icon, question, themes });

export const CATEGORIES = {
  player: category('one of you', '👀', 'Which one of you is it?'),

  animal: category('an animal', '🐾', 'Which animal is it?', ['farm animals', 'pets', 'animals of the savanna', 'animals of the jungle', 'forest animals', 'sea animals', 'birds', 'animals of the snow and ice', 'small garden creatures']),

  monument: category('a famous monument', '🏛️', 'Which monument is it?', ['monuments of France', 'monuments of Europe', 'monuments of the Americas', 'monuments of Asia and Africa', 'castles and palaces']),
  city: category('a city', '🏙️', 'Which city is it?', ['capitals', 'cities by the sea', 'cities people visit on holiday', 'French cities']),
  country: category('a country', '🗺️', 'Which country is it?', ['countries of Europe', 'countries far away', 'sunny countries', 'cold countries']),
  nature: category('a famous place in nature', '🏔️', 'Which place is it?', ['mountains and volcanoes', 'deserts, rivers and waterfalls', 'islands and beaches', 'places in space']),

  vegetable: category('a vegetable', '🥕', 'Which vegetable is it?', ['vegetables of a winter soup', 'vegetables of a summer salad', 'vegetables children know', 'vegetables with a surprising shape']),
  fruit: category('a fruit', '🍓', 'Which fruit is it?', ['fruits of the orchard', 'tropical fruits', 'berries', 'winter fruits']),
  dish: category('something to eat', '🍽️', 'Which food is it?', ['famous dishes', 'desserts and cakes', 'breakfast', 'Christmas food', 'snacks children love']),

  movie: category('a movie', '🎬', 'Which movie is it?', ['adventure movies', 'family comedies everyone has seen', 'the biggest science-fiction and fantasy movies', 'French comedies the whole country knows', 'Christmas movies', 'movies with an animal or a monster']),
  cartoon: category('an animated movie', '🍿', 'Which animated movie is it?', ['Disney classics', 'the biggest Pixar hits', 'animated movies every child has seen', 'animated movies with animals']),

  singer: category('a singer or a band', '🎤', 'Who is it?', ['French singers', 'pop stars', 'legends of rock']),
  star: category('a movie star', '⭐', 'Who is it?', ['stars of silent and classic movies', 'French comedy', 'Hollywood']),
  champion: category('a sports star', '🏆', 'Who is it?', ['football', 'tennis', 'athletics, cycling and other sports']),
  painter: category('a painter', '🎨', 'Which painter is it?', ['painters everyone learns about at school']),
  scientist: category('a scientist or an inventor', '💡', 'Who is it?', ['scientists everyone learns about at school', 'inventors']),
  ruler: category('someone from history', '👑', 'Who is it?', ['kings and queens', 'heroes of French history', 'explorers', 'the ancient world']),
  fairy: category('a fairy-tale character', '🧚', 'Which character is it?', ['fairy tales', 'children’s stories']),
  toon: category('a cartoon character', '💥', 'Which character is it?', ['comic books', 'cartoons on television', 'superheroes', 'video games']),
  job: category('a job', '🧰', 'Which job is it?', ['jobs children dream of', 'jobs in the street', 'jobs in a village']),

  instrument: category('a musical instrument', '🎵', 'Which instrument is it?', ['instruments of the orchestra', 'instruments of a rock band', 'instruments of the world']),
  toy: category('a toy or a game', '🧸', 'Which toy or game is it?', ['board games', 'toys of every childhood', 'playground games']),
  vehicle: category('a vehicle', '🚗', 'Which vehicle is it?', ['on the road', 'in the air and in space', 'on water', 'vehicles children love']),
  sport: category('a sport', '⚽', 'Which sport is it?', ['ball sports', 'winter sports', 'Olympic sports']),
  clothes: category('something you wear', '🧦', 'What is it?', ['winter clothes', 'shoes and hats', 'summer clothes']),
  home: category('an object at home', '🏠', 'Which object is it?', ['the kitchen', 'the bathroom', 'the living room', 'the toolbox']),
  christmas: category('something about Christmas', '🎄', 'What is it?', ['the tree', 'the table', 'traditions', 'Santa’s world']),
};

// What this family finds the most fun comes back in every five rounds; the fifth is a famous person or a thing.
export const FAVOURITES = {
  animals: ['animal'],
  places: ['monument', 'monument', 'city', 'country', 'nature'],
  food: ['vegetable', 'vegetable', 'fruit', 'dish'],
  movies: ['movie', 'cartoon'],
};
export const EXTRAS = {
  people: ['singer', 'star', 'champion', 'painter', 'scientist', 'ruler', 'fairy', 'toon', 'job'],
  things: ['instrument', 'toy', 'vehicle', 'sport', 'clothes', 'home', 'christmas'],
};

// What clients may know of a category.
export function announce(id) {
  const { title, icon, question } = CATEGORIES[id] ?? category('a surprise', '🎁', 'What is it?');
  return { id: id in CATEGORIES ? id : 'surprise', title, icon, question };
}
