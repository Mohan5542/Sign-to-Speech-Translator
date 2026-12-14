/**
 * Gesture classification for the Sign-to-Speech Translator.
 *
 * Input: 21 MediaPipe hand landmarks, each {x, y, z} in image coordinates
 * (x right, y down, both roughly 0..1).
 * Output: { id, label, phrase, pattern } or null when no known gesture matches.
 *
 * The classifier is deliberately rule-based on finger states. Distinct,
 * static hand shapes classify reliably without any training data, cost,
 * or server. It is NOT a full sign-language translator: it recognises the
 * fixed gesture set below.
 */
(function (global) {
  "use strict";

  // MediaPipe landmark indices
  var WRIST = 0;
  var THUMB_TIP = 4, THUMB_IP = 3, THUMB_MCP = 2;
  var FINGERS = [
    { name: "index", mcp: 5, pip: 6, tip: 8 },
    { name: "middle", mcp: 9, pip: 10, tip: 12 },
    { name: "ring", mcp: 13, pip: 14, tip: 16 },
    { name: "pinky", mcp: 17, pip: 18, tip: 20 }
  ];

  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * A finger counts as extended when its tip is clearly farther from the
   * wrist than its PIP joint. Distance (not raw y) keeps this working when
   * the hand is tilted, not only perfectly upright.
   */
  function fingerExtended(lm, finger) {
    var wrist = lm[WRIST];
    return dist(wrist, lm[finger.tip]) > dist(wrist, lm[finger.pip]) * 1.12;
  }

  /**
   * Thumb is extended when its tip is far from the pinky-side of the palm.
   * Comparing against the index MCP keeps a folded thumb (resting across
   * the palm) from counting as extended.
   */
  function thumbExtended(lm) {
    var pinkyMcp = lm[FINGERS[3].mcp];
    var indexMcp = lm[FINGERS[0].mcp];
    return dist(lm[THUMB_TIP], pinkyMcp) > dist(lm[THUMB_IP], pinkyMcp) * 1.08 &&
           dist(lm[THUMB_TIP], indexMcp) > dist(lm[THUMB_MCP], indexMcp) * 0.9;
  }

  /** Returns [thumb, index, middle, ring, pinky] booleans. */
  function fingerStates(lm) {
    if (!lm || lm.length < 21) return null;
    var states = [thumbExtended(lm)];
    for (var i = 0; i < FINGERS.length; i++) states.push(fingerExtended(lm, FINGERS[i]));
    return states;
  }

  function patternOf(states) {
    return states.map(function (s) { return s ? "1" : "0"; }).join("");
  }

  var GESTURES = [
    { id: "hello",     label: "Hello",        phrase: "Hello",            pattern: "11111", hint: "Open palm, all fingers up" },
    { id: "help",      label: "Help Me",      phrase: "Help me, please",  pattern: "00000", hint: "Closed fist" },
    { id: "one",       label: "One",          phrase: "One",              pattern: "01000", hint: "Index finger up" },
    { id: "peace",     label: "Peace / Two",  phrase: "Peace",            pattern: "01100", hint: "Index + middle up (V sign)" },
    { id: "water",     label: "Water",        phrase: "I need water",     pattern: "01110", hint: "Index + middle + ring up" },
    { id: "wait",      label: "Wait Please",  phrase: "Wait, please",     pattern: "01111", hint: "Four fingers up, thumb folded" },
    { id: "love",      label: "I Love You",   phrase: "I love you",       pattern: "11001", hint: "Thumb + index + pinky up" },
    { id: "call",      label: "Call My Family", phrase: "Please call my family", pattern: "10001", hint: "Thumb + pinky out (call sign)" },
    { id: "food",      label: "Food",         phrase: "I need food",      pattern: "11000", hint: "Thumb + index out (L shape)" },
    { id: "great",     label: "Great",        phrase: "Great",            pattern: "01001", hint: "Index + pinky up" }
  ];

  var BY_PATTERN = {};
  GESTURES.forEach(function (g) { BY_PATTERN[g.pattern] = g; });

  /**
   * Classify one hand. Special cases first:
   *  - OK sign: thumb tip touches index tip, other three fingers up.
   *  - Thumbs up / down: only the thumb extended; direction decides.
   */
  function classify(lm) {
    var states = fingerStates(lm);
    if (!states) return null;
    var pattern = patternOf(states);

    var pinch = dist(lm[THUMB_TIP], lm[FINGERS[0].tip]);
    var palmSize = dist(lm[WRIST], lm[FINGERS[1].mcp]) || 1;
    if (states[2] && states[3] && states[4] && pinch < palmSize * 0.45) {
      return { id: "ok", label: "OK / Good", phrase: "OK, good", pattern: pattern };
    }

    if (pattern === "10000") {
      // y grows downward: thumb tip above the wrist means thumbs up.
      if (lm[THUMB_TIP].y < lm[WRIST].y - palmSize * 0.25) {
        return { id: "yes", label: "Yes", phrase: "Yes, please", pattern: pattern };
      }
      if (lm[THUMB_TIP].y > lm[WRIST].y + palmSize * 0.1) {
        return { id: "no", label: "No", phrase: "No, thank you", pattern: pattern };
      }
      return null;
    }

    var g = BY_PATTERN[pattern];
    if (!g) return null;
    return { id: g.id, label: g.label, phrase: g.phrase, pattern: pattern };
  }

  var ALL_GESTURES = GESTURES.concat([
    { id: "ok", label: "OK / Good", phrase: "OK, good", pattern: "pinch", hint: "Thumb + index touch, three fingers up" },
    { id: "yes", label: "Yes", phrase: "Yes, please", pattern: "10000", hint: "Thumbs up" },
    { id: "no", label: "No", phrase: "No, thank you", pattern: "10000", hint: "Thumbs down" }
  ]);

  var api = { classify: classify, fingerStates: fingerStates, patternOf: patternOf, GESTURES: ALL_GESTURES };
  global.SignGestures = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
