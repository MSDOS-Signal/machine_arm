import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import './style.css';
import { RobotArmScene } from './robotArmScene.js';
import { HandTracker } from './handTracker.js';

const app = document.querySelector('#app');

app.innerHTML = `
  <div class="app-shell">
    <header class="hero-bar">
      <div class="hero-copy">
        <p class="eyebrow">Three-Axis Robot Arm / Vision Control</p>
        <h1>3 轴机械臂手势跟随模拟</h1>
        <p class="subtitle">
          用摄像头识别手势，控制机械臂末端在工作台上移动；捏合手指时闭合夹爪，靠近物块即可抓取。
        </p>
      </div>
      <div class="hero-metrics">
        <div class="metric-card">
          <span>控制模式</span>
          <strong id="modeLabel">手动</strong>
        </div>
        <div class="metric-card">
          <span>夹爪状态</span>
          <strong id="grabState">张开</strong>
        </div>
        <div class="metric-card">
          <span>抓取目标</span>
          <strong id="holdingState">空闲</strong>
        </div>
      </div>
    </header>

    <main class="workspace">
      <section class="panel scene-panel">
        <div class="panel-head">
          <div>
            <p class="panel-kicker">机械臂工作台</p>
            <h2>3D 仿真视图</h2>
          </div>
          <div class="head-badges">
            <span class="badge badge-live">实时动画</span>
            <span class="badge">抓取逻辑</span>
            <span class="badge">逆运动学</span>
          </div>
        </div>
        <div id="viewport" class="viewport"></div>
        <div class="viewport-footer">
          <div>
            <span class="footer-label">末端坐标</span>
            <strong id="effectorReadout">0.00 / 0.00 / 0.00</strong>
          </div>
          <div>
            <span class="footer-label">目标坐标</span>
            <strong id="targetReadout">0.00 / 0.00 / 0.00</strong>
          </div>
          <div>
            <span class="footer-label">工作空间</span>
            <strong id="reachState">正常</strong>
          </div>
        </div>
      </section>

      <section class="side-column">
        <section class="panel camera-panel">
          <div class="panel-head">
            <div>
              <p class="panel-kicker">视觉输入</p>
              <h2>摄像头与手势识别</h2>
            </div>
            <span id="cameraStatusPill" class="badge badge-muted">未启动</span>
          </div>
          <div class="camera-stage">
            <video id="cameraFeed" class="camera-feed" autoplay playsinline muted></video>
            <canvas id="cameraOverlay" class="camera-overlay"></canvas>
            <div class="camera-mask">
              <div class="camera-guide">
                <span>把手放进框内</span>
              </div>
            </div>
          </div>
          <div class="camera-actions">
            <button id="startCameraBtn" class="action primary" type="button">启动摄像头</button>
            <button id="stopCameraBtn" class="action" type="button" disabled>停止</button>
            <button id="resetSceneBtn" class="action" type="button">复位物料</button>
          </div>
          <div class="status-grid">
            <div class="status-tile">
              <span>视觉状态</span>
              <strong id="cameraStatus">等待启动</strong>
            </div>
            <div class="status-tile">
              <span>识别结果</span>
              <strong id="gestureState">未检测到手</strong>
            </div>
            <div class="status-tile">
              <span>捏合力度</span>
              <strong id="pinchState">0%</strong>
            </div>
            <div class="status-tile">
              <span>手势深度</span>
              <strong id="depthState">0%</strong>
            </div>
          </div>
        </section>

        <section class="panel control-panel">
          <div class="panel-head">
            <div>
              <p class="panel-kicker">控制台</p>
              <h2>手动 / 手势双模式</h2>
            </div>
          </div>

          <div class="mode-switch">
            <button id="manualModeBtn" class="mode-chip active" type="button">手动控制</button>
            <button id="handModeBtn" class="mode-chip" type="button" disabled>手势跟随</button>
          </div>

          <div class="control-list">
            <label class="control-row" for="xRange">
              <span>X 轴</span>
              <input id="xRange" type="range" min="-3.40" max="3.40" step="0.01" value="0.00" />
              <output id="xValue">0.00</output>
            </label>
            <label class="control-row" for="yRange">
              <span>Y 轴</span>
              <input id="yRange" type="range" min="1.00" max="4.80" step="0.01" value="2.80" />
              <output id="yValue">2.80</output>
            </label>
            <label class="control-row" for="zRange">
              <span>Z 轴</span>
              <input id="zRange" type="range" min="0.80" max="4.80" step="0.01" value="2.60" />
              <output id="zValue">2.60</output>
            </label>
            <label class="control-row" for="gripRange">
              <span>夹爪</span>
              <input id="gripRange" type="range" min="0" max="1" step="0.01" value="0.00" />
              <output id="gripValue">0%</output>
            </label>
          </div>

          <div class="hint-box">
            <p>手势模式映射规则</p>
            <ul>
              <li>手掌左右移动控制机械臂 X 轴</li>
              <li>手掌上下移动控制机械臂 Y 轴</li>
              <li>手离摄像头远近控制机械臂前后 Z 轴</li>
              <li>拇指和食指捏合控制夹爪开合</li>
            </ul>
          </div>
        </section>
      </section>
    </main>
  </div>
`;

const elements = {
  viewport: document.querySelector('#viewport'),
  modeLabel: document.querySelector('#modeLabel'),
  grabState: document.querySelector('#grabState'),
  holdingState: document.querySelector('#holdingState'),
  effectorReadout: document.querySelector('#effectorReadout'),
  targetReadout: document.querySelector('#targetReadout'),
  reachState: document.querySelector('#reachState'),
  cameraFeed: document.querySelector('#cameraFeed'),
  cameraOverlay: document.querySelector('#cameraOverlay'),
  cameraStatusPill: document.querySelector('#cameraStatusPill'),
  cameraStatus: document.querySelector('#cameraStatus'),
  gestureState: document.querySelector('#gestureState'),
  pinchState: document.querySelector('#pinchState'),
  depthState: document.querySelector('#depthState'),
  startCameraBtn: document.querySelector('#startCameraBtn'),
  stopCameraBtn: document.querySelector('#stopCameraBtn'),
  resetSceneBtn: document.querySelector('#resetSceneBtn'),
  manualModeBtn: document.querySelector('#manualModeBtn'),
  handModeBtn: document.querySelector('#handModeBtn'),
  xRange: document.querySelector('#xRange'),
  yRange: document.querySelector('#yRange'),
  zRange: document.querySelector('#zRange'),
  gripRange: document.querySelector('#gripRange'),
  xValue: document.querySelector('#xValue'),
  yValue: document.querySelector('#yValue'),
  zValue: document.querySelector('#zValue'),
  gripValue: document.querySelector('#gripValue'),
};

const manualState = {
  target: {
    x: 0,
    y: 2.8,
    z: 2.6,
  },
  grip: 0,
};

let controlMode = 'manual';
let latestGesture = null;

const scene = new RobotArmScene(elements.viewport, handleSceneState);
const tracker = new HandTracker({
  videoEl: elements.cameraFeed,
  overlayEl: elements.cameraOverlay,
  onGesture: handleGesture,
  onStatus: handleTrackerStatus,
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mapRange(value, inMin, inMax, outMin, outMax) {
  const t = clamp((value - inMin) / (inMax - inMin), 0, 1);
  return outMin + (outMax - outMin) * t;
}

function setActiveMode(mode) {
  controlMode = mode;
  const isManual = mode === 'manual';

  elements.modeLabel.textContent = isManual ? '手动' : '手势';
  elements.manualModeBtn.classList.toggle('active', isManual);
  elements.handModeBtn.classList.toggle('active', !isManual);

  for (const control of [
    elements.xRange,
    elements.yRange,
    elements.zRange,
    elements.gripRange,
  ]) {
    control.disabled = !isManual;
  }

  if (isManual) {
    scene.setTarget(manualState.target);
    scene.setGrip(manualState.grip);
  } else if (latestGesture?.detected) {
    applyGestureToScene(latestGesture);
  }
}

function setManualReadout() {
  elements.xValue.textContent = Number(elements.xRange.value).toFixed(2);
  elements.yValue.textContent = Number(elements.yRange.value).toFixed(2);
  elements.zValue.textContent = Number(elements.zRange.value).toFixed(2);
  elements.gripValue.textContent = `${Math.round(Number(elements.gripRange.value) * 100)}%`;
}

function syncManualStateFromInputs() {
  manualState.target.x = Number(elements.xRange.value);
  manualState.target.y = Number(elements.yRange.value);
  manualState.target.z = Number(elements.zRange.value);
  manualState.grip = Number(elements.gripRange.value);
  setManualReadout();

  if (controlMode === 'manual') {
    scene.setTarget(manualState.target);
    scene.setGrip(manualState.grip);
  }
}

function handleSceneState(state) {
  elements.targetReadout.textContent = `${state.target.x.toFixed(2)} / ${state.target.y.toFixed(2)} / ${state.target.z.toFixed(2)}`;
  elements.effectorReadout.textContent = `${state.effector.x.toFixed(2)} / ${state.effector.y.toFixed(2)} / ${state.effector.z.toFixed(2)}`;
  elements.grabState.textContent = state.grip > 0.7 ? '闭合' : '张开';
  elements.holdingState.textContent = state.holdingLabel;
  elements.reachState.textContent = state.reachable ? '正常' : '已压到边界';
}

function handleTrackerStatus(status) {
  const label = {
    idle: '等待启动',
    loading: '加载手势模型中',
    ready: '模型已就绪',
    running: '摄像头运行中',
    stopped: '摄像头已停止',
    error: '摄像头或模型异常',
  }[status.state] ?? status.detail;

  elements.cameraStatus.textContent = label;
  elements.cameraStatusPill.textContent = label;
  elements.cameraStatusPill.classList.toggle('badge-live', status.state === 'running');
  elements.cameraStatusPill.classList.toggle('badge-muted', status.state !== 'running');
}

function handleGesture(gesture) {
  latestGesture = gesture;

  if (!gesture.detected) {
    elements.gestureState.textContent = '未检测到手';
    elements.pinchState.textContent = '0%';
    elements.depthState.textContent = '0%';
    return;
  }

  elements.gestureState.textContent = `${gesture.handedness}手`;
  elements.pinchState.textContent = `${Math.round(gesture.pinch * 100)}%`;
  elements.depthState.textContent = `${Math.round(gesture.depth * 100)}%`;

  if (controlMode === 'hand') {
    applyGestureToScene(gesture);
  }
}

function applyGestureToScene(gesture) {
  const target = {
    x: mapRange(gesture.screen.x, 0.08, 0.92, -3.35, 3.35),
    y: mapRange(gesture.screen.y, 0.86, 0.1, 1.1, 4.75),
    z: mapRange(gesture.depth, 0.05, 0.95, 1, 4.7),
  };

  scene.setTarget(target);
  scene.setGrip(gesture.pinch);
}

for (const control of [
  elements.xRange,
  elements.yRange,
  elements.zRange,
  elements.gripRange,
]) {
  control.addEventListener('input', syncManualStateFromInputs);
}

elements.manualModeBtn.addEventListener('click', () => {
  setActiveMode('manual');
});

elements.handModeBtn.addEventListener('click', () => {
  if (tracker.isRunning) {
    setActiveMode('hand');
  }
});

elements.startCameraBtn.addEventListener('click', async () => {
  elements.startCameraBtn.disabled = true;
  try {
    await tracker.start();
    elements.stopCameraBtn.disabled = false;
    elements.handModeBtn.disabled = false;
    setActiveMode('hand');
  } catch (error) {
    console.error(error);
    handleTrackerStatus({
      state: 'error',
      detail: '摄像头启动失败，请检查权限',
    });
    elements.startCameraBtn.disabled = false;
  }
});

elements.stopCameraBtn.addEventListener('click', () => {
  tracker.stop();
  elements.stopCameraBtn.disabled = true;
  elements.startCameraBtn.disabled = false;
  elements.handModeBtn.disabled = true;
  setActiveMode('manual');
});

elements.resetSceneBtn.addEventListener('click', () => {
  scene.resetScene();
  if (controlMode === 'manual') {
    scene.setTarget(manualState.target);
    scene.setGrip(manualState.grip);
  }
});

window.addEventListener('beforeunload', () => {
  tracker.stop();
  scene.dispose();
});

setManualReadout();
scene.setTarget(manualState.target);
scene.setGrip(manualState.grip);
