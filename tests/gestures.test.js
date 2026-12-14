/**
 * Synthetic-landmark tests for js/gestures.js — run with: node tests/gestures.test.js
 * Builds a fake upright hand where each finger can be set extended/folded,
 * then checks the classifier returns the expected gesture.
 */
"use strict";
const assert = require("assert");
const { classify, classifyHands, fingerStates, patternOf } = require("../js/gestures.js");

function makeHand(states, opts = {}) {
  // states: [thumb, index, middle, ring, pinky] booleans
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6, z: 0 }));
  lm[0] = { x: 0.5, y: 0.9, z: 0 }; // wrist

  // Thumb: MCP / IP fixed, tip moves out (extended) or across palm (folded)
  lm[1] = { x: 0.42, y: 0.76, z: 0 };
  lm[2] = { x: 0.38, y: 0.68, z: 0 };
  lm[3] = { x: 0.34, y: 0.6, z: 0 };
  if (opts.thumbDown) lm[4] = { x: 0.3, y: 0.98, z: 0 };
  else if (states[0]) lm[4] = { x: 0.24, y: 0.46, z: 0 };
  else lm[4] = { x: 0.47, y: 0.6, z: 0 };

  const fingerX = [0.42, 0.5, 0.58, 0.66];
  const bases = [5, 9, 13, 17];
  bases.forEach((base, i) => {
    const x = fingerX[i];
    lm[base] = { x, y: 0.6, z: 0 };        // MCP
    lm[base + 1] = { x, y: 0.45, z: 0 };   // PIP
    lm[base + 2] = { x, y: 0.36, z: 0 };   // DIP
    lm[base + 3] = states[i + 1]
      ? { x, y: 0.24, z: 0 }               // tip far from wrist = extended
      : { x, y: 0.56, z: 0 };              // tip folded back = folded
  });

  if (opts.pinch) {
    // Thumb tip touches index tip
    lm[4] = { x: lm[8].x + 0.01, y: lm[8].y + 0.01, z: 0 };
  }
  return lm;
}

const cases = [
  { states: [1, 1, 1, 1, 1], expect: "hello" },
  { states: [0, 0, 0, 0, 0], expect: "help" },
  { states: [0, 1, 0, 0, 0], expect: "one" },
  { states: [0, 1, 1, 0, 0], expect: "peace" },
  { states: [0, 1, 1, 1, 0], expect: "water" },
  { states: [0, 1, 1, 1, 1], expect: "wait" },
  { states: [1, 1, 0, 0, 1], expect: "love" },
  { states: [1, 0, 0, 0, 1], expect: "call" },
  { states: [1, 1, 0, 0, 0], expect: "food" },
  { states: [0, 1, 0, 0, 1], expect: "great" },
  { states: [1, 0, 0, 0, 0], expect: "yes" },
  { states: [1, 0, 0, 0, 0], opts: { thumbDown: true }, expect: "no" },
  { states: [0, 1, 1, 1, 1], opts: { pinch: true }, expect: "ok" },
  { states: [0, 0, 1, 0, 0], expect: null } // middle finger only: not a gesture
];

let passed = 0;
for (const c of cases) {
  const lm = makeHand(c.states.map(Boolean), c.opts || {});
  const got = classify(lm);
  const gotId = got ? got.id : null;
  assert.strictEqual(
    gotId, c.expect,
    `states ${c.states.join("")} ${JSON.stringify(c.opts || {})}: expected ${c.expect}, got ${gotId} ` +
    `(fingerStates=${patternOf(fingerStates(lm))})`
  );
  passed++;
  console.log(`ok ${c.states.join("")} -> ${gotId}`);
}

assert.strictEqual(classify(null), null);
assert.strictEqual(classify([]), null);

// --- Two-hand cases ---
function hand(states, opts) {
  return makeHand(states.map(Boolean), opts || {});
}
const twoHandCases = [
  { hands: [[1,1,1,1,1], [1,1,1,1,1]], expect: "thankyou" },
  { hands: [[0,0,0,0,0], [0,0,0,0,0]], expect: "emergency" },
  { hands: [[1,0,0,0,0], [1,0,0,0,0]], expect: "excellent" },
  { hands: [[0,1,1,0,0], [0,1,1,0,0]], expect: "happy" },
  { hands: [[0,1,1,1,1], [0,1,1,1,1]], expect: "stop" },
  { hands: [[1,1,1,1,1], [0,0,0,0,0]], expect: "hello+help" },
  { hands: [[0,1,0,0,0], [0,1,0,0,0]], expect: "one" },
  { hands: [[1,1,1,1,1], [0,0,1,0,0]], expect: "hello" },
  { hands: [[1,1,1,1,1]], expect: "hello" },
  { hands: [], expect: null }
];
let twoPassed = 0;
for (const c of twoHandCases) {
  const got = classifyHands(c.hands.map((s) => hand(s)));
  const gotId = got ? got.id : null;
  assert.strictEqual(gotId, c.expect, `two-hand ${JSON.stringify(c.hands)}: expected ${c.expect}, got ${gotId}`);
  twoPassed++;
  console.log(`ok two-hand ${JSON.stringify(c.hands)} -> ${gotId} (${got ? got.phrase : "-"})`);
}

console.log(`\nAll ${passed} one-hand + ${twoPassed} two-hand gesture cases passed.`);
