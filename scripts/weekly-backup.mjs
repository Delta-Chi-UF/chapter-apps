// Weekly backup outside Cloudflare (Dec 20). Run by Windows Task Scheduler on Zack's desktop every Monday
// ("Delta Chi weekly backup"; it runs at the next chance if the PC was off). Uses this computer's existing
// Cloudflare login (wrangler) and the rclone remote "gdrive" (Google Drive of the exec Gmail, scope drive.file),
// so no keys or tokens are stored anywhere new.
//   1. wrangler d1 export DB --remote --env production  → deltachi-YYYY-MM-DD.sql
//   2. gzip it
//   3. rclone copy to "gdrive:Delta Chi app backups", then delete copies older than 26 weeks
// Run by hand: node scripts/weekly-backup.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const FOLDER = 'gdrive:Delta Chi app backups';
const LOG = path.join(ROOT, '.backup-log.txt');

function log(line) {
  const s = `${new Date().toISOString()} ${line}`;
  console.log(s);
  fs.appendFileSync(LOG, s + '\n');
}

// rclone from PATH, else the copy winget installed.
function rclonePath() {
  try { execFileSync('rclone', ['version'], { stdio: 'ignore' }); return 'rclone'; } catch { /* not on PATH */ }
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    if (!d.startsWith('Rclone.Rclone')) continue;
    for (const sub of fs.readdirSync(path.join(base, d))) {
      const exe = path.join(base, d, sub, 'rclone.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  throw new Error('rclone not found. Install it: winget install Rclone.Rclone');
}

try {
  const day = new Date().toISOString().slice(0, 10);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-backup-'));
  const sql = path.join(tmp, `deltachi-${day}.sql`);
  execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', 'd1', 'export', 'DB', '--remote', '--env', 'production', '--output', sql],
    { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  const size = fs.statSync(sql).size;
  if (size < 1000) throw new Error(`export looks empty (${size} bytes)`);
  const gz = `${sql}.gz`;
  fs.writeFileSync(gz, zlib.gzipSync(fs.readFileSync(sql)));
  const rclone = rclonePath();
  execFileSync(rclone, ['copy', gz, FOLDER], { stdio: 'inherit' });
  execFileSync(rclone, ['delete', FOLDER, '--min-age', '182d'], { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`OK ${path.basename(gz)} (${Math.round(size / 1024)} KB before zipping) uploaded to ${FOLDER}`);
} catch (e) {
  log(`FAILED ${e.message}`);
  process.exit(1);
}
