import * as THREE from 'three';
import { DeviceType } from '../sim/types';
import { MaterialLibrary } from './materials';

function addShadowDisc(
  group: THREE.Group,
  radius: number,
  mats: MaterialLibrary
): void {
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    mats.contactShadow
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.012;
  group.add(disc);
}

function addSelectionRing(group: THREE.Group, radius: number): THREE.Mesh {
  const ringGeo = new THREE.RingGeometry(radius * 0.92, radius * 1.08, 40);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x818cf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  ring.name = 'selection-ring';
  group.add(ring);
  return ring;
}

function addHitProxy(
  group: THREE.Group,
  nodeId: string,
  w = 1.6,
  h = 1.4,
  d = 1.6
): void {
  const proxy = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  proxy.position.y = h / 2;
  proxy.layers.set(1);
  proxy.userData.nodeId = nodeId;
  proxy.name = 'hit-proxy';
  group.add(proxy);
}

function makeRoundedBox(
  w: number,
  h: number,
  d: number,
  r = 0.06
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + d - r);
  shape.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  shape.lineTo(x + r, y + d);
  shape.quadraticCurveTo(x, y + d, x, y + d - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function addPortBank(
  group: THREE.Group,
  count: number,
  y: number,
  z: number,
  mats: MaterialLibrary
): void {
  const portGeo = new THREE.BoxGeometry(0.08, 0.06, 0.04);
  const spacing = 0.13;
  const startX = -((count - 1) * spacing) / 2;
  for (let i = 0; i < count; i++) {
    const port = new THREE.Mesh(portGeo, mats.copperAccent);
    port.position.set(startX + i * spacing, y, z);
    group.add(port);
  }
}

export function buildDeviceModel(
  nodeId: string,
  type: DeviceType,
  mats: MaterialLibrary
): THREE.Group {
  const root = new THREE.Group();
  root.userData.nodeId = nodeId;
  addShadowDisc(root, 1.05, mats);
  addSelectionRing(root, 1.05);

  const statusLed = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12),
    mats.ledHealthy.clone()
  );
  statusLed.name = 'status-led';

  switch (type) {
    case 'router': {
      // Base bevelled chassis + top heatsink + 3 articulated MIMO antennas + port bank
      const base = new THREE.Mesh(makeRoundedBox(1.2, 0.24, 0.9, 0.08), mats.chassisDark);
      base.position.y = 0.02;
      base.castShadow = true;
      base.receiveShadow = true;
      root.add(base);

      const trim = new THREE.Mesh(makeRoundedBox(1.02, 0.06, 0.72, 0.06), mats.anodizedIndigo);
      trim.position.y = 0.26;
      trim.castShadow = true;
      root.add(trim);

      const louver = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.03, 0.45), mats.brushedSteel);
      louver.position.y = 0.33;
      root.add(louver);

      const antPositions = [
        [-0.45, -0.35],
        [0, -0.38],
        [0.45, -0.35],
      ];
      for (const [ax, az] of antPositions) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.1, 12), mats.copperAccent);
        collar.position.set(ax, 0.3, az);
        root.add(collar);

        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.65, 12), mats.chassisSlate);
        mast.position.set(ax, 0.65, az);
        mast.rotation.x = -0.14;
        mast.castShadow = true;
        root.add(mast);
      }

      addPortBank(root, 4, 0.15, 0.46, mats);
      statusLed.position.set(0.45, 0.35, 0.25);
      root.add(statusLed);
      break;
    }

    case 'switch': {
      // 1U rack switch + rack ears + 8 RJ45 ports + SFP uplink
      const body = new THREE.Mesh(makeRoundedBox(1.5, 0.22, 0.85, 0.05), mats.chassisSlate);
      body.position.y = 0.02;
      body.castShadow = true;
      root.add(body);

      const faceplate = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.18, 0.05), mats.brushedSteel);
      faceplate.position.set(0, 0.13, 0.43);
      root.add(faceplate);

      const earL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.04), mats.brushedSteel);
      earL.position.set(-0.8, 0.12, 0.42);
      const earR = earL.clone();
      earR.position.x = 0.8;
      root.add(earL, earR);

      addPortBank(root, 8, 0.13, 0.46, mats);
      statusLed.position.set(-0.62, 0.27, 0.28);
      root.add(statusLed);
      break;
    }

    case 'hub': {
      // Octagonal multi-port hub + collision LED bar + radial hub cap
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.24, 8), mats.chassisSlate);
      base.position.y = 0.12;
      base.castShadow = true;
      root.add(base);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.08, 8), mats.brushedSteel);
      cap.position.y = 0.26;
      root.add(cap);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.03, 10, 24), mats.copperAccent);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.24;
      root.add(ring);

      addPortBank(root, 5, 0.12, 0.68, mats);
      statusLed.position.set(0, 0.32, 0);
      root.add(statusLed);
      break;
    }

    case 'server': {
      // Vertical rack tower + 4 hot-swap drive bays + top vent + steel bezel
      const tower = new THREE.Mesh(makeRoundedBox(0.9, 1.35, 1.0, 0.06), mats.chassisDark);
      tower.position.y = 0.02;
      tower.castShadow = true;
      root.add(tower);

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.18, 0.06), mats.brushedSteel);
      bezel.position.set(0, 0.7, 0.51);
      root.add(bezel);

      for (let i = 0; i < 4; i++) {
        const bay = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.17, 0.05), mats.chassisSlate);
        bay.position.set(0, 0.3 + i * 0.24, 0.54);
        root.add(bay);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.04), mats.anodizedIndigo);
        handle.position.set(0.2, 0.3 + i * 0.24, 0.56);
        root.add(handle);
      }

      statusLed.position.set(-0.28, 1.32, 0.35);
      root.add(statusLed);
      break;
    }

    case 'desktop': {
      // Pedestal + Monitor + Side mini-tower + Keyboard
      const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.05, 24), mats.brushedSteel);
      standBase.position.set(-0.2, 0.025, 0);
      root.add(standBase);

      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, 0.08), mats.brushedSteel);
      neck.position.set(-0.2, 0.22, -0.05);
      root.add(neck);

      const bezel = new THREE.Mesh(makeRoundedBox(0.95, 0.62, 0.07, 0.04), mats.chassisDark);
      bezel.position.set(-0.2, 0.35, 0.02);
      bezel.rotation.x = Math.PI / 2;
      bezel.castShadow = true;
      root.add(bezel);

      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.5), mats.screenGlow);
      screen.position.set(-0.2, 0.66, 0.06);
      root.add(screen);

      const tower = new THREE.Mesh(makeRoundedBox(0.36, 0.78, 0.72, 0.04), mats.chassisSlate);
      tower.position.set(0.5, 0.02, 0.0);
      tower.castShadow = true;
      root.add(tower);

      const glassSide = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.62), mats.glassPanel);
      glassSide.rotation.y = -Math.PI / 2;
      glassSide.position.set(0.31, 0.42, 0.0);
      root.add(glassSide);

      statusLed.position.set(0.5, 0.82, 0.25);
      root.add(statusLed);
      break;
    }

    case 'laptop': {
      // Sleek aluminum palmrest + keyboard well + tilted display lid
      const base = new THREE.Mesh(makeRoundedBox(1.05, 0.08, 0.78, 0.05), mats.brushedSteel);
      base.position.y = 0.02;
      base.castShadow = true;
      root.add(base);

      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.02, 0.36), mats.chassisDark);
      kb.position.set(0, 0.11, -0.08);
      root.add(kb);

      const trackpad = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.2), mats.chassisSlate);
      trackpad.position.set(0, 0.11, 0.22);
      root.add(trackpad);

      const lidGroup = new THREE.Group();
      lidGroup.position.set(0, 0.1, -0.37);
      lidGroup.rotation.x = -0.32;

      const lidShell = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.66, 0.04), mats.brushedSteel);
      lidShell.position.set(0, 0.33, 0);
      lidShell.castShadow = true;
      lidGroup.add(lidShell);

      const display = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.56), mats.screenGlow);
      display.position.set(0, 0.33, 0.025);
      lidGroup.add(display);

      root.add(lidGroup);
      statusLed.position.set(0.42, 0.12, 0.32);
      root.add(statusLed);
      break;
    }

    case 'phone': {
      // Docked upright smartphone on charging plinth
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.08, 24), mats.chassisSlate);
      plinth.position.y = 0.04;
      plinth.castShadow = true;
      root.add(plinth);

      const frame = new THREE.Mesh(makeRoundedBox(0.48, 0.92, 0.08, 0.06), mats.brushedSteel);
      frame.position.set(0, 0.08, 0);
      frame.rotation.x = Math.PI / 2 - 0.18;
      frame.castShadow = true;
      root.add(frame);

      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.8), mats.screenGlow);
      screen.position.set(0, 0.54, 0.07);
      screen.rotation.x = -0.18;
      root.add(screen);

      statusLed.position.set(0.28, 0.1, 0.22);
      root.add(statusLed);
      break;
    }

    case 'printer': {
      // Printer body + paper input tray + catch lip + LCD control bar
      const body = new THREE.Mesh(makeRoundedBox(1.15, 0.44, 0.82, 0.06), mats.chassisSlate);
      body.position.y = 0.02;
      body.castShadow = true;
      root.add(body);

      const paperTray = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.34, 0.05), mats.brushedSteel);
      paperTray.position.set(0, 0.56, -0.32);
      paperTray.rotation.x = -0.22;
      root.add(paperTray);

      const outputSlot = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.25), mats.chassisDark);
      outputSlot.position.set(0, 0.24, 0.44);
      root.add(outputSlot);

      const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.12), mats.screenGlow);
      lcd.position.set(0.3, 0.48, 0.32);
      lcd.rotation.x = -Math.PI / 4;
      root.add(lcd);

      statusLed.position.set(-0.42, 0.48, 0.28);
      root.add(statusLed);
      break;
    }

    case 'firewall': {
      // Armored crimson & dark steel security appliance + glass core window
      const body = new THREE.Mesh(makeRoundedBox(1.25, 0.48, 0.92, 0.06), mats.firewallCrimson);
      body.position.y = 0.02;
      body.castShadow = true;
      root.add(body);

      const armorPlate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.76), mats.chassisDark);
      armorPlate.position.y = 0.51;
      root.add(armorPlate);

      const shieldCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mats.copperAccent);
      shieldCore.position.set(0, 0.72, 0);
      shieldCore.castShadow = true;
      root.add(shieldCore);

      const glassDome = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.3, 16), mats.glassPanel);
      glassDome.position.set(0, 0.7, 0);
      glassDome.renderOrder = 2;
      root.add(glassDome);

      addPortBank(root, 4, 0.2, 0.47, mats);
      statusLed.position.set(0.45, 0.58, 0.3);
      root.add(statusLed);
      break;
    }

    case 'gateway': {
      // Dual-tier enterprise border gateway + front telemetry display + dual transceivers
      const base = new THREE.Mesh(makeRoundedBox(1.3, 0.38, 0.94, 0.06), mats.chassisDark);
      base.position.y = 0.02;
      base.castShadow = true;
      root.add(base);

      const crown = new THREE.Mesh(makeRoundedBox(1.05, 0.16, 0.72, 0.05), mats.anodizedIndigo);
      crown.position.y = 0.41;
      root.add(crown);

      const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), mats.screenGlow);
      lcd.position.set(0, 0.22, 0.48);
      root.add(lcd);

      addPortBank(root, 4, 0.14, -0.48, mats);
      statusLed.position.set(0.42, 0.6, 0.26);
      root.add(statusLed);
      break;
    }

    case 'repeater': {
      // Lathe parabolic RF reflector + base unit + twin dipole masts
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.22, 20), mats.chassisSlate);
      base.position.y = 0.11;
      base.castShadow = true;
      root.add(base);

      const dishPoints = [
        new THREE.Vector2(0.02, 0),
        new THREE.Vector2(0.28, 0.06),
        new THREE.Vector2(0.46, 0.24),
        new THREE.Vector2(0.42, 0.27),
        new THREE.Vector2(0.02, 0.04),
      ];
      const dish = new THREE.Mesh(new THREE.LatheGeometry(dishPoints, 28), mats.brushedSteel);
      dish.position.set(0, 0.48, 0);
      dish.rotation.x = 0.45;
      dish.castShadow = true;
      root.add(dish);

      const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.32, 12), mats.copperAccent);
      feedHorn.position.set(0, 0.62, 0.12);
      feedHorn.rotation.x = 0.45;
      root.add(feedHorn);

      statusLed.position.set(0.36, 0.24, 0.32);
      root.add(statusLed);
      break;
    }

    case 'modem': {
      // Sleek vertical angled carrier modem + cooling fins + fiber port
      const chassis = new THREE.Mesh(makeRoundedBox(0.55, 0.88, 0.72, 0.08), mats.chassisDark);
      chassis.position.y = 0.02;
      chassis.castShadow = true;
      root.add(chassis);

      const accentBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.74, 0.06), mats.anodizedIndigo);
      accentBar.position.set(0, 0.48, 0.37);
      root.add(accentBar);

      const topGrill = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.56), mats.brushedSteel);
      topGrill.position.set(0, 0.92, 0);
      root.add(topGrill);

      statusLed.position.set(0, 0.78, 0.4);
      root.add(statusLed);
      break;
    }

    case 'bridge': {
      // Dual-segment L2 bridge connected by copper bus bar
      const leftBlock = new THREE.Mesh(makeRoundedBox(0.52, 0.28, 0.78, 0.05), mats.chassisSlate);
      leftBlock.position.set(-0.42, 0.02, 0);
      leftBlock.castShadow = true;

      const rightBlock = new THREE.Mesh(makeRoundedBox(0.52, 0.28, 0.78, 0.05), mats.chassisSlate);
      rightBlock.position.set(0.42, 0.02, 0);
      rightBlock.castShadow = true;

      const archCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.36, 0.3, 0),
        new THREE.Vector3(0, 0.58, 0),
        new THREE.Vector3(0.36, 0.3, 0),
      ]);
      const arch = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 20, 0.065, 12, false), mats.copperAccent);
      arch.castShadow = true;

      root.add(leftBlock, rightBlock, arch);
      statusLed.position.set(0, 0.58, 0.08);
      root.add(statusLed);
      break;
    }

    case 'internet': {
      // Sculpted volumetric multi-lobe cloud + orbital ring
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.1, 28), mats.chassisSlate);
      plinth.position.y = 0.05;
      root.add(plinth);

      const lobes: [number, number, number, number][] = [
        [0, 0.58, 0, 0.42],
        [-0.36, 0.46, 0.05, 0.28],
        [0.36, 0.46, -0.05, 0.29],
        [0.1, 0.52, 0.26, 0.25],
        [-0.12, 0.52, -0.25, 0.25],
      ];
      for (const [lx, ly, lz, r] of lobes) {
        const lobe = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), mats.cloudBlue);
        lobe.position.set(lx, ly, lz);
        lobe.castShadow = true;
        root.add(lobe);
      }

      const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.022, 10, 40), mats.brushedSteel);
      orbitRing.rotation.x = Math.PI / 2.4;
      orbitRing.position.y = 0.52;
      root.add(orbitRing);

      statusLed.position.set(0.48, 0.14, 0.36);
      root.add(statusLed);
      break;
    }
  }

  addHitProxy(root, nodeId, 1.7, 1.5, 1.7);
  return root;
}
