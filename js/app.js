/**
 * Sign-to-Speech Translator — camera, gesture hold-to-confirm, and speech.
 *
 * Flow: camera frame -> MediaPipe Hands (21 landmarks) -> SignGestures.classify
 * -> same gesture held ~900 ms -> speak phrase + show it + add to history.
 * The hold step stops half-formed gestures from speaking wrong words.
 */
(function () {
  "use strict";

  var HOLD_MS = 900;       // gesture must stay stable this long to speak
  var COOLDOWN_MS = 1600;  // gap before the same gesture can speak again

  var video = document.getElementById("video");
  var canvas = document.getElementById("overlay");
  var ctx = canvas.getContext("2d");
  var placeholder = document.getElementById("placeholder");
  var holdRing = document.getElementById("holdRing");
  var holdLabel = document.getElementById("holdLabel");
  var resultLabel = document.getElementById("resultLabel");
  var resultPhrase = document.getElementById("resultPhrase");
  var statusEl = document.getElementById("status");
  var startBtn = document.getElementById("startBtn");
  var stopBtn = document.getElementById("stopBtn");
  var muteBtn = document.getElementById("muteBtn");
  var repeatBtn = document.getElementById("repeatBtn");
  var clearBtn = document.getElementById("clearBtn");
  var guideEl = document.getElementById("guide");
  var historyEl = document.getElementById("history");

  var camera = null;
  var hands = null;
  var running = false;
  var voiceOn = true;
  var lastPhrase = "";
  var candidateId = null;
  var candidateSince = 0;
  var lastSpokenId = null;
  var lastSpokenAt = 0;

  function setStatus(text) { statusEl.textContent = text; }

  function speak(phrase) {
    lastPhrase = phrase;
    repeatBtn.disabled = false;
    if (!voiceOn || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    var utter = new SpeechSynthesisUtterance(phrase);
    utter.lang = "en-IN";
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }

  function showResult(label, phrase) {
    resultLabel.textContent = label;
    resultPhrase.textContent = phrase;
  }

  function addHistory(phrase) {
    var empty = historyEl.querySelector(".muted");
    if (empty) empty.remove();
    var li = document.createElement("li");
    var span = document.createElement("span");
    span.textContent = phrase;
    var time = document.createElement("time");
    time.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    li.appendChild(span);
    li.appendChild(time);
    historyEl.prepend(li);
  }

  function highlightGuide(id) {
    guideEl.querySelectorAll(".guide-item").forEach(function (el) {
      el.classList.toggle("active", el.dataset.id === id);
    });
  }

  function confirmGesture(gesture) {
    showResult(gesture.label, gesture.phrase);
    highlightGuide(gesture.id);
    speak(gesture.phrase);
    addHistory(gesture.phrase);
    lastSpokenId = gesture.id;
    lastSpokenAt = Date.now();
    setStatus("Spoken: “" + gesture.phrase + "”. Show the next gesture.");
  }

  function onResults(results) {
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var landmarks = results.multiHandLandmarks && results.multiHandLandmarks[0];
    if (landmarks && window.drawConnectors && window.drawLandmarks && window.HAND_CONNECTIONS) {
      drawConnectors(ctx, landmarks, HAND_CONNECTIONS, { color: "#7ea4f8", lineWidth: 3 });
      drawLandmarks(ctx, landmarks, { color: "#facc15", lineWidth: 1, radius: 3 });
    }
    ctx.restore();

    if (!landmarks) {
      candidateId = null;
      holdRing.hidden = true;
      setStatus("No hand seen. Show one hand to the camera.");
      return;
    }

    var gesture = window.SignGestures.classify(landmarks);
    if (!gesture) {
      candidateId = null;
      holdRing.hidden = true;
      setStatus("Hand seen, gesture not recognised. Try a gesture from the guide.");
      return;
    }

    var now = Date.now();
    if (gesture.id !== candidateId) {
      candidateId = gesture.id;
      candidateSince = now;
    }

    var heldFor = now - candidateSince;
    var coolingDown = gesture.id === lastSpokenId && now - lastSpokenAt < COOLDOWN_MS;

    if (heldFor >= HOLD_MS && !coolingDown) {
      holdRing.hidden = true;
      candidateId = null;
      confirmGesture(gesture);
    } else {
      holdRing.hidden = false;
      holdLabel.textContent = coolingDown
        ? gesture.label + " — wait…"
        : "Hold: " + gesture.label + "…";
      setStatus("Detected “" + gesture.label + "”. Keep holding to speak.");
    }
  }

  function startCamera() {
    if (!window.Hands || !window.Camera) {
      setStatus("Gesture library could not load. Check your internet connection and reload the page.");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("Camera is not available here. Open this page on HTTPS or localhost.");
      return;
    }

    startBtn.disabled = true;
    setStatus("Starting camera… allow camera permission if asked.");

    hands = new Hands({
      locateFile: function (file) {
        return "https://cdn.jsdelivr.net/npm/@mediapipe/hands/" + file;
      }
    });
    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 1,
      minDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6
    });
    hands.onResults(onResults);

    camera = new Camera(video, {
      onFrame: function () {
        if (running) return hands.send({ image: video });
      },
      width: 640,
      height: 480
    });

    running = true;
    camera.start().then(function () {
      placeholder.style.display = "none";
      stopBtn.disabled = false;
      setStatus("Camera on. Show a gesture and hold it for about 1 second.");
    }).catch(function (err) {
      running = false;
      startBtn.disabled = false;
      setStatus("Camera could not start (" + err.name + "). Allow camera permission and try again.");
    });
  }

  function stopCamera() {
    running = false;
    if (camera) camera.stop();
    if (video.srcObject) {
      video.srcObject.getTracks().forEach(function (t) { t.stop(); });
      video.srcObject = null;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    placeholder.style.display = "grid";
    holdRing.hidden = true;
    candidateId = null;
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setStatus("Camera stopped.");
  }

  // Gesture guide + demo mode (tap to hear, no camera needed)
  window.SignGestures.GESTURES.forEach(function (g) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "guide-item";
    btn.dataset.id = g.id;
    var label = document.createElement("span");
    label.className = "g-label";
    label.textContent = g.label;
    var hint = document.createElement("span");
    hint.className = "g-hint";
    hint.textContent = g.hint;
    btn.appendChild(label);
    btn.appendChild(hint);
    btn.addEventListener("click", function () {
      showResult(g.label, g.phrase);
      highlightGuide(g.id);
      speak(g.phrase);
      addHistory(g.phrase);
      setStatus("Demo mode: tapped “" + g.label + "”.");
    });
    guideEl.appendChild(btn);
  });

  startBtn.addEventListener("click", startCamera);
  stopBtn.addEventListener("click", stopCamera);
  muteBtn.addEventListener("click", function () {
    voiceOn = !voiceOn;
    muteBtn.textContent = voiceOn ? "🔊 Voice On" : "🔇 Voice Off";
    muteBtn.setAttribute("aria-pressed", String(!voiceOn));
    if (!voiceOn && "speechSynthesis" in window) window.speechSynthesis.cancel();
  });
  repeatBtn.addEventListener("click", function () {
    if (lastPhrase) speak(lastPhrase);
  });
  clearBtn.addEventListener("click", function () {
    historyEl.innerHTML = '<li class="muted">Nothing spoken yet.</li>';
  });
})();
