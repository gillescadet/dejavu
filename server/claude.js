import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const LOCAL = path.join(homedir(), '.local/bin/claude');
const COMMAND = existsSync(LOCAL) ? LOCAL : 'claude';

// Asks a model through the Claude login already on this Mac. The flags strip everything a
// coding session would load, which keeps an answer from the fast model near one second.
export function askClaude({ model, system, prompt, schema, timeoutMs = 20_000 }) {
  const args = [
    '-p', '--model', model, '--system-prompt', system, '--tools', '', '--strict-mcp-config',
    '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
  ];
  if (schema) args.push('--output-format', 'json', '--json-schema', JSON.stringify(schema));

  const { ELEVENLABS_API_KEY, ...env } = process.env;
  return new Promise((resolve, reject) => {
    // Run from a neutral folder, so that no project file ends up in the context.
    const child = spawn(COMMAND, args, { cwd: tmpdir(), env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${model} did not answer within ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout.on('data', (data) => { out += data; });
    child.stderr.on('data', (data) => { err += data; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude stopped with code ${code}: ${(err || out).trim().slice(0, 300)}`));
      if (!schema) return resolve(out.trim());
      try {
        const reply = JSON.parse(out);
        if (reply.is_error || !reply.structured_output) throw new Error(String(reply.result).slice(0, 300));
        resolve(reply.structured_output);
      } catch (error) {
        reject(new Error(`${model} gave an unusable answer: ${error.message}`));
      }
    });
    child.stdin.on('error', () => {}); // the process may exit before reading
    child.stdin.end(prompt);
  });
}
