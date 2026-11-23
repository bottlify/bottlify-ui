/*
 * Copyright © 2026 Bottlify Project
 * Licensed under the Mozilla Public License, version 2.0
 * See LICENSE for details
 */

import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { BAR_LEAVES_MS, barFollowsCapture } from "./bar.js";

test("the bar leaves three seconds after a capture and is back the moment it ends", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    /** @type {boolean[]} */
    const seen = [];
    const bar = barFollowsCapture((hidden) => seen.push(hidden));
    assert.equal(BAR_LEAVES_MS, 3000);

    bar.capture(true);
    mock.timers.tick(BAR_LEAVES_MS - 1);
    assert.deepEqual(seen, [], "still there just before three seconds");
    mock.timers.tick(1);
    assert.deepEqual(seen, [true], "gone at three seconds");

    bar.capture(false);
    assert.deepEqual(seen, [true, false], "back at once, with no time passing");

    // A capture let go before its three seconds leaves the bar where it is.
    bar.capture(true);
    mock.timers.tick(1000);
    bar.capture(false);
    mock.timers.tick(BAR_LEAVES_MS * 2);
    assert.deepEqual(seen, [true, false, false]);

    // Stopped with a capture pending: nothing fires after the screen is gone.
    bar.capture(true);
    bar.stop();
    mock.timers.tick(BAR_LEAVES_MS * 2);
    assert.deepEqual(seen, [true, false, false]);
  } finally {
    mock.timers.reset();
  }
});
