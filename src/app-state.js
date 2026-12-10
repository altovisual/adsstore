/**
 * Session-level state that must survive route changes.
 *
 * El sonido de interfaz se quitó de la página: `play()` se mantiene como no-op
 * para que los llamados existentes (`app.play('click')`) no rompan nada.
 */
export const app = {
  /** @param {'hover'|'open'|'click'|'add'} _kind */
  play(_kind) {},
};
