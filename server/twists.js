// Every twist is a rule the server can enforce. The AI picks one by id for a round;
// the title and text are what the TV shows and the host voice says before the round starts.
export const TWISTS = {
  french: { title: 'En français !', text: 'The top two must answer in French.' },
  jackpot: { title: 'Jackpot', text: 'The first picture is worth double.' },
  free: { title: 'Free for all', text: 'Wrong guesses cost nothing. Go wild!' },
  risky: { title: 'Thin ice', text: 'Wrong guesses cost twice as much.' },
  secret: { title: 'Top secret', text: 'Your guesses stay hidden on the TV.' },
  fast: { title: 'Hurry up!', text: 'The pictures change much faster.' },
  bounty: { title: 'Robin Hood', text: 'Win this round and take 20 points from the leader.' },
  warmth: { title: 'Warm hearts', text: 'Every warm guess earns 10 points.' },
};
