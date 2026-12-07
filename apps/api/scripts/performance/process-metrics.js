import { readFile } from 'node:fs/promises';
// Callers only supply PIDs returned by their owned fork/factory, never CLI input.
export async function processMetrics(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return { available: false, reason: 'owned PID unavailable' };
  try {
    const [stat, status, io] = await Promise.all([
      readFile(`/proc/${pid}/stat`, 'utf8'), readFile(`/proc/${pid}/status`, 'utf8'),
      readFile(`/proc/${pid}/io`, 'utf8').catch(() => null),
    ]);
    const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
    const value = (text, name) => Number(text?.match(new RegExp('^' + name + ':\\s+(\\d+)', 'm'))?.[1] ?? NaN);
    const nullable = number => Number.isFinite(number) ? number : null;
    return { available: true, cpuUserTicks: Number(fields[11]), cpuSystemTicks: Number(fields[12]),
      rssBytes: nullable(value(status, 'VmRSS') * 1024), readBytes: nullable(value(io, 'read_bytes')),
      writeBytes: nullable(value(io, 'write_bytes')), ioAvailable: io !== null };
  } catch { return { available: false, reason: 'owned process exited or procfs unavailable' }; }
}
