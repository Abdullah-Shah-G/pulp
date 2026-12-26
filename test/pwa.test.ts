import { afterEach, describe, expect, it, vi } from "vitest";
import { registerPwa } from "../src/lib/pwa";

type Listener = () => void;

function createEnvironment(options: { readyState?: DocumentReadyState; controller?: boolean } = {}) {
  const workers = new Map<string, Set<Listener>>();
  const windowListeners = new Map<string, Set<Listener>>();
  const register = vi.fn(() => Promise.resolve());
  const serviceWorker = {
    controller: options.controller ? {} : null,
    addEventListener: vi.fn((type: string, listener: Listener) => {
      const set = workers.get(type) ?? new Set<Listener>();
      set.add(listener);
      workers.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, listener: Listener) => {
      workers.get(type)?.delete(listener);
    }),
    register,
  };
  const windowObject = {
    addEventListener: vi.fn((type: string, listener: Listener) => {
      const set = windowListeners.get(type) ?? new Set<Listener>();
      set.add(listener);
      windowListeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, listener: Listener) => {
      windowListeners.get(type)?.delete(listener);
    }),
  };
  const documentObject = { readyState: options.readyState ?? "loading" };

  vi.stubGlobal("navigator", { serviceWorker });
  vi.stubGlobal("window", windowObject);
  vi.stubGlobal("document", documentObject);

  return {
    register,
    serviceWorker,
    windowObject,
    fireWindow: (type: string) => {
      for (const listener of [...(windowListeners.get(type) ?? [])]) listener();
    },
    fireWorker: (type: string) => {
      for (const listener of [...(workers.get(type) ?? [])]) listener();
    },
    listenerCount: (type: string) => windowListeners.get(type)?.size ?? 0,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("registerPwa", () => {
  it("removes a pending load listener when unmounted before load and never registers", () => {
    vi.stubEnv("PROD", true);
    const env = createEnvironment({ readyState: "loading" });

    const cleanup = registerPwa(vi.fn());
    expect(env.listenerCount("load")).toBe(1);
    cleanup();
    expect(env.listenerCount("load")).toBe(0);

    env.fireWindow("load");
    expect(env.register).not.toHaveBeenCalled();
  });

  it("registers on load and only announces an update when a controller already existed", () => {
    vi.stubEnv("PROD", true);
    const env = createEnvironment({ readyState: "loading", controller: true });
    const onUpdate = vi.fn();

    const cleanup = registerPwa(onUpdate);
    env.fireWindow("load");
    expect(env.register).toHaveBeenCalledWith("/sw.js", { scope: "/" });

    env.fireWorker("controllerchange");
    expect(onUpdate).toHaveBeenCalledTimes(1);

    cleanup();
    env.fireWorker("controllerchange");
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("registers immediately when the document is already complete and ignores a first install", () => {
    vi.stubEnv("PROD", true);
    const env = createEnvironment({ readyState: "complete", controller: false });
    const onUpdate = vi.fn();

    const cleanup = registerPwa(onUpdate);
    expect(env.register).toHaveBeenCalledTimes(1);
    env.fireWorker("controllerchange");
    expect(onUpdate).not.toHaveBeenCalled();
    cleanup();
  });
});
