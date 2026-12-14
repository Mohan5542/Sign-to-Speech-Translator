# Project Notes — Sign-to-Speech Translator

## Title
Real-Time Sign-to-Speech Translator Using Hand Gesture Recognition

## Abstract
People with speech difficulties often depend on others to interpret
their hand signs. This project recognises selected hand gestures in
real time using only a phone or laptop camera and converts each gesture
into a spoken phrase. MediaPipe Hands tracks 21 landmarks of the hand
in the browser; finger states derived from these landmarks are matched
against a fixed gesture set; a confirmed gesture is displayed on screen
and spoken aloud using speech synthesis. The system needs no wearable
hardware, no server, and no paid services, and no video leaves the
device.

## Problem statement
Existing sign-to-speech solutions either need wearable sensor gloves
(cost, wiring, maintenance) or trained models with large datasets.
A camera-based, zero-cost system that recognises a practical set of
everyday gestures can assist basic communication anywhere a phone or
laptop is available.

## Objectives
1. Detect and track a hand in real time from a camera feed.
2. Recognise a fixed set of distinct gestures reliably.
3. Avoid false triggers from half-formed gestures.
4. Speak the recognised phrase and display it as text.
5. Run fully on-device at zero cost.

## Modules
1. **Camera module** — captures frames, handles permission errors.
2. **Hand tracking module** — MediaPipe Hands, 21 landmarks per hand.
3. **Gesture classification module** (`js/gestures.js`) — finger-state
   detection and pattern matching, including special cases for the OK
   pinch and thumbs up/down direction.
4. **Confirmation module** — hold-to-confirm (~900 ms) and cooldown so
   each gesture speaks once, only when held steady.
5. **Speech module** — browser speech synthesis (en-IN), voice toggle,
   repeat.
6. **UI module** — live overlay, result display, gesture guide with
   demo mode, spoken history.

## Gesture set (13 one-hand + 5 two-hand)
One hand: Hello, Help Me, Yes, No, OK / Good, One, Peace / Two, Water,
Food, Wait Please, Call My Family, I Love You, Great.
Two hands: both open palms = Thank You, both fists = Emergency, both
thumbs up = Excellent, both V signs = Very Happy, both four fingers
up = Stop. Two different gestures speak both phrases in order.

## Advantages
- Zero hardware cost; works on an existing phone/laptop.
- Private: video is processed on the device, never uploaded.
- No training data, server, or API keys required.
- Hold-to-confirm keeps wrong-word speech low.

## Limitations
- Fixed gesture set only; not a full sign-language translator.
- No full sentences; two different gestures speak both phrases.
- Needs good light and the hand fully in frame.

## Viva Q&A (short)
- **Why MediaPipe Hands?** Free, runs in the browser in real time, and
  gives 21 stable hand landmarks without training a model.
- **How is a finger judged extended?** Its tip is clearly farther from
  the wrist than its middle joint; distance-based, so hand tilt is OK.
- **Why hold-to-confirm?** Hands pass through other shapes while moving
  between gestures; requiring a steady hold prevents wrong speech.
- **Why not a glove?** A flex-sensor glove works without a camera but
  costs money and needs assembly; this version trades that for zero
  cost and instant use. The glove is listed as future scope.
- **Accuracy?** High for these distinct static gestures in good light;
  it drops in low light or fast motion — stated honestly in the README.
