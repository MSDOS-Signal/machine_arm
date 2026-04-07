const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function averagePoints(points, indices) {
  const total = indices.reduce((accumulator, index) => {
    const point = points[index];
    accumulator.x += point.x;
    accumulator.y += point.y;
    accumulator.z += point.z;
    return accumulator;
  }, { x: 0, y: 0, z: 0 });

  return {
    x: total.x / indices.length,
    y: total.y / indices.length,
    z: total.z / indices.length,
  };
}

export class HandTracker {
  constructor({ videoEl, overlayEl, onGesture, onStatus }) {
    this.video = videoEl;
    this.overlay = overlayEl;
    this.context = this.overlay.getContext('2d');
    this.onGesture = onGesture;
    this.onStatus = onStatus;
    this.isRunning = false;
    this.handLandmarker = null;
    this.stream = null;
    this.filteredGesture = null;
    this.lastVideoTime = -1;
    this.lastSentMissing = false;
  }

  async ensureModel() {
    if (this.handLandmarker) {
      return;
    }

    this.onStatus?.({
      state: 'loading',
      detail: '加载 MediaPipe 手势模型',
    });

    const wasmRoot = new URL(`${import.meta.env.BASE_URL}mediapipe/wasm/`, window.location.href).toString();
    const modelPath = new URL(`${import.meta.env.BASE_URL}models/hand_landmarker.task`, window.location.href).toString();

    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const vision = await FilesetResolver.forVisionTasks(wasmRoot);
    try {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.45,
      });
    } catch (error) {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.45,
      });
      console.warn('GPU delegate unavailable, fallback to CPU.', error);
    }

    this.onStatus?.({
      state: 'ready',
      detail: '手势模型已就绪',
    });
  }

  async start() {
    if (this.isRunning) {
      return;
    }

    await this.ensureModel();

    this.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    this.video.srcObject = this.stream;
    await this.video.play();
    this.isRunning = true;
    this.lastVideoTime = -1;
    this.onStatus?.({
      state: 'running',
      detail: '摄像头运行中',
    });
    this.loop();
  }

  stop() {
    this.isRunning = false;
    cancelAnimationFrame(this.frame);

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
    }

    this.stream = null;
    this.video.srcObject = null;
    this.context.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.filteredGesture = null;
    this.lastSentMissing = false;
    this.onGesture?.({ detected: false });

    this.onStatus?.({
      state: 'stopped',
      detail: '摄像头已停止',
    });
  }

  syncOverlaySize() {
    if (!this.video.videoWidth || !this.video.videoHeight) {
      return;
    }

    if (this.overlay.width !== this.video.videoWidth || this.overlay.height !== this.video.videoHeight) {
      this.overlay.width = this.video.videoWidth;
      this.overlay.height = this.video.videoHeight;
    }
  }

  drawGuides() {
    const ctx = this.context;
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.strokeStyle = 'rgba(107, 231, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 32, this.overlay.width - 64, this.overlay.height - 64);
  }

  drawHand(landmarks) {
    const ctx = this.context;
    ctx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    ctx.strokeStyle = 'rgba(107, 231, 255, 0.85)';
    ctx.fillStyle = 'rgba(222, 252, 255, 0.95)';
    ctx.lineWidth = 3;

    for (const [from, to] of HAND_CONNECTIONS) {
      const a = landmarks[from];
      const b = landmarks[to];
      ctx.beginPath();
      ctx.moveTo(a.x * this.overlay.width, a.y * this.overlay.height);
      ctx.lineTo(b.x * this.overlay.width, b.y * this.overlay.height);
      ctx.stroke();
    }

    for (const point of landmarks) {
      ctx.beginPath();
      ctx.arc(point.x * this.overlay.width, point.y * this.overlay.height, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  emitNoHand() {
    if (!this.lastSentMissing) {
      this.onGesture?.({ detected: false });
      this.lastSentMissing = true;
    }
  }

  processResult(result) {
    const landmarks = result.landmarks?.[0];

    if (!landmarks) {
      this.drawGuides();
      this.emitNoHand();
      return;
    }

    this.lastSentMissing = false;
    this.drawHand(landmarks);

    const palmCenter = averagePoints(landmarks, [0, 5, 9, 13, 17]);
    const palmSize = Math.max(distance(landmarks[5], landmarks[17]), 0.02);
    const pinchDistance = distance(landmarks[4], landmarks[8]) / palmSize;
    const rawPinch = 1 - clamp((pinchDistance - 0.28) / 0.58, 0, 1);
    const rawDepth = clamp(((-palmCenter.z) - 0.02) / 0.24, 0, 1);
    const handedness = result.handednesses?.[0]?.[0]?.categoryName === 'Right' ? '右' : '左';

    const rawGesture = {
      detected: true,
      handedness,
      screen: {
        x: 1 - palmCenter.x,
        y: palmCenter.y,
      },
      depth: rawDepth,
      pinch: rawPinch,
    };

    if (!this.filteredGesture) {
      this.filteredGesture = rawGesture;
    } else {
      this.filteredGesture = {
        detected: true,
        handedness,
        screen: {
          x: lerp(this.filteredGesture.screen.x, rawGesture.screen.x, 0.35),
          y: lerp(this.filteredGesture.screen.y, rawGesture.screen.y, 0.35),
        },
        depth: lerp(this.filteredGesture.depth, rawGesture.depth, 0.3),
        pinch: lerp(this.filteredGesture.pinch, rawGesture.pinch, 0.42),
      };
    }

    this.onGesture?.(this.filteredGesture);
  }

  loop() {
    if (!this.isRunning) {
      return;
    }

    this.syncOverlaySize();

    if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && this.video.currentTime !== this.lastVideoTime) {
      const result = this.handLandmarker.detectForVideo(this.video, performance.now());
      this.processResult(result);
      this.lastVideoTime = this.video.currentTime;
    } else {
      this.drawGuides();
    }

    this.frame = requestAnimationFrame(() => this.loop());
  }
}
