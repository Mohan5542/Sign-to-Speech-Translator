/**
 * Sign-to-Speech Translator — camera, gesture hold-to-confirm, and speech.
 *
 * Camera access uses the browser's native getUserMedia directly (no
 * MediaPipe camera helper), with constraint fallbacks and a camera
 * picker, so laptop webcams work reliably:
 *   1280x720 front camera -> 640x480 -> any available camera.
 *
 * Flow: camera frame -> MediaPipe Hands (21 landmarks) ->
 * SignGestures.classify -> same gesture held ~900 ms -> speak phrase.
 */
(function () {
  "use strict";

  var HOLD_MS = 900;
  var COOLDOWN_MS = 1600;

  var video = document.getElementById("video");
  var canvas = document.getElementById("overlay");
  var ctx = canvas.getContext("2d");
  var placeholder = document.getElementById("placeholder");
  var holdRing = document.getElementById("holdRing");
  var holdLabel = document.getElementById("holdLabel");
  var resultEmoji = document.getElementById("resultEmoji");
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
  var cameraSelect = document.getElementById("cameraSelect");
  var cameraHelp = document.getElementById("cameraHelp");
  var videoWrap = document.getElementById("videoWrap");
  var zoomLayer = document.getElementById("zoomLayer");
  var zoomRange = document.getElementById("zoomRange");
  var zoomValue = document.getElementById("zoomValue");
  var zoomBadge = document.getElementById("zoomBadge");
  var liveBadge = document.getElementById("liveBadge");
  var modeNote = document.getElementById("modeNote");
  var drawToggle = document.getElementById("drawToggle");
  var drawPanel = document.getElementById("drawPanel");
  var drawCanvas = document.getElementById("drawCanvas");
  var drawCtx = drawCanvas.getContext("2d");
  var brushSizeEl = document.getElementById("brushSize");

  var stream = null;
  var hands = null;
  var running = false;
  var frameBusy = false;
  var rafId = null;
  var voiceOn = true;
  var lastPhrase = "";
  var candidateId = null;
  var candidateSince = 0;
  var lastSpokenId = null;
  var lastSpokenAt = 0;
  var zoomLevel = 1;
  var drawMode = false;
  var drawColor = "#facc15";
  var lastDrawPoint = null;
  var smoothPoint = null;
  var penMissFrames = 0;
  var targetPoint = null;   // latest fingertip position from inference
  var renderPoint = null;   // smoothed pen position, updated at 60fps
  var penActive = false;    // finger says "draw"
  var strokeLive = false;   // a stroke is being rendered (incl. catch-up)
  var undoStack = [];

  var lastStatusText = "";
  function setStatus(text) {
    if (text === lastStatusText) return; // avoid layout work every frame
    lastStatusText = text;
    statusEl.textContent = text;
  }

  function showCameraHelp(title, steps) {
    cameraHelp.hidden = false;
    cameraHelp.innerHTML = "";
    var strong = document.createElement("strong");
    strong.textContent = title;
    cameraHelp.appendChild(strong);
    var ol = document.createElement("ol");
    steps.forEach(function (s) {
      var li = document.createElement("li");
      li.textContent = s;
      ol.appendChild(li);
    });
    cameraHelp.appendChild(ol);
  }

  function hideCameraHelp() {
    cameraHelp.hidden = true;
    cameraHelp.innerHTML = "";
  }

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

  var lastResultKey = "";
  function showResult(label, phrase, emoji) {
    var key = label + "|" + phrase + "|" + (emoji || "");
    if (key === lastResultKey) return;
    lastResultKey = key;
    if (emoji) resultEmoji.textContent = emoji;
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

  var lastHighlightId = null;
  function highlightGuide(id) {
    if (id === lastHighlightId) return;
    lastHighlightId = id;
    guideEl.querySelectorAll(".guide-item").forEach(function (el) {
      el.classList.toggle("active", el.dataset.id === id);
    });
  }

  function confirmGesture(gesture) {
    showResult(gesture.label, gesture.phrase, gesture.emoji);
    highlightGuide(gesture.id);
    speak(gesture.phrase);
    addHistory(gesture.phrase);
    lastSpokenId = gesture.id;
    lastSpokenAt = Date.now();
    setStatus("Spoken: “" + gesture.phrase + "”. Show the next gesture.");
  }

  /* ---------- Air writing ----------
     Index finger up (middle/ring/pinky folded) = pen down.
     Fist / open palm / no hand = pen up. Drawing stays on its own
     canvas above the video, so it never disturbs gesture detection. */
  function pushUndo() {
    try {
      undoStack.push(drawCanvas.toDataURL());
      if (undoStack.length > 20) undoStack.shift();
    } catch (e) { /* canvas not ready */ }
  }
  function drawLineTo(point) {
    var width = Number(brushSizeEl.value || 8) * 1.3;
    drawCtx.strokeStyle = drawColor;
    drawCtx.fillStyle = drawColor;
    drawCtx.lineWidth = width;
    drawCtx.lineCap = "round";
    drawCtx.lineJoin = "round";
    if (lastDrawPoint) {
      drawCtx.beginPath();
      drawCtx.moveTo(lastDrawPoint.x, lastDrawPoint.y);
      drawCtx.lineTo(point.x, point.y);
      drawCtx.stroke();
    } else {
      drawCtx.beginPath();
      drawCtx.arc(point.x, point.y, width / 2, 0, Math.PI * 2);
      drawCtx.fill();
    }
    lastDrawPoint = point;
  }
  function penUp() {
    lastDrawPoint = null;
    smoothPoint = null;
  }
  function handleAirWriting(handsList) {
    holdRing.hidden = true;
    candidateId = null;
    if (!handsList.length) {
      penActive = false;
      targetPoint = null;
      setStatus("✍️ Air Writing: cheyyi camera mundu pettu, index finger up chesi rayi.");
      return;
    }
    var lm = handsList[0];
    var states = window.SignGestures.fingerStates(lm);
    var tip = lm[8]; // index fingertip

    // Active zone: map the middle 84% of the camera to the full canvas
    // so corners are reachable without leaving the frame.
    var mx = Math.min(1, Math.max(0, (tip.x - 0.08) / 0.84));
    var my = Math.min(1, Math.max(0, (tip.y - 0.08) / 0.84));
    targetPoint = { x: mx * drawCanvas.width, y: my * drawCanvas.height };
    if (!renderPoint) renderPoint = { x: targetPoint.x, y: targetPoint.y };

    // Relaxed pen rule: index up + middle folded is enough (ring/pinky
    // ignored), so natural pointing does not break the stroke.
    // Inference only sets the target + pen state; the 60fps render loop
    // below draws the actual line, so motion stays perfectly smooth
    // even when hand tracking itself runs slower.
    var penDown = states && states[1] && !states[2];
    if (penDown) {
      penMissFrames = 0;
      if (!penActive) {
        penActive = true;
        strokeLive = true;
        renderPoint = { x: targetPoint.x, y: targetPoint.y };
        lastDrawPoint = null;
        pushUndo();
      }
      setStatus("✍️ Rayistunnav… aapali ante fist / open palm chupinchu.");
    } else if (penActive && penMissFrames < 5) {
      // Grace frames: a 1–2 frame detection flicker must not cut the line.
      penMissFrames++;
    } else {
      penMissFrames = 0;
      penActive = false;
      setStatus("✍️ Pen up. Rayali ante ☝️ index finger matrame up pettu.");
    }
  }

  /* 60fps pen renderer: interpolates toward the latest fingertip target
     every animation frame and draws small segments, so the line glides
     smoothly instead of jumping between slower tracking frames. */
  function penRenderLoop() {
    requestAnimationFrame(penRenderLoop);
    if (!drawMode || !targetPoint || !renderPoint) return;
    var dx = targetPoint.x - renderPoint.x;
    var dy = targetPoint.y - renderPoint.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var k = dist > 90 ? 0.65 : dist > 35 ? 0.5 : 0.38;
    renderPoint = { x: renderPoint.x + dx * k, y: renderPoint.y + dy * k };

    if (strokeLive) {
      drawLineTo(renderPoint);
      if (!penActive && dist < 2.5) {
        strokeLive = false;
        lastDrawPoint = null;
      }
    }
    // Cursor dot at the pen position (overlay canvas coords).
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.beginPath();
    ctx.arc(
      renderPoint.x * canvas.width / drawCanvas.width,
      renderPoint.y * canvas.height / drawCanvas.height,
      penActive ? 10 : 8, 0, Math.PI * 2
    );
    ctx.fillStyle = drawColor;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.restore();
  }
  requestAnimationFrame(penRenderLoop);

  var fpsBadge = document.getElementById("fpsBadge");
  var lastFrameAt = 0;
  var fpsEma = 0;
  var fpsShownAt = 0;
  function updateFps() {
    var now = performance.now();
    if (lastFrameAt) {
      var fps = 1000 / Math.max(1, now - lastFrameAt);
      fpsEma = fpsEma ? fpsEma * 0.85 + fps * 0.15 : fps;
      if (now - fpsShownAt > 500) {
        fpsShownAt = now;
        fpsBadge.hidden = false;
        fpsBadge.textContent = Math.round(fpsEma) + " FPS";
      }
    }
    lastFrameAt = now;
  }

  function onResults(results) {
    if (!running) return;
    updateFps();
    var vw = video.videoWidth || 640;
    var vh = video.videoHeight || 480;
    if (canvas.width !== vw || canvas.height !== vh) {
      canvas.width = vw;   // resizing resets the canvas: only when changed
      canvas.height = vh;
    }
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var handsList = (results.multiHandLandmarks || []).slice(0, 2);
    // In draw mode skip the full skeleton (faster + cleaner); cursor dot only.
    if (!drawMode && window.drawConnectors && window.drawLandmarks && window.HAND_CONNECTIONS) {
      var colours = ["#7ea4f8", "#4ade80"];
      handsList.forEach(function (landmarks, i) {
        drawConnectors(ctx, landmarks, HAND_CONNECTIONS, { color: colours[i % 2], lineWidth: 3 });
        drawLandmarks(ctx, landmarks, { color: "#facc15", lineWidth: 1, radius: 3 });
      });
    }
    ctx.restore();

    if (drawMode) {
      handleAirWriting(handsList);
      return;
    }

    if (!handsList.length) {
      candidateId = null;
      holdRing.hidden = true;
      setStatus("Camera on — no hand seen. Show one or two hands to the camera.");
      return;
    }

    var gesture = window.SignGestures.classifyHands(handsList);
    if (!gesture) {
      candidateId = null;
      holdRing.hidden = true;
      setStatus(handsList.length + (handsList.length === 2 ? " hands" : " hand") +
        " seen, gesture not recognised. Try a gesture from the guide.");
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
      showResult(gesture.label, gesture.phrase, gesture.emoji);
      highlightGuide(gesture.id);
      setStatus("Detected “" + gesture.label + "”. Keep holding to speak.");
    }
  }

  var handsBase = "https://cdn.jsdelivr.net/npm/@mediapipe/hands/";

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      var timer = setTimeout(function () { reject(new Error("timeout: " + src)); }, 10000);
      s.src = src;
      s.onload = function () { clearTimeout(timer); resolve(); };
      s.onerror = function () { clearTimeout(timer); reject(new Error("failed: " + src)); };
      document.head.appendChild(s);
    });
  }

  /** Load MediaPipe from the first CDN mirror that works. */
  async function ensureLibraries() {
    if (window.Hands) return true;
    var bases = [
      "https://cdn.jsdelivr.net/npm/@mediapipe/",
      "https://fastly.jsdelivr.net/npm/@mediapipe/",
      "https://gcore.jsdelivr.net/npm/@mediapipe/",
      "https://testingcf.jsdelivr.net/npm/@mediapipe/",
      "https://unpkg.com/@mediapipe/"
    ];
    for (var i = 0; i < bases.length; i++) {
      try {
        if (!window.drawConnectors) await loadScript(bases[i] + "drawing_utils/drawing_utils.js");
        await loadScript(bases[i] + "hands/hands.js");
        if (window.Hands) {
          handsBase = bases[i] + "hands/";
          return true;
        }
      } catch (e) { /* try next CDN */ }
    }
    return !!window.Hands;
  }

  function initHands() {
    if (hands) return true;
    if (!window.Hands) return false;
    hands = new Hands({
      locateFile: function (file) {
        return handsBase + file;
      }
    });
    hands.setOptions({
      maxNumHands: drawMode ? 1 : 2, // drawing needs one hand: half the work
      modelComplexity: 0, // lite model: much faster, drawing feels instant
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    hands.onResults(onResults);
    return true;
  }

  // Send a small 512x288 copy to MediaPipe: landmarks are normalised,
  // so accuracy stays while inference runs far faster than full 720p.
  var sendCanvas = document.createElement("canvas");
  sendCanvas.width = 512;
  sendCanvas.height = 288;
  var sendCtx = sendCanvas.getContext("2d", { willReadFrequently: true });

  function frameLoop() {
    if (!running) return;
    rafId = requestAnimationFrame(frameLoop);
    if (frameBusy || !hands || video.readyState < 2) return;
    frameBusy = true;
    try {
      sendCtx.drawImage(video, 0, 0, sendCanvas.width, sendCanvas.height);
    } catch (e) { /* frame not ready yet */ }
    hands.send({ image: sendCanvas }).then(function () {
      frameBusy = false;
    }).catch(function () {
      frameBusy = false;
    });
  }

  function stopStream() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (stream) {
      stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
    }
    video.srcObject = null;
  }

  async function openCamera(deviceId) {
    var attempts = [];
    if (deviceId) {
      attempts.push({ video: { deviceId: { exact: deviceId }, width: { ideal: 960 }, height: { ideal: 540 } }, audio: false });
    }
    attempts.push({ video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: "user" }, audio: false });
    attempts.push({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    attempts.push({ video: true, audio: false });

    var lastError = null;
    for (var i = 0; i < attempts.length; i++) {
      try {
        return await navigator.mediaDevices.getUserMedia(attempts[i]);
      } catch (err) {
        lastError = err;
        // Permission denied will not change with different constraints.
        if (err.name === "NotAllowedError" || err.name === "SecurityError") throw err;
      }
    }
    throw lastError;
  }

  async function listCameras(activeDeviceId) {
    try {
      var devices = await navigator.mediaDevices.enumerateDevices();
      var cams = devices.filter(function (d) { return d.kind === "videoinput"; });
      var current = cameraSelect.value;
      cameraSelect.innerHTML = '<option value="">Default camera</option>';
      cams.forEach(function (cam, i) {
        var opt = document.createElement("option");
        opt.value = cam.deviceId;
        opt.textContent = cam.label || ("Camera " + (i + 1));
        cameraSelect.appendChild(opt);
      });
      cameraSelect.value = activeDeviceId || current || "";
    } catch (e) { /* picker is optional; default camera still works */ }
  }

  function cameraErrorHelp(err) {
    if (!window.isSecureContext) {
      showCameraHelp("Camera needs a secure page.", [
        "Open the live HTTPS link (GitHub Pages), not the downloaded file.",
        "Or run it on http://localhost on your laptop."
      ]);
      setStatus("Camera blocked: this page is not on HTTPS or localhost.");
      return;
    }
    if (err.name === "NotAllowedError" || err.name === "SecurityError") {
      showCameraHelp("Camera permission is blocked.", [
        "Click the camera / lock icon in the browser address bar and choose Allow for this site.",
        "On Windows: Settings → Privacy & security → Camera → turn on camera access and allow desktop apps / your browser.",
        "Then reload this page and tap Start Camera again."
      ]);
      setStatus("Camera permission blocked. Allow it in the address bar, then try again.");
    } else if (err.name === "NotFoundError" || err.name === "OverconstrainedError") {
      showCameraHelp("No camera was found.", [
        "Check the laptop camera is not disabled (some laptops have a camera shutter or Fn key).",
        "If you have more than one camera, pick it from the Camera dropdown and tap Start Camera."
      ]);
      setStatus("No camera found on this device.");
    } else if (err.name === "NotReadableError" || err.name === "AbortError") {
      showCameraHelp("Camera is busy or could not start.", [
        "Close other apps using the camera (Zoom, Teams, Meet, Windows Camera app).",
        "Close other browser tabs using the camera, then tap Start Camera again.",
        "If it still fails, restart the browser once."
      ]);
      setStatus("Camera is busy in another app. Close it and try again.");
    } else {
      showCameraHelp("Camera could not start (" + err.name + ").", [
        "Reload the page and tap Start Camera again.",
        "Try Chrome or Edge on the laptop."
      ]);
      setStatus("Camera could not start (" + err.name + ").");
    }
  }

  async function startCamera() {
    hideCameraHelp();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraErrorHelp({ name: "NotFoundError" });
      return;
    }
    startBtn.disabled = true;
    setStatus("Starting camera… click Allow if the browser asks.");

    try {
      stopStream();
      stream = await openCamera(cameraSelect.value || "");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      // Some browsers keep play() pending until frames arrive; never let
      // that block the camera from being marked on.
      await Promise.race([
        video.play().catch(function () { /* stream is live; frames will follow */ }),
        new Promise(function (resolve) { setTimeout(resolve, 2500); })
      ]);

      var track = stream.getVideoTracks()[0];
      var settings = track && track.getSettings ? track.getSettings() : {};
      track.onended = function () {
        if (running) {
          setStatus("Camera stopped. Tap Start Camera to restart it.");
          stopCamera();
        }
      };

      placeholder.style.display = "none";
      liveBadge.hidden = false;
      stopBtn.disabled = false;
      running = true;

      var size = (video.videoWidth || settings.width || "?") + "×" + (video.videoHeight || settings.height || "?");
      var name = track && track.label ? track.label : "camera";
      await listCameras(settings.deviceId || "");

      setStatus("Camera on (" + name + ", " + size + "). Loading gesture recognition…");
      var libsOk = await ensureLibraries();
      if (!libsOk || !initHands()) {
        setStatus("Camera on (" + name + ", " + size + "), but the gesture library could not load. Check internet and reload.");
        return;
      }
      setStatus("Camera on (" + name + ", " + size + "). Show a gesture and hold it for about 1 second.");
      frameLoop();
    } catch (err) {
      running = false;
      startBtn.disabled = false;
      stopBtn.disabled = true;
      placeholder.style.display = "grid";
      cameraErrorHelp(err);
    }
  }

  function stopCamera() {
    running = false;
    stopStream();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    placeholder.style.display = "grid";
    liveBadge.hidden = true;
    fpsBadge.hidden = true;
    lastFrameAt = 0;
    fpsEma = 0;
    penUp();
    holdRing.hidden = true;
    candidateId = null;
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setStatus("Camera stopped.");
  }

  // Gesture guide + demo mode (tap to hear, no camera needed).
  // Each card shows the hand emoji AND a finger diagram:
  // green tall bar = finger UP, grey short bar = finger folded.
  // Order: T=Thumb, I=Index, M=Middle, R=Ring, P=Pinky.
  var BASE_PATTERNS = { hello: "11111", help: "00000", yes: "10000", peace: "01100", wait: "01111" };
  function fingerDiagram(pattern) {
    var wrap = document.createElement("span");
    wrap.className = "fingers";
    var letters = ["T", "I", "M", "R", "P"];
    pattern.split("").forEach(function (ch, i) {
      var f = document.createElement("span");
      f.className = "finger " + (ch === "1" ? "up" : ch === "t" ? "touch" : "down");
      var bar = document.createElement("span");
      bar.className = "bar";
      var fl = document.createElement("span");
      fl.className = "fl";
      fl.textContent = letters[i];
      f.appendChild(bar);
      f.appendChild(fl);
      wrap.appendChild(f);
    });
    return wrap;
  }
  function guideDiagram(g) {
    if (g.both && BASE_PATTERNS[g.both]) {
      var wrap = document.createElement("span");
      wrap.className = "fingers";
      wrap.appendChild(fingerDiagram(BASE_PATTERNS[g.both]));
      var plus = document.createElement("span");
      plus.className = "plus";
      plus.textContent = "+";
      wrap.appendChild(plus);
      wrap.appendChild(fingerDiagram(BASE_PATTERNS[g.both]));
      return wrap;
    }
    if (g.pattern === "pinch") return fingerDiagram("tt111");
    return fingerDiagram(g.pattern || "00000");
  }

  window.SignGestures.GESTURES.forEach(function (g) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "guide-item";
    btn.dataset.id = g.id;
    var emoji = document.createElement("span");
    emoji.className = "g-emoji";
    emoji.textContent = g.emoji || "🖐️";
    var label = document.createElement("span");
    label.className = "g-label";
    label.textContent = g.label;
    var phrase = document.createElement("span");
    phrase.className = "g-phrase";
    phrase.textContent = "🔊 “" + g.phrase + "”";
    var hint = document.createElement("span");
    hint.className = "g-hint";
    hint.textContent = g.hint + "  (green = finger up, grey = folded)";
    btn.appendChild(emoji);
    btn.appendChild(label);
    btn.appendChild(phrase);
    btn.appendChild(guideDiagram(g));
    btn.appendChild(hint);
    btn.addEventListener("click", function () {
      showResult(g.label, g.phrase, g.emoji);
      highlightGuide(g.id);
      speak(g.phrase);
      addHistory(g.phrase);
      setStatus("Demo mode: tapped “" + g.label + "”.");
    });
    guideEl.appendChild(btn);
  });

  startBtn.addEventListener("click", startCamera);
  stopBtn.addEventListener("click", stopCamera);
  cameraSelect.addEventListener("change", function () {
    if (running) startCamera();
  });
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

  /* ---------- Camera zoom (digital, 1x–3x) ---------- */
  function setZoom(value) {
    zoomLevel = Math.min(3, Math.max(1, Number(value) || 1));
    zoomLayer.style.transform = "scale(" + zoomLevel + ")";
    zoomRange.value = String(zoomLevel);
    var label = zoomLevel.toFixed(1) + "×";
    zoomValue.textContent = label;
    zoomBadge.textContent = label;
  }
  zoomRange.addEventListener("input", function () { setZoom(zoomRange.value); });
  document.getElementById("zoomIn").addEventListener("click", function () { setZoom(zoomLevel + 0.25); });
  document.getElementById("zoomOut").addEventListener("click", function () { setZoom(zoomLevel - 0.25); });
  document.getElementById("zoomReset").addEventListener("click", function () { setZoom(1); });
  videoWrap.addEventListener("dblclick", function () { setZoom(zoomLevel > 1.05 ? 1 : 2); });
  videoWrap.addEventListener("wheel", function (e) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoomLevel + (e.deltaY < 0 ? 0.15 : -0.15));
  }, { passive: false });
  setZoom(1);

  /* ---------- Full screen camera ---------- */
  var fullscreenBtn = document.getElementById("fullscreenBtn");
  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else if (videoWrap.requestFullscreen) {
      videoWrap.requestFullscreen().catch(function () {
        setStatus("Full screen ee browser lo support ledu.");
      });
    }
  }
  fullscreenBtn.addEventListener("click", toggleFullscreen);
  document.getElementById("fsExit").addEventListener("click", toggleFullscreen);
  document.getElementById("fsZoomIn").addEventListener("click", function () { setZoom(zoomLevel + 0.25); });
  document.getElementById("fsZoomOut").addEventListener("click", function () { setZoom(zoomLevel - 0.25); });
  document.getElementById("fsDrawToggle").addEventListener("click", function () { drawToggle.click(); });
  document.getElementById("fsClearDraw").addEventListener("click", function () {
    document.getElementById("clearDraw").click();
  });
  document.addEventListener("fullscreenchange", function () {
    fullscreenBtn.textContent = document.fullscreenElement ? "⛶ Exit Full Screen" : "⛶ Full Screen";
  });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "f" || e.key === "F") && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      toggleFullscreen();
    }
  });

  /* ---------- Air writing controls ---------- */
  drawToggle.addEventListener("click", function () {
    drawMode = !drawMode;
    drawToggle.setAttribute("aria-pressed", String(drawMode));
    drawToggle.textContent = drawMode ? "✍️ Air Writing: ON" : "✍️ Air Writing: OFF";
    drawPanel.hidden = !drawMode;
    videoWrap.classList.toggle("drawing", drawMode);
    modeNote.textContent = drawMode ? "✍️ Air Writing mode" : "Gesture mode";
    if (hands) {
      hands.setOptions({
        maxNumHands: drawMode ? 1 : 2,
        modelComplexity: 0,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
    }
    penUp();
    penActive = false;
    targetPoint = null;
    if (drawMode) {
      showResult("Air Writing", "☝️ Index finger tho rayi", "✍️");
      setStatus("✍️ Air Writing ON: index finger up chesi screen meedha rayi. Fist = stop.");
      if (!running) setStatus("✍️ Air Writing ON: camera start cheyyi, leda mouse / touch tho rayi.");
    } else {
      showResult("Ready", "Show a gesture to speak", "🖐️");
      setStatus(running ? "Gesture mode: show a gesture and hold it for about 1 second." : "Camera not started yet.");
    }
  });
  document.getElementById("swatches").addEventListener("click", function (e) {
    var btn = e.target.closest(".swatch");
    if (!btn) return;
    drawColor = btn.dataset.color;
    this.querySelectorAll(".swatch").forEach(function (s) { s.classList.toggle("active", s === btn); });
  });
  document.getElementById("clearDraw").addEventListener("click", function () {
    pushUndo();
    drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
    penUp();
    setStatus("🧹 Drawing clear ayyindi.");
  });
  document.getElementById("undoDraw").addEventListener("click", function () {
    var prev = undoStack.pop();
    if (!prev) { setStatus("Undo cheyyadaniki em ledu."); return; }
    var img = new Image();
    img.onload = function () {
      drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      drawCtx.drawImage(img, 0, 0);
    };
    img.src = prev;
    penUp();
  });
  document.getElementById("downloadDraw").addEventListener("click", function () {
    // Export exactly as seen on screen (mirror-flipped back, dark background).
    var out = document.createElement("canvas");
    out.width = drawCanvas.width;
    out.height = drawCanvas.height;
    var octx = out.getContext("2d");
    octx.fillStyle = "#0b1430";
    octx.fillRect(0, 0, out.width, out.height);
    octx.translate(out.width, 0);
    octx.scale(-1, 1);
    octx.drawImage(drawCanvas, 0, 0);
    var a = document.createElement("a");
    a.download = "air-writing.png";
    a.href = out.toDataURL("image/png");
    a.click();
    setStatus("⬇ Drawing PNG save ayyindi.");
  });

  // Mouse / touch drawing on the same canvas (works without camera too).
  var pointerDrawing = false;
  function pointerPoint(e) {
    var rect = drawCanvas.getBoundingClientRect();
    return {
      // Canvas is CSS-mirrored, so flip X back into canvas coordinates.
      x: (1 - (e.clientX - rect.left) / rect.width) * drawCanvas.width,
      y: ((e.clientY - rect.top) / rect.height) * drawCanvas.height
    };
  }
  drawCanvas.addEventListener("pointerdown", function (e) {
    if (!drawMode) return;
    pointerDrawing = true;
    pushUndo();
    penUp();
    drawLineTo(pointerPoint(e));
    drawCanvas.setPointerCapture(e.pointerId);
  });
  drawCanvas.addEventListener("pointermove", function (e) {
    if (!drawMode || !pointerDrawing) return;
    drawLineTo(pointerPoint(e));
  });
  ["pointerup", "pointercancel"].forEach(function (type) {
    drawCanvas.addEventListener(type, function () {
      pointerDrawing = false;
      penUp();
    });
  });

  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
    listCameras("");
  }

  // Optional: open with ?autostart=1 to start the camera immediately.
  if (/[?&]autostart=1/.test(window.location.search)) {
    startCamera();
  }
})();
