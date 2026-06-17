import { createReactive, type ObixComponent } from "./index";

interface CounterState {
  count: number;
  label: string;
}

class SmokeContainer {
  innerHTML = "";
  private listeners = new Map<string, Set<(event: { type: string; target?: unknown }) => void>>();

  addEventListener(eventName: string, listener: (event: { type: string; target?: unknown }) => void): void {
    const listeners = this.listeners.get(eventName) ?? new Set();
    listeners.add(listener);
    this.listeners.set(eventName, listeners);
  }

  removeEventListener(eventName: string, listener: (event: { type: string; target?: unknown }) => void): void {
    this.listeners.get(eventName)?.delete(listener);
  }
}

const counter: ObixComponent<CounterState> = {
  name: "SmokeCounter",
  state: {
    count: 0,
    label: "Count: 0"
  },
  actions: {
    increment: (state) => {
      const count = state.count + 1;
      return {
        count,
        label: `Count: ${count}`
      };
    }
  },
  render: (state) => `<button data-obix-action="increment">${state.label}</button>`
};

const container = new SmokeContainer();
const reactive = createReactive(counter, container);

reactive.dispatch("increment");

if (reactive.state.count !== 1) {
  throw new Error(`Expected count to be 1, received ${reactive.state.count}.`);
}

if (!container.innerHTML.includes("Count: 1")) {
  throw new Error(`Expected rendered HTML to include Count: 1, received ${container.innerHTML}.`);
}

console.log("obix-reactive smoke check passed");
