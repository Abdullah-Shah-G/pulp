export interface TaskQueue {
  /** Queue a task. Resolves when the task has run and settled (or is cancelled). */
  push(task: () => Promise<void> | void): Promise<void>;
  /** Drop every task that has not started yet. Returns how many were dropped. */
  clearPending(): number;
  readonly active: number;
  readonly pending: number;
}

interface Entry {
  start: () => void;
  cancel: () => void;
}

/**
 * A tiny fixed-concurrency task queue. At most `concurrency` tasks run at
 * once, in the order they were pushed. Task errors are swallowed here because
 * each caller is expected to handle its own failures.
 */
export function createTaskQueue(concurrency: number): TaskQueue {
  const limit = Math.max(1, Math.floor(concurrency));
  let active = 0;
  const pending: Entry[] = [];

  function next(): void {
    while (active < limit && pending.length > 0) {
      const entry = pending.shift();
      entry?.start();
    }
  }

  return {
    push(task) {
      return new Promise<void>((resolve) => {
        const entry: Entry = {
          start: () => {
            active += 1;
            Promise.resolve()
              .then(task)
              .catch(() => {
                // Callers translate their own errors into item state.
              })
              .finally(() => {
                active -= 1;
                resolve();
                next();
              });
          },
          cancel: () => resolve(),
        };
        pending.push(entry);
        next();
      });
    },
    clearPending() {
      const dropped = pending.splice(0, pending.length);
      for (const entry of dropped) entry.cancel();
      return dropped.length;
    },
    get active() {
      return active;
    },
    get pending() {
      return pending.length;
    },
  };
}
