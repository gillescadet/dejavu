// Every twist is a rule the server can enforce. The AI picks one by id for a round;
// the title and text are what the TV shows and the host voice says before the round starts.
export const TWISTS = {
  french: { title: 'En français !', text: 'The top two must answer in French.' },
  jackpot: { title: 'Jackpot', text: 'The first picture is worth double.' },
  fast: { title: 'Hurry up!', text: 'The pictures change much faster.' },
  warmth: { title: 'Warm hearts', text: 'A near miss wins 50 points instead of 20.' },
  comedy: { title: 'Comedy night', text: 'The funniest answer wins as much as a right one.' },
  generous: { title: 'Golden hour', text: 'Every right answer wins 100 points, on any picture.' },
};

// In a round whose answer is a number, words, languages and jokes mean nothing.
export const NUMBER_TWISTS = ['jackpot', 'fast', 'warmth', 'generous'];
