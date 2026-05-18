/**
 * HoloDesk AR — app.js
 * Three.js r128 · MediaPipe Hands · WebXR VR Box SBS
 * Target: iPhone Safari, 60 FPS
 */

/* ═══════════════════════════════════════════════════════════════
   0. CONSTANTS & STATE
   ═══════════════════════════════════════════════════════════════ */
const DPR   = Math.min(window.devicePixelRatio || 1, 2); // cap at 2× for perf
const W     = () => window.innerWidth;
const H     = () => window.innerHeight;

const State = {
  vrMode:       false,
  kbdVisible:   false,
  activeApp:    null,   // 'sphere-game' | 'gesture-game' | 'notepad' | 'keyboard'
  handDetected: false,
  pinching:     false,
  hands: {
    left:  null,
    right: null,
  },
  // Pinch positions (normalised 0–1)
  pinchPos: { x: 0.5, y: 0.5 },
  // Scene objects
  spheres:  [],
  kbdKeys3D: [],
  // Game state
  sphereGame: { active: false, score: 0, timeLeft: 30, interval: null },
  gestureGame:{ active: false, score: 0, currentGesture: null, timeout: null },
};

/* ═══════════════════════════════════════════════════════════════
   1. DOM REFS
   ═══════════════════════════════════════════════════════════════ */
const $  = id => document.getElementById(id);
const camFeed    = $('cam-feed');
const threeCanvas= $('three-canvas');
const handCanvas = $('hand-canvas');
const handCtx    = handCanvas.getContext('2d');
const bootSplash = $('boot-splash');
const bootBar    = $('boot-bar');
const bootHint   = $('boot-hint');
const permScreen = $('permission-screen');
const dashboard  = $('dashboard');
const fpsCounter = $('fps-counter');
const handStatus = $('hand-status');

/* ═══════════════════════════════════════════════════════════════
   2. RESIZE HANDLER
   ═══════════════════════════════════════════════════════════════ */
function resizeAll() {
  const w = W(), h = H();
  // Hand canvas
  handCanvas.width  = w * DPR;
  handCanvas.height = h * DPR;
  handCanvas.style.width  = w + 'px';
  handCanvas.style.height = h + 'px';
  handCtx.scale(DPR, DPR);
  // Three.js
  if (renderer) {
    renderer.setSize(w, h);
    camera.aspect = State.vrMode ? (w / 2) / h : w / h;
    camera.updateProjectionMatrix();
  }
}
window.addEventListener('resize', resizeAll);

/* ═══════════════════════════════════════════════════════════════
   3. THREE.JS SCENE
   ═══════════════════════════════════════════════════════════════ */
let renderer, scene, camera, clock, raycaster;

function initThree() {
  scene    = new THREE.Scene();
  clock    = new THREE.Clock();
  raycaster= new THREE.Raycaster();

  camera = new THREE.PerspectiveCamera(70, W() / H(), 0.01, 100);
  camera.position.set(0, 0, 2);

  renderer = new THREE.WebGLRenderer({
    canvas:    threeCanvas,
    alpha:     true,          // transparent — camera feed shows through
    antialias: false,         // off for mobile perf
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(DPR);
  renderer.setSize(W(), H());
  renderer.setClearColor(0x000000, 0);

  // Ambient + directional light
  const ambient = new THREE.AmbientLight(0x00f5ff, 0.4);
  scene.add(ambient);
  const dir = new THREE.DirectionalLight(0xffffff, 0.8);
  dir.position.set(1, 2, 3);
  scene.add(dir);

  // Point lights for holo effect
  const pl1 = new THREE.PointLight(0x7b2fff, 2, 8);
  pl1.position.set(-2, 1, 1);
  scene.add(pl1);
  const pl2 = new THREE.PointLight(0x00f5ff, 1.5, 8);
  pl2.position.set(2, -1, 1);
  scene.add(pl2);

  buildDashboard3D();
  buildKeyboard3D();
  animate();
}

/* ─── 3D Dashboard Plane (floating ring of icons) ─────────────── */
function buildDashboard3D() {
  // Nothing heavy — icons are HTML. We add subtle floating particles.
  const geo   = new THREE.IcosahedronGeometry(0.06, 0);
  const mat   = new THREE.MeshStandardMaterial({ color: 0x00f5ff, emissive: 0x00f5ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.7 });
  for (let i = 0; i < 24; i++) {
    const m = new THREE.Mesh(geo, mat.clone());
    m.position.set(
      (Math.random() - 0.5) * 4,
      (Math.random() - 0.5) * 3,
      (Math.random() - 0.5) * 2 - 1,
    );
    m.userData.floatSpeed = 0.3 + Math.random() * 0.5;
    m.userData.floatAmp   = 0.05 + Math.random() * 0.1;
    m.userData.floatOff   = Math.random() * Math.PI * 2;
    m.userData.isParticle = true;
    scene.add(m);
  }
}

/* ─── 3D Keyboard ──────────────────────────────────────────────── */
const KB_ROWS = [
  ['Q','W','E','R','T','Y','U','I','O','P'],
  ['A','S','D','F','G','H','J','K','L'],
  ['Z','X','C','V','B','N','M','⌫'],
  ['🎙','SPACE','↵'],
];
const KB_W = 0.11, KB_H = 0.09, KB_GAP = 0.015;

function buildKeyboard3D() {
  State.kbdGroup = new THREE.Group();
  State.kbdGroup.visible = false;
  scene.add(State.kbdGroup);

  const keyMat = new THREE.MeshStandardMaterial({
    color: 0x001a2a,
    emissive: 0x002233,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0.88,
  });
  const keyGeo = new THREE.BoxGeometry(KB_W, KB_H, 0.03);

  KB_ROWS.forEach((row, ri) => {
    const totalW = row.length * (KB_W + KB_GAP) - KB_GAP;
    const startX = -totalW / 2 + KB_W / 2;
    row.forEach((label, ci) => {
      const mat = keyMat.clone();
      const mesh = new THREE.Mesh(keyGeo, mat);
      mesh.position.set(
        startX + ci * (KB_W + KB_GAP),
        1.2 - ri * (KB_H + KB_GAP + 0.01) - 1.6,
        0,
      );
      mesh.userData.keyLabel = label;
      mesh.userData.isKey    = true;
      State.kbdGroup.add(mesh);
      State.kbdKeys3D.push(mesh);
    });
  });
}

/* ─── Sphere Hit Game objects ──────────────────────────────────── */
function spawnSphere() {
  const geo = new THREE.SphereGeometry(0.12 + Math.random() * 0.1, 10, 10);
  const hue = Math.random();
  const col = new THREE.Color().setHSL(hue, 1, 0.6);
  const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, transparent: true, opacity: 0.9 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(
    (Math.random() - 0.5) * 2.4,
    (Math.random() - 0.5) * 1.8,
    -0.5 - Math.random() * 0.5,
  );
  mesh.userData.isSphere = true;
  mesh.userData.vel      = new THREE.Vector3(
    (Math.random() - 0.5) * 0.4,
    (Math.random() - 0.5) * 0.4,
    0,
  );
  scene.add(mesh);
  State.spheres.push(mesh);
  return mesh;
}

function removeSphere(mesh) {
  scene.remove(mesh);
  mesh.geometry.dispose();
  mesh.material.dispose();
  State.spheres = State.spheres.filter(s => s !== mesh);
}

/* ═══════════════════════════════════════════════════════════════
   4. ANIMATION LOOP
   ═══════════════════════════════════════════════════════════════ */
let frameCount = 0, lastFpsTime = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const dt  = clock.getDelta();
  const now = performance.now();

  // FPS counter (update every 30 frames)
  frameCount++;
  if (frameCount % 30 === 0) {
    const fps = Math.round(30000 / (now - lastFpsTime));
    lastFpsTime = now;
    fpsCounter.textContent = fps + ' FPS';
  }

  // Float particles
  scene.children.forEach(obj => {
    if (!obj.userData.isParticle) return;
    const t = clock.elapsedTime;
    obj.position.y += Math.sin(t * obj.userData.floatSpeed + obj.userData.floatOff) * obj.userData.floatAmp * dt;
    obj.rotation.x += dt * 0.3;
    obj.rotation.y += dt * 0.5;
  });

  // Move spheres (sphere game)
  if (State.sphereGame.active) {
    State.spheres.forEach(s => {
      s.position.addScaledVector(s.userData.vel, dt);
      // Bounce off walls
      if (Math.abs(s.position.x) > 1.8) s.userData.vel.x *= -1;
      if (Math.abs(s.position.y) > 1.4) s.userData.vel.y *= -1;
      s.rotation.x += dt * 1.2;
      s.rotation.y += dt * 0.8;
    });
    checkSphereHit();
  }

  // Keyboard bobbing
  if (State.kbdGroup && State.kbdGroup.visible) {
    State.kbdGroup.position.y = Math.sin(clock.elapsedTime * 0.6) * 0.015;
  }

  // Render (VR or normal)
  if (State.vrMode) {
    renderVR();
  } else {
    renderer.setViewport(0, 0, W(), H());
    renderer.setScissor(0, 0, W(), H());
    renderer.setScissorTest(false);
    renderer.render(scene, camera);
  }
}

/* ─── VR Side-by-Side Render ────────────────────────────────────── */
function renderVR() {
  const w = W(), h = H();
  const hw = w / 2;
  renderer.setScissorTest(true);

  // IPD offset (subtle)
  const ipd = 0.03;

  // LEFT EYE
  renderer.setViewport(0, 0, hw, h);
  renderer.setScissor(0, 0, hw, h);
  camera.setViewOffset(w, h, 0, 0, hw, h);
  camera.position.x = -ipd;
  renderer.render(scene, camera);

  // RIGHT EYE
  renderer.setViewport(hw, 0, hw, h);
  renderer.setScissor(hw, 0, hw, h);
  camera.setViewOffset(w, h, hw, 0, hw, h);
  camera.position.x = ipd;
  renderer.render(scene, camera);

  camera.clearViewOffset();
  camera.position.x = 0;
  renderer.setScissorTest(false);
}

/* ═══════════════════════════════════════════════════════════════
   5. CAMERA / MEDIAPIPE
   ═══════════════════════════════════════════════════════════════ */
async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { exact: 'environment' }, // rear camera
        width:  { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 60, max: 60 },
      },
      audio: false,
    });
    camFeed.srcObject = stream;
    await camFeed.play();
    initMediaPipe();
  } catch (err) {
    console.warn('Rear camera failed, trying any camera:', err);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      camFeed.srcObject = stream;
      await camFeed.play();
      initMediaPipe();
    } catch (e) {
      bootHint.textContent = '⚠ Camera error: ' + e.message;
    }
  }
}

function initMediaPipe() {
  const hands = new Hands({
    locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });

  hands.setOptions({
    maxNumHands:           2,
    modelComplexity:       0,   // 0 = fastest
    minDetectionConfidence:0.7,
    minTrackingConfidence: 0.6,
  });

  hands.onResults(onHandResults);

  // Use MediaPipe Camera util
  const mpCam = new Camera(camFeed, {
    onFrame: async () => { await hands.send({ image: camFeed }); },
    width: 640, height: 360,
  });
  mpCam.start().catch(e => console.warn('MPCam error:', e));
}

/* ─── Hand Results callback ──────────────────────────────────────── */
function onHandResults(results) {
  // Clear overlay
  handCtx.clearRect(0, 0, W(), H());

  if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
    State.handDetected = false;
    handStatus.textContent = '✋ Scanning…';
    handStatus.style.color = 'rgba(220,245,255,0.45)';
    hidePinchCursor();
    return;
  }

  State.handDetected = true;
  handStatus.textContent = `🖐 ${results.multiHandLandmarks.length} Hand${results.multiHandLandmarks.length > 1 ? 's' : ''}`;
  handStatus.style.color = '#39ff14';

  results.multiHandLandmarks.forEach((landmarks, idx) => {
    const handedness = results.multiHandedness?.[idx]?.label ?? 'Right';
    drawHandSkeleton(landmarks, handedness);
    processPinch(landmarks, handedness);
  });
}

/* ─── Draw skeleton on overlay canvas ───────────────────────────── */
const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],         // thumb
  [0,5],[5,6],[6,7],[7,8],         // index
  [0,9],[9,10],[10,11],[11,12],    // middle
  [0,13],[13,14],[14,15],[15,16],  // ring
  [0,17],[17,18],[18,19],[19,20],  // pinky
  [5,9],[9,13],[13,17],            // palm
];

function drawHandSkeleton(lm, label) {
  const w = W(), h = H();
  const col = label === 'Left' ? '#7b2fff' : '#00f5ff';

  // Connections
  handCtx.strokeStyle = col;
  handCtx.lineWidth   = 2;
  handCtx.globalAlpha = 0.65;
  CONNECTIONS.forEach(([a, b]) => {
    handCtx.beginPath();
    handCtx.moveTo(lm[a].x * w, lm[a].y * h);
    handCtx.lineTo(lm[b].x * w, lm[b].y * h);
    handCtx.stroke();
  });

  // Joints
  lm.forEach((pt, i) => {
    handCtx.beginPath();
    handCtx.arc(pt.x * w, pt.y * h, i === 0 ? 6 : 3, 0, Math.PI * 2);
    handCtx.fillStyle = col;
    handCtx.globalAlpha = 0.9;
    handCtx.fill();
  });

  handCtx.globalAlpha = 1;
}

/* ─── Pinch detection ────────────────────────────────────────────── */
function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function processPinch(lm, label) {
  const thumb = lm[4];
  const index = lm[8];
  const d     = dist2D(thumb, index);
  const isPinching = d < 0.055;  // threshold in normalised coords

  // Midpoint
  const mx = (thumb.x + index.x) / 2;
  const my = (thumb.y + index.y) / 2;

  updatePinchCursor(mx * W(), my * H(), isPinching);

  if (isPinching && !State.pinching) {
    // Pinch START
    State.pinching = true;
    State.pinchPos  = { x: mx, y: my };
    handlePinchStart(mx, my);
  } else if (!isPinching && State.pinching) {
    // Pinch END
    State.pinching = false;
  }
}

/* ─── Pinch cursor element ───────────────────────────────────────── */
let pinchCursor = null;
function ensurePinchCursor() {
  if (pinchCursor) return;
  pinchCursor = document.createElement('div');
  pinchCursor.className = 'pinch-cursor';
  document.body.appendChild(pinchCursor);
}
function updatePinchCursor(x, y, isPinching) {
  ensurePinchCursor();
  pinchCursor.style.left = x + 'px';
  pinchCursor.style.top  = y + 'px';
  pinchCursor.classList.toggle('pinching', isPinching);
}
function hidePinchCursor() {
  if (pinchCursor) { pinchCursor.style.left = '-999px'; }
}

/* ─── Pinch → UI interaction ─────────────────────────────────────── */
function handlePinchStart(nx, ny) {
  // Convert normalised → screen
  const sx = nx * W();
  const sy = ny * H();

  // Check HTML element hit
  const el = document.elementFromPoint(sx, sy);
  if (el) {
    const appIcon = el.closest('[data-app]');
    if (appIcon) { openApp(appIcon.dataset.app); return; }

    const closeBtn = el.closest('[data-close]');
    if (closeBtn) { closeApp(closeBtn.dataset.close); return; }

    const kbdKey = el.closest('.kbd-key');
    if (kbdKey) { pressKey(kbdKey.dataset.key); return; }
  }

  // Check 3D sphere hit (sphere game)
  if (State.sphereGame.active) {
    checkSphereHit(sx, sy, true);
  }

  // Check 3D keyboard key hit
  if (State.kbdVisible && State.kbdGroup.visible) {
    check3DKeyHit(nx, ny);
  }

  // Gesture game check
  if (State.gestureGame.active) {
    evaluateGestureInput();
  }
}

/* ═══════════════════════════════════════════════════════════════
   6. APP MANAGEMENT
   ═══════════════════════════════════════════════════════════════ */
function openApp(appId) {
  State.activeApp = appId;

  // Flash icon
  const icon = document.querySelector(`[data-app="${appId}"]`);
  if (icon) { icon.classList.add('active-glow'); setTimeout(() => icon.classList.remove('active-glow'), 400); }

  switch (appId) {
    case 'sphere-game':  startSphereGame();  break;
    case 'gesture-game': startGestureGame(); break;
    case 'notepad':      openNotepad();      break;
    case 'keyboard':     toggleKeyboard();   break;
  }
}

function closeApp(appId) {
  switch (appId) {
    case 'notepad':
      $('notepad-overlay').classList.add('hidden');
      break;
    case 'sphere-game':
      stopSphereGame();
      break;
    case 'gesture-game':
      stopGestureGame();
      break;
  }
  State.activeApp = null;
}

/* ─── Notepad ────────────────────────────────────────────────────── */
function openNotepad() {
  $('notepad-overlay').classList.remove('hidden');
}

/* ─── Voice Input (Web Speech API) ──────────────────────────────── */
let recognition = null;
$('btn-voice') && $('btn-voice').addEventListener('click', toggleVoice);

function toggleVoice() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) { $('voice-status').textContent = '⚠ Not supported'; return; }

  if (recognition) {
    recognition.stop();
    recognition = null;
    $('voice-status').textContent = '';
    $('btn-voice').textContent = '🎙 Voice Input';
    return;
  }

  recognition = new SpeechRec();
  recognition.continuous     = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  $('btn-voice').textContent = '⏹ Stop';
  $('voice-status').textContent = '🔴 Listening…';

  recognition.onresult = e => {
    const note = $('notepad-text');
    let transcript = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      transcript += e.results[i][0].transcript;
    }
    note.value += transcript;
  };

  recognition.onerror = () => {
    $('voice-status').textContent = '⚠ Error';
    recognition = null;
    $('btn-voice').textContent = '🎙 Voice Input';
  };

  recognition.onend = () => {
    $('voice-status').textContent = '';
    $('btn-voice').textContent = '🎙 Voice Input';
    recognition = null;
  };

  recognition.start();
}

$('btn-clear-note') && $('btn-clear-note').addEventListener('click', () => {
  $('notepad-text').value = '';
});

/* ═══════════════════════════════════════════════════════════════
   7. SPHERE HIT GAME
   ═══════════════════════════════════════════════════════════════ */
function startSphereGame() {
  $('sphere-hud').classList.remove('hidden');
  dashboard.classList.add('hidden');
  State.sphereGame.active  = true;
  State.sphereGame.score   = 0;
  State.sphereGame.timeLeft= 30;
  updateSphereHUD();

  // Spawn initial spheres
  for (let i = 0; i < 5; i++) spawnSphere();

  // Countdown timer
  State.sphereGame.interval = setInterval(() => {
    State.sphereGame.timeLeft--;
    updateSphereHUD();
    if (State.sphereGame.timeLeft <= 0) stopSphereGame();
    // Spawn more over time
    if (Math.random() < 0.4 && State.spheres.length < 10) spawnSphere();
  }, 1000);
}

function stopSphereGame() {
  clearInterval(State.sphereGame.interval);
  State.sphereGame.active = false;
  State.spheres.forEach(s => scene.remove(s));
  State.spheres = [];
  $('sphere-hud').classList.add('hidden');
  dashboard.classList.remove('hidden');
}

function updateSphereHUD() {
  $('sphere-score').textContent = 'Score: ' + State.sphereGame.score;
  $('sphere-timer').textContent = '⏱ ' + State.sphereGame.timeLeft + 's';
}

function checkSphereHit(sx, sy, fromPinch = false) {
  if (!State.sphereGame.active || !fromPinch) return;

  // Raycast from screen point
  const ndcX =  (sx / W()) * 2 - 1;
  const ndcY = -(sy / H()) * 2 + 1;
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);

  const hits = raycaster.intersectObjects(State.spheres);
  if (hits.length > 0) {
    const hit = hits[0].object;
    hitEffect(hit.position.clone());
    removeSphere(hit);
    spawnSphere();
    State.sphereGame.score += 10;
    updateSphereHUD();
  }
}

function hitEffect(pos) {
  // Spawn a quick particle burst
  const geo = new THREE.SphereGeometry(0.04, 4, 4);
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 1 });
    const m   = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    m.userData.vel = new THREE.Vector3(
      (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 1.5,
      (Math.random() - 0.5) * 0.5,
    );
    m.userData.life = 1;
    scene.add(m);
    // Animate & remove
    const tick = () => {
      m.userData.life -= 0.07;
      if (m.userData.life <= 0) { scene.remove(m); return; }
      m.position.addScaledVector(m.userData.vel, 0.016);
      m.material.opacity = m.userData.life;
      requestAnimationFrame(tick);
    };
    tick();
  }
}

/* ═══════════════════════════════════════════════════════════════
   8. GESTURE REACT GAME
   ═══════════════════════════════════════════════════════════════ */
const GESTURES = [
  { name: '✌️ Peace',      emoji: '✌️', hint: 'Show Peace sign' },
  { name: '👍 Thumbs Up',  emoji: '👍', hint: 'Thumbs Up!' },
  { name: '☝️ Point Up',   emoji: '☝️', hint: 'Point Up!' },
  { name: '🤙 Hang Loose', emoji: '🤙', hint: 'Hang Loose!' },
  { name: '✊ Fist',        emoji: '✊', hint: 'Make a Fist!' },
];

function startGestureGame() {
  $('gesture-hud').classList.remove('hidden');
  dashboard.classList.add('hidden');
  State.gestureGame.active = true;
  State.gestureGame.score  = 0;
  $('gesture-score').textContent = 'Score: 0';
  nextGesturePrompt();
}

function stopGestureGame() {
  clearTimeout(State.gestureGame.timeout);
  State.gestureGame.active = false;
  State.gestureGame.currentGesture = null;
  $('gesture-hud').classList.add('hidden');
  $('gesture-prompt').classList.add('hidden');
  dashboard.classList.remove('hidden');
}

function nextGesturePrompt() {
  const g = GESTURES[Math.floor(Math.random() * GESTURES.length)];
  State.gestureGame.currentGesture = g;
  const el = $('gesture-prompt');
  el.classList.remove('hidden');
  el.innerHTML = `<div style="font-size:36px">${g.emoji}</div><div style="font-size:13px;margin-top:6px;opacity:.7">${g.hint}</div>`;

  // Auto-advance after 4s (if not answered)
  State.gestureGame.timeout = setTimeout(() => {
    if (State.gestureGame.active) nextGesturePrompt();
  }, 4000);
}

function evaluateGestureInput() {
  // Simplified: award points on any pinch while game is active
  clearTimeout(State.gestureGame.timeout);
  State.gestureGame.score += 5;
  $('gesture-score').textContent = 'Score: ' + State.gestureGame.score;
  nextGesturePrompt();
}

/* ═══════════════════════════════════════════════════════════════
   9. VIRTUAL KEYBOARD
   ═══════════════════════════════════════════════════════════════ */
function toggleKeyboard() {
  State.kbdVisible = !State.kbdVisible;
  const kbdEl = $('kbd-2d-fallback') || buildKbd2D();
  kbdEl.classList.toggle('visible', State.kbdVisible);
  if (State.kbdGroup) State.kbdGroup.visible = State.kbdVisible;
  $('btn-kbd').classList.toggle('active', State.kbdVisible);
}

function buildKbd2D() {
  const div = document.createElement('div');
  div.id = 'kbd-2d-fallback';

  KB_ROWS.forEach(row => {
    const rowDiv = document.createElement('div');
    rowDiv.className = 'kbd-row';
    row.forEach(label => {
      const btn = document.createElement('div');
      btn.className = 'kbd-key';
      if (label === 'SPACE') btn.classList.add('space');
      if (['⌫','↵','🎙'].includes(label)) btn.classList.add('wide');
      btn.textContent = label;
      btn.dataset.key = label;
      btn.addEventListener('pointerdown', () => pressKey(label));
      rowDiv.appendChild(btn);
    });
    div.appendChild(rowDiv);
  });

  // Voice row hint
  const voiceRow = document.createElement('div');
  voiceRow.className = 'kbd-voice-row';
  voiceRow.innerHTML = '<span style="font-size:10px;color:rgba(220,245,255,.4)">Pinch keys · 🎙 for voice</span>';
  div.appendChild(voiceRow);

  document.getElementById('hud').appendChild(div);
  return div;
}

function pressKey(label) {
  // Flash key
  const keys = document.querySelectorAll(`[data-key="${label}"]`);
  keys.forEach(k => { k.classList.add('pressed'); setTimeout(() => k.classList.remove('pressed'), 140); });

  // Feed to notepad if open
  const note = $('notepad-text');
  if (!note) return;

  if (label === '⌫') {
    note.value = note.value.slice(0, -1);
  } else if (label === '↵') {
    note.value += '\n';
  } else if (label === 'SPACE') {
    note.value += ' ';
  } else if (label === '🎙') {
    openNotepad();
    toggleVoice();
  } else {
    note.value += label;
  }
}

function check3DKeyHit(nx, ny) {
  const ndcX =  nx * 2 - 1;
  const ndcY = -ny * 2 + 1;
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  const hits = raycaster.intersectObjects(State.kbdKeys3D);
  if (hits.length > 0) {
    const key = hits[0].object;
    pressKey(key.userData.keyLabel);
    // Flash 3D key
    const origCol = key.material.color.getHex();
    key.material.color.set(0x00f5ff);
    key.material.emissive.set(0x00f5ff);
    setTimeout(() => {
      key.material.color.setHex(origCol);
      key.material.emissive.setHex(0x002233);
    }, 150);
  }
}

/* ═══════════════════════════════════════════════════════════════
   10. VR MODE
   ═══════════════════════════════════════════════════════════════ */
function toggleVR() {
  State.vrMode = !State.vrMode;
  document.body.classList.toggle('vr-mode', State.vrMode);
  $('vr-indicator').classList.toggle('hidden', !State.vrMode);
  $('btn-vr').classList.toggle('active', State.vrMode);

  if (State.vrMode) {
    // Lock to landscape hint (can't force on iOS)
    camera.aspect = (W() / 2) / H();
  } else {
    camera.clearViewOffset();
    camera.aspect = W() / H();
  }
  camera.updateProjectionMatrix();
  renderer.setSize(W(), H());
}

/* ═══════════════════════════════════════════════════════════════
   11. BOTTOM CONTROLS
   ═══════════════════════════════════════════════════════════════ */
$('btn-vr').addEventListener('click', toggleVR);

$('btn-home').addEventListener('click', () => {
  // Close everything, show dashboard
  ['notepad-overlay','sphere-hud','gesture-hud'].forEach(id => $( id)?.classList.add('hidden'));
  stopSphereGame();
  stopGestureGame();
  dashboard.classList.remove('hidden');
  State.activeApp = null;
});

$('btn-kbd').addEventListener('click', toggleKeyboard);

// Close buttons (delegated)
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-close]');
  if (btn) closeApp(btn.dataset.close);
});

// App icons (tap)
document.querySelectorAll('.app-icon').forEach(icon => {
  icon.addEventListener('click', () => openApp(icon.dataset.app));
});

/* ═══════════════════════════════════════════════════════════════
   12. BOOT SEQUENCE
   ═══════════════════════════════════════════════════════════════ */
async function boot() {
  const steps = [
    { pct: 15, msg: 'Initialising Three.js engine…' },
    { pct: 35, msg: 'Loading MediaPipe Hands…'       },
    { pct: 55, msg: 'Requesting camera access…'       },
    { pct: 80, msg: 'Building AR scene…'              },
    { pct: 100, msg: 'Ready 🚀'                        },
  ];

  for (const step of steps) {
    bootBar.style.width  = step.pct + '%';
    bootHint.textContent = step.msg;
    await sleep(420);
  }

  // Init Three.js (always safe)
  initThree();
  resizeAll();

  await sleep(200);

  // Check camera permission
  const hasPerm = await checkCameraPermission();
  if (!hasPerm) {
    bootSplash.classList.add('hidden');
    permScreen.classList.remove('hidden');

    $('btn-grant').addEventListener('click', async () => {
      permScreen.classList.add('hidden');
      bootSplash.classList.remove('hidden');
      bootHint.textContent = 'Starting camera…';
      await startCamera();
      finishBoot();
    });
    return;
  }

  await startCamera();
  finishBoot();
}

async function checkCameraPermission() {
  if (!navigator.permissions) return false;
  try {
    const status = await navigator.permissions.query({ name: 'camera' });
    return status.state === 'granted';
  } catch {
    return false;
  }
}

function finishBoot() {
  bootSplash.classList.add('hidden');
  dashboard.classList.remove('hidden');
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ═══════════════════════════════════════════════════════════════
   13. START
   ═══════════════════════════════════════════════════════════════ */
window.addEventListener('DOMContentLoaded', boot);
