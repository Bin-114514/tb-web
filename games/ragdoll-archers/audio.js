// Procedural Web Audio API sound effects (zero external assets).

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.enabled = true;
    this.muted = false;
    this.lastDrawStep = -1;
    this.lastChainsawAt = 0;
    this.lastLaserAt = 0;
  }

  unlock() {
    if (!this.enabled || this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-16, this.ctx.currentTime);
      comp.knee.setValueAtTime(18, this.ctx.currentTime);
      comp.ratio.setValueAtTime(6, this.ctx.currentTime);
      comp.attack.setValueAtTime(0.004, this.ctx.currentTime);
      comp.release.setValueAtTime(0.14, this.ctx.currentTime);

      this.master = this.ctx.createGain();
      this.master.gain.setValueAtTime(0.85, this.ctx.currentTime);
      this.master.connect(comp).connect(this.ctx.destination);

      const length = Math.floor(this.ctx.sampleRate * 0.8);
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      try {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this.muted = !this.enabled;
    if (this.master && this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setValueAtTime(this.enabled ? 0.85 : 0.0001, t);
    }
  }

  setMuted(m) {
    this.setEnabled(!m);
  }

  resetDraw() {
    this.lastDrawStep = -1;
  }

  _ready() {
    if (!this.enabled || this.muted) return false;
    if (!this.ctx || this.ctx.state !== 'running') return false;
    return true;
  }

  _out() {
    return this.master || this.ctx.destination;
  }

  _tone(type, f0, f1, dur, vol, delay = 0, attack = 0.006) {
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(attack, dur * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this._out());
    osc.start(t);
    osc.stop(t + dur + 0.025);
  }

  _noise(filterType, f0, f1, dur, vol, delay = 0, q = 1) {
    if (!this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(30, f0), t);
    if (f1 !== f0) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    }
    filter.Q.setValueAtTime(q, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.min(0.008, dur * 0.35));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this._out());
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  playBowCreak(power = 0) {
    if (!this._ready()) return;
    const thresholds = [0.2, 0.42, 0.65, 0.85, 0.98];
    let step = -1;
    for (let i = 0; i < thresholds.length; i++) {
      if (power >= thresholds[i]) step = i;
    }
    if (step > this.lastDrawStep) {
      this.lastDrawStep = step;
      const base = 115 + step * 32;
      this._tone('sawtooth', base, base * 0.82, 0.045, 0.03 + step * 0.004, 0, 0.005);
      this._noise('bandpass', 520 + step * 180, 420 + step * 140, 0.04, 0.025, 0, 3.2);
    }
  }

  playWeakRelease() {
    if (!this._ready()) return;
    this.lastDrawStep = -1;
    this._tone('triangle', 145, 78, 0.14, 0.09, 0, 0.006);
    this._noise('bandpass', 720, 380, 0.1, 0.045, 0, 1.8);
  }

  playDrawCancel() {
    if (!this._ready()) return;
    this.lastDrawStep = -1;
    this._tone('sine', 190, 125, 0.08, 0.045, 0, 0.008);
    this._noise('lowpass', 620, 320, 0.06, 0.025, 0, 1.2);
  }

  playShoot(arrowId = 'default') {
    if (!this._ready()) return;
    this.lastDrawStep = -1;

    if (arrowId === 'shot') {
      this._tone('sawtooth', 190, 58, 0.14, 0.14);
      this._noise('bandpass', 1800, 620, 0.18, 0.15, 0, 0.9);
      [0.02, 0.055].forEach((d, idx) => {
        this._tone('triangle', 260 + idx * 45, 95, 0.09, 0.08, d);
        this._noise('highpass', 1600, 900, 0.07, 0.06, d, 1.2);
      });
      return;
    }

    if (arrowId === 'laser') {
      this._tone('sawtooth', 1240, 290, 0.22, 0.12);
      this._tone('square', 820, 210, 0.18, 0.06, 0.01);
      this._noise('bandpass', 3200, 1100, 0.14, 0.06, 0, 2.2);
      return;
    }

    if (arrowId === 'axe' || arrowId === 'mace') {
      this._tone('triangle', 145, 52, 0.2, 0.17);
      this._noise('lowpass', 920, 340, 0.18, 0.12, 0, 1.0);
      return;
    }

    if (arrowId === 'tnt') {
      this._tone('triangle', 185, 65, 0.17, 0.15);
      this._noise('bandpass', 2400, 1400, 0.16, 0.07, 0.02, 1.4);
      return;
    }

    if (arrowId === 'chainsaw') {
      this._tone('sawtooth', 140, 92, 0.18, 0.11);
      this._noise('bandpass', 1200, 700, 0.16, 0.09, 0, 1.8);
      return;
    }

    if (arrowId === 'electro') {
      this._tone('triangle', 260, 88, 0.14, 0.13);
      this._tone('square', 920, 440, 0.08, 0.045, 0.01);
      this._noise('highpass', 2600, 1400, 0.11, 0.07, 0, 1.5);
      return;
    }

    if (arrowId === 'vampire') {
      this._tone('triangle', 235, 76, 0.15, 0.13);
      this._tone('sine', 420, 620, 0.13, 0.06, 0.015);
      this._noise('bandpass', 1500, 950, 0.11, 0.06, 0, 1.4);
      return;
    }

    if (arrowId === 'magnet') {
      this._tone('triangle', 220, 90, 0.15, 0.12);
      this._tone('sine', 300, 560, 0.14, 0.055, 0.01);
      this._noise('bandpass', 1100, 1600, 0.1, 0.05, 0, 2.5);
      return;
    }

    if (arrowId === 'balloon') {
      this._tone('sine', 290, 130, 0.12, 0.11);
      this._noise('bandpass', 1800, 2400, 0.09, 0.045, 0, 2.0);
      return;
    }

    if (arrowId === 'siege_bolt') {
      this._tone('sawtooth', 120, 42, 0.24, 0.2);
      this._tone('triangle', 240, 68, 0.19, 0.14, 0.01);
      this._noise('lowpass', 780, 260, 0.22, 0.16, 0, 1.1);
      return;
    }

    if (arrowId === 'cracker') {
      this._tone('triangle', 210, 82, 0.16, 0.14);
      this._noise('bandpass', 2200, 1300, 0.15, 0.08, 0.015, 1.6);
      return;
    }

    if (arrowId === 'poison') {
      this._tone('triangle', 210, 74, 0.14, 0.13);
      this._noise('bandpass', 1900, 950, 0.14, 0.07, 0, 1.8);
      return;
    }

    // default bow twang + arrow whoosh
    this._tone('triangle', 235, 72, 0.14, 0.14);
    this._noise('bandpass', 1550, 820, 0.12, 0.08, 0, 1.2);
  }

  playBowBlock() {
    if (!this._ready()) return;
    this._tone('triangle', 540, 260, 0.09, 0.14);
    this._tone('sine', 1320, 880, 0.11, 0.09, 0.006);
    this._noise('highpass', 2400, 1200, 0.06, 0.09, 0, 2.4);
  }

  playShieldBlock() {
    if (!this._ready()) return;
    this._tone('triangle', 760, 320, 0.13, 0.18);
    this._tone('sine', 1520, 980, 0.16, 0.11, 0.004);
    this._noise('bandpass', 2600, 1200, 0.09, 0.12, 0, 2.6);
  }

  playSniperLock() {
    if (!this._ready()) return;
    this._tone('sine', 960, 1420, 0.16, 0.09, 0);
    this._tone('square', 1420, 1420, 0.08, 0.04, 0.18);
    this._tone('sine', 1680, 1980, 0.14, 0.08, 0.34);
  }

  playCrackerPop() {
    if (!this._ready()) return;
    this._tone('square', 320, 90, 0.08, 0.12, 0);
    this._noise('bandpass', 1900, 620, 0.11, 0.13, 0, 1.3);
    this._tone('sine', 240, 58, 0.12, 0.1, 0.04);
  }

  playRevive() {
    if (!this._ready()) return;
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._tone('triangle', f, f * 1.01, 0.34, 0.11, i * 0.06);
      this._tone('sine', f * 0.5, f * 0.5, 0.38, 0.06, i * 0.06);
    });
    this._noise('bandpass', 900, 2600, 0.35, 0.06, 0.02, 1.6);
  }

  playHelmetKnock() {
    if (!this._ready()) return;
    this._tone('triangle', 980, 420, 0.14, 0.16);
    this._tone('sine', 1680, 1220, 0.18, 0.11, 0.005);
    this._tone('square', 640, 290, 0.06, 0.05);
    this._noise('bandpass', 3200, 1500, 0.09, 0.1, 0, 3.0);
  }

  playArmorHit() {
    if (!this._ready()) return;
    this._tone('triangle', 520, 260, 0.11, 0.15);
    this._tone('sine', 1080, 740, 0.13, 0.09, 0.005);
    this._noise('highpass', 2200, 1200, 0.055, 0.08, 0, 2.2);
  }

  playArmorBreak() {
    if (!this._ready()) return;
    this._tone('triangle', 1420, 520, 0.2, 0.2);
    this._tone('sine', 880, 320, 0.24, 0.15, 0.008);
    this._tone('square', 420, 160, 0.14, 0.08, 0.012);
    this._noise('bandpass', 2800, 900, 0.22, 0.16, 0, 1.8);
  }

  playGoldCoin() {
    if (!this._ready()) return;
    this._tone('sine', 880, 880, 0.11, 0.09, 0);
    this._tone('sine', 1318.5, 1318.5, 0.18, 0.1, 0.055);
  }

  playFriendlyFire() {
    if (!this._ready()) return;
    // Lighthearted comedic bonk-boing cue when an enemy hits an ally
    this._tone('triangle', 310, 560, 0.075, 0.13, 0, 0.004);
    this._tone('triangle', 490, 220, 0.11, 0.11, 0.055, 0.005);
    this._tone('sine', 740, 1020, 0.09, 0.075, 0.11, 0.004);
  }

  playShopBuy() {
    this.playGoldCoin();
  }

  playHit(isCrit = false) {
    if (!this._ready()) return;
    this._tone('sine', isCrit ? 190 : 145, 38, isCrit ? 0.17 : 0.13, isCrit ? 0.28 : 0.21);
    this._noise('lowpass', isCrit ? 1200 : 680, 240, 0.09, isCrit ? 0.14 : 0.09);
    if (isCrit) {
      this._tone('triangle', 620, 940, 0.1, 0.09, 0.01);
    }
  }

  playHeadshot() {
    if (!this._ready()) return;
    this.playHit(true);
    this._tone('triangle', 880, 1320, 0.16, 0.13, 0.01);
    this._tone('sine', 1320, 1760, 0.24, 0.11, 0.045);
    this._tone('sine', 1760, 2240, 0.18, 0.06, 0.085);
  }

  playPoison() {
    if (!this._ready()) return;
    this._noise('bandpass', 1400, 2600, 0.18, 0.075, 0, 3.2);
    this._tone('sine', 340, 220, 0.09, 0.055);
    this._tone('sine', 420, 290, 0.08, 0.045, 0.06);
  }

  playElectro() {
    if (!this._ready()) return;
    this._tone('sawtooth', 760, 190, 0.09, 0.075);
    this._tone('square', 1180, 310, 0.07, 0.055, 0.035);
    this._noise('highpass', 3000, 1400, 0.12, 0.09, 0, 2.0);
  }

  playBalloonInflate() {
    if (!this._ready()) return;
    this._tone('sine', 190, 520, 0.18, 0.09);
    this._noise('bandpass', 1400, 2600, 0.16, 0.05, 0, 2.8);
  }

  playBalloonPop() {
    if (!this._ready()) return;
    this._tone('sine', 540, 90, 0.055, 0.18, 0, 0.002);
    this._noise('highpass', 1800, 600, 0.07, 0.18, 0, 1.0);
  }

  playChainsaw() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChainsawAt < 0.045) return;
    this.lastChainsawAt = now;
    this._tone('sawtooth', 105, 138, 0.085, 0.095);
    this._tone('square', 210, 170, 0.07, 0.045, 0.01);
    this._noise('bandpass', 1600, 2300, 0.08, 0.09, 0, 2.2);
  }

  playTntTick(urgent = false) {
    if (!this._ready()) return;
    const freq = urgent ? 1320 : 880;
    this._tone('square', freq, freq * 0.92, urgent ? 0.05 : 0.045, urgent ? 0.09 : 0.06, 0, 0.002);
    if (urgent) {
      this._noise('highpass', 2600, 1800, 0.03, 0.04, 0, 2.0);
    }
  }

  playExplosion(big = false) {
    if (!this._ready()) return;
    const dur = big ? 0.65 : 0.44;
    const vol = big ? 0.36 : 0.28;
    this._tone('sine', big ? 120 : 105, 22, dur, vol, 0, 0.004);
    this._tone('triangle', big ? 84 : 74, 24, dur * 0.85, vol * 0.55, 0.01);
    this._noise('lowpass', big ? 480 : 380, 95, dur * 1.05, vol * 0.9, 0, 0.8);
    this._noise('bandpass', big ? 1200 : 950, 280, dur * 0.5, vol * 0.45, 0.01, 1.1);
  }

  playVampire() {
    if (!this._ready()) return;
    this._tone('sine', 280, 620, 0.22, 0.09);
    this._tone('triangle', 420, 840, 0.22, 0.06, 0.05);
    this._noise('bandpass', 900, 2200, 0.18, 0.045, 0, 2.6);
  }

  playMagnet() {
    if (!this._ready()) return;
    this._tone('sine', 165, 330, 0.18, 0.08);
    this._tone('triangle', 330, 240, 0.18, 0.055, 0.04);
  }

  playLaser() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastLaserAt < 0.055) return;
    this.lastLaserAt = now;
    this._tone('sawtooth', 1680, 420, 0.12, 0.09);
    this._tone('sine', 960, 280, 0.1, 0.055, 0.01);
    this._noise('bandpass', 3600, 1400, 0.09, 0.05, 0, 2.5);
  }

  playApple(kind = 'red_apple') {
    if (!this._ready()) return;
    this._noise('highpass', 2200, 1600, 0.055, 0.085);
    let notes = [523.25, 659.25, 783.99];
    if (kind === 'green_apple' || kind === 'green') {
      notes = [440, 554.37, 659.25];
    } else if (kind === 'gold_apple' || kind === 'gold') {
      notes = [523.25, 659.25, 783.99, 1046.5];
    } else if (kind === 'wing_apple' || kind === 'wing') {
      notes = [587.33, 783.99, 987.77, 1174.66, 1567.98];
    } else if (kind === 'bomb') {
      this.playExplosion(false);
      return;
    }
    notes.forEach((f, i) => {
      this._tone('sine', f, f, 0.14, 0.085, i * 0.052);
    });
  }

  playJump() {
    if (!this._ready()) return;
    this._tone('sine', 165, 315, 0.11, 0.065);
    this._noise('bandpass', 620, 980, 0.09, 0.035);
  }

  playSlotSwitch() {
    if (!this._ready()) return;
    this._tone('triangle', 640, 920, 0.045, 0.06, 0, 0.002);
  }

  playRoundWin() {
    if (!this._ready()) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      this._tone('triangle', f, f, 0.24, 0.11, i * 0.085);
    });
  }

  playMatchWin() {
    if (!this._ready()) return;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => {
      this._tone('triangle', f, f, 0.36, 0.12, i * 0.1);
      this._tone('sine', f * 0.5, f * 0.5, 0.42, 0.06, i * 0.1);
    });
    this._tone('triangle', 1318.51, 1318.51, 0.5, 0.1, 0.42);
    this._tone('sine', 1046.5, 1046.5, 0.52, 0.09, 0.42);
  }

  playDefeat(isMatch = true) {
    if (!this._ready()) return;
    if (isMatch) {
      const notes = [392.0, 349.23, 311.13, 261.63];
      notes.forEach((f, i) => {
        const isLast = i === notes.length - 1;
        const endF = isLast ? 233.08 : f;
        const dur = isLast ? 0.52 : 0.28;
        const delay = i * 0.115;
        this._tone('triangle', f, endF, dur, 0.115, delay, 0.014);
        this._tone('sine', f * 0.5, isLast ? 116.54 : f * 0.5, isLast ? 0.56 : 0.3, 0.05, delay, 0.014);
      });
    } else {
      const notes = [349.23, 311.13, 261.63];
      notes.forEach((f, i) => {
        const isLast = i === notes.length - 1;
        const endF = isLast ? 246.94 : f;
        const dur = isLast ? 0.36 : 0.22;
        const delay = i * 0.095;
        this._tone('triangle', f, endF, dur, 0.105, delay, 0.012);
        this._tone('sine', f * 0.5, isLast ? 123.47 : f * 0.5, isLast ? 0.38 : 0.24, 0.04, delay, 0.012);
      });
    }
  }

  playDraw() {
    if (!this._ready()) return;
    this._tone('sine', 293.66, 261.63, 0.24, 0.08, 0, 0.012);
    this._tone('triangle', 261.63, 246.94, 0.22, 0.055, 0.06, 0.012);
  }
}
