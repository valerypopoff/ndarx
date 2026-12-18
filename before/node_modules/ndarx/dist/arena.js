"use strict";
/**
 * Arena memory pool for intermediate array allocations (P3-B).
 *
 * The arena tracks temporary NdArray objects created during a computation scope.
 * Calling `free()` removes JS references synchronously so GC can reclaim memory
 * and run native finalizers sooner.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Arena = exports.activeArenaDepth = void 0;
exports.__setNativeArenaHooks = __setNativeArenaHooks;
exports.currentArena = currentArena;
exports.hasActiveArena = hasActiveArena;
/** Active arena stack used by arena-aware wrappers to auto-register arrays. */
const _arenaStack = [];
/** Public live binding for ultra-cheap hot-path checks. */
exports.activeArenaDepth = 0;
let nativeArenaEnter = null;
let nativeArenaExit = null;
/** Internal: loader wires native arena lifecycle hooks when available. */
function __setNativeArenaHooks(enter, exit) {
    nativeArenaEnter = enter ?? null;
    nativeArenaExit = exit ?? null;
}
class Arena {
    _arrays = new Set();
    _freed = false;
    /** Register one array with this arena. */
    track(arr) {
        if (!this._freed && arr !== null && arr !== undefined) {
            this._arrays.add(arr);
        }
        return arr;
    }
    /** Register many arrays with this arena. */
    trackMany(arrays) {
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
    run(fn_) {
        if (this._freed) {
            throw new Error('Arena has been freed and cannot be reused');
        }
        _arenaStack.push(this);
        exports.activeArenaDepth += 1;
        let nativeScopeActive = false;
        try {
            if (nativeArenaEnter) {
                nativeArenaEnter();
                nativeScopeActive = true;
            }
            const result = fn_();
            if (result !== null &&
                result !== undefined &&
                typeof result.then === 'function') {
                throw new Error('Arena.run() does not support async callbacks');
            }
            return result;
        }
        finally {
            if (nativeScopeActive && nativeArenaExit) {
                nativeArenaExit();
            }
            _arenaStack.pop();
            exports.activeArenaDepth -= 1;
        }
    }
    /**
     * Drop references to all tracked arrays.
     * This does not force immediate native deallocation; GC/finalizers do that.
     */
    free() {
        if (this._freed)
            return;
        this._arrays.clear();
        this._freed = true;
    }
    /** Number of arrays currently tracked. */
    get size() {
        return this._arrays.size;
    }
    /** Whether this arena has been freed. */
    get isFreed() {
        return this._freed;
    }
}
exports.Arena = Arena;
/** Return the currently active arena, if any. */
function currentArena() {
    return _arenaStack.length > 0 ? _arenaStack[_arenaStack.length - 1] : null;
}
/** Fast check used in hot paths to skip tracking work when no arena is active. */
function hasActiveArena() {
    return exports.activeArenaDepth > 0;
}
//# sourceMappingURL=arena.js.map