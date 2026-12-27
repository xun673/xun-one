/* ===== 程序化音效：Web Audio 合成，无音频文件、零依赖 ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});
  var ctx = null;
  var master = null;
  var enabled = true;
  var lastAttack = -1;
  var lastHurt = -1;

  function ensure() {
    if (!enabled) return null;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.16;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    return ctx;
  }

  function envelope(gainNode, t, dur, peak) {
    var g = gainNode.gain;
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(peak, t + 0.008);
    g.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function tone(t, from, to, dur, type, peak) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    envelope(g, t, dur, peak);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(t, dur, from, to, peak, q) {
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q || 0.8;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), t + dur);
    var g = ctx.createGain();
    envelope(g, t, dur, peak);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function play(kind, playerSide) {
    var c = ensure();
    if (!c) return;
    var isAttack = kind === 'attack';
    var prev = isAttack ? lastAttack : lastHurt;
    var t = c.currentTime + 0.01;
    // 多段攻击会在同一帧入队，错开 45ms 避免叠成爆音
    if (t - prev < 0.045) t = prev + 0.045;
    if (isAttack) lastAttack = t; else lastHurt = t;
    var k = 0.92 + Math.random() * 0.16;

    if (kind === 'attack') {
      if (playerSide) {
        noise(t, 0.10, 1900 * k, 420, 0.32, 0.7);
        tone(t, 280 * k, 110, 0.11, 'triangle', 0.18);
      } else {
        noise(t, 0.14, 900 * k, 220, 0.28, 0.7);
        tone(t, 160 * k, 70, 0.16, 'sine', 0.20);
      }
    } else if (kind === 'hurt') {
      if (playerSide) {
        tone(t, 130 * k, 52, 0.20, 'sine', 0.38);
        noise(t, 0.13, 560, 110, 0.26, 0.6);
      } else {
        tone(t, 220 * k, 90, 0.13, 'triangle', 0.16);
        noise(t, 0.09, 1500 * k, 380, 0.24, 0.9);
      }
    }
  }

  STS.Audio = {
    unlock: function () { ensure(); },
    play: play,
    enabled: function () { return enabled; },
    toggle: function () {
      enabled = !enabled;
      lastAttack = -1;
      lastHurt = -1;
      if (!enabled && ctx && ctx.suspend) ctx.suspend();
      return enabled;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
