import os from "node:os";

export function defaultConcurrency(): number {
  const cores = os.cpus().length || 1;
  return Math.max(1, Math.min(cores - 1, 6));
}

/**
 * Runs `task` over every item in `items` with at most `concurrency` in
 * flight at once. This is intentionally simple (no worker_threads/child
 * processes) because rule analysis is synchronous CPU-bound AST work — the
 * value of bounding concurrency here is capping memory (parsed ASTs held at
 * once), not true parallel execution. If profiling shows AST work is the
 * bottleneck on very large changesets, this is the seam to swap in a real
 * worker_threads pool without touching call sites.
 */
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R> | R,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await task(items[index] as T, index);
    }
  }

  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker);
  await Promise.all(workers);
  return results;
}
