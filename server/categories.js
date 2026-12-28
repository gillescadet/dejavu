// What a round is about, told to everyone before its first picture: the TV shows `title` with its icon,
// the host says it, and the phones ask `question`. `themes` only help the writer to vary, and
// `how` tells it what makes the puzzle.
const category = (what, icon, question, themes, { title = `It’s ${what}!`, how = null } = {}) => ({ what, title, icon, question, themes, how });

export const CATEGORIES = {
  player: category('one of you', '👀', 'Who said that?', [], { title: 'Who said that?' }),

  // The puzzle is in the idea, never in the answer.
  cats: category('a movie played by cats', '🐱', 'Which movie is it?', ['adventure movies', 'the biggest science-fiction and fantasy movies', 'family comedies everyone has seen', 'romantic movies everyone knows', 'animated movies', 'Christmas movies'], {
    how: 'A very famous movie in which every role is played by an ordinary cat in costume. No human anywhere. Cats are in every painting, and it must be funny. Begin with the kind of world the movie happens in, then its time and place, then the objects of the story, and end with its most famous scene.',
  }),
  song: category('a song, painted word for word', '🎶', 'Which song is it?', ['pop songs of the eighties', 'rock classics', 'songs from animated movies', 'French songs the whole world knows', 'Christmas songs', 'disco and dance songs', 'songs of the last twenty years'], {
    how: 'The title of a hugely famous song, painted literally, as if nobody had ever heard the music. Choose a title made of things that can be painted. Never paint a singer, musicians or a stage. Begin with one word of the title in its broadest sense, then add the other words one after the other until the whole title is in front of everyone.',
  }),
  lair: category('the home of someone famous', '🗝️', 'Who lives here?', ['fairy tales', 'superheroes and villains', 'animated movies', 'children’s books', 'legends and mythology', 'people from history'], {
    title: 'Whose home is this?',
    how: 'The home of a very famous character, or of someone from history, while nobody is in. Begin with the region and the kind of building, then a room that tells what sort of person lives here, then everyday objects made for them alone (their fridge, their bathroom, their slippers), and end with their most famous objects together. No portrait, statue or photo of them.',
  }),
  scene: category('a famous story, just after everyone has left', '🔎', 'What happened here?', ['fairy tales', 'children’s stories', 'the most famous movies', 'myths and legends', 'great moments of history'], {
    title: 'What happened here?',
    how: 'The scene of a very famous story, a minute after everyone has left, like a detective would find it. Nobody is there. Begin with the place in general, then the first sign that something happened, then clues of who was here, and end with every famous clue together. Choose a story with a clear, cheerful or funny mess, never a tragedy.',
  }),
  review: category('a famous place, seen by a very unhappy tourist', '⭐', 'Which place is it?', ['monuments of Europe', 'monuments of the Americas', 'monuments of Asia and Africa', 'cities people visit on holiday', 'famous places in nature'], {
    title: 'One-star review!',
    how: 'A very famous monument, city or place in nature. A very unhappy tourist has written about it, one sentence for each of the four guessable paintings, in the field review: funny, petty, unfair, about what everyone loves in this place, and never naming it, its city or its country. At most 12 words each. The sentences also go from general to specific. Example for the pyramids: "Sand in my shoes since Tuesday." then "Three huge triangles, and not one elevator."',
  }),
  hybrid: category('two animals in one', '🧬', 'Which two animals?', ['farm animals and animals of the savanna', 'birds and big mammals', 'sea animals and pets', 'jungle animals and forest animals', 'reptiles and cute animals'], {
    how: 'One magnificent, friendly creature that is half one very famous animal and half another, as different as possible, both known to a five-year-old. Begin with the landscape and the traces it leaves, then its skin, fur or feathers from close up with both textures side by side, then a part of each animal, then nearly all of it. The answer names both ("A penguin and a giraffe"). accept_en and accept_fr hold both names in both orders, joined by "and" or "et", and the funny mixed names people might invent.',
  }),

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
  // What a player may choose for the others is announced by its topic only.
  place: category('a famous place', '🌍', 'Which place is it?', ['monuments', 'cities', 'countries', 'places in nature']),
  person: category('someone famous', '🌟', 'Who is it?', ['singers', 'movie stars', 'sports stars', 'people from history']),
  brand: category('a famous brand', '🛍️', 'Which brand is it?', ['toys and games', 'sweets and snacks', 'cars', 'sports shoes and clothes', 'phones and computers', 'drinks', 'shops and restaurants everyone knows', 'French brands the whole world knows'], {
    how: 'A brand that everyone uses or sees every week. Never paint its logo, its name, its mascot or its real packaging: tell it through what people do with it, where it comes from, how it was born and the world it lives in. Begin with the kind of moment or place, then who uses it, then what it is made of or famous for.',
  }),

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

// Picture rounds go through these families in turn, so that movies, places, brands, famous people
// and animals all come up, and songs, which nobody finds, only now and then.
export const FAMILIES = [
  ['cats', 'movie', 'cartoon'],
  ['review', 'monument', 'city', 'country', 'nature'],
  ['brand'],
  ['singer', 'star', 'champion', 'scientist', 'ruler', 'lair', 'toon'],
  ['animal', 'hybrid'],
  ['scene', 'scene', 'song'],
];
// A game opens with something simple.
export const OPENINGS = ['animal', 'monument', 'movie', 'cartoon'];
// Subjects that few people find: the phones offer four answers from the third picture on.
export const HARD = new Set(['song', 'review', 'brand', 'singer', 'star', 'champion', 'painter', 'scientist', 'ruler', 'person']);

// Shown to the host as examples, so nobody could play them fairly.
export const SPOILED = ['Titanic', 'Aladdin', 'Yellow Submarine', 'Batman', 'Goldilocks and the Three Bears', 'The Leaning Tower of Pisa', 'A penguin and a giraffe', 'A penguin', 'The pyramids of Giza'];

// What clients may know of a category.
export function announce(id) {
  const { title, icon, question } = CATEGORIES[id] ?? category('a surprise', '🎁', 'What is it?');
  return { id: id in CATEGORIES ? id : 'surprise', title, icon, question };
}
