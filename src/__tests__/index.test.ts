import { describe, expect, it, vi } from "vitest";
import { createReactive, type ObixComponent, type ReactiveEvent } from "../index";

interface CounterState {
  count: number;
  label: string;
  paused: boolean;
}

const createCounter = (): ObixComponent<CounterState> => ({
  name: "Counter",
  state: {
    count: 0,
    label: "Count: 0",
    paused: false
  },
  actions: {
    increment: (state) => {
      const count = state.count + 1;
      return { ...state, count, label: `Count: ${count}` };
    },
    setLabel: (state, label: string) => ({ ...state, label }),
    setPaused: (state, paused: boolean) => ({ ...state, paused })
  },
  render: (state) =>
    `<button data-obix-action="increment">${state.label}</button>`,
  lifecycle: "CREATED",
  revisions: []
});

class MockTarget {
  parentElement: MockTarget | null;
  dataset: Record<string, string | undefined>;
  value?: unknown;
  checked?: unknown;

  constructor(
    private selectors: string[] = [],
    dataset: Record<string, string | undefined> = {},
    parentElement: MockTarget | null = null
  ) {
    this.dataset = dataset;
    this.parentElement = parentElement;
  }

  matches(selector: string): boolean {
    return this.selectors.includes(selector);
  }

  getAttribute(name: string): string | null {
    const key = name
      .replace(/^data-/, "")
      .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return this.dataset[key] ?? null;
  }
}

class MockContainer {
  innerHTML = "";
  listeners = new Map<string, Set<(event: ReactiveEvent) => void>>();

  addEventListener(eventName: string, listener: (event: ReactiveEvent) => void): void {
    const listeners = this.listeners.get(eventName) ?? new Set();
    listeners.add(listener);
    this.listeners.set(eventName, listeners);
  }

  removeEventListener(eventName: string, listener: (event: ReactiveEvent) => void): void {
    this.listeners.get(eventName)?.delete(listener);
  }

  emit(eventName: string, target: MockTarget): void {
    this.listeners.get(eventName)?.forEach((listener) => {
      listener({ type: eventName, target });
    });
  }

  listenerCount(eventName: string): number {
    return this.listeners.get(eventName)?.size ?? 0;
  }
}

describe("createReactive()", () => {
  it("mounts immediately when a container is provided", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);

    expect(reactive.mounted).toBe(true);
    expect(container.innerHTML).toContain("Count: 0");
  });

  it("dispatches an action and re-renders automatically", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);

    reactive.dispatch("increment");

    expect(reactive.state.count).toBe(1);
    expect(container.innerHTML).toContain("Count: 1");
  });

  it("notifies subscribers with current and previous state", () => {
    const reactive = createReactive(createCounter(), null);
    const subscriber = vi.fn();
    const unsubscribe = reactive.subscribe(subscriber);

    reactive.dispatch("increment");
    unsubscribe();
    reactive.dispatch("increment");

    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(subscriber).toHaveBeenCalledWith(
      expect.objectContaining({ count: 1 }),
      expect.objectContaining({ count: 0 }),
      expect.objectContaining({ action: "increment", revision: 1 })
    );
  });

  it("uses delegated events without reattaching listeners per render", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);
    const target = new MockTarget([], { obixAction: "increment" });

    container.emit("click", target);
    container.emit("click", target);

    expect(container.listenerCount("click")).toBe(1);
    expect(reactive.state.count).toBe(2);
    expect(container.innerHTML).toContain("Count: 2");
  });

  it("supports explicit mount event bindings", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container, {
      autoDispatch: false,
      events: [
        {
          event: "click",
          selector: "[data-save]",
          action: "setLabel",
          args: ["Saved"]
        }
      ]
    });

    container.emit("click", new MockTarget(["[data-save]"]));

    expect(reactive.state.label).toBe("Saved");
    expect(container.innerHTML).toContain("Saved");
  });

  it("halts rendering until resume flushes the latest state", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);

    reactive.halt();
    reactive.dispatch("increment");

    expect(reactive.state.count).toBe(1);
    expect(container.innerHTML).toContain("Count: 0");

    reactive.resume();

    expect(container.innerHTML).toContain("Count: 1");
  });

  it("can undo to the previous revision", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);

    reactive.dispatch("increment");
    reactive.dispatch("increment");
    reactive.undo();

    expect(reactive.state.count).toBe(1);
    expect(reactive.getHistory()).toHaveLength(2);
    expect(container.innerHTML).toContain("Count: 1");
  });

  it("unmounts delegated listeners and stops DOM updates", () => {
    const container = new MockContainer();
    const reactive = createReactive(createCounter(), container);

    reactive.unmount();
    reactive.dispatch("increment");

    expect(container.listenerCount("click")).toBe(0);
    expect(container.innerHTML).toContain("Count: 0");
  });

  it("throws when dispatching an unknown action", () => {
    const reactive = createReactive(createCounter(), null);

    expect(() => reactive.dispatch("missing")).toThrow(
      'Action "missing" not found'
    );
  });
});
