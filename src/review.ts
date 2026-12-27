import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Task } from './task.ts';

export function reviewStamp(cwd: string) {
  let root = cwd;
  while (!existsSync(join(root, '.git'))) {
    if (dirname(root) === root) return 'non-git';
    root = dirname(root);
  }
  try {
    const status = execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', 'status',
      '--porcelain=v2', '--branch', '--no-ahead-behind', '--no-renames', '--untracked-files=all', '-z'],
      { cwd: root, timeout: 5000, maxBuffer: 8_388_608, stdio: ['ignore', 'pipe', 'ignore'] });
    const hash = createHash('sha256').update(status);
    for (const entry of status.toString().split('\0')) {
      if (!entry || entry.startsWith('# ')) continue;
      // Porcelain v2 puts the path after 1 (untracked), 8 (ordinary) or 10 (unmerged) fields.
      const fields = entry.startsWith('? ') ? 1 : entry.startsWith('1 ') ? 8 : 10;
      const path = join(root, entry.split(' ').slice(fields).join(' '));
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) { hash.update('deleted'); continue; }
      if (stat.isSymbolicLink()) hash.update(readlinkSync(path));
      else if (stat.isFile() && stat.size <= 4_194_304) hash.update(createHash('sha256').update(readFileSync(path)).digest());
      else hash.update(`${stat.ino}:${stat.size}:${stat.mtimeMs}`);
    }
    return hash.digest('hex');
  } catch { throw Error('Cannot verify the reviewed checkout. Check git status before continuing.'); }
}

export function invalidateReviews(task: Task, changed = false) {
  const reviews = task.assignments.filter(a => a.role === 'reviewer' && !a.stale && (!a.outcome || a.outcome === 'completed'));
  if (!reviews.length) return;
  const stamp = changed ? undefined : reviewStamp(task.cwd);
  for (const review of reviews) {
    if (!changed && review.reviewStamp === stamp) continue;
    review.stale = true;
    review.accepted = false;
    if (task.outcome === 'done') task.outcome = 'partial';
  }
  return stamp;
}
