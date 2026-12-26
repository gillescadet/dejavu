// Every twist is a rule the server can enforce. The AI picks one by id for a round;
// the title and text are what the TV shows and the host voice says before the round starts.
export const TWISTS = {
  french: { title: 'En français !', text: 'The top two must answer in French.' },
  jackpot: { title: 'Jackpot', text: 'The first picture is worth double.' },
  fast: { title: 'Hurry up!', text: 'The pictures change much faster.' },
  warmth: { title: 'Warm hearts', text: 'Every warm guess earns 10 points.' },
  comedy: { title: 'Comedy night', text: 'The funniest answer wins as much as a right one.' },
  generous: { title: 'Generous Santa', text: 'Every right answer wins 100 points, on any picture.' },
};
