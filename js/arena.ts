/**
 * Arena memory pool for intermediate array allocations (P3-B).
 *
 * The arena tracks temporary NdArray objects created during a computation scope.
 * Calling `free()` removes JS references synchronously so GC can reclaim memory
 * and run native finalizers sooner.
 */

// Keep this module independent from bindings to avoid circular imports.
type NdArrayLike = unknown;

/** Active arena stack used by arena-aware wrappers to auto-register arrays. */
const _arenaStack: Arena[] = [];

/** Public live binding for ultra-cheap hot-path checks. */
export let activeArenaDepth = 0;

let nativeArenaEnter: (() => void) | null = null;
let nativeArenaExit: (() => void) | null = null;

/** Internal: loader wires native arena lifecycle hooks when available. */
export function __setNativeArenaHooks(
  enter?: (() => void) | null,
  exit?: (() => void) | null,
): void {
  nativeArenaEnter = enter ?? null;
  nativeArenaExit = exit ?? null;
}

export class Arena {
  private _arrays: Set<NdArrayLike> = new Set();
  private _freed = false;

  /** Register one array with this arena. */
  track<T>(arr: T): T {
    if (!this._freed && arr !== null && arr !== undefined) {
      this._arrays.add(arr);
    }
    return arr;
  }

  /** Register many arrays with this arena. */
  trackMany<T>(arrays: Iterable<T>): Iterable<T> {
    for (const arr of arrays) {
      this.track(arr);
    }
    return arrays;
  }

  /**
   * Execute `fn_` with this arena active.
   * Wrappers can call `currentArena()` and auto-register created arrays.
   *
   * Note: `run()` is synchronous only. Async callbacks would lose tracking
   * across await boundaries because the arena stack is process-global.
   */
  run<T>(fn_: () => T): T {
    if (this._freed) {
      throw new Error('Arena has been freed and cannot be reused');
    }
    _arenaStack.push(this);
    activeArenaDepth += 1;
    let nativeScopeActive = false;
    try {
      if (nativeArenaEnter) {
        nativeArenaEnter();
        nativeScopeActive = true;
      }
      const result = fn_();
      if (
        result !== null &&
        result !== undefined &&
        typeof (result as { then?: unknown }).then === 'function'
      ) {
        throw new Error('Arena.run() does not support async callbacks');
      }
      return result;
    } finally {
      if (nativeScopeActive && nativeArenaExit) {
        nativeArenaExit();
      }
      _arenaStack.pop();
      activeArenaDepth -= 1;
    }
  }

  /**
   * Drop references to all tracked arrays.
   * This does not force immediate native deallocation; GC/finalizers do that.
   */
  free(): void {
    if (this._freed) return;
    this._arrays.clear();
    this._freed = true;
  }

  /** Number of arrays currently tracked. */
  get size(): number {
    return this._arrays.size;
  }

  /** Whether this arena has been freed. */
  get isFreed(): boolean {
    return this._freed;
  }
}

/** Return the currently active arena, if any. */
export function currentArena(): Arena | null {
  return _arenaStack.length > 0 ? _arenaStack[_arenaStack.length - 1] : null;
}

/** Fast check used in hot paths to skip tracking work when no arena is active. */
export function hasActiveArena(): boolean {
  return activeArenaDepth > 0;
}
