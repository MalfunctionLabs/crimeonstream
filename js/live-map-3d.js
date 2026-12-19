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

  const camera = new THREE.PerspectiveCamera(50, 1, 50, 80000);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(BG, 1);
  canvasHost.appendChild(renderer.domElement);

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
  controls.minDistance = 300;
  controls.maxDistance = 40000;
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

  function refreshBuilds() {
    if (!window.CosBuilds) return;
    window.CosBuilds.load().then((builds) => {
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
        pinEls.push({ el: d, f: { x: b.x, y: 0, z: b.z }, build: true });
      });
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
    controls.update();
    if (camera.position.y < 80) camera.position.y = 80;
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
