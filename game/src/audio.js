// Web Audio synth only: engine hum, wind, ring chime, touchdown thump, stall warble,
// crash crunch, dusk chime. No audio files. Created lazily on the first user gesture
// (browsers block audio before one); shot mode never creates it.
export function createAudio() {
  let ctx = null, master = null, engineOsc = null, engineGain = null, windGain = null, windSrc = null;
  let muted = false;
  let warbleOsc = null, warbleGain = null;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: sawtooth through a lowpass, pitch follows RPM.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 70;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter).connect(engineGain).connect(master);
      engineOsc.start();
      // Wind: looped noise buffer through a bandpass.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      windSrc = ctx.createBufferSource();
      windSrc.buffer = buf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 700;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter).connect(windGain).connect(master);
      windSrc.start();
      // Stall warble: slow tremolo sine, silent until stalled.
      warbleOsc = ctx.createOscillator();
      warbleOsc.type = 'sine';
      warbleOsc.frequency.value = 6;
      warbleGain = ctx.createGain();
      warbleGain.gain.value = 0;
      const warbleTone = ctx.createOscillator();
      warbleTone.type = 'square';
      warbleTone.frequency.value = 220;
      const warbleToneGain = ctx.createGain();
      warbleToneGain.gain.value = 0.05;
      warbleOsc.connect(warbleGain);
      warbleGain.connect(warbleToneGain.gain);
      warbleTone.connect(warbleToneGain).connect(master);
      warbleOsc.start();
      warbleTone.start();
    } catch {
      ctx = null;
      return false;
    }
    return true;
  }

  function blip(freq, dur, type, vol, when = 0) {
    if (!ctx || muted) return;
    try {
      const t = ctx.currentTime + when;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + dur + 0.05);
    } catch { /* audio is garnish, never fatal */ }
  }

  return {
    unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.5;
    },
    isMuted() { return muted; },
    /** Called every frame: engine pitch follows throttle + speed, wind follows speed. */
    update(throttle, speedKt, stalled) {
      if (!ctx || muted) return;
      try {
        const t = ctx.currentTime;
        engineOsc.frequency.setTargetAtTime(55 + throttle * 75 + speedKt * 0.25, t, 0.1);
        engineGain.gain.setTargetAtTime(0.05 + throttle * 0.06, t, 0.1);
        windGain.gain.setTargetAtTime(Math.min(0.14, speedKt * 0.0009), t, 0.15);
        warbleGain.gain.setTargetAtTime(stalled ? 0.5 : 0, t, 0.1);
      } catch { /* ignore */ }
    },
    ring() { blip(880, 0.18, 'sine', 0.25); blip(1318, 0.3, 'sine', 0.2, 0.09); },
    thump() { blip(90, 0.25, 'sine', 0.4); },
    crash() {
      if (!ctx || muted) return;
      try {
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(160, t);
        o.frequency.exponentialRampToValueAtTime(30, t + 0.7);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.4, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        o.connect(g).connect(master);
        o.start(t); o.stop(t + 0.85);
      } catch { /* ignore */ }
    },
    dusk() { blip(523, 0.5, 'sine', 0.2); blip(784, 0.7, 'sine', 0.18, 0.25); },
    targetCleared() { blip(660, 0.12, 'triangle', 0.25); blip(990, 0.2, 'triangle', 0.22, 0.1); },
  };
}
