// Two-choice questions for the Great Race: [question, right, wrong]. The AI writes new ones for each
// game; these step in when it cannot. A child must be able to answer most of them in two seconds.
export const RESERVE = [
  ['Which is bigger?', 'Moon', 'Mountain'], ['How many legs has a spider?', '8', '6'], ['What do bees make?', 'Honey', 'Milk'],
  ['Which planet has big rings?', 'Saturn', 'Mars'], ['Which animal is a mammal?', 'Dolphin', 'Shark'], ['Capital of Italy?', 'Rome', 'Venice'],
  ['Which is a fruit?', 'Tomato', 'Carrot'], ['Who lives in an igloo?', 'Inuit', 'Vikings'], ['Which is faster?', 'Cheetah', 'Horse'],
  ['Colour of an emerald?', 'Green', 'Blue'], ['How many days in a leap year?', '366', '365'], ['Which ocean is larger?', 'Pacific', 'Atlantic'],
  ['Where do penguins live?', 'South Pole', 'North Pole'], ['What is frozen water?', 'Ice', 'Steam'], ['Which bird cannot fly?', 'Ostrich', 'Swan'],
  ['How many strings on a violin?', '4', '6'], ['Capital of Spain?', 'Madrid', 'Barcelona'], ['Which is heavier?', 'Elephant', 'Hippo'],
  ['Red and yellow make…', 'Orange', 'Purple'], ['Blue and yellow make…', 'Green', 'Brown'], ['What is a baby kangaroo?', 'Joey', 'Cub'],
  ['Which comes first?', 'Lightning', 'Thunder'], ['Which is hotter?', 'The Sun', 'Lava'], ['How many sides has a hexagon?', '6', '8'],
  ['Where is the Sphinx?', 'Egypt', 'Greece'], ['Which animal sleeps upside down?', 'Bat', 'Owl'], ['What do pandas eat?', 'Bamboo', 'Fish'],
  ['Which is a string instrument?', 'Harp', 'Flute'], ['How many minutes in two hours?', '120', '100'], ['Capital of Japan?', 'Tokyo', 'Kyoto'],
  ['Who wore a glass slipper?', 'Cinderella', 'Snow White'], ['Which is longer?', 'Kilometre', 'Metre'], ['What does a caterpillar become?', 'Butterfly', 'Beetle'],
  ['How many players in a football team?', '11', '9'], ['Which sea is very salty?', 'Dead Sea', 'North Sea'], ['Which one hibernates?', 'Hedgehog', 'Rabbit'],
  ['What is sushi from?', 'Japan', 'China'], ['Which is a planet?', 'Venus', 'Sirius'], ['How many zeros in a million?', '6', '5'],
  ['Which one lays eggs?', 'Turtle', 'Whale'], ['What is chocolate made from?', 'Cocoa', 'Coffee'], ['Which month has 28 or 29 days?', 'February', 'April'],
  ['Which way does the Sun rise?', 'East', 'West'], ['Which has more keys?', 'Piano', 'Accordion'], ['Who painted the Mona Lisa?', 'Leonardo', 'Picasso'],
  ['Which is a reptile?', 'Crocodile', 'Frog'], ['Capital of Australia?', 'Canberra', 'Sydney'], ['How many colours in a rainbow?', '7', '9'],
];

const between = (random, from, to) => from + Math.floor(random() * (to - from + 1));

// Sums that never need an AI. `other` is a wrong answer that looks right.
export function sum(random = Math.random) {
  const times = random() < 0.5;
  const a = times ? between(random, 3, 9) : between(random, 11, 49);
  const b = times ? between(random, 3, 9) : between(random, 6, 39);
  const right = times ? a * b : a + b;
  const other = right + (random() < 0.5 ? -1 : 1) * (times ? (random() < 0.5 ? a : b) : random() < 0.5 ? 10 : 1);
  return { text: `${a} ${times ? '×' : '+'} ${b}`, right: String(right), wrong: String(Math.max(1, other)) };
}

// The questions of one race: everyone gets the same ones, with a sum every fourth time.
export function raceQuestions(written, random = Math.random, count = 60) {
  const mix = (list) => list.map((item) => [random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);
  const known = new Set(written.map(({ text }) => text.toLowerCase()));
  const spare = mix(RESERVE).map(([text, right, wrong]) => ({ text, right, wrong })).filter(({ text }) => !known.has(text.toLowerCase()));
  const pool = [...mix(written), ...spare];
  return Array.from({ length: count }, (_, index) => {
    const { text, right, wrong } = index % 4 === 3 || !pool.length ? sum(random) : pool.shift();
    const swapped = random() < 0.5;
    return { text, options: swapped ? [wrong, right] : [right, wrong], right: swapped ? 1 : 0 };
  });
}
