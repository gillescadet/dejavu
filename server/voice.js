import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// The voices the host can choose from on the TV page.
const VOICES = [
  { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', style: 'Warm storyteller' },
  { id: 'IKne3meq5aSn9XLyUdCD', name: 'Charlie', style: 'Relaxed and sunny' },
  { id: 'N2lVS1w4EtoT3dr4eOWO', name: 'Callum', style: 'Husky and intense' },
  { id: 'nPczCjzI2devNBz1zQrb', name: 'Brian', style: 'Deep and calm' },
  { id: 'pqHfZKP75CvOlQylNhV4', name: 'Bill', style: 'Wise grandfather' },
  { id: 'TX3LPaxmHKxFdv7VOQHJ', name: 'Liam', style: 'Young and lively' },
  { id: 'FGY2WhTYpPnrIDTdsKH5', name: 'Laura', style: 'Upbeat and cheeky' },
  { id: 'cgSgspJ2msm6clMCkdW9', name: 'Jessica', style: 'Playful and bright' },
  { id: 'XB0fDUnXU5powFXDhCwa', name: 'Charlotte', style: 'Soft and elegant' },
  { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily', style: 'Velvety and refined' },
];
const SAMPLE = 'Mesdames et messieurs, welcome to Déjà Vu! Papi says... a lion? Oh, Papi. So confident. So wrong!';

// Turns a line into a sound file: ElevenLabs first, the Mac's own voice if that fails.
// Files are kept, so a line said before is instant and costs nothing.
export function createVoice({ dataDir, key, voiceId, model, macVoice }) {
  const folder = path.join(dataDir, 'voice');
  mkdirSync(folder, { recursive: true });
  const choice = path.join(dataDir, 'voice.json'); // what was chosen on the TV page; it wins over .env
  let current = existsSync(choice) ? JSON.parse(readFileSync(choice, 'utf8')).id : voiceId;
  let restUntil = 0; // after a failure, give the service a break

  async function elevenLabs(voice, text, file) {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: model }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`ElevenLabs answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }

  // Returns { file, seconds }, or null when no voice works: the line is still shown on the TV.
  async function speak(text, voice = current) {
    const name = createHash('sha256').update(`${voice} ${model} ${text}`).digest('hex').slice(0, 24);
    const file = path.join(folder, `${name}.mp3`);
    if (!existsSync(file) && key && Date.now() > restUntil) {
      try {
        await elevenLabs(voice, text, file);
      } catch (error) {
        console.error(`Host voice: ${error.message}. Using the Mac voice for a minute.`);
        restUntil = Date.now() + 60_000;
      }
    }
    if (existsSync(file)) return { file, seconds: statSync(file).size / 16_000 }; // 128 kbit/s
    try {
      const spare = path.join(folder, `${name}.m4a`);
      if (!existsSync(spare)) await run('say', ['-v', macVoice, '-o', spare, '--file-format=m4af', '--data-format=aac', '--', text], { timeout: 6000 });
      return { file: spare, seconds: text.length / 14 };
    } catch (error) {
      console.error(`Mac voice: ${error.message}`);
      return null;
    }
  }

  return Object.assign(speak, {
    list: () => ({ voices: VOICES, current }),
    // Makes this the host's voice, and returns it saying something.
    async choose(id) {
      if (!VOICES.some((voice) => voice.id === id)) return null;
      current = id;
      writeFileSync(choice, JSON.stringify({ id }));
      const sound = await speak(SAMPLE, id);
      return sound && { file: sound.file, spare: sound.file.endsWith('.m4a') };
    },
  });
}
