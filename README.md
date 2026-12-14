# Sign-to-Speech Translator

Real-time hand gesture recognition that speaks selected signs aloud —
using only a phone or laptop camera. **No glove, no sensors, no hardware
to buy, ₹0 cost.** Everything runs in the browser; no video is uploaded
anywhere.

> This is the zero-cost camera version of the "Wearable Sign-to-Speech
> Translation Glove" concept. A physical glove needs flex sensors and a
> controller board; this version recognises the same kind of selected
> gestures with a camera instead.

## Features

- 🎨 Professional dark UI/UX, fully responsive (phone + laptop)
- 🔍 Camera zoom 1×–3× (slider, +/− buttons, double-click video, Ctrl+scroll)
- ✍️ **Air Writing**: index finger up = draw on screen, fist/open palm = stop;
  6 colours, brush size, undo, clear, save drawing as PNG.
  Mouse/touch drawing also works.

- 📷 Live camera gesture recognition (MediaPipe Hands, 21 landmarks)
- 🔊 Speaks the phrase aloud (browser speech synthesis) and shows it on screen
- ✋ 13 one-hand gestures: Hello, Help Me, Yes, No, OK / Good, One, Peace,
  Water, Food, Wait Please, Call My Family, I Love You, Great
- 🙌 5 two-hand gestures: both open palms = Thank You, both fists =
  Emergency, both thumbs up = Excellent, both V signs = Very Happy,
  both four fingers up = Stop. Two different gestures together speak
  both phrases in order (e.g. Hello + Help).
- ⏱️ Hold-to-confirm (~1 second) so half-formed gestures don't speak
  the wrong word, plus a cooldown so a gesture doesn't repeat itself
- 🖐️ Hand skeleton overlay so you can see what the camera sees
- 📜 Spoken history with timestamps
- 👆 Demo mode: tap any gesture in the guide to hear it without a camera
- 🔇 Voice on/off and repeat-last-phrase controls

## How to run

Camera access needs **HTTPS or localhost**.

**Option 1 — GitHub Pages (easiest):**
Repo → Settings → Pages → Deploy from branch `main`, folder `/ (root)`.
Then open the Pages link on your phone or laptop and tap **Start Camera**.

**Option 2 — Local:**
```bash
# any static server works, for example:
npx serve .
# or
python -m http.server 8000
```
Open `http://localhost:8000` and tap **Start Camera**.

An internet connection is needed the first time to load the MediaPipe
library from CDN.

## How to use

1. Tap **Start Camera** and allow camera permission.
2. Show **one or two hands**, palms facing the camera, in good light.
3. Hold a gesture from the guide steady for about **1 second**.
4. The phrase appears on screen and is spoken aloud.

Best results: good light, plain background, hand fully inside the frame.

Tip: add `?autostart=1` to the page URL to start the camera as soon as
the page opens.

## Camera troubleshooting (laptop)

- **Use the HTTPS live link** (GitHub Pages) or `http://localhost`.
  Opening the downloaded `index.html` file directly blocks the camera.
- **Permission blocked:** click the camera/lock icon in the address bar
  → Allow for this site → reload → Start Camera.
- **Windows:** Settings → Privacy & security → Camera → turn on camera
  access and allow your browser/desktop apps.
- **Camera busy:** close Zoom / Teams / Meet / Windows Camera app and
  other tabs using the camera, then try again.
- **Wrong camera:** use the Camera dropdown on the page to pick the
  laptop webcam, then Start Camera.
- The status line under the video shows which camera opened and at what
  resolution, so you can confirm the laptop camera is the one running.

## How it works

```
Camera frame
  → MediaPipe Hands (21 hand landmarks, in-browser)
  → Finger-state detection (which fingers are extended)
  → Gesture matching (js/gestures.js)
  → Hold-to-confirm + cooldown (js/app.js)
  → Speech synthesis + on-screen phrase + history
```

Gesture matching is rule-based on finger positions, so it needs no
training data, no server, and no API keys.

## Project structure

```
index.html          App page
css/style.css       Styles
js/gestures.js      Gesture definitions + classifier (pure, testable)
js/app.js           Camera, hold-to-confirm, speech, UI
tests/              Synthetic-landmark classifier tests
docs/               Project notes (abstract, modules, viva Q&A)
```

## Tests

```bash
node tests/gestures.test.js
```

## Limitations (honest)

- Recognises a **fixed set of selected gestures** — it is not a full
  sign-language translator and does not understand sentences.
- Accuracy drops in low light, with fast hand movement, or when the
  hand is partly outside the frame.
- Similar-looking gestures can be confused; the guide uses clearly
  different hand shapes to keep errors low.

## Future scope

- More gestures and sign combinations
- Sentence building from a sequence of gestures
- Telugu / Hindi voice output
- Custom gesture training per user
- Wearable glove version with flex sensors for use without a camera

## License

MIT — see [LICENSE](LICENSE).
