import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const TABLE_HEIGHT = 1;
const BASE_HEIGHT = 1.12;
const LINK_1 = 2.5;
const LINK_2 = 2.15;
const WRIST_LENGTH = 0.58;

const TARGET_LIMITS = {
  x: [-3.4, 3.4],
  y: [1.05, 4.85],
  z: [0.8, 4.9],
};

const END_EFFECTOR_WORLD = new THREE.Vector3();
const SHOULDER_WORLD = new THREE.Vector3();
const PICKABLE_WORLD = new THREE.Vector3();

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function damp(current, target, lambda, delta) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * delta));
}

function createLink(length, thickness, color) {
  const geometry = new THREE.BoxGeometry(length, thickness, thickness * 0.9);
  geometry.translate(length / 2, 0, 0);
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.58,
      roughness: 0.32,
    }),
  );
}

export class RobotArmScene {
  constructor(container, onStateChange) {
    this.container = container;
    this.onStateChange = onStateChange;
    this.clock = new THREE.Clock();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x09131d, 11, 24);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.set(7.6, 6.2, 9.6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 2.4, 1.9);
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 16;

    this.root = new THREE.Group();
    this.root.position.set(0, TABLE_HEIGHT, -0.2);
    this.scene.add(this.root);

    this.target = new THREE.Vector3(0, 2.8, 2.6);
    this.smoothedTarget = this.target.clone();
    this.currentGrip = 0;
    this.targetGrip = 0;
    this.joints = {
      base: 0,
      shoulder: 0.35,
      elbow: 0.6,
    };
    this.heldObject = null;
    this.pickables = [];
    this.reachable = true;
    this.nearestCandidate = null;

    this.container.append(this.renderer.domElement);
    this.buildEnvironment();
    this.buildRobot();
    this.resetScene();

    this.handleResize = this.handleResize.bind(this);
    this.animate = this.animate.bind(this);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
    this.animate();
  }

  buildEnvironment() {
    this.scene.add(new THREE.AmbientLight(0x8eb5d6, 0.35));

    const hemi = new THREE.HemisphereLight(0x99d6ff, 0x081018, 1.1);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xf9f3d3, 1.6);
    key.position.set(5, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -12;
    key.shadow.camera.right = 12;
    key.shadow.camera.top = 12;
    key.shadow.camera.bottom = -12;
    this.scene.add(key);

    const rim = new THREE.PointLight(0x46d1ff, 30, 18, 2.1);
    rim.position.set(-6, 3.2, 5.5);
    this.scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 64),
      new THREE.MeshStandardMaterial({
        color: 0x08121b,
        metalness: 0.3,
        roughness: 0.95,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(18, 24, 0x4cb5ff, 0x163442);
    grid.position.y = 0.01;
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    this.scene.add(grid);

    const table = new THREE.Mesh(
      new THREE.BoxGeometry(9, 0.36, 5.6),
      new THREE.MeshStandardMaterial({
        color: 0x2d3f4d,
        metalness: 0.12,
        roughness: 0.74,
      }),
    );
    table.position.set(0, TABLE_HEIGHT - 0.18, 2.05);
    table.castShadow = true;
    table.receiveShadow = true;
    this.scene.add(table);

    const tray = new THREE.Mesh(
      new THREE.TorusGeometry(0.8, 0.08, 12, 48),
      new THREE.MeshStandardMaterial({
        color: 0xf7aa3f,
        metalness: 0.48,
        roughness: 0.4,
        emissive: 0x78480e,
        emissiveIntensity: 0.3,
      }),
    );
    tray.rotation.x = -Math.PI / 2;
    tray.position.set(2.5, TABLE_HEIGHT + 0.03, 4.15);
    this.scene.add(tray);

    this.targetMarker = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.03, 10, 40),
      new THREE.MeshBasicMaterial({ color: 0x6be7ff }),
    );
    ring.rotation.x = Math.PI / 2;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xdffcff }),
    );
    this.targetMarker.add(ring, orb);
    this.scene.add(this.targetMarker);
  }

  buildRobot() {
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x11202b,
      metalness: 0.68,
      roughness: 0.42,
    });

    const brightMetal = new THREE.MeshStandardMaterial({
      color: 0xc4d6df,
      metalness: 0.82,
      roughness: 0.22,
    });

    const signalMetal = new THREE.MeshStandardMaterial({
      color: 0xf59f40,
      metalness: 0.58,
      roughness: 0.32,
    });

    const basePlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.88, 0.18, 40),
      signalMetal,
    );
    basePlate.position.y = 0.09;
    basePlate.castShadow = true;
    basePlate.receiveShadow = true;
    this.root.add(basePlate);

    const baseBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, BASE_HEIGHT, 32),
      darkMetal,
    );
    baseBody.position.y = BASE_HEIGHT / 2;
    baseBody.castShadow = true;
    baseBody.receiveShadow = true;
    this.root.add(baseBody);

    this.yawGroup = new THREE.Group();
    this.yawGroup.position.y = BASE_HEIGHT;
    this.root.add(this.yawGroup);

    const shoulderHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 0.44, 30),
      signalMetal,
    );
    shoulderHub.rotation.x = Math.PI / 2;
    shoulderHub.castShadow = true;
    this.yawGroup.add(shoulderHub);

    this.shoulderPitch = new THREE.Group();
    this.yawGroup.add(this.shoulderPitch);

    const upperArm = createLink(LINK_1, 0.28, 0xb7cad2);
    upperArm.castShadow = true;
    this.shoulderPitch.add(upperArm);

    this.elbowJoint = new THREE.Group();
    this.elbowJoint.position.x = LINK_1;
    this.shoulderPitch.add(this.elbowJoint);

    const elbowHub = new THREE.Mesh(
      new THREE.SphereGeometry(0.25, 24, 24),
      brightMetal,
    );
    elbowHub.castShadow = true;
    this.elbowJoint.add(elbowHub);

    const forearm = createLink(LINK_2, 0.24, 0xe1edf2);
    forearm.castShadow = true;
    this.elbowJoint.add(forearm);

    this.wristJoint = new THREE.Group();
    this.wristJoint.position.x = LINK_2;
    this.elbowJoint.add(this.wristJoint);

    const wristBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, WRIST_LENGTH, 24),
      darkMetal,
    );
    wristBody.rotation.z = Math.PI / 2;
    wristBody.position.x = WRIST_LENGTH / 2;
    wristBody.castShadow = true;
    this.wristJoint.add(wristBody);

    this.gripperRoot = new THREE.Group();
    this.gripperRoot.position.x = WRIST_LENGTH;
    this.wristJoint.add(this.gripperRoot);

    const palm = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.24, 0.28),
      signalMetal,
    );
    palm.castShadow = true;
    this.gripperRoot.add(palm);

    const fingerGeometry = new THREE.BoxGeometry(0.34, 0.06, 0.08);
    this.leftFinger = new THREE.Mesh(fingerGeometry, brightMetal);
    this.rightFinger = new THREE.Mesh(fingerGeometry, brightMetal);
    this.leftFinger.position.set(0.16, 0.11, 0.07);
    this.rightFinger.position.set(0.16, -0.11, 0.07);
    this.leftFinger.castShadow = true;
    this.rightFinger.castShadow = true;
    this.gripperRoot.add(this.leftFinger, this.rightFinger);

    this.holdPoint = new THREE.Group();
    this.holdPoint.position.x = 0.26;
    this.gripperRoot.add(this.holdPoint);
  }

  resetScene() {
    for (const pickable of this.pickables) {
      if (pickable.mesh.parent) {
        pickable.mesh.parent.remove(pickable.mesh);
      }
    }

    this.pickables = [];
    this.heldObject = null;

    const specs = [
      { color: 0x5ec8ff, position: [-1.8, 0.19, 2.7], size: [0.34, 0.34, 0.34], label: '蓝色盒' },
      { color: 0xffa44c, position: [0.2, 0.16, 3.25], size: [0.28, 0.28, 0.28], label: '橙色盒' },
      { color: 0x82ffb0, position: [1.6, 0.22, 2.15], size: [0.38, 0.38, 0.38], label: '绿色盒' },
    ];

    for (const spec of specs) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(...spec.size),
        new THREE.MeshStandardMaterial({
          color: spec.color,
          metalness: 0.28,
          roughness: 0.4,
          emissive: 0x000000,
        }),
      );
      mesh.position.set(spec.position[0], TABLE_HEIGHT + spec.position[1], spec.position[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      this.pickables.push({
        label: spec.label,
        mesh,
        size: spec.size,
      });
    }
  }

  setTarget(target) {
    this.target.set(
      clamp(target.x, ...TARGET_LIMITS.x),
      clamp(target.y, ...TARGET_LIMITS.y),
      clamp(target.z, ...TARGET_LIMITS.z),
    );
  }

  setGrip(value) {
    this.targetGrip = clamp(value, 0, 1);
  }

  solveIK(target) {
    this.root.getWorldPosition(SHOULDER_WORLD);
    SHOULDER_WORLD.y += BASE_HEIGHT;

    const localX = target.x - SHOULDER_WORLD.x;
    const localY = target.y - SHOULDER_WORLD.y;
    const localZ = target.z - SHOULDER_WORLD.z;
    const base = Math.atan2(localX, localZ);
    const radial = Math.max(Math.hypot(localX, localZ), 0.2);
    const distance = Math.hypot(radial, localY);
    const maxReach = LINK_1 + LINK_2 - 0.12;
    const minReach = Math.abs(LINK_1 - LINK_2) + 0.3;
    const safeDistance = clamp(distance, minReach, maxReach);
    const scale = distance > 0 ? safeDistance / distance : 1;
    const safeRadial = radial * scale;
    const safeY = localY * scale;

    const cosElbow = clamp(
      (safeDistance ** 2 - LINK_1 ** 2 - LINK_2 ** 2) / (2 * LINK_1 * LINK_2),
      -1,
      1,
    );
    const elbow = Math.acos(cosElbow);
    const shoulder = Math.atan2(safeY, safeRadial)
      - Math.atan2(LINK_2 * Math.sin(elbow), LINK_1 + LINK_2 * Math.cos(elbow));

    return {
      base,
      shoulder,
      elbow,
      reachable: Math.abs(distance - safeDistance) < 0.08,
    };
  }

  findClosestPickable() {
    this.holdPoint.getWorldPosition(END_EFFECTOR_WORLD);

    let best = null;
    let bestDistance = Infinity;

    for (const pickable of this.pickables) {
      if (pickable === this.heldObject) {
        continue;
      }

      pickable.mesh.getWorldPosition(PICKABLE_WORLD);
      const distance = END_EFFECTOR_WORLD.distanceTo(PICKABLE_WORLD);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = pickable;
      }
    }

    this.nearestCandidate = bestDistance < 0.62 ? best : null;
  }

  updatePickableHighlights() {
    for (const pickable of this.pickables) {
      pickable.mesh.material.emissive.setHex(pickable === this.nearestCandidate ? 0x235a73 : 0x000000);
      pickable.mesh.material.emissiveIntensity = pickable === this.nearestCandidate ? 0.9 : 0;
    }
  }

  tryGrab() {
    if (this.heldObject || !this.nearestCandidate) {
      return;
    }

    this.heldObject = this.nearestCandidate;
    this.holdPoint.attach(this.heldObject.mesh);
    this.heldObject.mesh.position.set(0.04, 0, 0);
    this.heldObject.mesh.rotation.set(0, 0, 0);
  }

  releaseGrab() {
    if (!this.heldObject) {
      return;
    }

    this.holdPoint.getWorldPosition(END_EFFECTOR_WORLD);
    this.scene.attach(this.heldObject.mesh);
    this.heldObject.mesh.position.set(
      clamp(END_EFFECTOR_WORLD.x, -4, 4),
      TABLE_HEIGHT + this.heldObject.size[1] / 2,
      clamp(END_EFFECTOR_WORLD.z, 0.7, 5),
    );
    this.heldObject.mesh.rotation.set(0, 0, 0);
    this.heldObject = null;
  }

  updateArm(delta) {
    this.smoothedTarget.lerp(this.target, 1 - Math.exp(-5.2 * delta));
    this.targetMarker.position.copy(this.smoothedTarget);
    this.targetMarker.rotation.y += delta * 0.7;

    const solution = this.solveIK(this.smoothedTarget);
    this.reachable = solution.reachable;

    this.joints.base = damp(this.joints.base, solution.base, 9, delta);
    this.joints.shoulder = damp(this.joints.shoulder, solution.shoulder, 9, delta);
    this.joints.elbow = damp(this.joints.elbow, solution.elbow, 9, delta);
    this.currentGrip = damp(this.currentGrip, this.targetGrip, 12, delta);

    this.yawGroup.rotation.y = this.joints.base - Math.PI / 2;
    this.shoulderPitch.rotation.z = -this.joints.shoulder;
    this.elbowJoint.rotation.z = -this.joints.elbow;

    const fingerOffset = 0.11 - this.currentGrip * 0.08;
    this.leftFinger.position.y = fingerOffset;
    this.rightFinger.position.y = -fingerOffset;

    this.findClosestPickable();
    this.updatePickableHighlights();

    if (this.currentGrip > 0.72) {
      this.tryGrab();
    }

    if (this.currentGrip < 0.28) {
      this.releaseGrab();
    }
  }

  publishState() {
    this.holdPoint.getWorldPosition(END_EFFECTOR_WORLD);
    this.onStateChange?.({
      target: this.smoothedTarget,
      effector: END_EFFECTOR_WORLD,
      grip: this.currentGrip,
      reachable: this.reachable,
      holdingLabel: this.heldObject?.label ?? '空闲',
    });
  }

  handleResize() {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  animate() {
    const delta = Math.min(this.clock.getDelta(), 0.05);
    this.updateArm(delta);
    this.publishState();
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
