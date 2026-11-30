import { resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
export const repository = resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
export const runRoot = resolve(homedir(), '.cache/smart-ams-perf');

export function parseOptions(args) {
  const options = { scenario: 'diagnostic', classes: 2, students: 10, durationMs: 10000 };
  const seen = new Set();
  for (const arg of args) {
    const match = /^--(scenario|output|volume|diagnostics)=(.+)$/.exec(arg);
    if (!match || seen.has(match[1])) throw new Error('Invalid harness option');
    seen.add(match[1]);
    if (match[1] === 'scenario') {
      if (!['diagnostic', 'classroom'].includes(match[2])) throw new Error('Unknown synthetic scenario');
      if (match[2] === 'classroom') Object.assign(options, { scenario: 'classroom', classes: 20, students: 50 });
    } else if (match[1] === 'volume') {
      if (match[2] !== 'baseline') throw new Error('Unknown fixture volume');
      options.volume = 'baseline';
    } else if (match[1] === 'diagnostics') {
      if (match[2] !== 'student-lectures') throw new Error('Unknown query diagnostics');
      options.diagnostics = match[2];
    } else {
      const path = resolve(match[2]);
      const artifactRoot = resolve(repository, 'artifacts') + '/';
      if (!isAbsolute(match[2]) || (path.startsWith(repository + '/') && !path.startsWith(artifactRoot))) {
        throw new Error('Output must be outside the repository or inside ignored artifacts/');
      }
      options.output = path;
    }
  }
  if (options.volume && (!seen.has('scenario') || options.scenario !== 'classroom')) {
    throw new Error('Baseline volume requires explicit classroom scenario');
  }
  return options;
}

export function childEnvironment({ uri, directory, origin, key }, inherited = process.env) {
  return { PATH: inherited.PATH || '/usr/bin:/bin', NODE_ENV: 'test', PORT: '0',
    MONGODB_URI: uri, DOTENV_CONFIG_PATH: resolve(directory, 'absent.env'), DOTENV_CONFIG_QUIET: 'true',
    APP_ORIGIN: origin, CORS_ORIGINS: origin, TRUST_PROXY: '',
    QR_ACTIVE_KEY_ID: 'local_perf', QR_SIGNING_KEYS: JSON.stringify({ local_perf: key }),
    ATTENDANCE_OVERRIDES_ENABLED: 'false' };
}
