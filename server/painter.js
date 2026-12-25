import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LOCAL = path.join(homedir(), '.local/bin/codex');
const COMMAND = existsSync(LOCAL) ? LOCAL : 'codex';
const STYLE = 'Rich painterly illustration with visible brushwork, warm and luminous, every part sharp and in focus, landscape 3:2, filling the whole frame. No text, letters, numbers, signatures or borders. No recognisable real person.';

// Paints one picture through the Codex login already on this Mac, and saves it as a JPEG.
// Codex works in an empty folder of its own and sees only this one description.
export async function paint(description, file, { timeoutMs = 110_000 } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'dejavu-paint-'));
  try {
    await codex(folder, `Use your built-in image generation tool exactly once to paint this:\n\n${description}\n\n${STYLE}\n\nThen copy the picture to frame.png in the current folder. Do not draw it with code and do not check or improve the result. Reply only with the word done.`, timeoutMs);
    const original = path.join(folder, 'frame.png');
    if (!existsSync(original)) throw new Error('the painter delivered nothing');
    await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', original, '--out', file]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function codex(folder, prompt, timeoutMs) {
  const args = ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-C', folder, '-c', 'model_reasoning_effort="low"', '-'];
  const { ELEVENLABS_API_KEY, ...env } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn(COMMAND, args, { env, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`the painter took more than ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stderr.on('data', (data) => { err = (err + data).slice(-2000); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`codex stopped with code ${code}: ${err.trim().slice(-300)}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
  });
}
