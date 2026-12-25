import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Turns a line into a sound file: ElevenLabs first, the Mac's own voice if that fails.
// Files are kept, so a line said before is instant and costs nothing.
export function createVoice({ dataDir, key, voiceId, model, macVoice }) {
  const folder = path.join(dataDir, 'voice');
  mkdirSync(folder, { recursive: true });
  let restUntil = 0; // after a failure, give the service a break

  async function elevenLabs(text, file) {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: model }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`ElevenLabs answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }

  // Returns { file, seconds }, or null when no voice works: the line is still shown on the TV.
  return async function speak(text) {
    const name = createHash('sha256').update(`${voiceId} ${model} ${text}`).digest('hex').slice(0, 24);
    const file = path.join(folder, `${name}.mp3`);
    if (!existsSync(file) && key && Date.now() > restUntil) {
      try {
        await elevenLabs(text, file);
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
  };
}
