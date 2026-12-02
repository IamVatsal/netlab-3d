import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ActivePacket,
  LinkRuntimeTelemetry,
  NetworkLink,
  NetworkNode,
  NodeRuntimeTelemetry,
} from '../sim/types';
import { createMaterialLibrary, MaterialLibrary } from './materials';
import { buildDeviceModel } from './models';

export type CameraPreset = 'isometric' | 'top' | 'front';

export interface ProjectedNodeLabel {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface NetworkSceneCallbacks {
  onSelectNode: (nodeId: string | null) => void;
  onSelectLink: (linkId: string | null) => void;
  onSelectPacket: (packet: ActivePacket) => void;
  onNodeDragStart?: (nodeId: string) => void;
  onMoveNode: (nodeId: string, x: number, z: number) => void;
  onDropNewDevice: (type: string, x: number, z: number) => void;
  onFrameTick: (dtMs: number) => {
    nodes: NetworkNode[];
    links: NetworkLink[];
    packets: ActivePacket[];
    linkTelemetry: Map<string, LinkRuntimeTelemetry>;
    nodeTelemetry: Map<string, NodeRuntimeTelemetry>;
  };
  onLabelsUpdated: (labels: ProjectedNodeLabel[]) => void;
  onContextLost?: () => void;
}

// Module-scope scratch math objects (Zero GC inside render loop)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createFloorGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14192b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concentric & Cartesian engineering grid
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(129, 140, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class NetworkSceneController {
  private container: HTMLElement;
  private callbacks: NetworkSceneCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private mats: MaterialLibrary;
  private floorTex: THREE.CanvasTexture;

  private nodeGroups = new Map<
    string,
    { group: THREE.Group; type: string; queueBar: THREE.Mesh; ring: THREE.Mesh }
  >();
  private linkMeshes = new Map<
    string,
    {
      line: THREE.Line;
      hitMesh: THREE.Mesh;
      curve: THREE.QuadraticBezierCurve3;
      srcX: number;
      srcZ: number;
      dstX: number;
      dstZ: number;
      medium: string;
      failed: boolean;
    }
  >();
  private packetMeshes = new Map<string, THREE.Mesh>();

  private packetGeo: THREE.SphereGeometry;
  private ctrlPacketGeo: THREE.OctahedronGeometry;
  private packetMatOk: THREE.MeshStandardMaterial;
  private packetMatTcp: THREE.MeshStandardMaterial;
  private packetMatUdp: THREE.MeshStandardMaterial;
  private packetMatCtrl: THREE.MeshStandardMaterial;
  private packetMatRexmit: THREE.MeshStandardMaterial;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private selectedNodeId: string | null = null;
  private selectedLinkId: string | null = null;
  private draggingNodeId: string | null = null;
  private dragStarted = false;
  private dragOffset = new THREE.Vector3();
  private pointerDownPos = { x: 0, y: 0 };

  private cameraPresetTarget: {
    pos: THREE.Vector3;
    target: THREE.Vector3;
  } | null = null;

  private frameId = 0;
  private lastTime = performance.now();
  private disposed = false;

  constructor(container: HTMLElement, callbacks: NetworkSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14192b);
    this.scene.fog = new THREE.FogExp2(0x14192b, 0.016);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 160);
    this.camera.position.set(0, 12.5, 13.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = Math.PI / 2.15;
    this.controls.target.set(0, 0.3, 0);
    this.controls.addEventListener('start', () => {
      this.cameraPresetTarget = null;
    });

    this.mats = createMaterialLibrary(this.renderer, this.isSoftwareGl);

    // 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.78);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.55);
    keyLight.position.set(9, 16, 10);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 40;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6366f1, 0.65);
    rimLight.position.set(-10, 8, -12);
    this.scene.add(rimLight);

    // Ground plane
    this.floorTex = createFloorGridTexture();
    this.floorTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorTex,
      roughness: 0.88,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Shared packet geometries & materials
    this.packetGeo = new THREE.SphereGeometry(0.15, 14, 12);
    this.ctrlPacketGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.packetMatOk = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    this.packetMatTcp = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    this.packetMatUdp = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x8b5cf6,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    this.packetMatCtrl = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    this.packetMatRexmit = new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0xef4444,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  public setSelection(nodeId: string | null, linkId: string | null): void {
    this.selectedNodeId = nodeId;
    this.selectedLinkId = linkId;
  }

  public setCameraPreset(preset: CameraPreset): void {
    if (preset === 'top') {
      this.cameraPresetTarget = {
        pos: new THREE.Vector3(0, 18.5, 0.01),
        target: new THREE.Vector3(0, 0, 0),
      };
    } else if (preset === 'front') {
      this.cameraPresetTarget = {
        pos: new THREE.Vector3(0, 5.2, 16.5),
        target: new THREE.Vector3(0, 0.4, 0),
      };
    } else {
      this.cameraPresetTarget = {
        pos: new THREE.Vector3(0, 12.5, 13.5),
        target: new THREE.Vector3(0, 0.3, 0),
      };
    }
  }

  public getFloorPointFromClient(clientX: number, clientY: number): { x: number; z: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.layers.set(0);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(_groundPlane, hit)) {
      return {
        x: Math.max(-11, Math.min(11, Math.round(hit.x * 10) / 10)),
        z: Math.max(-9, Math.min(9, Math.round(hit.z * 10) / 10)),
      };
    }
    return { x: 0, z: 0 };
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const updatePointer = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      updatePointer(e);

      // Raycast hit proxies on layer 1
      this.raycaster.layers.set(1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const proxies: THREE.Object3D[] = [];
      for (const entry of this.nodeGroups.values()) {
        const proxy = entry.group.getObjectByName('hit-proxy');
        if (proxy) proxies.push(proxy);
      }
      const hits = this.raycaster.intersectObjects(proxies, false);
      if (hits.length > 0) {
        const nodeId = hits[0].object.userData.nodeId as string;
        this.draggingNodeId = nodeId;
        this.dragStarted = false;
        this.controls.enabled = false;
        const entry = this.nodeGroups.get(nodeId);
        if (
          entry &&
          this.raycaster.ray.intersectPlane(_groundPlane, _vA)
        ) {
          this.dragOffset.copy(entry.group.position).sub(_vA);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!this.draggingNodeId) return;
      if (!this.dragStarted) {
        const d = Math.hypot(
          e.clientX - this.pointerDownPos.x,
          e.clientY - this.pointerDownPos.y
        );
        if (d < 5) return;
        this.dragStarted = true;
        this.callbacks.onNodeDragStart?.(this.draggingNodeId);
      }
      updatePointer(e);
      this.raycaster.layers.set(0);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      if (this.raycaster.ray.intersectPlane(_groundPlane, _vA)) {
        const nx = Math.max(-11, Math.min(11, _vA.x + this.dragOffset.x));
        const nz = Math.max(-9, Math.min(9, _vA.z + this.dragOffset.z));
        const entry = this.nodeGroups.get(this.draggingNodeId);
        if (entry) {
          entry.group.position.set(nx, 0, nz);
        }
        this.callbacks.onMoveNode(this.draggingNodeId, nx, nz);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const distMoved = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (this.draggingNodeId) {
        const clickedId = this.draggingNodeId;
        this.draggingNodeId = null;
        this.controls.enabled = true;
        if (distMoved < 5) {
          this.callbacks.onSelectNode(clickedId);
        }
        return;
      }

      if (distMoved < 5) {
        updatePointer(e);
        // Check packet click first (layer 0)
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const pktHits = this.raycaster.intersectObjects(
          Array.from(this.packetMeshes.values()),
          false
        );
        if (pktHits.length > 0) {
          const pkt = pktHits[0].object.userData.packet as ActivePacket | undefined;
          if (pkt) {
            this.callbacks.onSelectPacket(pkt);
            return;
          }
        }

        // Check link hit meshes on layer 2
        this.raycaster.layers.set(2);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const linkHitObjs = Array.from(this.linkMeshes.values()).map(
          (l) => l.hitMesh
        );
        const linkHits = this.raycaster.intersectObjects(linkHitObjs, false);
        if (linkHits.length > 0) {
          const linkId = linkHits[0].object.userData.linkId as string;
          this.callbacks.onSelectLink(linkId);
          return;
        }

        // Clicked empty floor -> clear selection
        this.callbacks.onSelectNode(null);
        this.callbacks.onSelectLink(null);
      }
    };

    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const deviceType = e.dataTransfer?.getData('application/netlab-device');
      if (deviceType) {
        const pt = this.getFloorPointFromClient(e.clientX, e.clientY);
        this.callbacks.onDropNewDevice(deviceType, pt.x, pt.z);
      }
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost?.();
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('dragover', onDragOver);
    dom.addEventListener('drop', onDrop);
    dom.addEventListener('webglcontextlost', onContextLost);
    window.addEventListener('resize', onResize);

    this.cleanupEvents = () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('dragover', onDragOver);
      dom.removeEventListener('drop', onDrop);
      dom.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('resize', onResize);
    };
  }

  private cleanupEvents = () => {};

  private syncNodes(
    nodes: NetworkNode[],
    nodeTelemetry: Map<string, NodeRuntimeTelemetry>
  ): void {
    const activeIds = new Set(nodes.map((n) => n.id));
    for (const [id, entry] of this.nodeGroups.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.group);
        this.nodeGroups.delete(id);
      }
    }

    for (const node of nodes) {
      let entry = this.nodeGroups.get(node.id);
      if (!entry || entry.type !== node.type) {
        if (entry) this.scene.remove(entry.group);
        const group = buildDeviceModel(node.id, node.type, this.mats);

        // Queue buffer bar beside node
        const qBar = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 1.0, 0.14),
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.7,
            roughness: 0.3,
          })
        );
        qBar.position.set(0.95, 0.5, 0.0);
        qBar.scale.y = 0.05;
        qBar.visible = false;
        group.add(qBar);

        const ring = group.getObjectByName('selection-ring') as THREE.Mesh;
        this.scene.add(group);
        entry = { group, type: node.type, queueBar: qBar, ring };
        this.nodeGroups.set(node.id, entry);
      }

      if (this.draggingNodeId !== node.id) {
        entry.group.position.set(node.x, 0, node.z);
      }

      // Selection highlight
      const ringMat = entry.ring.material as THREE.MeshBasicMaterial;
      if (this.selectedNodeId === node.id) {
        ringMat.opacity = 0.85;
        ringMat.color.setHex(node.failed ? 0xef4444 : 0x818cf8);
      } else {
        ringMat.opacity = 0.0;
      }

      // Status LED & failure tilt
      const led = entry.group.getObjectByName('status-led') as THREE.Mesh | undefined;
      if (led) {
        const ledMat = led.material as THREE.MeshStandardMaterial;
        if (node.failed) {
          ledMat.color.setHex(0xef4444);
          ledMat.emissive.setHex(0xef4444);
        } else {
          const nt = nodeTelemetry.get(node.id);
          const ratio = nt ? nt.queueDepth / Math.max(1, nt.maxQueueSize) : 0;
          if (ratio > 0.7) {
            ledMat.color.setHex(0xf59e0b);
            ledMat.emissive.setHex(0xf59e0b);
          } else {
            ledMat.color.setHex(0x22c55e);
            ledMat.emissive.setHex(0x22c55e);
          }
        }
      }

      // Queue buffer indicator
      const nt = nodeTelemetry.get(node.id);
      if (nt && nt.queueDepth > 0 && !node.failed) {
        entry.queueBar.visible = true;
        const fill = Math.min(1, nt.queueDepth / Math.max(1, nt.maxQueueSize));
        entry.queueBar.scale.y = Math.max(0.08, fill);
        entry.queueBar.position.y = entry.queueBar.scale.y * 0.5;
        const barMat = entry.queueBar.material as THREE.MeshStandardMaterial;
        if (fill > 0.75) {
          barMat.color.setHex(0xef4444);
          barMat.emissive.setHex(0xdc2626);
        } else if (fill > 0.45) {
          barMat.color.setHex(0xf59e0b);
          barMat.emissive.setHex(0xd97706);
        } else {
          barMat.color.setHex(0x38bdf8);
          barMat.emissive.setHex(0x0284c7);
        }
      } else {
        entry.queueBar.visible = false;
      }
    }
  }

  private syncLinks(
    nodes: NetworkNode[],
    links: NetworkLink[],
    linkTelemetry: Map<string, LinkRuntimeTelemetry>
  ): void {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const activeIds = new Set(links.map((l) => l.id));

    for (const [id, entry] of this.linkMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.line);
        this.scene.remove(entry.hitMesh);
        entry.line.geometry.dispose();
        (entry.line.material as THREE.Material).dispose();
        entry.hitMesh.geometry.dispose();
        (entry.hitMesh.material as THREE.Material).dispose();
        this.linkMeshes.delete(id);
      }
    }

    for (const link of links) {
      const src = nodeMap.get(link.sourceId);
      const dst = nodeMap.get(link.targetId);
      if (!src || !dst) continue;

      let entry = this.linkMeshes.get(link.id);
      const needsRebuild =
        !entry ||
        Math.abs(entry.srcX - src.x) > 0.01 ||
        Math.abs(entry.srcZ - src.z) > 0.01 ||
        Math.abs(entry.dstX - dst.x) > 0.01 ||
        Math.abs(entry.dstZ - dst.z) > 0.01 ||
        entry.medium !== link.medium ||
        entry.failed !== link.failed;

      if (needsRebuild) {
        if (entry) {
          this.scene.remove(entry.line);
          this.scene.remove(entry.hitMesh);
          entry.line.geometry.dispose();
          (entry.line.material as THREE.Material).dispose();
          entry.hitMesh.geometry.dispose();
          (entry.hitMesh.material as THREE.Material).dispose();
        }

        const arcY = link.medium === 'WIRELESS' ? 1.45 : 0.32;
        _vA.set(src.x, 0.25, src.z);
        _vB.set(dst.x, 0.25, dst.z);
        _vMid.addVectors(_vA, _vB).multiplyScalar(0.5);
        _vMid.y += arcY;

        const curve = new THREE.QuadraticBezierCurve3(
          _vA.clone(),
          _vMid.clone(),
          _vB.clone()
        );
        const pts = curve.getPoints(32);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);

        const isDashed = link.medium === 'WIRELESS' || link.failed;
        const mat = isDashed
          ? new THREE.LineDashedMaterial({
              color: 0x34d399,
              dashSize: link.failed ? 0.28 : 0.24,
              gapSize: link.failed ? 0.22 : 0.14,
            })
          : new THREE.LineBasicMaterial({ color: 0x34d399 });

        const line = new THREE.Line(geo, mat);
        if (isDashed) line.computeLineDistances();
        this.scene.add(line);

        // Invisible tube hit proxy for easy clicking on links
        const hitGeo = new THREE.TubeGeometry(curve, 12, 0.22, 6, false);
        const hitMesh = new THREE.Mesh(
          hitGeo,
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitMesh.layers.set(2);
        hitMesh.userData.linkId = link.id;
        this.scene.add(hitMesh);

        entry = {
          line,
          hitMesh,
          curve,
          srcX: src.x,
          srcZ: src.z,
          dstX: dst.x,
          dstZ: dst.z,
          medium: link.medium,
          failed: link.failed,
        };
        this.linkMeshes.set(link.id, entry);
      }
      if (!entry) continue;

      // Color based on link telemetry & selection
      const lt = linkTelemetry.get(link.id);
      const lineMat = entry.line.material as THREE.LineBasicMaterial;
      const isSelected = this.selectedLinkId === link.id;

      if (isSelected) {
        lineMat.color.setHex(0x818cf8);
      } else if (link.failed || src.failed || dst.failed) {
        lineMat.color.setHex(0xef4444);
      } else if (lt && (lt.collisionFlashMs > 0 || lt.health === 'degraded')) {
        lineMat.color.setHex(0xf59e0b);
      } else if (lt && lt.activePackets > 0) {
        lineMat.color.setHex(0x34d399);
      } else if (lt && lt.health === 'healthy') {
        lineMat.color.setHex(0x10b981);
      } else {
        lineMat.color.setHex(0x475569);
      }
    }
  }

  private syncPackets(packets: ActivePacket[]): void {
    const activeIds = new Set(packets.map((p) => p.id));
    for (const [id, mesh] of this.packetMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.packetMeshes.delete(id);
      }
    }

    for (const pkt of packets) {
      const linkEntry = this.linkMeshes.get(pkt.currentLinkId);
      if (!linkEntry) continue;

      let mesh = this.packetMeshes.get(pkt.id);
      if (!mesh) {
        const isCtrl = Boolean(pkt.isControl);
        let mat = this.packetMatOk;
        if (isCtrl) mat = this.packetMatCtrl;
        else if (pkt.header.kind === 'TCP_RETRANSMIT') mat = this.packetMatRexmit;
        else if (pkt.header.protocol === 'TCP') mat = this.packetMatTcp;
        else if (pkt.header.protocol === 'UDP') mat = this.packetMatUdp;

        mesh = new THREE.Mesh(
          isCtrl ? this.ctrlPacketGeo : this.packetGeo,
          mat
        );
        this.scene.add(mesh);
        this.packetMeshes.set(pkt.id, mesh);
      }

      mesh.userData.packet = pkt;
      const uId = pkt.path[pkt.hopIndex];
      const vId = pkt.path[pkt.hopIndex + 1];
      const uGroup = this.nodeGroups.get(uId)?.group;
      const vGroup = this.nodeGroups.get(vId)?.group;

      // Determine direction along the Bezier curve
      const startPt = linkEntry.curve.getPoint(0, _vA);
      const endPt = linkEntry.curve.getPoint(1, _vB);

      let t = pkt.progress;
      if (uGroup && vGroup) {
        const dStartU = _vC
          .set(uGroup.position.x, 0.25, uGroup.position.z)
          .distanceToSquared(startPt);
        const dEndU = _vC
          .set(uGroup.position.x, 0.25, uGroup.position.z)
          .distanceToSquared(endPt);
        if (dEndU < dStartU) {
          t = 1 - pkt.progress;
        }
      }

      linkEntry.curve.getPoint(t, _vC);
      mesh.position.copy(_vC);
      if (pkt.isControl) {
        mesh.rotation.y += 0.1;
      }
    }
  }

  private emitProjectedLabels(nodes: NetworkNode[]): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const out: ProjectedNodeLabel[] = [];

    for (const node of nodes) {
      const entry = this.nodeGroups.get(node.id);
      if (!entry) continue;
      _proj.set(entry.group.position.x, 0.0, entry.group.position.z);
      _proj.project(this.camera);
      const visible = _proj.z < 1 && _proj.z > -1;
      out.push({
        id: node.id,
        x: ((_proj.x + 1) * 0.5) * w,
        y: ((-_proj.y + 1) * 0.5) * h + 26,
        visible,
      });
    }
    this.callbacks.onLabelsUpdated(out);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dtMs = Math.min(80, Math.max(1, now - this.lastTime));
      const dtSec = dtMs / 1000;
      this.lastTime = now;

      // Smooth damped camera preset transitions
      if (this.cameraPresetTarget) {
        const lambda = 6;
        this.camera.position.x = THREE.MathUtils.damp(
          this.camera.position.x,
          this.cameraPresetTarget.pos.x,
          lambda,
          dtSec
        );
        this.camera.position.y = THREE.MathUtils.damp(
          this.camera.position.y,
          this.cameraPresetTarget.pos.y,
          lambda,
          dtSec
        );
        this.camera.position.z = THREE.MathUtils.damp(
          this.camera.position.z,
          this.cameraPresetTarget.pos.z,
          lambda,
          dtSec
        );
        this.controls.target.x = THREE.MathUtils.damp(
          this.controls.target.x,
          this.cameraPresetTarget.target.x,
          lambda,
          dtSec
        );
        this.controls.target.y = THREE.MathUtils.damp(
          this.controls.target.y,
          this.cameraPresetTarget.target.y,
          lambda,
          dtSec
        );
        this.controls.target.z = THREE.MathUtils.damp(
          this.controls.target.z,
          this.cameraPresetTarget.target.z,
          lambda,
          dtSec
        );
        if (
          this.camera.position.distanceTo(this.cameraPresetTarget.pos) < 0.05
        ) {
          this.cameraPresetTarget = null;
        }
      }

      this.controls.update();

      const simSnapshot = this.callbacks.onFrameTick(dtMs);
      this.syncNodes(simSnapshot.nodes, simSnapshot.nodeTelemetry);
      this.syncLinks(
        simSnapshot.nodes,
        simSnapshot.links,
        simSnapshot.linkTelemetry
      );
      this.syncPackets(simSnapshot.packets);

      this.renderer.render(this.scene, this.camera);
      this.emitProjectedLabels(simSnapshot.nodes);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupEvents();
    this.controls.dispose();
    this.mats.dispose();
    this.floorTex.dispose();
    this.packetGeo.dispose();
    this.ctrlPacketGeo.dispose();
    this.packetMatOk.dispose();
    this.packetMatTcp.dispose();
    this.packetMatUdp.dispose();
    this.packetMatCtrl.dispose();
    this.packetMatRexmit.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
