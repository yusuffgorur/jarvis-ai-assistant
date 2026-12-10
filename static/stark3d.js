/* ============================================================================
   J.A.R.V.I.S. // STARK 3D WEBGL ENGINE (Three.js Hardware PBR + GLB Loader)
   - Scene 1: Photorealistic NASA 2K Blue Marble Earth + Normal Relief +
     Specular Oceans + Independent Cloud Layer + GLSL Atmospheric Fresnel Glow
     + Orbital Starfield + 3D Orbiting Stark Satellite + Exact Lat/Lon Beacons
   - Scene 2: Iron Man 3 MARK XLII (Mark 42) Prehensile Autonomous Suit
     * Built-in High-Gloss Champagne-Gold & Candy-Crimson Clearcoat PBR Suit
     * Real Cinema .GLB / .GLTF Loader (GLTFLoader + Local Draco WASM Decoder)
     * Iron Man 3 "Prehensile" Fly-In Suit-Up Animation (Works on BOTH built-in
       Mark 42 AND custom Sketchfab .glb models!)
     * 3D Articulated Exploded View + Real Arc Reactor PointLight
   ============================================================================ */

class Stark3DViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.THREE = null;
    this.gltfLoader = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.ready = false;
    this.initializing = false;

    // Globe scene refs
    this.globeRoot = null;
    this.earthSpinGroup = null;
    this.cloudsMesh = null;
    this.satGroup = null;
    this.cityAnchors = [];
    this.arcLine = null;
    this.lastArcCityIdx = -1;

    // Mark XLII / GLB scene refs
    this.armorRoot = null;
    this.armorSpinGroup = null;
    this.builtInGroup = null;
    this.customGlbGroup = null;
    this.builtInParts = [];
    this.customParts = [];
    this.armorParts = []; // active parts list (either builtInParts or customParts)
    this.armorPedestal = null;
    this.armorArcLight = null;

    // Active model metadata
    this.modelSource = "builtin"; // "builtin" | "glb"
    this.modelName = "MARK XLII // DAHİLİ PBR";
    this.mark42Paint = true; // Iron Man 3 Champagne-Gold dominant lacquer on compatible GLB models!
    this._glbPaintMats = [];

    // Iron Man 3 Prehensile Fly-In Suit-Up state
    this.suitUpActive = false;
    this.suitUpStartTime = 0;
    this.suitUpDuration = 2.65;
    this.suitUpLockedCount = 0;
    this.onPieceLock = null; // callback(idx, total, isFinal)
    this.onModelChange = null; // callback({ source, name, partsCount })

    this.activeSubMode = "globe";
    this.w = window.innerWidth;
    this.h = window.innerHeight;
  }

  async init(cities) {
    if (this.ready || this.initializing) return;
    this.initializing = true;
    try {
      const [THREE, gltfMod, dracoMod] = await Promise.all([
        import("/vendor/three/three.module.min.js"),
        import("/vendor/three/addons/GLTFLoader.js"),
        import("/vendor/three/addons/DRACOLoader.js"),
      ]);
      this.THREE = THREE;

      const draco = new dracoMod.DRACOLoader();
      draco.setDecoderPath("/vendor/three/draco/");
      this.gltfLoader = new gltfMod.GLTFLoader();
      this.gltfLoader.setDRACOLoader(draco);

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.setSize(this.w, this.h, false);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.22;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(40, this.w / Math.max(1, this.h), 0.1, 100);
      this.camera.position.set(0, 0.05, 5.4);

      this._buildStudioEnvironment(THREE);

      // Cinematic 3-Point Stark Malibu Workshop Lighting
      this.scene.add(new THREE.AmbientLight(0xdceeff, 0.60));

      const sunLight = new THREE.DirectionalLight(0xfff3de, 2.7);
      sunLight.position.set(6, 4.8, 6.5);
      this.scene.add(sunLight);

      const rimCyan = new THREE.DirectionalLight(0x00d9ff, 1.45);
      rimCyan.position.set(-6.2, 2.2, -3.5);
      this.scene.add(rimCyan);

      const fillWarm = new THREE.DirectionalLight(0xffc978, 1.05);
      fillWarm.position.set(2.5, -4.2, 3.4);
      this.scene.add(fillWarm);

      this._buildEarthGlobe(THREE, cities || []);
      this._buildMarkXLIIArmor(THREE);
      this.setSubMode(this.activeSubMode);

      this.ready = true;

      // Auto-load saved custom Mark 42 .glb if user has dropped/placed one in static/models/mark42.glb
      this._autoCheckSavedGLB();
    } catch (err) {
      console.error("Stark3DViewer init error:", err);
    } finally {
      this.initializing = false;
    }
  }

  async _autoCheckSavedGLB() {
    let targetUrl = "/models/mark42.glb";
    let label = "MARK XLII SİNEMA 3D";
    try {
      const res = await fetch("/api/model3d/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.exists === false) return; // Explicitly no custom GLB
        if (data && data.url) targetUrl = data.url;
        if (data && data.name) label = data.name;
      }
      // Note: if /api/model3d/status returns 404 (old server.py still running), fall through directly to GET /models/mark42.glb!
    } catch (_) {}

    try {
      this.glbLoading = true;
      this.onGlbStatus?.("SİNEMA MARK XLII YÜKLENİYOR (2.2M POLİGON)...", "0, 229, 255");
      await this.loadGLBFromUrl(targetUrl + "?v=41", label);
      this.onGlbStatus?.("SİNEMA MARK XLII HAZIR // 28 PARÇA", "0, 255, 166");
    } catch (_) {
      // No /models/mark42.glb present — stay cleanly on built-in Mark XLII
    } finally {
      this.glbLoading = false;
    }
  }

  _buildStudioEnvironment(THREE) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x081320);

    const panels = [
      { pos: [0, 8, 2], rot: [Math.PI / 2, 0, 0], size: [14, 9], color: 0xf2f9ff },
      { pos: [9, 3, 5], rot: [0, -Math.PI / 2, 0], size: [11, 8], color: 0xfff1d6 },
      { pos: [-9, 2, 4], rot: [0, Math.PI / 2, 0], size: [11, 8], color: 0x52dcff },
      { pos: [0, -7, 3], rot: [-Math.PI / 2, 0, 0], size: [12, 12], color: 0x203e5c },
      { pos: [0, 3, -9], rot: [0, 0, 0], size: [14, 9], color: 0x1a5178 },
    ];
    for (const p of panels) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(p.size[0], p.size[1]),
        new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide })
      );
      m.position.set(...p.pos);
      m.rotation.set(...p.rot);
      envScene.add(m);
    }
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    if (!this.renderer || !this.camera) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  setSubMode(sub) {
    this.activeSubMode = sub === "armor" ? "armor" : "globe";
    if (this.globeRoot) this.globeRoot.visible = this.activeSubMode === "globe";
    if (this.armorRoot) this.armorRoot.visible = this.activeSubMode === "armor";
  }

  getModelInfo() {
    return {
      source: this.modelSource,
      name: this.modelName,
      partsCount: this.armorParts.length,
      suitUpActive: this.suitUpActive,
    };
  }

  _notifyModelChange() {
    if (typeof this.onModelChange === "function") {
      this.onModelChange(this.getModelInfo());
    }
  }

  // ==================== IRON MAN 3 "PREHENSILE" SUIT-UP TRIGGER ====================
  triggerSuitUp() {
    if (!this.armorParts.length) return;
    this.suitUpActive = true;
    this.suitUpStartTime = -1; // Latches cleanly onto render()'s clock on the first active frame
    this.suitUpLockedCount = 0;
  }

  // ==================== REAL CINEMA .GLB / .GLTF LOADER ====================
  async loadGLBFromUrl(url, label = "mark42.glb") {
    if (!this.ready || !this.gltfLoader) return false;
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          this._mountCustomGLTF(gltf, label);
          resolve(true);
        },
        undefined,
        (err) => {
          console.error("GLB URL load failed:", err);
          reject(err);
        }
      );
    });
  }

  async loadGLBFromBuffer(arrayBuffer, label = "mark42.glb") {
    if (!this.ready || !this.gltfLoader) return false;
    return new Promise((resolve, reject) => {
      this.gltfLoader.parse(
        arrayBuffer,
        "",
        (gltf) => {
          this._mountCustomGLTF(gltf, label);
          resolve(true);
        },
        (err) => {
          console.error("GLB parse failed:", err);
          reject(err);
        }
      );
    });
  }

  _mountCustomGLTF(gltf, label) {
    const THREE = this.THREE;
    if (this.customGlbGroup) {
      this.armorSpinGroup.remove(this.customGlbGroup);
      this.customGlbGroup = null;
    }

    const wrapper = new THREE.Group();
    const root = gltf.scene || gltf.scenes[0];
    wrapper.add(root);

    // Measure raw model bounds and normalize to exact heroic Mark 42 stature on the pedestal
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetHeight = 4.35; // inside armorSpinGroup (scaled 0.68 -> ~2.96 world units!)
    const scale = targetHeight / maxDim;

    root.scale.setScalar(scale);
    root.position.set(
      -center.x * scale,
      -box.min.y * scale - 2.50, // feet planted right on the Stark holographic turntable!
      -center.z * scale
    );
    wrapper.updateMatrixWorld(true);

    // Enhance PBR reflections & capture paintable primary/secondary armor materials
    const meshes = [];
    const seenMats = new Set();
    this._glbPaintMats = [];
    root.traverse((obj) => {
      if (obj.isMesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          if ("envMapIntensity" in m) m.envMapIntensity = Math.max(m.envMapIntensity || 1.0, 1.55);
          if (!seenMats.has(m)) {
            seenMats.add(m);
            const nm = String(m.name || "");
            if (m.color && (nm === "Mat.1" || nm === "Mat.2")) {
              this._glbPaintMats.push({ mat: m, role: nm, origColor: m.color.clone() });
            }
          }
          m.needsUpdate = true;
        }
        meshes.push(obj);
      }
    });
    this._applyMark42Paint();

    // Compute suit center in wrapper-local coordinates (+Y up, +Z front) for exact radial explosion
    const suitBox = new THREE.Box3().setFromObject(wrapper);
    const suitCenter = new THREE.Vector3();
    suitBox.getCenter(suitCenter);

    const customParts = [];
    if (meshes.length > 1 && meshes.length <= 160) {
      // Sort meshes bottom-to-top so Mark 42 Prehensile Suit-Up assembles feet -> helmet!
      const items = meshes.map((mesh) => {
        const mb = new THREE.Box3().setFromObject(mesh);
        const mc = new THREE.Vector3();
        mb.getCenter(mc);
        return { mesh, mc };
      });
      items.sort((a, b) => a.mc.y - b.mc.y);

      const zeroOrigin = new THREE.Vector3(0, 0, 0);
      for (let i = 0; i < items.length; i++) {
        const { mesh, mc } = items[i];
        const dir = mc.clone().sub(suitCenter);
        if (dir.lengthSq() < 0.0001) dir.set(Math.sin(i), 0.3, Math.cos(i));
        dir.normalize();

        // Exact world-to-parent-local conversion (handles Sketchfab Z-up -90deg rotation & cm scale!)
        const invParent = mesh.parent ? mesh.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
        const originLocal = zeroOrigin.clone().applyMatrix4(invParent);

        const worldExplode = dir.clone().multiplyScalar(0.65);
        const explodeVec = worldExplode.applyMatrix4(invParent).sub(originLocal);

        const flyAngle = (i * 2.39996) % (Math.PI * 2);
        const worldFly = new THREE.Vector3(
          Math.cos(flyAngle) * 4.2,
          dir.y * 1.6 + 0.6,
          Math.sin(flyAngle) * 3.0 + 1.4
        );
        const flyVec = worldFly.applyMatrix4(invParent).sub(originLocal);

        customParts.push({
          group: mesh,
          home: mesh.position.clone(),
          explode: explodeVec,
          homeRot: mesh.rotation.clone(),
          rotExplode: new THREE.Vector3(dir.z * 0.14, dir.x * 0.16, -dir.x * 0.12),
          flyFrom: flyVec,
          flyRot: new THREE.Vector3(Math.sin(i) * 1.6, Math.cos(i) * 2.2, (i % 2 ? 1 : -1) * 1.2),
        });
      }
    } else {
      // Single merged mesh — still animate smooth dramatic drop-in landing!
      customParts.push({
        group: wrapper,
        home: wrapper.position.clone(),
        explode: new THREE.Vector3(0, 0.35, 0),
        homeRot: wrapper.rotation.clone(),
        rotExplode: new THREE.Vector3(0, 0.35, 0),
        flyFrom: new THREE.Vector3(0, 4.5, 2.5),
        flyRot: new THREE.Vector3(0.25, Math.PI, 0),
      });
    }

    this.customGlbGroup = wrapper;
    this.customParts = customParts;
    this.armorSpinGroup.add(wrapper);

    if (this.builtInGroup) this.builtInGroup.visible = false;
    this.armorParts = this.customParts;
    this.modelSource = "glb";
    this.modelName = this.mark42Paint && this._glbPaintMats.length
      ? "MARK XLII // SİNEMA 3D"
      : String(label || "MARK XLII.GLB").replace(/\.glb$/i, "").toUpperCase();
    this._notifyModelChange();
    this.triggerSuitUp();
  }

  _applyMark42Paint() {
    for (const item of this._glbPaintMats) {
      if (this.mark42Paint) {
        // Iron Man 3 Mark XLII signature livery: Champagne Titanium-Gold dominant + Candy Crimson trim!
        if (item.role === "Mat.1") item.mat.color.setHex(0xdfc07e);
        else if (item.role === "Mat.2") item.mat.color.setHex(0x8c0b14);
      } else {
        item.mat.color.copy(item.origColor);
      }
      item.mat.needsUpdate = true;
    }
  }

  toggleMark42Paint() {
    if (!this._glbPaintMats.length) return false;
    this.mark42Paint = !this.mark42Paint;
    this._applyMark42Paint();
    this.modelName = this.mark42Paint ? "MARK XLII // SİNEMA 3D" : "MARK LXXXV // SİNEMA 3D";
    this._notifyModelChange();
    return this.mark42Paint;
  }

  revertToBuiltIn() {
    // Keep customGlbGroup cached in memory so user can toggle back to Cinema 3D in 0ms!
    if (this.customGlbGroup) this.customGlbGroup.visible = false;
    if (this.builtInGroup) this.builtInGroup.visible = true;
    this.armorParts = this.builtInParts;
    this.modelSource = "builtin";
    this.modelName = "MARK XLII // DAHİLİ PBR";
    this._notifyModelChange();
    this.triggerSuitUp();
  }

  async switchToCinemaGLB() {
    if (this.customGlbGroup && this.customParts.length) {
      if (this.builtInGroup) this.builtInGroup.visible = false;
      this.customGlbGroup.visible = true;
      this.armorParts = this.customParts;
      this.modelSource = "glb";
      this.modelName = this.mark42Paint && this._glbPaintMats.length ? "MARK XLII // SİNEMA 3D" : "MARK LXXXV // SİNEMA 3D";
      this._notifyModelChange();
      this.triggerSuitUp();
      return true;
    }
    await this._autoCheckSavedGLB();
    return this.modelSource === "glb";
  }

  async toggleModelSource() {
    if (this.modelSource === "glb") {
      this.revertToBuiltIn();
      return "builtin";
    }
    await this.switchToCinemaGLB();
    return this.modelSource;
  }

  _latLonToVec3(latDeg, lonDeg, r) {
    const phi = (90 - latDeg) * (Math.PI / 180);
    const theta = (lonDeg + 180) * (Math.PI / 180);
    return new this.THREE.Vector3(
      -r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi),
      r * Math.sin(phi) * Math.sin(theta)
    );
  }

  // ==================== 1. REALISTIC NASA 2K EARTH GLOBE ====================
  _buildEarthGlobe(THREE, cities) {
    this.globeRoot = new THREE.Group();
    this.globeRoot.position.set(-0.42, 0.02, 0);
    this.scene.add(this.globeRoot);

    this.earthSpinGroup = new THREE.Group();
    this.globeRoot.add(this.earthSpinGroup);

    const R = 1.48;
    const loader = new THREE.TextureLoader();
    const dayTex = loader.load("/vendor/three/textures/earth_day.jpg");
    dayTex.colorSpace = THREE.SRGBColorSpace;
    dayTex.anisotropy = 8;
    const normalTex = loader.load("/vendor/three/textures/earth_normal.jpg");
    const specTex = loader.load("/vendor/three/textures/earth_specular.jpg");
    const cloudsTex = loader.load("/vendor/three/textures/earth_clouds.png");
    cloudsTex.colorSpace = THREE.SRGBColorSpace;

    const earthMat = new THREE.MeshPhongMaterial({
      map: dayTex,
      normalMap: normalTex,
      normalScale: new THREE.Vector2(1.15, 1.15),
      specularMap: specTex,
      specular: new THREE.Color(0x5588aa),
      shininess: 22,
    });
    this.earthSpinGroup.add(new THREE.Mesh(new THREE.SphereGeometry(R, 64, 64), earthMat));

    const cloudMat = new THREE.MeshLambertMaterial({
      map: cloudsTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.015, 56, 56), cloudMat);
    this.earthSpinGroup.add(this.cloudsMesh);

    // Custom GLSL Atmospheric Fresnel Limb Glow
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float viewDot = dot(normalize(vNormal), normalize(vViewPos));
          float rim = pow(clamp(0.72 - viewDot, 0.0, 1.0), 2.8);
          vec3 col = mix(vec3(0.08, 0.52, 1.0), vec3(0.25, 0.95, 1.0), rim);
          gl_FragColor = vec4(col, rim * 0.92);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    this.globeRoot.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.13, 48, 48), atmosMat));

    const frontRimMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float f = 1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewPos)));
          float rim = pow(f, 3.6);
          gl_FragColor = vec4(0.18, 0.78, 1.0, rim * 0.62);
        }
      `,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.globeRoot.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.022, 48, 48), frontRimMat));

    // Orbital Starfield
    const starCount = 220;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const sr = 2.6 + Math.random() * 2.4;
      const sa = Math.random() * Math.PI * 2;
      const sb = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = sr * Math.sin(sb) * Math.cos(sa);
      starPos[i * 3 + 1] = sr * Math.cos(sb);
      starPos[i * 3 + 2] = sr * Math.sin(sb) * Math.sin(sa) - 1.2;
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.globeRoot.add(
      new THREE.Points(
        starGeom,
        new THREE.PointsMaterial({ color: 0xd8f3ff, size: 0.022, transparent: true, opacity: 0.72 })
      )
    );

    // Tilted Orbital Ring + 3D Stark Satellite
    const orbitTilt = new THREE.Group();
    orbitTilt.rotation.set(0.38, 0.1, -0.35);
    this.globeRoot.add(orbitTilt);

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(R * 1.24, 0.0045, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.35 })
    );
    orbitRing.rotation.x = Math.PI / 2;
    orbitTilt.add(orbitRing);

    this.satGroup = new THREE.Group();
    const satBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.06, 0.06),
      new THREE.MeshStandardMaterial({ color: 0xd9a13b, metalness: 0.9, roughness: 0.25 })
    );
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x0a5ea8, metalness: 0.7, roughness: 0.2, emissive: 0x002448 });
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.008, 0.07), wingMat);
    wingL.position.x = -0.14;
    const wingR = wingL.clone();
    wingR.position.x = 0.14;
    const satBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12), new THREE.MeshBasicMaterial({ color: 0x00ffd5 }));
    satBeacon.position.y = 0.05;
    this.satGroup.add(satBody, wingL, wingR, satBeacon);
    orbitTilt.add(this.satGroup);

    // 3D City Beacons
    this.cityAnchors = [];
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i];
      const pos = this._latLonToVec3(c.lat, c.lon, R * 1.018);
      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(c.home ? 0.028 : 0.021, 14, 14),
        new THREE.MeshBasicMaterial({ color: c.home ? 0x00ffa6 : 0xffffff })
      );
      pin.position.copy(pos);
      this.earthSpinGroup.add(pin);

      const dir = pos.clone().normalize();
      const spikeGeom = new THREE.BufferGeometry().setFromPoints([
        pos.clone(),
        pos.clone().addScaledVector(dir, c.home ? 0.11 : 0.065),
      ]);
      const spike = new THREE.Line(
        spikeGeom,
        new THREE.LineBasicMaterial({ color: c.home ? 0x00ffa6 : 0x00e5ff, transparent: true, opacity: 0.85 })
      );
      this.earthSpinGroup.add(spike);

      this.cityAnchors.push({ idx: i, city: c, localPos: pos, mesh: pin });
    }
  }

  _updateGlobeArc(cities, selectedIdx) {
    if (this.lastArcCityIdx === selectedIdx) return;
    this.lastArcCityIdx = selectedIdx;
    if (this.arcLine) {
      this.earthSpinGroup.remove(this.arcLine);
      this.arcLine.geometry.dispose();
      this.arcLine = null;
    }
    if (!cities || selectedIdx <= 0 || selectedIdx >= cities.length) return;
    const THREE = this.THREE;
    const R = 1.48;
    const p0 = this._latLonToVec3(cities[0].lat, cities[0].lon, R * 1.02);
    const p1 = this._latLonToVec3(cities[selectedIdx].lat, cities[selectedIdx].lon, R * 1.02);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const dist = p0.distanceTo(p1);
    mid.normalize().multiplyScalar(R * (1.16 + dist * 0.16));

    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
    const tube = new THREE.TubeGeometry(curve, 36, 0.009, 8, false);
    this.arcLine = new THREE.Mesh(
      tube,
      new THREE.MeshBasicMaterial({ color: 0xffb900, transparent: true, opacity: 0.92 })
    );
    this.earthSpinGroup.add(this.arcLine);
  }

  // ==================== 2. IRON MAN 3 MARK XLII (MARK 42) CLEARCOAT PBR SUIT ====================
  _buildMarkXLIIArmor(THREE) {
    this.armorRoot = new THREE.Group();
    this.armorRoot.position.set(-0.36, -0.02, 0);
    this.scene.add(this.armorRoot);

    this.armorSpinGroup = new THREE.Group();
    this.armorSpinGroup.scale.setScalar(0.68);
    this.armorSpinGroup.position.y = 0.24;
    this.armorRoot.add(this.armorSpinGroup);

    this.builtInGroup = new THREE.Group();
    this.armorSpinGroup.add(this.builtInGroup);

    // Authentic Iron Man 3 Mark XLII Materials (MeshPhysicalMaterial with automotive Clearcoat!)
    // Signature Champagne Titanium-Gold (DOMINANT color of Mark 42!)
    const matChampagneGold = new THREE.MeshPhysicalMaterial({
      color: 0xe7c682,
      metalness: 0.90,
      roughness: 0.20,
      clearcoat: 1.0,
      clearcoatRoughness: 0.10,
      envMapIntensity: 1.75,
      side: THREE.DoubleSide,
    });
    // Slightly warmer machined gold trim
    const matGoldAccent = new THREE.MeshPhysicalMaterial({
      color: 0xd1a44c,
      metalness: 0.92,
      roughness: 0.24,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.65,
      side: THREE.DoubleSide,
    });
    // Deep Candy-Apple Metallic Crimson (SECONDARY contrast plates of Mark 42!)
    const matCrimson = new THREE.MeshPhysicalMaterial({
      color: 0xa20c18,
      metalness: 0.86,
      roughness: 0.19,
      clearcoat: 1.0,
      clearcoatRoughness: 0.09,
      envMapIntensity: 1.65,
      side: THREE.DoubleSide,
    });
    const matCrimsonDark = new THREE.MeshPhysicalMaterial({
      color: 0x5c070e,
      metalness: 0.84,
      roughness: 0.28,
      clearcoat: 0.7,
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
    });
    const matGunmetal = new THREE.MeshStandardMaterial({
      color: 0x222b36,
      metalness: 0.88,
      roughness: 0.30,
      envMapIntensity: 1.3,
    });
    const matTitanium = new THREE.MeshStandardMaterial({
      color: 0xa8b5c4,
      metalness: 0.94,
      roughness: 0.18,
      envMapIntensity: 1.6,
    });
    const matGlow = new THREE.MeshBasicMaterial({ color: 0xb8ffff, side: THREE.DoubleSide });
    const matGlowCore = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });

    this.builtInParts = [];
    // Register in exact Iron Man 3 Prehensile Suit-Up assembly order (Boots -> Helmet Faceplate!)
    const registerPart = (group, ex, ey, ez, rx, ry, rz, fx, fy, fz) => {
      this.builtInGroup.add(group);
      this.builtInParts.push({
        group,
        home: group.position.clone(),
        explode: new THREE.Vector3(ex, ey, ez),
        homeRot: group.rotation.clone(),
        rotExplode: new THREE.Vector3(rx, ry, rz),
        flyFrom: new THREE.Vector3(fx, fy, fz),
        flyRot: new THREE.Vector3((fz > 0 ? 1 : -1) * 1.4, (fx > 0 ? 1 : -1) * 2.1, (ex > 0 ? -1 : 1) * 1.1),
      });
    };

    const extrudeOpts = (depth = 0.08, bevel = 0.025) => ({
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 4,
      curveSegments: 16,
    });

    // ---- 1 & 2: SHIN GREAVES & ARMORED THRUSTER BOOTS (Mark 42: Champagne Gold Shins + Crimson Boots/Trim) ----
    const buildLeg = (side) => {
      const grp = new THREE.Group();
      grp.position.set(side * 0.31, -1.86, 0);
      grp.rotation.z = side * -0.03;

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.136, 0.86, 24), matChampagneGold);
      grp.add(shin);

      // Mark 42 crimson front vertical armor ridge + side calf vents
      const shinCrimson = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.58, 0.085), matCrimson);
      shinCrimson.position.set(0, 0.05, 0.135);
      grp.add(shinCrimson);

      const calfThruster = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.09), matGunmetal);
      calfThruster.position.set(0, 0.10, -0.14);
      grp.add(calfThruster);

      const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 16), matGunmetal);
      ankle.position.set(0, -0.46, 0);
      grp.add(ankle);

      const bootBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.42), matCrimson);
      bootBody.position.set(0, -0.56, 0.09);
      grp.add(bootBody);

      const toeGold = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.11, 0.19), matChampagneGold);
      toeGold.position.set(0, -0.59, 0.28);
      grp.add(toeGold);

      const soleGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.02, 18), matGlow);
      soleGlow.position.set(0, -0.655, 0.06);
      grp.add(soleGlow);
      return grp;
    };
    registerPart(buildLeg(-1), -0.42, -0.72, 0.16, 0.08, 0, 0.12, -3.6, -2.2, 2.0);
    registerPart(buildLeg(1), 0.42, -0.72, 0.16, 0.08, 0, -0.12, 3.6, -2.2, 2.0);

    // ---- 3 & 4: MARK 42 CHAMPAGNE-GOLD THIGHS + CRIMSON KNEE GUARDS ----
    const buildThigh = (side) => {
      const grp = new THREE.Group();
      grp.position.set(side * 0.27, -0.96, 0.02);
      grp.rotation.z = side * -0.05;

      const thighGold = new THREE.Mesh(new THREE.CylinderGeometry(0.208, 0.168, 0.82, 24), matChampagneGold);
      grp.add(thighGold);

      // Sleek outer crimson plate + titanium seam strip
      const thighGuard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.222, 0.182, 0.56, 18, 1, false, -Math.PI * 0.30, Math.PI * 0.60),
        matCrimson
      );
      thighGuard.position.set(0, 0.04, 0.01);
      thighGuard.rotation.y = side * 0.65;
      grp.add(thighGuard);

      const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 16), matGunmetal);
      kneeJoint.position.set(0, -0.46, 0);
      grp.add(kneeJoint);

      const kneeCap = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.23, 0.125), matChampagneGold);
      kneeCap.position.set(0, -0.44, 0.155);
      kneeCap.rotation.x = 0.15;
      grp.add(kneeCap);
      const kneeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.14), matCrimson);
      kneeTrim.position.set(0, -0.44, 0.165);
      grp.add(kneeTrim);
      return grp;
    };
    registerPart(buildThigh(-1), -0.34, -0.40, 0.20, 0, -0.10, 0.08, -3.4, -0.9, 1.6);
    registerPart(buildThigh(1), 0.34, -0.40, 0.20, 0, 0.10, -0.08, 3.4, -0.9, 1.6);

    // ---- 5: ARMORED PELVIS & HIP GUARD (Crimson Belt + Champagne Center) ----
    const pelvis = new THREE.Group();
    pelvis.position.set(0, -0.34, 0.02);
    pelvis.add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.28, 24), matCrimson));
    const codShape = new THREE.Shape();
    codShape.moveTo(-0.20, 0.14);
    codShape.lineTo(0.20, 0.14);
    codShape.lineTo(0.11, -0.24);
    codShape.lineTo(-0.11, -0.24);
    codShape.closePath();
    const cod = new THREE.Mesh(new THREE.ExtrudeGeometry(codShape, extrudeOpts(0.10, 0.025)), matChampagneGold);
    cod.position.set(0, -0.04, 0.24);
    pelvis.add(cod);
    for (const s of [-1, 1]) {
      const hipPod = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 20), matTitanium);
      hipPod.rotation.z = Math.PI / 2;
      hipPod.position.set(s * 0.42, 0.02, 0.02);
      pelvis.add(hipPod);
    }
    registerPart(pelvis, 0, -0.26, 0.18, 0, 0, 0, 0, -2.5, 3.2);

    // ---- 6: INNER TORSO SKELETON & MARK 42 DORSAL FLIGHT FLAPS ----
    const innerCore = new THREE.Group();
    innerCore.position.set(0, 0.30, 0);
    innerCore.add(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.34, 1.02, 24), matGunmetal));
    for (const s of [-1, 1]) {
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.52, 0.075), matChampagneGold);
      flap.position.set(s * 0.21, 0.18, -0.43);
      flap.rotation.y = s * -0.22;
      innerCore.add(flap);
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.30, 0.09), matCrimson);
      vent.position.set(s * 0.21, 0.18, -0.44);
      vent.rotation.y = s * -0.22;
      innerCore.add(vent);
    }
    registerPart(innerCore, 0, 0.04, -0.32, 0, 0, 0, 0, 0.4, -4.4);

    // ---- 7: SEGMENTED MARK 42 ABDOMEN (Champagne Gold Abs + Crimson Rib Straps) ----
    const abs = new THREE.Group();
    abs.position.set(0, 0.10, 0.22);
    for (let row = 0; row < 3; row++) {
      const w = 0.54 - row * 0.05;
      const seg = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.135, 0.14),
        row === 1 ? matCrimson : matChampagneGold
      );
      seg.position.set(0, 0.17 - row * 0.165, 0.04 - row * 0.015);
      abs.add(seg);
      for (const s of [-1, 1]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.12), matCrimson);
        rib.position.set(s * (w * 0.5 + 0.06), 0.17 - row * 0.165, -0.05);
        rib.rotation.y = s * 0.55;
        abs.add(rib);
      }
    }
    registerPart(abs, 0, -0.14, 0.42, 0.10, 0, 0, 0, -0.6, 4.0);

    // ---- 8 & 9: MARK 42 SCULPTED CHAMPAGNE-GOLD CHESTPLATES + CRIMSON CLAVICLE TRIM ----
    const buildPec = (side) => {
      const grp = new THREE.Group();
      grp.position.set(side * 0.31, 0.64, 0.27);
      const pShape = new THREE.Shape();
      pShape.moveTo(-side * 0.17, 0.23);
      pShape.lineTo(side * 0.35, 0.26);
      pShape.lineTo(side * 0.41, -0.02);
      pShape.lineTo(side * 0.25, -0.23);
      pShape.lineTo(-side * 0.16, -0.19);
      pShape.lineTo(-side * 0.21, 0.02);
      pShape.closePath();

      const pGeom = new THREE.ExtrudeGeometry(pShape, extrudeOpts(0.10, 0.034));
      const pMesh = new THREE.Mesh(pGeom, matChampagneGold);
      pMesh.rotation.y = side * 0.28;
      pMesh.rotation.x = -0.12;
      grp.add(pMesh);

      // Mark 42 crimson clavicle shoulder-strap accent
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.062, 0.075), matCrimson);
      trim.position.set(side * 0.08, 0.24, 0.085);
      trim.rotation.z = side * -0.16;
      trim.rotation.y = side * 0.26;
      grp.add(trim);

      // Lower crimson sternum slash accent
      const lowerSlash = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.07), matCrimson);
      lowerSlash.position.set(side * 0.10, -0.18, 0.11);
      lowerSlash.rotation.z = side * 0.22;
      lowerSlash.rotation.y = side * 0.26;
      grp.add(lowerSlash);
      return grp;
    };
    registerPart(buildPec(-1), -0.52, 0.16, 0.46, 0, -0.24, 0, -4.0, 1.2, 2.8);
    registerPart(buildPec(1), 0.52, 0.16, 0.46, 0, 0.24, 0, 4.0, 1.2, 2.8);

    // ---- 10: MARK XLII MULTI-RING GLOWING ARC REACTOR + REAL POINTLIGHT ----
    const arcGroup = new THREE.Group();
    arcGroup.position.set(0, 0.64, 0.45);

    const housingOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.085, 6), matTitanium);
    housingOuter.rotation.x = Math.PI / 2;
    arcGroup.add(housingOuter);

    const housingRing = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.020, 12, 32), matGoldAccent);
    housingRing.position.z = 0.038;
    arcGroup.add(housingRing);

    const outerGlowRing = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.024, 14, 36), matGlow);
    outerGlowRing.position.z = 0.046;
    arcGroup.add(outerGlowRing);

    const innerCoreDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.080, 0.05, 24), matGlowCore);
    innerCoreDisc.rotation.x = Math.PI / 2;
    innerCoreDisc.position.z = 0.044;
    arcGroup.add(innerCoreDisc);

    for (let c = 0; c < 12; c++) {
      const a = (c / 12) * Math.PI * 2;
      const coil = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.062, 0.036), matGunmetal);
      coil.position.set(Math.cos(a) * 0.138, Math.sin(a) * 0.138, 0.052);
      coil.rotation.z = a + Math.PI / 2;
      arcGroup.add(coil);
    }

    this.armorArcLight = new THREE.PointLight(0x00e5ff, 4.0, 3.8);
    this.armorArcLight.position.set(0, 0, 0.24);
    arcGroup.add(this.armorArcLight);
    registerPart(arcGroup, 0, 0.08, 0.98, 0, 0, 0, 0, 0.7, 5.0);

    // ---- 11 & 12: MARK 42 CHAMPAGNE-GOLD SHOULDER PAULDRONS + CRIMSON BICEP GUARDS ----
    const buildShoulder = (side) => {
      const grp = new THREE.Group();
      grp.position.set(side * 0.76, 0.68, 0.02);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.305, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.62),
        matChampagneGold
      );
      dome.rotation.z = side * -0.68;
      dome.scale.set(1.06, 0.92, 1.15);
      grp.add(dome);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.272, 0.032, 12, 28), matCrimson);
      rim.rotation.x = Math.PI / 2;
      rim.rotation.y = side * 0.68;
      rim.position.set(side * 0.04, -0.06, 0);
      grp.add(rim);

      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 18), matGunmetal);
      joint.position.set(side * 0.02, -0.14, 0);
      grp.add(joint);

      const bicepGold = new THREE.Mesh(new THREE.CylinderGeometry(0.156, 0.142, 0.44, 22), matChampagneGold);
      bicepGold.position.set(side * 0.12, -0.44, 0.02);
      bicepGold.rotation.z = side * 0.12;
      grp.add(bicepGold);

      const bicepGuard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.176, 0.156, 0.26, 18, 1, false, -Math.PI * 0.4, Math.PI * 0.8),
        matCrimson
      );
      bicepGuard.position.set(side * 0.13, -0.43, 0.02);
      bicepGuard.rotation.z = side * 0.12;
      bicepGuard.rotation.y = side * Math.PI * 0.5;
      grp.add(bicepGuard);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 16), matGunmetal);
      elbow.position.set(side * 0.17, -0.70, 0.02);
      grp.add(elbow);
      return grp;
    };
    registerPart(buildShoulder(-1), -0.68, 0.22, 0.08, 0, 0, 0.22, -4.6, 1.9, 0.8);
    registerPart(buildShoulder(1), 0.68, 0.22, 0.08, 0, 0, -0.22, 4.6, 1.9, 0.8);

    // ---- 13 & 14: ARTICULATED CRIMSON/GOLD FOREARM GAUNTLETS + GLOWING REPULSOR PALMS ----
    const buildForearm = (side) => {
      const grp = new THREE.Group();
      grp.position.set(side * 0.96, -0.18, 0.10);
      grp.rotation.z = side * 0.08;
      grp.rotation.x = -0.18;

      const gauntlet = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.116, 0.56, 22), matCrimson);
      grp.add(gauntlet);

      const forearmGoldPlate = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.38, 0.10), matChampagneGold);
      forearmGoldPlate.position.set(side * 0.09, 0.02, 0.04);
      grp.add(forearmGoldPlate);

      const wristBand = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.122, 0.10, 20), matChampagneGold);
      wristBand.position.y = -0.22;
      grp.add(wristBand);

      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.09), matCrimsonDark);
      hand.position.set(0, -0.38, 0.02);
      grp.add(hand);

      const palmRepulsor = new THREE.Mesh(new THREE.CircleGeometry(0.050, 18), matGlowCore);
      palmRepulsor.position.set(side * -0.072, -0.38, 0.02);
      palmRepulsor.rotation.y = side * -Math.PI / 2;
      grp.add(palmRepulsor);

      const palmRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.011, 8, 18), matGlow);
      palmRing.position.set(side * -0.074, -0.38, 0.02);
      palmRing.rotation.y = side * -Math.PI / 2;
      grp.add(palmRing);
      return grp;
    };
    registerPart(buildForearm(-1), -0.82, -0.08, 0.34, -0.14, 0, 0.26, -4.4, -0.2, 3.0);
    registerPart(buildForearm(1), 0.82, -0.08, 0.34, -0.14, 0, -0.26, 4.4, -0.2, 3.0);

    // ---- 15: HYDRAULIC NECK & CLAVICLE COLLAR ----
    const neck = new THREE.Group();
    neck.position.set(0, 0.98, 0);
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.19 + r * 0.024, 0.028, 12, 28),
        r === 1 ? matGunmetal : matCrimsonDark
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.06 - r * 0.055;
      neck.add(ring);
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.055, 14, 32), matCrimson);
    collar.rotation.x = Math.PI / 2 + 0.18;
    collar.position.set(0, -0.12, 0.02);
    neck.add(collar);
    registerPart(neck, 0, 0.18, 0, 0, 0, 0, 0, 2.8, -1.6);

    // ---- 16: ARTICULATED CHIN & JAW GUARD ----
    const jaw = new THREE.Group();
    jaw.position.set(0, 1.15, 0.08);
    const jawMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.16, 0.14, 22, 1, false, -Math.PI * 0.55, Math.PI * 1.1),
      matCrimson
    );
    const chinGold = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.085, 0.125), matChampagneGold);
    chinGold.position.set(0, -0.02, 0.18);
    jaw.add(jawMesh, chinGold);
    registerPart(jaw, 0, 0.05, 0.52, 0.14, 0, 0, 0, 1.4, 3.8);

    // ---- 17: MARK XLII SCULPTED HELMET CRANIUM (Champagne-Gold Crown + Crimson Side Flanks!) ----
    const cranium = new THREE.Group();
    cranium.position.set(0, 1.48, 0);

    const skullGeom = new THREE.SphereGeometry(0.415, 36, 28);
    const sp = skullGeom.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      let x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
      x *= 0.84;
      y *= 1.12;
      z *= 0.96;
      if (z > 0.14) z = 0.14 + (z - 0.14) * 0.76;
      if (y < -0.14) x *= 0.85;
      sp.setXYZ(i, x, y, z);
    }
    skullGeom.computeVertexNormals();
    // Mark 42 has a predominantly Champagne-Gold dome with Crimson temporal strips & crest!
    cranium.add(new THREE.Mesh(skullGeom, matChampagneGold));

    const crestShape = new THREE.Shape();
    crestShape.moveTo(-0.072, 0.39);
    crestShape.lineTo(0.072, 0.39);
    crestShape.lineTo(0.052, 0.14);
    crestShape.lineTo(-0.052, 0.14);
    crestShape.closePath();
    const crest = new THREE.Mesh(new THREE.ExtrudeGeometry(crestShape, extrudeOpts(0.47, 0.018)), matCrimson);
    crest.position.set(0, 0.08, -0.22);
    crest.rotation.x = 0.16;
    cranium.add(crest);

    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.108, 0.056, 24), matCrimson);
      ear.rotation.z = Math.PI / 2;
      ear.position.set(s * 0.34, -0.04, -0.02);
      const earCore = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.050, 0.068, 18), matTitanium);
      earCore.rotation.z = Math.PI / 2;
      earCore.position.set(s * 0.34, -0.04, -0.02);
      cranium.add(ear, earCore);
    }
    registerPart(cranium, 0, 0.45, -0.34, -0.16, 0, 0, 0, 3.8, -2.6);

    // ---- 18: ICONIC MARK 42 FACEPLATE SLAM-SHUT FINALE (Champagne Gold + Crimson Cheek Accents + Dual Glowing Eyes) ----
    const faceplate = new THREE.Group();
    faceplate.position.set(0, 1.48, 0.31);

    const fpShape = new THREE.Shape();
    fpShape.moveTo(-0.16, 0.32);
    fpShape.lineTo(-0.08, 0.32);
    fpShape.lineTo(-0.055, 0.24);
    fpShape.lineTo(0.055, 0.24);
    fpShape.lineTo(0.08, 0.32);
    fpShape.lineTo(0.16, 0.32);
    fpShape.lineTo(0.25, 0.15);
    fpShape.lineTo(0.275, -0.02);
    fpShape.lineTo(0.20, -0.22);
    fpShape.lineTo(0.115, -0.30);
    fpShape.lineTo(-0.115, -0.30);
    fpShape.lineTo(-0.20, -0.22);
    fpShape.lineTo(-0.275, -0.02);
    fpShape.lineTo(-0.25, 0.15);
    fpShape.closePath();

    const lEyeHole = new THREE.Path();
    lEyeHole.moveTo(-0.20, 0.072);
    lEyeHole.lineTo(-0.048, 0.038);
    lEyeHole.lineTo(-0.058, 0.004);
    lEyeHole.lineTo(-0.18, 0.026);
    lEyeHole.closePath();
    fpShape.holes.push(lEyeHole);

    const rEyeHole = new THREE.Path();
    rEyeHole.moveTo(0.048, 0.038);
    rEyeHole.lineTo(0.20, 0.072);
    rEyeHole.lineTo(0.18, 0.026);
    rEyeHole.lineTo(0.058, 0.004);
    rEyeHole.closePath();
    fpShape.holes.push(rEyeHole);

    const fpGeom = new THREE.ExtrudeGeometry(fpShape, extrudeOpts(0.052, 0.022));
    const fpos = fpGeom.attributes.position;
    for (let i = 0; i < fpos.count; i++) {
      const fx = fpos.getX(i), fy = fpos.getY(i), fz = fpos.getZ(i);
      const curveBack = (fx * fx) * 0.78 + (fy * fy) * 0.14;
      fpos.setZ(i, fz - curveBack);
    }
    fpGeom.computeVertexNormals();
    faceplate.add(new THREE.Mesh(fpGeom, matChampagneGold));

    // Mark 42 signature crimson forehead brow insert
    const browNotch = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.075, 0.045), matCrimson);
    browNotch.position.set(0, 0.275, 0.030);
    faceplate.add(browNotch);

    const visorBack = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.11, 0.028), matGunmetal);
    visorBack.position.set(0, 0.036, -0.036);
    faceplate.add(visorBack);

    const eyeShapeL = new THREE.Shape();
    eyeShapeL.moveTo(-0.19, 0.068); eyeShapeL.lineTo(-0.052, 0.037); eyeShapeL.lineTo(-0.06, 0.008); eyeShapeL.lineTo(-0.174, 0.027);
    const eyeShapeR = new THREE.Shape();
    eyeShapeR.moveTo(0.052, 0.037); eyeShapeR.lineTo(0.19, 0.068); eyeShapeR.lineTo(0.174, 0.027); eyeShapeR.lineTo(0.06, 0.008);
    const eyeL = new THREE.Mesh(new THREE.ShapeGeometry(eyeShapeL), matGlowCore);
    const eyeR = new THREE.Mesh(new THREE.ShapeGeometry(eyeShapeR), matGlowCore);
    eyeL.position.z = 0.034;
    eyeR.position.z = 0.034;
    faceplate.add(eyeL, eyeR);

    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.015, 0.036), matGunmetal);
    mouth.position.set(0, -0.195, 0.028);
    faceplate.add(mouth);

    registerPart(faceplate, 0, 0.24, 0.88, -0.10, 0, 0, 0, 3.2, 5.2);

    this.armorParts = this.builtInParts;

    // Holographic Stark Malibu Turntable Pedestal
    this.armorPedestal = new THREE.Group();
    this.armorPedestal.position.set(0, -1.48, 0);
    const ped1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.16, 0.013, 8, 72),
      new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.56 })
    );
    ped1.rotation.x = Math.PI / 2;
    const ped2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.009, 8, 60),
      new THREE.MeshBasicMaterial({ color: 0xe7c682, transparent: true, opacity: 0.52 })
    );
    ped2.rotation.x = Math.PI / 2;
    const pedDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 1.12, 48),
      new THREE.MeshBasicMaterial({ color: 0x00c8ff, transparent: true, opacity: 0.09, side: THREE.DoubleSide })
    );
    pedDisc.rotation.x = Math.PI / 2;
    this.armorPedestal.add(ped1, ped2, pedDisc);
    this.armorRoot.add(this.armorPedestal);
  }

  render(state, cities, time) {
    if (!this.ready || !this.renderer) return [];
    const sub = state.subMode === "armor" ? "armor" : "globe";
    if (this.activeSubMode !== sub) this.setSubMode(sub);

    const screenPins = [];

    if (sub === "globe" && this.earthSpinGroup) {
      this.earthSpinGroup.rotation.y = state.rotY;
      this.earthSpinGroup.rotation.x = state.rotX;
      this.globeRoot.scale.setScalar(state.scale);

      if (this.cloudsMesh) this.cloudsMesh.rotation.y = time * 0.028;
      if (this.satGroup) {
        const a = time * 0.65;
        const orbR = 1.48 * 1.24;
        this.satGroup.position.set(Math.cos(a) * orbR, 0, Math.sin(a) * orbR);
        this.satGroup.rotation.y = -a;
      }

      this._updateGlobeArc(cities, state.selectedCityIdx);
      this.globeRoot.updateMatrixWorld(true);

      const camPos = this.camera.position;
      const centerWorld = new this.THREE.Vector3();
      this.globeRoot.getWorldPosition(centerWorld);

      for (const a of this.cityAnchors) {
        const isSel = a.idx === state.selectedCityIdx;
        a.mesh.material.color.setHex(isSel ? 0xffb900 : a.city.home ? 0x00ffa6 : 0xffffff);
        a.mesh.scale.setScalar(isSel ? 1.45 : 1.0);

        const worldPos = a.localPos.clone().applyMatrix4(this.earthSpinGroup.matrixWorld);
        const surfaceNormal = worldPos.clone().sub(centerWorld).normalize();
        const toCam = camPos.clone().sub(worldPos).normalize();
        const facing = surfaceNormal.dot(toCam);
        if (facing > 0.14) {
          const ndc = worldPos.clone().project(this.camera);
          screenPins.push({
            idx: a.idx,
            x: (ndc.x * 0.5 + 0.5) * this.w,
            y: (-ndc.y * 0.5 + 0.5) * this.h,
            facing,
          });
        }
      }
    } else if (sub === "armor" && this.armorSpinGroup) {
      this.armorSpinGroup.rotation.y = state.rotY;
      this.armorSpinGroup.rotation.x = state.rotX;
      this.armorRoot.scale.setScalar(state.scale);
      if (this.armorPedestal) this.armorPedestal.rotation.y = time * 0.45;

      const total = this.armorParts.length;
      if (this.suitUpActive && total > 0) {
        if (this.suitUpStartTime < 0) this.suitUpStartTime = time;
        const elapsed = Math.max(0, time - this.suitUpStartTime);
        const normT = elapsed / this.suitUpDuration;
        let lockedNow = 0;

        for (let i = 0; i < total; i++) {
          const p = this.armorParts[i];
          const winStart = (i / Math.max(1, total)) * 0.64;
          const winDur = 0.34;
          const local = (normT - winStart) / winDur;

          if (local <= 0) {
            // Waiting out in the workshop air before jetting in
            p.group.visible = false;
            p.group.position.copy(p.home).add(p.flyFrom);
          } else if (local >= 1) {
            p.group.visible = true;
            p.group.position.copy(p.home);
            p.group.rotation.copy(p.homeRot);
            lockedNow++;
          } else {
            p.group.visible = true;
            // Snappy Iron Man 3 mechanical impact easing (slight overshoot & lock)
            const inv = 1 - local;
            const ease = 1 - inv * inv * inv;
            const snapBounce = local > 0.82 ? Math.sin(((local - 0.82) / 0.18) * Math.PI) * 0.045 : 0;
            const flyFactor = Math.max(0, 1 - ease) + snapBounce;

            p.group.position.copy(p.home).addScaledVector(p.flyFrom, flyFactor);
            p.group.rotation.set(
              p.homeRot.x + p.flyRot.x * Math.max(0, 1 - ease),
              p.homeRot.y + p.flyRot.y * Math.max(0, 1 - ease),
              p.homeRot.z + p.flyRot.z * Math.max(0, 1 - ease)
            );
          }
        }

        if (lockedNow > this.suitUpLockedCount) {
          this.suitUpLockedCount = lockedNow;
          if (typeof this.onPieceLock === "function") {
            this.onPieceLock(lockedNow, total, lockedNow >= total);
          }
        }

        if (normT >= 1.05) {
          this.suitUpActive = false;
        }
        if (this.armorArcLight) {
          this.armorArcLight.intensity = lockedNow >= total ? 7.2 : 1.8 + (lockedNow / Math.max(1, total)) * 3.0;
        }
      } else {
        const ex = state.explode;
        for (const p of this.armorParts) {
          p.group.visible = true;
          p.group.position.copy(p.home).addScaledVector(p.explode, ex);
          p.group.rotation.set(
            p.homeRot.x + p.rotExplode.x * ex,
            p.homeRot.y + p.rotExplode.y * ex,
            p.homeRot.z + p.rotExplode.z * ex
          );
        }
        if (this.armorArcLight) {
          this.armorArcLight.intensity = 3.5 + Math.sin(time * 5.0) * 0.55 + ex * 1.6;
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
    return screenPins;
  }

  clear() {
    if (this.ready && this.renderer) {
      this.renderer.clear();
    }
  }
}

window.Stark3DViewer = Stark3DViewer;
