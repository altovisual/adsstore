import { prefs } from './lib/store.js';
import { createSfx } from './lib/sound.js';

/**
 * Session-level state that must survive route changes: the interface-sound
 * preference and the shared AudioContext.
 */
export const app = {
  fx: prefs.readFx(),
  sfx: createSfx({ volume: 0.6 }),

  /** @param {'hover'|'open'|'click'|'add'} kind */
  play(kind) {
    app.sfx.play(kind, app.fx);
  },

  /** @returns {boolean} the new value */
  toggleFx() {
    app.fx = !app.fx;
    prefs.writeFx(app.fx);
    return app.fx;
  },
};
