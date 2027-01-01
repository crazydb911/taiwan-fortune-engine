'use strict';
/**
 * Lightweight bounded in-memory LRU cache & concurrency limiter.
 * Protects Synology NAS CPU/RAM when public LINE / web traffic spikes:
 * identical calendar/almanac/hours queries hit RAM in <1ms instead of spawning Python.
 */

class LruCache {
  constructor({ maxEntries = 300, ttlMs = 6 * 3600 * 1000 } = {}) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      this.misses++;
      return undefined;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    this.hits++;
    return entry.value;
  }

  set(key, value, customTtlMs) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, {
      value,
      expiresAt: Date.now() + (customTtlMs || this.ttlMs),
    });
    if (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    return value;
  }

  stats() {
    return {
      size: this.map.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

class Semaphore {
  constructor(maxConcurrent = 2, maxQueue = 16) {
    this.maxConcurrent = maxConcurrent;
    this.maxQueue = maxQueue;
    this.active = 0;
    this.queue = [];
  }

  acquire() {
    if (this.active < this.maxConcurrent) {
      this.active++;
      return Promise.resolve(() => this._release());
    }
    if (this.queue.length >= this.maxQueue) {
      return Promise.reject(new Error('目前查詢人數較多，請稍候幾秒再試'));
    }
    return new Promise((resolve) => {
      this.queue.push(resolve);
    }).then(() => () => this._release());
  }

  _release() {
    this.active = Math.max(0, this.active - 1);
    if (this.queue.length > 0 && this.active < this.maxConcurrent) {
      this.active++;
      const next = this.queue.shift();
      next();
    }
  }

  stats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
    };
  }
}

module.exports = { LruCache, Semaphore };
