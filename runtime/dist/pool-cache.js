"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BoundedPoolCache = void 0;
class BoundedPoolCache {
    maxSize;
    map = new Map();
    constructor(maxSize) {
        this.maxSize = maxSize;
    }
    get(key) {
        const value = this.map.get(key);
        if (value === undefined)
            return undefined;
        // Refresh recency for LRU behavior.
        this.map.delete(key);
        this.map.set(key, value);
        return value;
    }
    set(key, value) {
        if (this.map.has(key))
            this.map.delete(key);
        this.map.set(key, value);
        if (this.map.size > this.maxSize) {
            const first = this.map.keys().next().value;
            if (first !== undefined)
                this.map.delete(first);
        }
    }
}
exports.BoundedPoolCache = BoundedPoolCache;
//# sourceMappingURL=pool-cache.js.map