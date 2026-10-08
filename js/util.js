/* ===== 通用工具 ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});

  // mulberry32：可复现随机数
  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, min, max) { return min + Math.floor(rng() * (max - min + 1)); }
  function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
  function chance(rng, p) { return rng() < p; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function shuffle(rng, arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // 从数组中随机取 n 个不重复元素
  function sample(rng, arr, n) {
    return shuffle(rng, arr).slice(0, Math.min(n, arr.length));
  }

  // 按权重随机：list 元素需含 weight
  function weighted(rng, list) {
    var total = 0, i;
    for (i = 0; i < list.length; i++) total += (list[i].weight || 1);
    var r = rng() * total;
    for (i = 0; i < list.length; i++) {
      r -= (list[i].weight || 1);
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  function hashSeed(str) {
    var h = 2166136261;
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  STS.util = {
    makeRng: makeRng, randInt: randInt, pick: pick, chance: chance,
    clamp: clamp, shuffle: shuffle, sample: sample, weighted: weighted, hashSeed: hashSeed
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = STS.util;
})(typeof window !== 'undefined' ? window : globalThis);
