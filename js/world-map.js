/* Live City public map — pin, draw roads, wheel zoom + drag pan. */
(function () {
  const META_URL = "/map/world-map.meta.json";
  const FALLBACK_MAP = "/map/world-map.json";
  const POLL_MS = 30000;
  const MIN_POINTS = 2;
  const MIN_CAM = 800; // metres across at max zoom

  const stage = document.getElementById("mapStage");
  const svg = document.getElementById("mapSvg");
  const hoverEl = document.getElementById("mapHover");
  const pickEl = document.getElementById("mapPick");
  const revEl = document.getElementById("mapRev");
  const updatedEl = document.getElementById("mapUpdated");
  const useBtn = document.getElementById("useLocation");
  const clearBtn = document.getElementById("clearPick");
  const copyBtn = document.getElementById("copyPick");
  const COPY_LABEL = "Copy location for chat";
  const xInput = document.getElementById("coordX");
  const zInput = document.getElementById("coordZ");
  const cellInput = document.getElementById("coordCell");
  const modePin = document.getElementById("modePin");
  const modeDraw = document.getElementById("modeDraw");
  const drawPanel = document.getElementById("drawPanel");
  const pinPanel = document.getElementById("pinPanel");
  const roadTarget = document.getElementById("roadTarget");
  const roadStatus = document.getElementById("roadStatus");
  const undoPt = document.getElementById("undoPt");
  const clearRoad = document.getElementById("clearRoad");
  const loadOfficial = document.getElementById("loadOfficial");
  const submitRoad = document.getElementById("submitRoad");
  const roadLenEl = document.getElementById("roadLen");
  const resetZoom = document.getElementById("resetZoom");
  const resetZoomDraw = document.getElementById("resetZoomDraw");

  if (!stage || !svg) return;

  let pack = null;
  let lastRev = null;
  let pick = null;
  let mode = "pin";
  let draft = [];
  let frame = { w: 26000, h: 26000 };
  // Camera in SVG space (y grows south / down)
  let cam = { x: 0, y: 0, w: 26000, h: 26000 };
  let camReady = false;

  let drag = null; // { sx, sy, camX, camY, moved }
  let suppressClick = false;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&"]/g, (c) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])
    );
  }

  function cellId(x, z, cellM, cols, rows) {
    const col = Math.max(0, Math.min(cols - 1, Math.floor(x / cellM)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(z / cellM)));
    return "C" + String(col).padStart(2, "0") + String(row).padStart(2, "0");
  }

  function worldToSvg(x, z) {
    return { sx: x, sy: frame.h - z };
  }

  function svgToWorld(sx, sy) {
    return { x: sx, z: frame.h - sy };
  }

  function formatDist(m) {
    if (!Number.isFinite(m) || m < 0) return "";
    if (m >= 1000) return (m / 1000).toFixed(m >= 10000 ? 1 : 2) + " km";
    return Math.round(m) + " m";
  }

  function applyCam() {
    cam.w = Math.max(MIN_CAM, Math.min(frame.w, cam.w));
    cam.h = cam.w;
    cam.x = Math.max(0, Math.min(frame.w - cam.w, cam.x));
    cam.y = Math.max(0, Math.min(frame.h - cam.h, cam.y));
    svg.setAttribute("viewBox", cam.x + " " + cam.y + " " + cam.w + " " + cam.h);
    // Scale stroke-ish markers by zoom so picks stay readable
    const zoom = frame.w / cam.w;
    svg.style.setProperty("--map-zoom", String(zoom));
    updateScaleBar();
    renderBuilds();
  }

  function resetCam() {
    cam = { x: 0, y: 0, w: frame.w, h: frame.h };
    applyCam();
  }

  function polyPoints(ring) {
    return ring
      .map(([x, z]) => {
        const p = worldToSvg(x, z);
        return p.sx.toFixed(1) + "," + p.sy.toFixed(1);
      })
      .join(" ");
  }

  function linePoints(line) {
    return polyPoints(line);
  }

  function pathLength(pts) {
    let n = 0;
    for (let i = 1; i < pts.length; i++) {
      n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    return n;
  }

  function policyFor(id) {
    const p = (pack && pack.roads_policy) || {};
    if (id === "local") return p.local || { locked: false, label: "New road", open: true };
    return p[id] || { locked: false, owner_edits_left: 3, label: id };
  }

  function isTargetLocked(id) {
    if (id === "local") return false;
    const pol = policyFor(id);
    return !!(
      pol.locked ||
      (pol.owner_edits_left != null &&
        pol.owner_edits_left <= 0 &&
        pol.lock_when_exhausted !== false)
    );
  }

  function renderGrid(g, cellM, cols, rows) {
    let html = "";
    for (let c = 0; c <= cols; c++) {
      const x = c * cellM;
      const major = c % 2 === 0;
      const a = worldToSvg(x, 0);
      const b = worldToSvg(x, rows * cellM);
      html +=
        '<line class="grid' +
        (major ? " major" : "") +
        '" x1="' +
        a.sx +
        '" y1="' +
        a.sy +
        '" x2="' +
        b.sx +
        '" y2="' +
        b.sy +
        '" />';
      if (major) {
        const lab = worldToSvg(x, 0);
        html +=
          '<text class="grid-label" x="' +
          (lab.sx + 80) +
          '" y="' +
          (lab.sy - 120) +
          '">' +
          c * (cellM / 1000) +
          " km</text>";
      }
    }
    for (let r = 0; r <= rows; r++) {
      const z = r * cellM;
      const major = r % 2 === 0;
      const a = worldToSvg(0, z);
      const b = worldToSvg(cols * cellM, z);
      html +=
        '<line class="grid' +
        (major ? " major" : "") +
        '" x1="' +
        a.sx +
        '" y1="' +
        a.sy +
        '" x2="' +
        b.sx +
        '" y2="' +
        b.sy +
        '" />';
      if (major && r > 0) {
        const lab = worldToSvg(0, z);
        html +=
          '<text class="grid-label" x="' +
          (lab.sx + 80) +
          '" y="' +
          (lab.sy - 80) +
          '">' +
          r * (cellM / 1000) +
          " km</text>";
      }
    }
    g.innerHTML = html;
  }

  function updateScaleBar() {
    const el = document.getElementById("mapScaleBar");
    const label = document.getElementById("mapScaleLabel");
    if (!el || !label || !svg) return;
    const pxW = Math.max(1, svg.clientWidth || stage.clientWidth || 1);
    // Target ~120 CSS px bar; pick a round metres distance from current camera width.
    const mPerPx = cam.w / pxW;
    const targetPx = 120;
    const rawM = mPerPx * targetPx;
    const nice = [100, 200, 500, 1000, 2000, 4000, 5000, 10000];
    let best = nice[0];
    for (let i = 0; i < nice.length; i++) {
      if (Math.abs(nice[i] - rawM) < Math.abs(best - rawM)) best = nice[i];
    }
    const barPx = best / mPerPx;
    el.style.width = Math.max(40, Math.round(barPx)) + "px";
    label.textContent =
      best >= 1000 ? best / 1000 + " km" : best + " m";
  }

  let builds = [];
  let buildsOk = null;

  function renderBuilds() {
    const g = document.getElementById("layerChanges");
    if (!g) return;
    const unit = cam.w / Math.max(1, svg.clientWidth || 600); // map metres per screen pixel
    g.innerHTML = builds
      .map((b) => {
        const p = worldToSvg(b.x, b.z);
        return (
          '<circle class="build-dot ' + (b.state === "waiting" ? "waiting" : "") +
          '" cx="' + p.sx + '" cy="' + p.sy + '" r="' + (unit * 5) +
          '" stroke-width="' + (unit * 1.5) + '"><title>' + esc(b.label) + "</title></circle>"
        );
      })
      .join("");
  }

  async function refreshBuilds() {
    try {
      builds = await window.CosBuilds.load();
      buildsOk = true;
    } catch (e) {
      buildsOk = false; // keep the last builds we saw
    }
    renderBuilds();
    if (updatedEl) {
      updatedEl.textContent = buildsOk
        ? builds.length + " chat builds · checked " + new Date().toLocaleTimeString()
        : "city server offline, builds not current · checked " + new Date().toLocaleTimeString();
    }
  }

  // Palm City and Chatfield Westside are built at run time, so they are drawn over the picture here.
  async function drawDistricts() {
    const changes = document.getElementById("layerChanges");
    if (!changes || !window.CosDistricts || document.getElementById("layerDistricts")) return;
    let districts;
    try { districts = await window.CosDistricts.load(); } catch (e) { return; }
    if (document.getElementById("layerDistricts")) return;
    const D = window.CosDistricts;
    const pts = (list) => list.map(([x, z]) => { const p = worldToSvg(x, z); return p.sx.toFixed(1) + "," + p.sy.toFixed(1); }).join(" ");
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.id = "layerDistricts";
    g.innerHTML = districts.map((d) =>
      d.streets.map((s) => '<polyline points="' + pts(s.points) + '" fill="none" stroke="' + D.ROAD + '" stroke-width="' + s.width +
        '" stroke-linecap="round" stroke-linejoin="round"><title>' + esc(s.name) + "</title></polyline>").join("") +
      d.buildings.map((b) => '<polygon points="' + pts(D.corners(b)) + '" fill="' + D.shade(b.floors) +
        '" stroke="#2b2f36" stroke-width="1"><title>' + esc(D.label(b, d)) + "</title></polygon>").join("")
    ).join("");
    changes.parentNode.insertBefore(g, changes);
  }

  function renderDraft() {
    const g = document.getElementById("layerDraft");
    if (!g) return;
    if (draft.length < 1) {
      g.innerHTML = "";
      if (roadLenEl) roadLenEl.textContent = "0 m · 0 points";
      return;
    }
    let html = "";
    if (draft.length >= 2) {
      html += '<polyline class="road draft" points="' + linePoints(draft) + '" />';
    }
    draft.forEach((pt, i) => {
      const p = worldToSvg(pt[0], pt[1]);
      html +=
        '<circle class="draft-pt" cx="' +
        p.sx +
        '" cy="' +
        p.sy +
        '" r="' +
        (i === 0 || i === draft.length - 1 ? 110 : 70) +
        '" />';
    });
    g.innerHTML = html;
    if (roadLenEl) {
      roadLenEl.textContent =
        Math.round(pathLength(draft)).toLocaleString() +
        " m · " +
        draft.length +
        " point" +
        (draft.length === 1 ? "" : "s");
    }
  }

  function updateRoadStatus() {
    if (!roadStatus || !roadTarget) return;
    const id = roadTarget.value;
    const pol = policyFor(id);
    if (id === "local") {
      roadStatus.textContent =
        "Draw a new road. Wheel zooms · drag pans · click adds points.";
      if (loadOfficial) loadOfficial.disabled = true;
      if (submitRoad) submitRoad.disabled = draft.length < MIN_POINTS;
      return;
    }
    if (isTargetLocked(id)) {
      roadStatus.textContent =
        (pol.label || id) + " is locked — adjust proposals closed.";
      if (loadOfficial) loadOfficial.disabled = true;
      if (submitRoad) submitRoad.disabled = true;
      return;
    }
    const left = pol.owner_edits_left != null ? pol.owner_edits_left : "?";
    roadStatus.textContent =
      (pol.label || id) +
      " open. Owner edits left: " +
      left +
      ". Load official, then edit points.";
    if (loadOfficial)
      loadOfficial.disabled = !(
        pack &&
        pack.layers &&
        pack.layers.roads &&
        pack.layers.roads[id]
      );
    if (submitRoad) submitRoad.disabled = draft.length < MIN_POINTS;
  }

  function fillTargets() {
    if (!roadTarget) return;
    const policy = (pack && pack.roads_policy) || {};
    const opts = [
      { id: "I01", label: "Adjust I01 (interstate loop)" },
      { id: "H01", label: "Adjust H01 (mountain highway)" },
      { id: "local", label: "Draw a new road" },
    ];
    roadTarget.innerHTML = opts
      .map((o) => {
        const pol = policy[o.id] || {};
        const locked = isTargetLocked(o.id);
        return (
          '<option value="' +
          o.id +
          '">' +
          o.label +
          (locked ? " — locked" : "") +
          (pol.owner_edits_left != null && !locked
            ? " (" + pol.owner_edits_left + " owner edits left)"
            : "") +
          "</option>"
        );
      })
      .join("");
  }

  function renderOfficialRoads() {
    const g = document.getElementById("layerRoads");
    if (!g || !pack) return;
    // Basemap PNG already paints I01/H01. Only draw vector centerlines in draw
    // mode (edit guide) — otherwise the SVG + PNG double up and look like a
    // broken overlay with mismatched junction stubs.
    if (mode !== "draw") {
      g.innerHTML = "";
      return;
    }
    const roads = (pack.layers && pack.layers.roads) || {};
    let html = "";
    if (roads.I01 && roads.I01.line) {
      html +=
        '<polyline class="road i01" points="' + linePoints(roads.I01.line) + '" />';
    }
    if (roads.H01 && roads.H01.line) {
      html +=
        '<polyline class="road h01" points="' + linePoints(roads.H01.line) + '" />';
    }
    g.innerHTML = html;
  }

  function setMode(next) {
    mode = next;
    if (modePin) modePin.setAttribute("aria-pressed", mode === "pin" ? "true" : "false");
    if (modeDraw) modeDraw.setAttribute("aria-pressed", mode === "draw" ? "true" : "false");
    if (pinPanel) pinPanel.hidden = mode !== "pin";
    if (drawPanel) drawPanel.hidden = mode !== "draw";
    svg.classList.toggle("draw-mode", mode === "draw");
    renderOfficialRoads();
    if (mode === "draw") {
      clearPick();
      renderDraft();
      updateRoadStatus();
    } else {
      const draftG = document.getElementById("layerDraft");
      if (draftG) draftG.innerHTML = "";
    }
  }

  async function preferLiveBasemap() {
    try {
      const res = await fetch("/media/livemap/latest.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const latest = await res.json();
      let href =
        latest.image_url ||
        (latest.image_2k
          ? latest.image_2k.startsWith("/")
            ? latest.image_2k
            : "/media/livemap/" + latest.image_2k
          : null) ||
        (latest.image
          ? latest.image.startsWith("/")
            ? latest.image
            : "/media/livemap/" + latest.image
          : null) ||
        "/media/world-map.png";
      // Prefer stable tracked Unity plate; never a design-plan diagram.
      if (href.indexOf("world_overview") < 0 && href.indexOf("world-map.png") >= 0) {
        href = "/media/livemap/world_overview_2k.png";
      }
      if (href.indexOf("/media/livemap/") >= 0 && /\.png($|\?)/i.test(href) && href.indexOf("world_overview_2k") < 0) {
        href = "/media/livemap/world_overview_2k.png";
      }
      const img = document.getElementById("mapBasemap");
      if (!img) return;
      const bust = href.includes("?") ? "&" : "?";
      img.setAttribute("href", href + bust + "r=" + encodeURIComponent(latest.rev || ""));
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", String(frame.w));
      img.setAttribute("height", String(frame.h));
      img.setAttribute("preserveAspectRatio", "none");
      if (revEl && latest.rev) revEl.textContent = latest.rev + " · live plate";
    } catch (e) {
      /* keep pack basemap */
    }
  }

  function renderPack(data) {
    pack = data;
    lastRev = data.rev;
    frame.w = data.frame_m[0];
    frame.h = data.frame_m[1];
    setTimeout(drawDistricts, 0);
    if (!camReady) {
      cam = { x: 0, y: 0, w: frame.w, h: frame.h };
      camReady = true;
    }
    applyCam();

    const img = document.getElementById("mapBasemap");
    if (img && data.basemap && data.basemap.image) {
      img.setAttribute("href", data.basemap.image + "?r=" + encodeURIComponent(data.rev));
      img.setAttribute("x", "0");
      img.setAttribute("y", "0");
      img.setAttribute("width", frame.w);
      img.setAttribute("height", frame.h);
      img.setAttribute("preserveAspectRatio", "none");
    }
    // Prefer live Unity overview (real world plate) over design-grid art.
    preferLiveBasemap();

    const cellM = data.cell_m || 2000;
    const cols = (data.cells && data.cells.cols) || 13;
    const rows = (data.cells && data.cells.rows) || 13;
    renderGrid(document.getElementById("layerGrid"), cellM, cols, rows);

    const pickG = document.getElementById("layerPick");
    if (pickG && !pick) pickG.innerHTML = "";
    fillTargets();
    renderOfficialRoads();
    if (mode === "draw") {
      renderDraft();
      updateRoadStatus();
    }
    if (pick) setPick(pick.x, pick.z);

    const lockBanner = document.getElementById("highwayLock");
    if (lockBanner) {
      const i01 = policyFor("I01");
      const h01 = policyFor("H01");
      const parts = [];
      if (isTargetLocked("I01")) parts.push("I01 locked");
      else if (i01.owner_edits_left != null)
        parts.push("I01 · " + i01.owner_edits_left + " owner edits left");
      if (isTargetLocked("H01")) parts.push("H01 locked");
      else if (h01.owner_edits_left != null)
        parts.push("H01 · " + h01.owner_edits_left + " owner edits left");
      lockBanner.textContent = parts.join(" · ");
    }
  }

  // The form !build reads at the end of a message: exact metres, X then Z (server, a2cc6b2).
  function chatSpot(x, z) {
    return "at " + Math.round(x) + "," + Math.round(z);
  }

  async function copyPick() {
    if (!pick) return;
    const text = chatSpot(pick.x, pick.z);
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = "Copied: " + text;
    } catch (e) {
      copyBtn.textContent = "Copy blocked, type: " + text;
    }
  }

  function setPick(x, z) {
    x = Math.round(Math.max(0, Math.min(frame.w, x)));
    z = Math.round(Math.max(0, Math.min(frame.h, z)));
    const cellM = (pack && pack.cell_m) || 2000;
    const cols = (pack && pack.cells && pack.cells.cols) || 13;
    const rows = (pack && pack.cells && pack.cells.rows) || 13;
    const cell = cellId(x, z, cellM, cols, rows);
    pick = { x, z, cell };
    const p = worldToSvg(x, z);
    document.getElementById("layerPick").innerHTML =
      '<circle class="pick" cx="' +
      p.sx +
      '" cy="' +
      p.sy +
      '" r="140" />' +
      '<circle class="pick-core" cx="' +
      p.sx +
      '" cy="' +
      p.sy +
      '" r="40" />';
    if (pickEl) {
      pickEl.textContent =
        "X " + x.toLocaleString() + " m · Z " + z.toLocaleString() + " m · " + cell;
    }
    if (xInput) xInput.value = String(x);
    if (zInput) zInput.value = String(z);
    if (cellInput) cellInput.value = cell;
    if (copyBtn) {
      copyBtn.disabled = false;
      // The 30 s refresh re-places the same pin: keep "Copied" showing for it.
      if (copyBtn.textContent.indexOf(chatSpot(x, z)) < 0) copyBtn.textContent = COPY_LABEL;
    }
    if (useBtn) {
      useBtn.removeAttribute("aria-disabled");
      useBtn.href =
        "/submit/?category=idea&x=" +
        encodeURIComponent(x) +
        "&z=" +
        encodeURIComponent(z) +
        "&cell=" +
        encodeURIComponent(cell);
    }
  }

  function clearPick() {
    pick = null;
    const g = document.getElementById("layerPick");
    if (g) g.innerHTML = "";
    if (pickEl) pickEl.textContent = "Click the map to choose a spot.";
    if (xInput) xInput.value = "";
    if (zInput) zInput.value = "";
    if (cellInput) cellInput.value = "";
    if (copyBtn) {
      copyBtn.disabled = true;
      copyBtn.textContent = COPY_LABEL;
    }
    if (useBtn) {
      useBtn.setAttribute("aria-disabled", "true");
      useBtn.removeAttribute("href");
    }
  }

  function clientToSvg(evt) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return pt.matrixTransform(ctm.inverse());
  }

  function addDraftPoint(x, z) {
    const target = roadTarget ? roadTarget.value : "local";
    if (isTargetLocked(target)) {
      updateRoadStatus();
      return;
    }
    draft.push([Math.round(x), Math.round(z)]);
    renderDraft();
    updateRoadStatus();
  }

  function downloadProposal() {
    const target = roadTarget ? roadTarget.value : "local";
    if (isTargetLocked(target) || draft.length < MIN_POINTS) return;
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const body = {
      schema: 1,
      kind: "road_proposal",
      game: "COS",
      target: target,
      action: target === "local" ? "new" : "adjust",
      map_rev: pack && pack.rev,
      units: "m",
      coordinate_order: ["X_east", "Z_north"],
      line: draft.map((p) => [p[0], p[1]]),
      length_m: Math.round(pathLength(draft) * 10) / 10,
      point_count: draft.length,
      created:
        new Date().toLocaleString("en-US", { timeZone: "America/Denver" }) +
        " America/Denver",
      note: "Drawn on crimeonstream.live/map — studio applies via tools/apply_road_edit.py",
    };
    const note =
      "Road " +
      (target === "local" ? "proposal" : "adjust " + target) +
      ": " +
      body.length_m +
      " m, " +
      body.point_count +
      " pts.";
    const blob = new Blob([JSON.stringify(body, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cos_road_" + target + "_" + stamp + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    if (roadStatus) {
      roadStatus.textContent =
        "Downloaded proposal JSON · " + note + " · Hand to studio or apply with apply_road_edit.py";
    }
  }

  svg.addEventListener(
    "wheel",
    (evt) => {
      evt.preventDefault();
      const sp = clientToSvg(evt);
      if (!sp) return;
      const factor = evt.deltaY < 0 ? 0.82 : 1.22;
      const nextW = Math.max(MIN_CAM, Math.min(frame.w, cam.w * factor));
      const k = nextW / cam.w;
      cam.x = sp.x - (sp.x - cam.x) * k;
      cam.y = sp.y - (sp.y - cam.y) * k;
      cam.w = nextW;
      cam.h = nextW;
      applyCam();
    },
    { passive: false }
  );

  svg.addEventListener("pointerdown", (evt) => {
    if (evt.button !== 0) return;
    drag = {
      clientX: evt.clientX,
      clientY: evt.clientY,
      camX: cam.x,
      camY: cam.y,
      moved: false,
      id: evt.pointerId,
    };
    try {
      svg.setPointerCapture(evt.pointerId);
    } catch (_) {}
  });

  svg.addEventListener("pointermove", (evt) => {
    const sp = clientToSvg(evt);
    if (!sp || !hoverEl) return;
    if (drag && drag.id === evt.pointerId) {
      const scaleX = cam.w / Math.max(1, svg.clientWidth);
      const scaleY = cam.h / Math.max(1, svg.clientHeight);
      const dx = (evt.clientX - drag.clientX) * scaleX;
      const dy = (evt.clientY - drag.clientY) * scaleY;
      if (Math.hypot(evt.clientX - drag.clientX, evt.clientY - drag.clientY) > 4)
        drag.moved = true;
      if (drag.moved) {
        cam.x = drag.camX - dx;
        cam.y = drag.camY - dy;
        applyCam();
        svg.classList.add("panning");
      }
    }

    const w = svgToWorld(sp.x, sp.y);
    if (w.x < 0 || w.z < 0 || w.x > frame.w || w.z > frame.h) {
      hoverEl.textContent = "Outside frame";
      return;
    }
    const cellM = (pack && pack.cell_m) || 2000;
    const cols = (pack && pack.cells && pack.cells.cols) || 13;
    const rows = (pack && pack.cells && pack.cells.rows) || 13;
    const fromSw = Math.hypot(w.x, w.z);
    let msg =
      "X " +
      Math.round(w.x).toLocaleString() +
      " m · Z " +
      Math.round(w.z).toLocaleString() +
      " m · " +
      cellId(w.x, w.z, cellM, cols, rows) +
      " · " +
      formatDist(fromSw) +
      " from SW";
    if (pick && Number.isFinite(pick.x) && Number.isFinite(pick.z)) {
      msg += " · " + formatDist(Math.hypot(w.x - pick.x, w.z - pick.z)) + " from pin";
    }
    if (mode === "draw") msg += " · click add · wheel zoom · drag pan";
    else msg += " · wheel zoom · drag pan";
    hoverEl.textContent = msg;
  });

  function endDrag(evt) {
    if (!drag || (evt && drag.id !== evt.pointerId)) return;
    if (drag.moved) suppressClick = true;
    drag = null;
    svg.classList.remove("panning");
  }

  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  svg.addEventListener("click", (evt) => {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const sp = clientToSvg(evt);
    if (!sp) return;
    const w = svgToWorld(sp.x, sp.y);
    if (w.x < 0 || w.z < 0 || w.x > frame.w || w.z > frame.h) return;
    if (mode === "draw") addDraftPoint(w.x, w.z);
    else setPick(w.x, w.z);
  });

  if (copyBtn) copyBtn.addEventListener("click", copyPick);
  if (clearBtn) clearBtn.addEventListener("click", clearPick);
  if (resetZoom) resetZoom.addEventListener("click", resetCam);
  if (resetZoomDraw) resetZoomDraw.addEventListener("click", resetCam);
  if (modePin) modePin.addEventListener("click", () => setMode("pin"));
  if (modeDraw) modeDraw.addEventListener("click", () => setMode("draw"));
  if (roadTarget)
    roadTarget.addEventListener("change", () => {
      draft = [];
      renderDraft();
      updateRoadStatus();
    });
  if (undoPt)
    undoPt.addEventListener("click", () => {
      draft.pop();
      renderDraft();
      updateRoadStatus();
    });
  if (clearRoad)
    clearRoad.addEventListener("click", () => {
      draft = [];
      renderDraft();
      updateRoadStatus();
      const go = document.getElementById("submitRoadLink");
      if (go) go.hidden = true;
    });
  if (loadOfficial)
    loadOfficial.addEventListener("click", () => {
      const id = roadTarget.value;
      if (isTargetLocked(id)) return;
      const line =
        pack &&
        pack.layers &&
        pack.layers.roads &&
        pack.layers.roads[id] &&
        pack.layers.roads[id].line;
      if (!line) return;
      draft = line.map((p) => [p[0], p[1]]);
      renderDraft();
      updateRoadStatus();
    });
  if (submitRoad) submitRoad.addEventListener("click", () => downloadProposal());

  function applyManual() {
    if (!xInput || !zInput || mode !== "pin") return;
    const x = Number(xInput.value);
    const z = Number(zInput.value);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    setPick(x, z);
  }
  if (xInput) xInput.addEventListener("change", applyManual);
  if (zInput) zInput.addEventListener("change", applyManual);

  async function loadMap(url) {
    const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), {
      cache: "no-store",
    });
    if (!res.ok) throw new Error("map " + res.status);
    return res.json();
  }

  async function refresh() {
    try {
      const meta = await loadMap(META_URL);
      if (meta.rev && meta.rev === lastRev && pack) {
        await preferLiveBasemap();
        return;
      }
      renderPack(await loadMap(meta.url || FALLBACK_MAP));
    } catch (e) {
      if (!pack) {
        try {
          renderPack(await loadMap(FALLBACK_MAP));
        } catch (err) {
          if (revEl) revEl.textContent = "map unavailable";
          console.warn("[map]", err);
        }
      }
    }
  }

  const params = new URLSearchParams(location.search);
  const qx = Number(params.get("x"));
  const qz = Number(params.get("z"));
  if (params.get("mode") === "draw") mode = "draw";

  refresh().then(() => {
    setMode(mode);
    if (params.has("x") && params.has("z") && Number.isFinite(qx) && Number.isFinite(qz) && mode === "pin") setPick(qx, qz);
  });
  refreshBuilds();
  setInterval(() => {
    refresh();
    refreshBuilds();
  }, POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    refresh();
    refreshBuilds();
  });
  window.addEventListener("resize", updateScaleBar);
})();
