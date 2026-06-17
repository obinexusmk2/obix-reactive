const DEFAULT_EVENTS = ["click", "input", "change", "submit"];
function cloneState(state) {
    if (Array.isArray(state)) {
        return [...state];
    }
    if (state && typeof state === "object") {
        return { ...state };
    }
    return state;
}
function mergeInitialState(state, overrides) {
    if (!overrides) {
        return cloneState(state);
    }
    if (state && typeof state === "object") {
        return {
            ...state,
            ...overrides
        };
    }
    return overrides;
}
function getGlobalDocument() {
    if (typeof document === "undefined") {
        return undefined;
    }
    return document;
}
function resolveContainer(target, documentRef) {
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
function toDatasetKey(attribute) {
    return attribute
        .replace(/^data-/, "")
        .replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}
function readAttribute(target, attribute) {
    const fromAttribute = target.getAttribute?.(attribute);
    if (fromAttribute != null) {
        return fromAttribute;
    }
    const datasetKey = toDatasetKey(attribute);
    return target.dataset?.[datasetKey];
}
function resolveMatchingTarget(target, selector) {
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
function resolveActionTarget(target, eventName) {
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
function readEventArgs(event, target) {
    const encodedArgs = readAttribute(target, "data-obix-args");
    if (encodedArgs) {
        try {
            const parsed = JSON.parse(encodedArgs);
            return Array.isArray(parsed) ? parsed : [parsed];
        }
        catch {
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
function reportError(error, onError) {
    if (onError) {
        onError(error);
        return;
    }
    throw error;
}
export function createReactive(component, container, options = {}) {
    let currentState = mergeInitialState(component.state, options.initialState);
    const initialState = cloneState(currentState);
    const history = [currentState];
    const subscribers = new Set();
    const delegatedListeners = new Map();
    const customBindings = [...(options.events ?? [])];
    let currentContainer = resolveContainer(container, options.document);
    let mounted = false;
    let lifecycle = component.lifecycle ?? "CREATED";
    let halted = false;
    let lastHTML = "";
    let pendingChange = null;
    const notify = (change) => {
        subscribers.forEach((subscriber) => {
            try {
                subscriber(change.state, change.previousState, change);
            }
            catch (error) {
                options.onError?.(error);
            }
        });
    };
    const assertAlive = () => {
        if (lifecycle === "DESTROYED") {
            throw new Error(`[obix-reactive] Component "${component.name}" has been destroyed.`);
        }
    };
    const setLifecycle = (nextLifecycle) => {
        lifecycle = nextLifecycle;
        component.lifecycle = nextLifecycle;
    };
    const commit = (mountOptions) => {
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
    const emit = (change, mountOptions) => {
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
    const bindCustomEvents = (bindings, api) => {
        const grouped = new Map();
        bindings.forEach((binding) => {
            const existing = grouped.get(binding.event) ?? [];
            existing.push(binding);
            grouped.set(binding.event, existing);
        });
        grouped.forEach((bindingsForEvent, eventName) => {
            const listener = (event) => {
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
    const bindAutoDispatch = (eventNames, api) => {
        eventNames.forEach((eventName) => {
            const listener = (event) => {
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
    const doMount = (target, mountOptions, hydrateOnly, api) => {
        assertAlive();
        const resolved = resolveContainer(target, options.document);
        if (resolved && resolved !== currentContainer) {
            clearDelegatedListeners(currentContainer);
            currentContainer = resolved;
        }
        else {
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
        }
        else {
            lastHTML = currentContainer.innerHTML;
        }
        return api;
    };
    const api = {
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
        mount: (target, mountOptions) => doMount(target ?? currentContainer, mountOptions, false, api),
        hydrate: (target, mountOptions) => doMount(target ?? currentContainer, mountOptions, true, api),
        unmount: () => {
            clearDelegatedListeners();
            mounted = false;
        },
        dispatch: (actionName, ...args) => {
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
            const change = {
                action: actionName,
                args,
                state: currentState,
                previousState,
                revision: history.length - 1
            };
            emit(change);
            return currentState;
        },
        subscribe: (listener) => {
            subscribers.add(listener);
            return () => {
                subscribers.delete(listener);
            };
        },
        getState: () => currentState,
        getHistory: () => [...history],
        render: (state) => component.render(state ?? currentState),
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
        }
        catch (error) {
            reportError(error, options.onError);
        }
    }
    return api;
}
export const mount = createReactive;
//# sourceMappingURL=index.js.map