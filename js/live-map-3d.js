/* Live City 3D overview — Three.js + GLB (Job 16). Falls back to 2D LiveMap. */
import * as THREE from "/js/vendor/three/three.module.js";
import { OrbitControls } from "/js/vendor/three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "/js/vendor/three/examples/jsm/loaders/GLTFLoader.js";

const FRAME = 26000;
const BG = 0x12161c;
const DROP_PIN_IDS = new Set(["ORIGIN", "NW", "NE", "SE"]);

function supportsWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) {
    return false;
  }
}

function isFrameCornerPin(f) {
  if (!f || f.points) return true;
  if (DROP_PIN_IDS.has(f.id)) return true;
  if (typeof f.id === "string" && f.id.startsWith("scn_") && (f.x === 0 || f.z === 0)) return true;
  const x = Number(f.x);
  const z = Number(f.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return true;
  // Sea-corner frame markers (within 200 m of a corner)
  const near = (a, b) => Math.hypot(a - b, 0) < 200;
  const corner =
    (near(x, 0) || near(x, FRAME)) && (near(z, 0) || near(z, FRAME));
  return corner;
}

function mount3d(el, opts) {
  opts = opts || {};
  const src = opts.src || "/media/livemap/latest.json";
  const classic = opts.classic || "/media/livemap/world_overview_2k.png";
  if (typeof el === "string") el = document.querySelector(el);
  if (!el) throw new Error("LiveMap3D.mount: element required");

  el.innerHTML = "";
  el.classList.add("live-map", "live-map-3d");
  el.style.background = "#12161c";
  el.style.position = "relative";

  const status = document.createElement("div");
  status.className = "live-map-status";
  status.textContent = "Loading 3D map…";
  el.appendChild(status);

  const canvasHost = document.createElement("div");
  canvasHost.className = "live-map-canvas";
  canvasHost.style.cssText = "width:100%;height:100%;min-height:420px;background:#12161c";
  el.appendChild(canvasHost);

  const pinLayer = document.createElement("div");
  pinLayer.className = "live-map-pins";
  pinLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
  el.appendChild(pinLayer);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  // Lighter fog so land/rock/water stay readable
  scene.fog = new THREE.FogExp2(0x1a2434, 0.000018);

  const camera = new THREE.PerspectiveCamera(50, 1, 4, 80000);

  // log depth: lets the camera come down to street level on a 26 km island without z-fighting
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(BG, 1);
  canvasHost.appendChild(renderer.domElement);
  // pins are clickable, but the wheel over a pin still zooms the map (it used to stop dead on a dot)
  pinLayer.addEventListener("wheel", (e) => {
    e.preventDefault();
    renderer.domElement.dispatchEvent(new WheelEvent("wheel", e));
  }, { passive: false });

  const hemi = new THREE.HemisphereLight(0xe8eef8, 0x3a4558, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff6e8, 1.55);
  sun.position.set(14000, 22000, 10000);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xa8c4e8, 0.45);
  fill.position.set(-8000, 12000, -6000);
  scene.add(fill);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 40;
  controls.maxDistance = 40000;
  // UserSubmit 2026-12-19: "you can't zoom into a certain corner, it's locked to the center".
  // Scroll zooms toward the cursor, right-drag (or two fingers) slides over the ground, arrow keys move too.
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  controls.keyPanSpeed = 60;
  controls.listenToKeyEvents(window);
  const PAD = 3000;   // the target may wander a little past the coast, never off into the void
  controls.target.set(FRAME * 0.5, 0, -FRAME * 0.5);
  // Default start: ~35° from overhead, north up (camera south of target)
  {
    const elev = THREE.MathUtils.degToRad(35);
    const dist = 22000;
    const cx = FRAME * 0.5;
    const cz = -FRAME * 0.5;
    camera.position.set(cx, dist * Math.cos(elev), cz + dist * Math.sin(elev));
  }

  let modelRoot = null;
  let currentRev = "";
  let vscale = 1.5;
  let pinEls = [];
  let firstFrame = false;
  let fellBack = false;
  let animId = 0;
  let visibleMs = 0;
  let lastVisTick = performance.now();
  const loader = new GLTFLoader();

  function setStatus(t) {
    status.textContent = t;
  }

  function markReady() {
    firstFrame = true;
    window.__cosLiveMap3dReady = true;
  }

  function resize() {
    const w = canvasHost.clientWidth || 800;
    const h = canvasHost.clientHeight || 480;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  function worldToThree(x, y, z) {
    return new THREE.Vector3(x, (y || 0) * vscale, -z);
  }

  function frameIsland(root) {
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    controls.target.copy(center);
    const span = Math.max(size.x, size.z, 1000);
    // Fill ~80% of the view at 50° FOV
    const halfFov = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const dist = (span * 0.5) / Math.tan(halfFov) / 0.8;
    const elev = THREE.MathUtils.degToRad(35);
    camera.position.set(
      center.x,
      center.y + dist * Math.cos(elev),
      center.z + dist * Math.sin(elev)
    );
    controls.update();
  }

  function clearPins() {
    pinEls = pinEls.filter((p) => {
      if (p.build) return true;
      p.el.remove();
      return false;
    });
  }

  // Chat's builds as blocks on the ground, straight from the city server, so they show up within 30 s
  // instead of waiting for the next island model (UserSubmit 2026-12-19: "it just shows dots").
  const buildGroup = new THREE.Group();
  scene.add(buildGroup);
  window.__cosLiveBuildBlocks = buildGroup;   // for checking from the console
  const ray = new THREE.Raycaster();
  const SIZE_M = { tiny: 10, small: 14, medium: 22, large: 34, huge: 50, massive: 70 };
  const MAT = {
    done: new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.85 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.9 }),
    building: new THREE.MeshStandardMaterial({ color: 0xff8a3d, roughness: 0.6, transparent: true, opacity: 0.55, emissive: 0x401800 }),
  };
  function groundY(x, z) {
    if (!modelRoot) return 0;
    ray.set(new THREE.Vector3(x, 20000, -z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(modelRoot, true)[0];
    return hit ? hit.point.y : 0;
  }
  function drawBuildBlocks(builds) {
    while (buildGroup.children.length) {
      const m = buildGroup.children.pop();
      if (m.geometry) m.geometry.dispose();
    }
    builds.forEach((b) => {
      const gy = groundY(b.x, b.z);
      const w = SIZE_M[b.size] || SIZE_M.medium;
      const h = b.state === "waiting" ? 0 : b.floors * 4 * vscale;
      // its dot sits on the roof (dots used to float at sea level, away from the hills they belong on)
      pinEls.forEach((p) => { if (p.build && p.id === b.id) p.f.y = (gy + h) / vscale; });
      if (b.state === "waiting") return;   // queued: just the white dot until work starts
      const done = b.state === "finished";   // stages: building -> finished
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.8),
        done ? [MAT.done, MAT.done, MAT.roof, MAT.done, MAT.done, MAT.done] : MAT.building);
      box.position.set(b.x, gy + h / 2, -b.z);
      buildGroup.add(box);
    });
  }

  // Palm City and Chatfield Westside: built at run time, so not in the island model. Draped on the ground here.
  const districtGroup = new THREE.Group();
  scene.add(districtGroup);
  const hover = [];
  function drawDistricts() {
    const D = window.CosDistricts;
    if (!D || !modelRoot) return;
    const root = modelRoot;
    D.load().then((districts) => {
      if (root !== modelRoot) return;
      districtGroup.children.slice().forEach((m) => { districtGroup.remove(m); m.geometry.dispose(); m.material.dispose(); });
      hover.length = 0;
      // one ground ray per 80 m square corner, blended between them: hundreds of rays instead of thousands
      const CELL = 80, cache = new Map();
      const at = (i, j) => {
        const k = i + "," + j;
        if (!cache.has(k)) cache.set(k, groundY(i * CELL, j * CELL));
        return cache.get(k);
      };
      const ground = (x, z) => {
        const i = Math.floor(x / CELL), j = Math.floor(z / CELL), u = x / CELL - i, v = z / CELL - j;
        return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
      };
      const road = new THREE.MeshBasicMaterial({ color: D.ROAD, side: THREE.DoubleSide });
      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      const all = districts.reduce((n, d) => n + d.buildings.length, 0);
      const boxes = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), all);
      const names = [], dummy = new THREE.Object3D();
      let n = 0;
      districts.forEach((d) => {
        d.streets.forEach((s) => {
          const pos = [], h = s.width / 2;
          for (let k = 1; k < s.points.length; k++) {
            const [ax, az] = s.points[k - 1], [bx, bz] = s.points[k];
            const len = Math.hypot(bx - ax, bz - az);
            const nx = (-(bz - az) / len) * h, nz = ((bx - ax) / len) * h, steps = Math.max(1, Math.ceil(len / 40));
            if (!len) continue;
            for (let t = 0; t < steps; t++) {
              const q = [t / steps, (t + 1) / steps].map((f) => [ax + (bx - ax) * f, az + (bz - az) * f]);
              const [p, r] = q.map(([x, z]) => [ground(x, z) + 3, x, z]);
              const v = [[p, 1], [p, -1], [r, 1], [r, 1], [p, -1], [r, -1]];
              v.forEach(([[y, x, z], side]) => pos.push(x + nx * side, y, -(z + nz * side)));
            }
          }
          if (!pos.length) return;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          const mesh = new THREE.Mesh(geo, road.clone());
          mesh.userData.label = s.name + " · " + d.name;
          districtGroup.add(mesh);
          hover.push(mesh);
        });
        d.buildings.forEach((b) => {
          const h = Math.max(1, b.floors) * 4 * vscale;
          dummy.position.set(b.x, ground(b.x, b.z) + h / 2, -b.z);
          dummy.rotation.set(0, (-b.yaw * Math.PI) / 180, 0);
          dummy.scale.set(b.w, h, b.d);
          dummy.updateMatrix();
          boxes.setMatrixAt(n, dummy.matrix);
          boxes.setColorAt(n, new THREE.Color(D.shade(b.floors)));
          names[n] = D.label(b, d);
          n++;
        });
      });
      road.dispose();
      boxes.userData.names = names;
      boxes.computeBoundingSphere();
      districtGroup.add(boxes);
      hover.push(boxes);
    }).catch(() => {});
  }
  const mouse = new THREE.Vector2(), pickRay = new THREE.Raycaster();
  let lastPick = 0;
  canvasHost.addEventListener("pointermove", (e) => {
    if (e.buttons || performance.now() - lastPick < 80) return;
    lastPick = performance.now();
    const r = canvasHost.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    pickRay.setFromCamera(mouse, camera);
    const hit = pickRay.intersectObjects(hover, false)[0];
    canvasHost.title = !hit ? "" : hit.object.userData.names ? hit.object.userData.names[hit.instanceId] : hit.object.userData.label;
  });

  let lastBuilds = [];
  function refreshBuilds() {
    if (!window.CosBuilds) return;
    window.CosBuilds.load().then((builds) => {
      lastBuilds = builds;
      pinEls = pinEls.filter((p) => {
        if (!p.build) return true;
        p.el.remove();
        return false;
      });
      builds.forEach((b) => {
        const d = document.createElement("div");
        d.title = b.label;
        d.style.cssText =
          "position:absolute;pointer-events:auto;transform:translate(-50%,-50%);width:8px;height:8px;border-radius:50%;border:1px solid #0a0c10;background:" +
          (b.state === "waiting" ? "#fff" : "#ff6b5a");
        pinLayer.appendChild(d);
        pinEls.push({ el: d, f: { x: b.x, y: 0, z: b.z }, build: true, id: b.id });
      });
      drawBuildBlocks(builds);
    }).catch(() => {}); // city server offline: keep the last dots
  }

  function rebuildPins(data) {
    clearPins();
    const features = (data.features || []).filter((f) => !isFrameCornerPin(f));
    features.forEach((f) => {
      const elp = document.createElement("button");
      elp.type = "button";
      elp.className = "live-pin";
      elp.style.cssText =
        "position:absolute;pointer-events:auto;transform:translate(-50%,-100%);border:0;background:transparent;cursor:pointer;padding:0";
      elp.innerHTML =
        '<span style="display:block;width:6px;height:6px;border-radius:50%;background:rgba(243,239,228,.8);border:1px solid #0a0c10"></span>';
      elp.title = (f.name || f.id) + " · " + (f.type || "");
      elp.addEventListener("click", () => {
        const t = worldToThree(f.x, f.y || 0, f.z);
        const start = camera.position.clone();
        const end = t.clone().add(new THREE.Vector3(600, 900, 900));
        const st = controls.target.clone();
        const et = t.clone();
        const t0 = performance.now();
        function fly(now) {
          const u = Math.min(1, (now - t0) / 1500);
          const e = 1 - Math.pow(1 - u, 3);
          camera.position.lerpVectors(start, end, e);
          controls.target.lerpVectors(st, et, e);
          if (u < 1) requestAnimationFrame(fly);
        }
        requestAnimationFrame(fly);
      });
      pinLayer.appendChild(elp);
      pinEls.push({ el: elp, f });
    });
  }

  function projectPins() {
    const w = canvasHost.clientWidth;
    const h = canvasHost.clientHeight;
    pinEls.forEach(({ el, f }) => {
      const v = worldToThree(f.x, f.y || 0, f.z);
      v.project(camera);
      const behind = v.z > 1;
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      if (behind || x < -40 || y < -40 || x > w + 40 || y > h + 40) {
        el.style.display = "none";
      } else {
        el.style.display = "block";
        el.style.left = x + "px";
        el.style.top = y + "px";
      }
    });
  }

  function loadModel(url) {
    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => resolve(gltf.scene),
        (xhr) => {
          if (xhr.total) setStatus("Loading 3D… " + Math.round((xhr.loaded / xhr.total) * 100) + "%");
        },
        reject
      );
    });
  }

  function applyLatest(latest, data) {
    vscale = latest.vscale || data.vscale || 1.5;
    const model =
      latest.model_url ||
      (latest.model ? "/media/livemap/" + latest.model : "/media/livemap/world_overview.glb");
    return loadModel(model)
      .then((root) => {
        const first = !modelRoot;
        if (modelRoot) scene.remove(modelRoot);
        modelRoot = root;
        scene.add(modelRoot);
        if (first) frameIsland(root);
        rebuildPins(data);
        if (lastBuilds.length) drawBuildBlocks(lastBuilds);   // re-seat blocks on the new terrain
        scene.updateMatrixWorld(true);
        drawDistricts();
        currentRev = latest.rev || "";
        const when = latest.updated ? new Date(latest.updated) : null;
        setStatus(
          "3D · Rev " +
            currentRev +
            (when && !isNaN(when) ? " · Updated " + when.toLocaleString() : "")
        );
      })
      .catch((err) => {
        fallback2d(err);
      });
  }

  function fallback2d(err) {
    if (fellBack) return;
    fellBack = true;
    if (animId) cancelAnimationFrame(animId);
    window.__cosLiveMap3dReady = false;
    window.__cosLiveMap3dFallback = true;
    const why = err && (err.message || String(err)) ? err.message || String(err) : "timeout";
    if (window.LiveMap && window.LiveMap.mount) {
      el.innerHTML = "";
      window.LiveMap.mount(el, { src, classic });
      const note = document.createElement("div");
      note.className = "live-map-status";
      note.textContent = "Classic map (3D fallback: " + why.slice(0, 80) + ")";
      el.appendChild(note);
    } else {
      setStatus("3D unavailable — " + why);
    }
  }

  function refresh() {
    return fetch(src, { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error("latest " + r.status);
        return r.json();
      })
      .then((latest) => {
        if (latest.rev && latest.rev === currentRev && modelRoot) return null;
        const dataUrl =
          latest.data_url ||
          "/media/livemap/" + (latest.data || "map_data.json");
        return fetch(dataUrl, { cache: "no-store" })
          .then((r) => {
            if (!r.ok) throw new Error("data " + r.status);
            return r.json();
          })
          .then((data) => applyLatest(latest, data));
      })
      .catch(fallback2d);
  }

  function tick(now) {
    if (fellBack) return;
    const t = now || performance.now();
    if (document.visibilityState === "visible") {
      visibleMs += Math.min(100, t - lastVisTick);
    }
    lastVisTick = t;
    const tg = controls.target;
    const cx = Math.min(FRAME + PAD, Math.max(-PAD, tg.x)) - tg.x;
    const cz = Math.min(PAD, Math.max(-FRAME - PAD, tg.z)) - tg.z;
    if (cx || cz) { tg.x += cx; tg.z += cz; camera.position.x += cx; camera.position.z += cz; }
    controls.update();
    if (camera.position.y < 25) camera.position.y = 25;
    renderer.render(scene, camera);
    projectPins();
    if (modelRoot && !firstFrame) markReady();
    animId = requestAnimationFrame(tick);
  }

  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    lastVisTick = performance.now();
  });
  refresh();
  refreshBuilds();
  setInterval(() => {
    if (fellBack) return;
    refresh();
    refreshBuilds();
  }, 30000);
  animId = requestAnimationFrame(tick);

  // Watchdog: 8 s of *visible* time only (background tabs pause rAF)
  const watch = setInterval(() => {
    if (fellBack || firstFrame) {
      clearInterval(watch);
      return;
    }
    if (visibleMs >= 8000) {
      clearInterval(watch);
      fallback2d(new Error("no first frame in 8s visible"));
    }
  }, 250);

  return { refresh, destroy: () => renderer.dispose(), fallback2d };
}

export function mount(el, opts) {
  try {
    if (!supportsWebGL()) {
      if (window.LiveMap && window.LiveMap.mount) return window.LiveMap.mount(el, opts);
      throw new Error("WebGL unavailable");
    }
    return mount3d(el, opts);
  } catch (err) {
    if (window.LiveMap && window.LiveMap.mount) {
      const node = typeof el === "string" ? document.querySelector(el) : el;
      if (node) window.LiveMap.mount(node, opts);
      window.__cosLiveMap3dFallback = true;
      return null;
    }
    throw err;
  }
}

window.LiveMap3D = { mount };
