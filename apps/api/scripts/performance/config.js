import { resolve, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { assertBaselineSpace } from './volume.js';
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

// Recovery intentionally has one opt-in, with no target, archive, output or sizing knobs.
export function parseRecoveryOptions(args) {
  if (!args.length) return { classes: 2, students: 10 };
  if (args.length === 1 && args[0] === '--volume=baseline') return { classes: 20, students: 50, volume: 'baseline' };
  throw new Error('Invalid recovery option');
}
export function assertRecoverySpace(stats, stage) {
  const remaining = { source: 3, capture: 2, target: 1 }[stage];
  if (!remaining) throw new Error('Unknown recovery storage stage');
  const bytes = assertBaselineSpace(stats);
  // Conservative fixed 5 GiB per artifact: two owned databases plus canonical EJSON archive.
  if (bytes < remaining * 5 * 1024 ** 3) throw new Error('Insufficient free disk for full recovery');
  return bytes;
}

// Native fixture client only. Socket inactivity exceeds the unchanged 120s audit bound.
export function fixtureClientLimits({ recovery = false, volume } = {}) {
  return { maxPoolSize: 5, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000, waitQueueTimeoutMS: 1000,
    socketTimeoutMS: recovery ? (volume === 'baseline' ? 125000 : 10000) : 150000 };
}
