/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

/** How long the play screen's bar stays once the game has taken the pointer. */
export const BAR_LEAVES_MS = 3000;

/**
 * The play screen's bar follows the pointer's capture: a pointer the game has
 * not taken can reach the bar, so it is there; once the game takes it, the bar
 * has nothing to be reached by and leaves after a moment, which is the moment
 * a person gets to see where it went. Released, it is back at once: the person
 * just took the pointer back to do something on the page.
 *
 * @param {(hidden: boolean) => void} hide
 * @param {number} [delay]
 */
export function barFollowsCapture(hide, delay = BAR_LEAVES_MS) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  return {
    /** @param {boolean} captured */
    capture(captured) {
      clearTimeout(timer);
      if (captured) timer = setTimeout(() => hide(true), delay);
      else hide(false);
    },
    stop: () => clearTimeout(timer),
  };
}
