// Everything the host may want to change, readable from .env. Read when called, after .env is loaded.
export function loadSettings(env = process.env) {
  const number = (name, fallback) => (env[name] && Number.isFinite(Number(env[name])) ? Number(env[name]) : fallback);
  return {
    theme: env.THEME === 'christmas' ? 'christmas' : 'newyear',
    admin: env.ADMIN_NAME || null, // this player gets the host controls on their phone
    rounds: number('ROUNDS', 0), // 0: three per player, decided when the game starts
    pictureMs: number('PICTURE_SECONDS', 15) * 1000,
    introMs: number('INTRO_SECONDS', 6) * 1000, // the flight to the next planet takes the first two
    twistMs: number('TWIST_SECONDS', 9) * 1000,
    rulesMs: number('RULES_SECONDS', 9) * 1000, // more, the first time a new kind of round comes up
    voteMs: number('VOTE_SECONDS', 20) * 1000, // "Who said that?"
    choiceMs: number('CHOICE_SECONDS', 16) * 1000, // four answers, on hard subjects
    pinMs: number('PIN_SECONDS', 25) * 1000, // the map
    raceMs: number('RACE_SECONDS', 75) * 1000,
    midnight: { soonMs: 7000, countMs: 10_000, partyMs: 13_000 },
    awardMs: number('AWARD_SECONDS', 6) * 1000,
    giftMs: number('GIFT_SECONDS', 11) * 1000, // a new joker is explained, or jokers come back
    actMs: number('ACT_SECONDS', 6) * 1000, // for each joker shown before a round
    jokerRounds: { double: 2, whisper: 3, sabotage: 4 }, // the round before which each joker arrives
    revealMs: number('REVEAL_SECONDS', 13) * 1000,
    leaderboardMs: number('LEADERBOARD_SECONDS', 9) * 1000, // the scores, then the ring; after that it waits for every player to be ready
    lastLeaderboardMs: number('LAST_LEADERBOARD_SECONDS', 9) * 1000, // before the podium, which waits for nobody
    twistEvery: number('TWIST_EVERY', 2), // 0 turns twists off
    values: [100, 80, 60, 40],
    voice: {
      key: env.ELEVENLABS_API_KEY || null,
      voiceId: env.VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb', // George
      model: env.VOICE_MODEL || 'eleven_v4_turbo',
      macVoice: env.MAC_VOICE || 'Daniel',
    },
    models: {
      writer: env.WRITER_MODEL || 'claude-opus-5-6',
      checker: env.CHECKER_MODEL || 'claude-opus-5-6', // the facts behind numbers and race questions
      judge: env.JUDGE_MODEL || 'claude-haiku-5-5',
      jury: env.JURY_MODEL || 'claude-sonnet-5-6',
      host: env.HOST_MODEL || 'claude-sonnet-5-6',
      interviewer: env.INTERVIEWER_MODEL || 'claude-haiku-5-5',
    },
  };
}
