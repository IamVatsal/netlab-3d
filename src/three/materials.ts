import * as THREE from 'three';

export interface MaterialLibrary {
  chassisDark: THREE.MeshStandardMaterial;
  chassisSlate: THREE.MeshStandardMaterial;
  brushedSteel: THREE.MeshPhysicalMaterial;
  anodizedIndigo: THREE.MeshStandardMaterial;
  copperAccent: THREE.MeshStandardMaterial;
  firewallCrimson: THREE.MeshStandardMaterial;
  cloudBlue: THREE.MeshStandardMaterial;
  screenGlow: THREE.MeshStandardMaterial;
  ledHealthy: THREE.MeshStandardMaterial;
  ledWarning: THREE.MeshStandardMaterial;
  ledFailed: THREE.MeshStandardMaterial;
  glassPanel: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8b95a8';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const shade = 128 + Math.floor((Math.sin(y * 0.7) * 0.5 + 0.5) * 32);
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 12})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScreenDisplayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 256, 160);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 160);

  // Clean telemetry bars on device screen
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(18, 22, 92, 6);
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(18, 40, 148, 8);
  ctx.fillStyle = '#6366f1';
  ctx.fillRect(18, 56, 118, 8);
  ctx.fillStyle = '#334155';
  ctx.fillRect(18, 74, 210, 56);

  // Waveform polyline
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 24; x < 220; x += 10) {
    const y = 102 + Math.sin(x * 0.09) * 16;
    if (x === 24) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(6, 9, 20, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 9, 20, 0.32)');
  grad.addColorStop(1, 'rgba(6, 9, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createMaterialLibrary(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): MaterialLibrary {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const brushedTex = createBrushedMetalTexture();
  brushedTex.anisotropy = maxAniso;

  const screenTex = createScreenDisplayTexture();
  screenTex.anisotropy = maxAniso;

  const shadowTex = createContactShadowTexture();

  const chassisDark = new THREE.MeshStandardMaterial({
    color: 0x1e253b,
    roughness: 0.62,
    metalness: 0.22,
  });

  const chassisSlate = new THREE.MeshStandardMaterial({
    color: 0x333f63,
    roughness: 0.48,
    metalness: 0.35,
  });

  const brushedSteel = new THREE.MeshPhysicalMaterial({
    color: 0x94a3b8,
    map: brushedTex,
    roughness: 0.22,
    metalness: 0.88,
    anisotropy: isSoftwareGl ? 0 : 0.75,
    clearcoat: 0.2,
  });

  const anodizedIndigo = new THREE.MeshStandardMaterial({
    color: 0x4f46e5,
    roughness: 0.32,
    metalness: 0.55,
  });

  const copperAccent = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.24,
    metalness: 0.85,
  });

  const firewallCrimson = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.38,
    metalness: 0.45,
  });

  const cloudBlue = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.28,
    metalness: 0.32,
    emissive: 0x0369a1,
    emissiveIntensity: 0.35,
  });

  const screenGlow = new THREE.MeshStandardMaterial({
    map: screenTex,
    roughness: 0.14,
    metalness: 0.08,
    emissive: 0x1e3a5f,
    emissiveMap: screenTex,
    emissiveIntensity: 0.85,
  });

  const ledHealthy = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  const ledWarning = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.1,
  });

  const ledFailed = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.6,
    roughness: 0.2,
    metalness: 0.1,
  });

  const glassPanel = new THREE.MeshPhysicalMaterial({
    color: 0xa5f3fc,
    roughness: 0.08,
    metalness: 0.05,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.35 : 0.92,
    ior: 1.5,
    thickness: 0.2,
    clearcoat: 1.0,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });

  const allMaterials = [
    chassisDark,
    chassisSlate,
    brushedSteel,
    anodizedIndigo,
    copperAccent,
    firewallCrimson,
    cloudBlue,
    screenGlow,
    ledHealthy,
    ledWarning,
    ledFailed,
    glassPanel,
    contactShadow,
  ];
  const allTextures = [brushedTex, screenTex, shadowTex];

  return {
    chassisDark,
    chassisSlate,
    brushedSteel,
    anodizedIndigo,
    copperAccent,
    firewallCrimson,
    cloudBlue,
    screenGlow,
    ledHealthy,
    ledWarning,
    ledFailed,
    glassPanel,
    contactShadow,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      allTextures.forEach((t) => t.dispose());
    },
  };
}
