/**
 * Serializes mutations targeting the same file path to prevent overlapping
 * read-modify-write races against local files or GitHub Contents API.
 */
export class WriteQueue {
  private queues = new Map<string, Promise<unknown>>();

  enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous.then(task, task);

    // Track a swallowed chain so rejected tasks do not emit unhandled rejections
    const tracked = next.then(
      () => undefined,
      () => undefined
    );
    const cleanup = tracked.finally(() => {
      if (this.queues.get(key) === cleanup) {
        this.queues.delete(key);
      }
    });

    this.queues.set(key, cleanup);
    return next;
  }
}
