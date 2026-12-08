/**
 * Interface sound design.
 *
 * The reference storefront synthesises its FX with the Web Audio API instead of
 * shipping audio files — a sine blip on hover, a rising two-tone on open, a
 * click, and a major triad when a pair lands in the bag. Same recipe here.
 */

/** @typedef {'hover'|'open'|'click'|'add'} SfxName */

const TONES = {
  hover: [880],
  open: [330],
  click: [520],
  add: [523.25, 659.25, 783.99],
};

const GAIN = {
  hover: 0.025,
  open: 0.07,
  click: 0.07,
  add: 0.07,
};

/**
 * @param {{ volume?: number }} [options]
 */
export function createSfx({ volume = 0.6 } = {}) {
  /** @type {AudioContext|null} */
  let ctx = null;

  return {
    /**
     * @param {SfxName} kind
     * @param {boolean} enabled
     */
    play(kind, enabled) {
      if (!enabled) return;
      const Ctor = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!Ctor) return;
      try {
        ctx ??= new Ctor();
        if (ctx.state === 'suspended') void ctx.resume();
        const level = Math.max(0, Math.min(1, volume));
        const start = ctx.currentTime;
        const tones = TONES[kind] ?? TONES.click;
        const peak = Math.max(2e-4, GAIN[kind] * level * 1.6);

        tones.forEach((frequency, index) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const at = start + index * 0.07;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(frequency, at);
          osc.frequency.exponentialRampToValueAtTime(kind === 'open' ? frequency * 2 : frequency * 0.7, at + 0.12);
          gain.gain.setValueAtTime(1e-4, at);
          gain.gain.exponentialRampToValueAtTime(peak, at + 0.008);
          gain.gain.exponentialRampToValueAtTime(1e-4, at + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(at);
          osc.stop(at + 0.18);
        });
      } catch {
        /* audio is a nicety; never break the store */
      }
    },
  };
}
