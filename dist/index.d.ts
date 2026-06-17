export type ObixLifecycle = "CREATED" | "UPDATED" | "HALTED" | "DESTROYED";
export type ObixAction<S, Args extends unknown[] = unknown[]> = (state: S, ...args: Args) => S;
export type ObixActions<S> = Record<string, ObixAction<S, any[]>>;
export interface ObixComponent<S = Record<string, unknown>, A extends ObixActions<S> = ObixActions<S>> {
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
    addEventListener?: (eventName: string, listener: (event: ReactiveEvent) => void) => void;
    removeEventListener?: (eventName: string, listener: (event: ReactiveEvent) => void) => void;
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
export type ReactiveSubscriber<S> = (state: S, previousState: S, change: ReactiveChange<S>) => void;
export interface ReactiveEventBinding<S> {
    event: string;
    selector: string;
    action: keyof ObixActions<S> | string | ((api: ReactiveController<S>, event: ReactiveEvent, target: ReactiveEventTarget) => void);
    args?: unknown[] | ((event: ReactiveEvent, target: ReactiveEventTarget, state: S) => unknown[]);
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
export declare function createReactive<S, A extends ObixActions<S> = ObixActions<S>>(component: ObixComponent<S, A>, container?: ReactiveContainer | string | null, options?: CreateReactiveOptions<S>): ReactiveController<S>;
export declare const mount: typeof createReactive;
//# sourceMappingURL=index.d.ts.map