import fs from 'node:fs';
import path from 'node:path';

export default async function globalTeardown(): Promise<void> {
  const dir = process.env.NEXUS_E2E_DATA_DIR;
  if (dir && fs.existsSync(dir)) {
    const pidFile = path.join(dir, 'nexus.pid');
    if (fs.existsSync(pidFile)) {
      try {
        const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
        if (Number.isInteger(pid) && pid > 0) {
          process.kill(pid, 'SIGKILL');
        }
      } catch {
        // process may have already exited
      }
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore if Windows holds a brief handle
    }
  }
}
