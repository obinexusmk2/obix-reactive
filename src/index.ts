export type ObixLifecycle = "CREATED" | "UPDATED" | "HALTED" | "DESTROYED";

export type ObixAction<S, Args extends unknown[] = unknown[]> = (
  state: S,
  ...args: Args
) => S;

export type ObixActions<S> = Record<string, ObixAction<S, any[]>>;

export interface ObixComponent<
  S = Record<string, unknown>,
  A extends ObixActions<S> = ObixActions<S>
> {
  name: string;
  state: S;
  actions: A;
  render: (state: S) => string;
  lifecycle?: ObixLifecycle;
  revisions?: S[];
  halt?: () => void;
  resume?: () => void;
  destroy?: () => void;
  undo?: () => void;
  children?: ObixComponent[];
}

export interface ReactiveEventTarget {
  matches?: (selector: string) => boolean;
  closest?: (selector: string) => ReactiveEventTarget | null;
  parentElement?: ReactiveEventTarget | null;
  getAttribute?: (name: string) => string | null;
  dataset?: Record<string, string | undefined>;
  value?: unknown;
  checked?: unknown;
}

export interface ReactiveEvent {
  type: string;
  target?: ReactiveEventTarget | null;
  preventDefault?: () => void;
}

export interface ReactiveContainer {
  innerHTML: string;
  addEventListener?: (
    eventName: string,
    listener: (event: ReactiveEvent) => void
  ) => void;
  removeEventListener?: (
    eventName: string,
    listener: (event: ReactiveEvent) => void
  ) => void;
}

export interface ReactiveDocument {
  getElementById?: (id: string) => ReactiveContainer | null;
  querySelector?: (selector: string) => ReactiveContainer | null;
}

export interface ReactiveChange<S> {
  action: string;
  args: unknown[];
  state: S;
  previousState: S;
  revision: number;
}

export type ReactiveSubscriber<S> = (
  state: S,
  previousState: S,
  change: ReactiveChange<S>
) => void;

export interface ReactiveEventBinding<S> {
  event: string;
  selector: string;
  action: keyof ObixActions<S> | string | ((api: ReactiveController<S>, event: ReactiveEvent, target: ReactiveEventTarget) => void);
  args?:
    | unknown[]
    | ((event: ReactiveEvent, target: ReactiveEventTarget, state: S) => unknown[]);
  preventDefault?: boolean;
}

export interface CreateReactiveOptions<S> {
  initialState?: Partial<S>;
  autoMount?: boolean;
  autoDispatch?: boolean;
  delegateEvents?: string[];
  events?: ReactiveEventBinding<S>[];
  document?: ReactiveDocument;
  onRender?: (html: string, state: S) => void;
  afterRender?: (state: S) => void;
  onError?: (error: unknown) => void;
}

export interface MountOptions<S> {
  events?: ReactiveEventBinding<S>[];
  onRender?: (html: string, state: S) => void;
  afterRender?: (state: S) => void;
}

export interface ReactiveController<S = Record<string, unknown>> {
  readonly state: S;
  readonly lifecycle: ObixLifecycle;
  readonly mounted: boolean;
  readonly container: ReactiveContainer | null;
  mount: (container?: ReactiveContainer | string | null, options?: MountOptions<S>) => ReactiveController<S>;
  hydrate: (container?: ReactiveContainer | string | null, options?: MountOptions<S>) => ReactiveController<S>;
  unmount: () => void;
  dispatch: (actionName: string, ...args: unknown[]) => S;
  subscribe: (listener: ReactiveSubscriber<S>) => () => void;
  getState: () => S;
  getHistory: () => S[];
  render: (state?: S) => string;
  halt: () => void;
  resume: () => void;
  undo: () => S;
  destroy: () => void;
}

const DEFAULT_EVENTS = ["click", "input", "change", "submit"];

function cloneState<S>(state: S): S {
  if (Array.isArray(state)) {
    return [...state] as S;
  }

  if (state && typeof state === "object") {
    return { ...(state as Record<string, unknown>) } as S;
  }

  return state;
}

function mergeInitialState<S>(state: S, overrides?: Partial<S>): S {
  if (!overrides) {
    return cloneState(state);
  }

  if (state && typeof state === "object") {
    return {
      ...(state as Record<string, unknown>),
      ...(overrides as Record<string, unknown>)
    } as S;
  }

  return overrides as S;
}

function getGlobalDocument(): ReactiveDocument | undefined {
  if (typeof document === "undefined") {
    return undefined;
  }

  return document as unknown as ReactiveDocument;
}

function resolveContainer(
  target: ReactiveContainer | string | null | undefined,
  documentRef?: ReactiveDocument
): ReactiveContainer | null {
  if (!target) {
    return null;
  }

  if (typeof target !== "string") {
    return target;
  }

  const doc = documentRef ?? getGlobalDocument();
  if (!doc) {
    throw new Error("[obix-reactive] Cannot resolve a container string without a document.");
  }

  if (target.startsWith("#")) {
    return doc.querySelector?.(target) ?? null;
  }

  return doc.getElementById?.(target) ?? doc.querySelector?.(target) ?? null;
}

function toDatasetKey(attribute: string): string {
  return attribute
    .replace(/^data-/, "")
    .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function readAttribute(target: ReactiveEventTarget, attribute: string): string | undefined {
  const fromAttribute = target.getAttribute?.(attribute);
  if (fromAttribute != null) {
    return fromAttribute;
  }

  const datasetKey = toDatasetKey(attribute);
  return target.dataset?.[datasetKey];
}

function resolveMatchingTarget(
  target: ReactiveEventTarget | null | undefined,
  selector: string
): ReactiveEventTarget | null {
  let current = target ?? null;

  while (current) {
    if (current.matches?.(selector)) {
      return current;
    }

    const closest = current.closest?.(selector);
    if (closest) {
      return closest;
    }

    current = current.parentElement ?? null;
  }

  return null;
}

function resolveActionTarget(
  target: ReactiveEventTarget | null | undefined,
  eventName: string
): { target: ReactiveEventTarget; action: string } | null {
  const attributes = [
    `data-obix-${eventName}`,
    `data-${eventName}-action`,
    "data-obix-action",
    "data-action"
  ];

  let current = target ?? null;

  while (current) {
    for (const attribute of attributes) {
      const action = readAttribute(current, attribute);
      if (action) {
        return { target: current, action };
      }
    }

    current = current.parentElement ?? null;
  }

  return null;
}

function readEventArgs(event: ReactiveEvent, target: ReactiveEventTarget): unknown[] {
  const encodedArgs = readAttribute(target, "data-obix-args");
  if (encodedArgs) {
    try {
      const parsed = JSON.parse(encodedArgs);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [encodedArgs];
    }
  }

  const explicitValue = readAttribute(target, "data-obix-value") ?? readAttribute(target, "data-value");
  if (explicitValue != null) {
    return [explicitValue, event];
  }

  if ((event.type === "input" || event.type === "change") && "value" in target) {
    return [target.value, event];
  }

  if ((event.type === "input" || event.type === "change") && "checked" in target) {
    return [target.checked, event];
  }

  return [event];
}

function reportError(error: unknown, onError?: (error: unknown) => void): void {
  if (onError) {
    onError(error);
    return;
  }

  throw error;
}

export function createReactive<
  S,
  A extends ObixActions<S> = ObixActions<S>
>(
  component: ObixComponent<S, A>,
  container?: ReactiveContainer | string | null,
  options: CreateReactiveOptions<S> = {}
): ReactiveController<S> {
  let currentState = mergeInitialState(component.state, options.initialState);
  const initialState = cloneState(currentState);
  const history: S[] = [currentState];
  const subscribers = new Set<ReactiveSubscriber<S>>();
  const delegatedListeners = new Map<
    string,
    { eventName: string; listener: (event: ReactiveEvent) => void }
  >();
  const customBindings: ReactiveEventBinding<S>[] = [...(options.events ?? [])];

  let currentContainer = resolveContainer(container, options.document);
  let mounted = false;
  let lifecycle: ObixLifecycle = component.lifecycle ?? "CREATED";
  let halted = false;
  let lastHTML = "";
  let pendingChange: ReactiveChange<S> | null = null;

  const notify = (change: ReactiveChange<S>) => {
    subscribers.forEach((subscriber) => {
      try {
        subscriber(change.state, change.previousState, change);
      } catch (error) {
        options.onError?.(error);
      }
    });
  };

  const assertAlive = () => {
    if (lifecycle === "DESTROYED") {
      throw new Error(`[obix-reactive] Component "${component.name}" has been destroyed.`);
    }
  };

  const setLifecycle = (nextLifecycle: ObixLifecycle) => {
    lifecycle = nextLifecycle;
    component.lifecycle = nextLifecycle;
  };

  const commit = (mountOptions?: MountOptions<S>) => {
    if (!currentContainer) {
      return;
    }

    const html = component.render(currentState);
    if (html !== lastHTML) {
      currentContainer.innerHTML = html;
      lastHTML = html;
    }

    options.onRender?.(html, currentState);
    mountOptions?.onRender?.(html, currentState);
    options.afterRender?.(currentState);
    mountOptions?.afterRender?.(currentState);
  };

  const emit = (change: ReactiveChange<S>, mountOptions?: MountOptions<S>) => {
    if (halted) {
      pendingChange = change;
      return;
    }

    if (mounted) {
      commit(mountOptions);
    }

    notify(change);
  };

  const clearDelegatedListeners = (containerToClear = currentContainer) => {
    if (!containerToClear?.removeEventListener) {
      delegatedListeners.clear();
      return;
    }

    delegatedListeners.forEach(({ eventName, listener }) => {
      containerToClear.removeEventListener?.(eventName, listener);
    });
    delegatedListeners.clear();
  };

  const bindCustomEvents = (
    bindings: ReactiveEventBinding<S>[],
    api: ReactiveController<S>
  ) => {
    const grouped = new Map<string, ReactiveEventBinding<S>[]>();
    bindings.forEach((binding) => {
      const existing = grouped.get(binding.event) ?? [];
      existing.push(binding);
      grouped.set(binding.event, existing);
    });

    grouped.forEach((bindingsForEvent, eventName) => {
      const listener = (event: ReactiveEvent) => {
        bindingsForEvent.forEach((binding) => {
          const matchedTarget = resolveMatchingTarget(event.target, binding.selector);
          if (!matchedTarget) {
            return;
          }

          if (binding.preventDefault) {
            event.preventDefault?.();
          }

          if (typeof binding.action === "function") {
            binding.action(api, event, matchedTarget);
            return;
          }

          const args = typeof binding.args === "function"
            ? binding.args(event, matchedTarget, currentState)
            : binding.args ?? [];

          api.dispatch(String(binding.action), ...args);
        });
      };

      currentContainer?.addEventListener?.(eventName, listener);
      delegatedListeners.set(`custom:${eventName}`, { eventName, listener });
    });
  };

  const bindAutoDispatch = (eventNames: string[], api: ReactiveController<S>) => {
    eventNames.forEach((eventName) => {
      const listener = (event: ReactiveEvent) => {
        const match = resolveActionTarget(event.target, event.type);
        if (!match) {
          return;
        }

        const args = readEventArgs(event, match.target);
        api.dispatch(match.action, ...args);
      };

      currentContainer?.addEventListener?.(eventName, listener);
      delegatedListeners.set(`auto:${eventName}`, { eventName, listener });
    });
  };

  const doMount = (
    target: ReactiveContainer | string | null | undefined,
    mountOptions: MountOptions<S> | undefined,
    hydrateOnly: boolean,
    api: ReactiveController<S>
  ) => {
    assertAlive();

    const resolved = resolveContainer(target, options.document);
    if (resolved && resolved !== currentContainer) {
      clearDelegatedListeners(currentContainer);
      currentContainer = resolved;
    } else {
      clearDelegatedListeners();
    }

    if (!currentContainer) {
      throw new Error(`[obix-reactive] No mount container provided for component "${component.name}".`);
    }

    mounted = true;

    if (options.autoDispatch !== false) {
      bindAutoDispatch(options.delegateEvents ?? DEFAULT_EVENTS, api);
    }

    bindCustomEvents([...customBindings, ...(mountOptions?.events ?? [])], api);

    if (!hydrateOnly) {
      commit(mountOptions);
    } else {
      lastHTML = currentContainer.innerHTML;
    }

    return api;
  };

  const api: ReactiveController<S> = {
    get state() {
      return currentState;
    },
    get lifecycle() {
      return lifecycle;
    },
    get mounted() {
      return mounted;
    },
    get container() {
      return currentContainer;
    },
    mount: (target?: ReactiveContainer | string | null, mountOptions?: MountOptions<S>) =>
      doMount(target ?? currentContainer, mountOptions, false, api),
    hydrate: (target?: ReactiveContainer | string | null, mountOptions?: MountOptions<S>) =>
      doMount(target ?? currentContainer, mountOptions, true, api),
    unmount: () => {
      clearDelegatedListeners();
      mounted = false;
    },
    dispatch: (actionName: string, ...args: unknown[]) => {
      assertAlive();

      const action = component.actions[actionName];
      if (typeof action !== "function") {
        throw new Error(`[obix-reactive] Action "${actionName}" not found on component "${component.name}".`);
      }

      const previousState = currentState;
      const nextState = action(currentState, ...args);
      currentState = nextState === undefined ? previousState : nextState;
      history.push(currentState);
      component.revisions?.push(currentState);
      setLifecycle("UPDATED");

      const change: ReactiveChange<S> = {
        action: actionName,
        args,
        state: currentState,
        previousState,
        revision: history.length - 1
      };

      emit(change);
      return currentState;
    },
    subscribe: (listener: ReactiveSubscriber<S>) => {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    getState: () => currentState,
    getHistory: () => [...history],
    render: (state?: S) => component.render(state ?? currentState),
    halt: () => {
      if (lifecycle === "DESTROYED") {
        return;
      }

      halted = true;
      setLifecycle("HALTED");
      component.halt?.();
    },
    resume: () => {
      if (lifecycle === "DESTROYED") {
        return;
      }

      halted = false;
      setLifecycle("UPDATED");
      component.resume?.();

      if (pendingChange) {
        const change = pendingChange;
        pendingChange = null;
        emit(change);
      }
    },
    undo: () => {
      assertAlive();

      if (history.length < 2) {
        return currentState;
      }

      const previousState = currentState;
      history.pop();
      currentState = history[history.length - 1] ?? initialState;
      component.undo?.();
      setLifecycle("UPDATED");

      emit({
        action: "undo",
        args: [],
        state: currentState,
        previousState,
        revision: history.length - 1
      });

      return currentState;
    },
    destroy: () => {
      if (lifecycle === "DESTROYED") {
        return;
      }

      clearDelegatedListeners();
      subscribers.clear();
      mounted = false;
      pendingChange = null;
      component.destroy?.();
      setLifecycle("DESTROYED");
    }
  };

  if (currentContainer && options.autoMount !== false) {
    try {
      api.mount(currentContainer);
    } catch (error) {
      reportError(error, options.onError);
    }
  }

  return api;
}

export const mount = createReactive;
