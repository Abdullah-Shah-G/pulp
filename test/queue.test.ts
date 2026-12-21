import { describe, expect, it } from "vitest";
import { createTaskQueue } from "../src/lib/queue";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createTaskQueue", () => {
  it("runs at most `concurrency` tasks at once, in order", async () => {
    const queue = createTaskQueue(2);
    const started: number[] = [];
    const gates = [deferred(), deferred(), deferred(), deferred()];
    let active = 0;
    let peak = 0;

    const pushes = gates.map((gate, index) =>
      queue.push(async () => {
        started.push(index);
        active += 1;
        peak = Math.max(peak, active);
        await gate.promise;
        active -= 1;
      }),
    );

    await flush();
    expect(started).toEqual([0, 1]);
    expect(queue.active).toBe(2);
    expect(queue.pending).toBe(2);

    gates[0]?.resolve();
    await flush();
    expect(started).toEqual([0, 1, 2]);
    expect(queue.active).toBe(2);
    expect(queue.pending).toBe(1);

    gates[1]?.resolve();
    await flush();
    expect(started).toEqual([0, 1, 2, 3]);

    gates[2]?.resolve();
    gates[3]?.resolve();
    await Promise.all(pushes);

    expect(peak).toBe(2);
    expect(queue.active).toBe(0);
    expect(queue.pending).toBe(0);
  });

  it("drops pending tasks on clearPending without running them", async () => {
    const queue = createTaskQueue(1);
    const gate = deferred();
    const ran: string[] = [];

    const first = queue.push(async () => {
      ran.push("first");
      await gate.promise;
    });
    const second = queue.push(() => {
      ran.push("second");
    });
    const third = queue.push(() => {
      ran.push("third");
    });

    await flush();
    expect(ran).toEqual(["first"]);

    const dropped = queue.clearPending();
    expect(dropped).toBe(2);
    await Promise.all([second, third]);

    gate.resolve();
    await first;
    expect(ran).toEqual(["first"]);
    expect(queue.pending).toBe(0);
    expect(queue.active).toBe(0);
  });

  it("keeps going after a task throws or rejects", async () => {
    const queue = createTaskQueue(1);
    const ran: string[] = [];

    const failing = queue.push(() => {
      throw new Error("sync boom");
    });
    const failingAsync = queue.push(async () => {
      throw new Error("async boom");
    });
    const after = queue.push(() => {
      ran.push("after");
    });

    await expect(failing).resolves.toBeUndefined();
    await expect(failingAsync).resolves.toBeUndefined();
    await after;
    expect(ran).toEqual(["after"]);
  });

  it("treats a concurrency below 1 as 1", async () => {
    const queue = createTaskQueue(0);
    const gate = deferred();
    const started: number[] = [];

    const first = queue.push(async () => {
      started.push(1);
      await gate.promise;
    });
    const second = queue.push(() => {
      started.push(2);
    });

    await flush();
    expect(started).toEqual([1]);
    expect(queue.pending).toBe(1);

    gate.resolve();
    await Promise.all([first, second]);
    expect(started).toEqual([1, 2]);
  });

  it("accepts synchronous tasks and resolves each push", async () => {
    const queue = createTaskQueue(3);
    const ran: number[] = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((value) =>
        queue.push(() => {
          ran.push(value);
        }),
      ),
    );
    expect(ran).toEqual([1, 2, 3, 4, 5]);
    expect(queue.active).toBe(0);
  });
});
