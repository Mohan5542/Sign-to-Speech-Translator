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
    { id: "hello", emoji: "🖐️",     label: "Hello",        phrase: "Hello",            pattern: "11111", hint: "Open palm, all fingers up" },
    { id: "help", emoji: "✊",      label: "Help Me",      phrase: "Help me, please",  pattern: "00000", hint: "Closed fist" },
    { id: "one", emoji: "☝️",       label: "One",          phrase: "One",              pattern: "01000", hint: "Index finger up" },
    { id: "peace", emoji: "✌️",     label: "Peace / Two",  phrase: "Peace",            pattern: "01100", hint: "Index + middle up (V sign)" },
    { id: "water", emoji: "🖖",     label: "Water",        phrase: "I need water",     pattern: "01110", hint: "Index + middle + ring up" },
    { id: "wait", emoji: "✋",      label: "Wait Please",  phrase: "Wait, please",     pattern: "01111", hint: "Four fingers up, thumb folded" },
    { id: "love", emoji: "🤟",      label: "I Love You",   phrase: "I love you",       pattern: "11001", hint: "Thumb + index + pinky up" },
    { id: "call", emoji: "🤙",      label: "Call My Family", phrase: "Please call my family", pattern: "10001", hint: "Thumb + pinky out (call sign)" },
    { id: "food", emoji: "👉",      label: "Food",         phrase: "I need food",      pattern: "11000", hint: "Thumb + index out (L shape)" },
    { id: "great", emoji: "🤘",     label: "Great",        phrase: "Great",            pattern: "01001", hint: "Index + pinky up" }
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
      return { id: "ok", emoji: "👌", label: "OK / Good", phrase: "OK, good", pattern: pattern };
    }

    if (pattern === "10000") {
      // y grows downward: thumb tip above the wrist means thumbs up.
      if (lm[THUMB_TIP].y < lm[WRIST].y - palmSize * 0.25) {
        return { id: "yes", emoji: "👍", label: "Yes", phrase: "Yes, please", pattern: pattern };
      }
      if (lm[THUMB_TIP].y > lm[WRIST].y + palmSize * 0.1) {
        return { id: "no", emoji: "👎", label: "No", phrase: "No, thank you", pattern: pattern };
      }
      return null;
    }

    var g = BY_PATTERN[pattern];
    if (!g) return null;
    return { id: g.id, emoji: g.emoji, label: g.label, phrase: g.phrase, pattern: pattern };
  }

  /**
   * Two-hand gestures: both hands showing the same shape together mean
   * something stronger / different from one hand alone.
   */
  var TWO_HAND_GESTURES = [
    { id: "thankyou", emoji: "🙌", label: "Thank You", phrase: "Thank you so much", both: "hello", hint: "TWO hands: both open palms" },
    { id: "emergency", emoji: "✊✊", label: "Emergency", phrase: "Emergency, help me now", both: "help", hint: "TWO hands: both closed fists" },
    { id: "excellent", emoji: "👍👍", label: "Excellent", phrase: "Excellent", both: "yes", hint: "TWO hands: both thumbs up" },
    { id: "happy", emoji: "✌️✌️", label: "Very Happy", phrase: "I am very happy", both: "peace", hint: "TWO hands: both V signs" },
    { id: "stop", emoji: "✋✋", label: "Stop", phrase: "Stop, please", both: "wait", hint: "TWO hands: both four fingers up" }
  ];

  /**
   * Classify one or two hands together.
   * Input: array of landmark arrays (1 or 2 hands).
   * - 1 hand  -> that hand's gesture.
   * - 2 hands, same gesture -> the two-hand gesture if one exists,
   *   otherwise that gesture once.
   * - 2 hands, different gestures -> both phrases spoken in order,
   *   e.g. Hello + Help = "Hello. Help me, please."
   * - 2 hands, only one recognised -> the recognised gesture.
   */
  function classifyHands(handsLandmarks) {
    if (!handsLandmarks || !handsLandmarks.length) return null;
    var found = [];
    for (var i = 0; i < Math.min(handsLandmarks.length, 2); i++) {
      var g = classify(handsLandmarks[i]);
      if (g) found.push(g);
    }
    if (!found.length) return null;
    if (found.length === 1) return found[0];

    var a = found[0], b = found[1];
    if (a.id === b.id) {
      for (var j = 0; j < TWO_HAND_GESTURES.length; j++) {
        if (TWO_HAND_GESTURES[j].both === a.id) {
          var t = TWO_HAND_GESTURES[j];
          return { id: t.id, emoji: t.emoji, label: t.label, phrase: t.phrase, pattern: a.pattern + "+" + b.pattern, hands: 2 };
        }
      }
      return { id: a.id, emoji: a.emoji, label: a.label, phrase: a.phrase, pattern: a.pattern + "+" + b.pattern, hands: 2 };
    }

    return {
      id: a.id + "+" + b.id,
      emoji: (a.emoji || "") + (b.emoji || ""),
      label: a.label + " + " + b.label,
      phrase: a.phrase + ". " + b.phrase,
      pattern: a.pattern + "+" + b.pattern,
      hands: 2
    };
  }

  var ALL_GESTURES = GESTURES.concat([
    { id: "ok", emoji: "👌", label: "OK / Good", phrase: "OK, good", pattern: "pinch", hint: "Thumb + index touch, three fingers up" },
    { id: "yes", emoji: "👍", label: "Yes", phrase: "Yes, please", pattern: "10000", hint: "Thumbs up" },
    { id: "no", emoji: "👎", label: "No", phrase: "No, thank you", pattern: "10000", hint: "Thumbs down" }
  ]).concat(TWO_HAND_GESTURES);

  var api = {
    classify: classify,
    classifyHands: classifyHands,
    fingerStates: fingerStates,
    patternOf: patternOf,
    GESTURES: ALL_GESTURES,
    TWO_HAND_GESTURES: TWO_HAND_GESTURES
  };
  global.SignGestures = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
