/* Live City public map — pin locations + draw/adjust roads. */
(function () {
  const META_URL = "/map/world-map.meta.json";
  const FALLBACK_MAP = "/map/world-map.json";
  const POLL_MS = 45000;
  const MIN_POINTS = 2;

  const stage = document.getElementById("mapStage");
  const svg = document.getElementById("mapSvg");
  const hoverEl = document.getElementById("mapHover");
  const pickEl = document.getElementById("mapPick");
  const revEl = document.getElementById("mapRev");
  const updatedEl = document.getElementById("mapUpdated");
  const useBtn = document.getElementById("useLocation");
  const clearBtn = document.getElementById("clearPick");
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

  if (!stage || !svg) return;

  let pack = null;
  let lastRev = null;
  let pick = null;
  let mode = "pin"; // pin | draw
  let draft = []; // [[x,z], ...]
  let view = { x: 0, z: 0, w: 26000, h: 26000 };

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
    const H = view.h;
    return { sx: x - view.x, sy: H - (z - view.z) };
  }

  function svgToWorld(sx, sy) {
    const H = view.h;
    return { x: sx + view.x, z: H - sy + view.z };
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
      const dx = pts[i][0] - pts[i - 1][0];
      const dz = pts[i][1] - pts[i - 1][1];
      n += Math.hypot(dx, dz);
    }
    return n;
  }

  function policyFor(id) {
    const p = (pack && pack.roads_policy) || {};
    if (id === "local") {
      return p.local || { locked: false, label: "New road", open: true };
    }
    return (
      p[id] || {
        locked: false,
        owner_edits_left: 3,
        label: id,
      }
    );
  }

  function isTargetLocked(id) {
    if (id === "local") return false;
    const pol = policyFor(id);
    return !!(pol.locked || (pol.owner_edits_left != null && pol.owner_edits_left <= 0 && pol.lock_when_exhausted !== false));
  }

  function renderGrid(g, cellM, cols, rows) {
    let html = "";
    for (let c = 0; c <= cols; c++) {
      const x = c * cellM;
      const a = worldToSvg(x, 0);
      const b = worldToSvg(x, rows * cellM);
      html +=
        '<line class="grid" x1="' +
        a.sx +
        '" y1="' +
        a.sy +
        '" x2="' +
        b.sx +
        '" y2="' +
        b.sy +
        '" />';
    }
    for (let r = 0; r <= rows; r++) {
      const z = r * cellM;
      const a = worldToSvg(0, z);
      const b = worldToSvg(cols * cellM, z);
      html +=
        '<line class="grid" x1="' +
        a.sx +
        '" y1="' +
        a.sy +
        '" x2="' +
        b.sx +
        '" y2="' +
        b.sy +
        '" />';
    }
    g.innerHTML = html;
  }

  function marker(x, z, cls, label) {
    const p = worldToSvg(x, z);
    return (
      '<g class="mk ' +
      esc(cls) +
      '">' +
      '<circle cx="' +
      p.sx +
      '" cy="' +
      p.sy +
      '" r="90" />' +
      (label
        ? '<text x="' +
          (p.sx + 120) +
          '" y="' +
          (p.sy + 40) +
          '">' +
          esc(label) +
          "</text>"
        : "") +
      "</g>"
    );
  }

  function renderOfficialRoads() {
    const g = document.getElementById("layerRoads");
    if (!g) return;
    const roads = (pack && pack.layers && pack.layers.roads) || {};
    let html = "";
    if (roads.I01 && roads.I01.line) {
      html +=
        '<polyline class="road i01" points="' + linePoints(roads.I01.line) + '" />';
    }
    if (roads.H01 && roads.H01.line) {
      html +=
        '<polyline class="road h01" points="' + linePoints(roads.H01.line) + '" />';
    }
    const proposals = (pack && pack.road_proposals) || [];
    proposals.forEach((r) => {
      if (!r.line || r.line.length < 2) return;
      html +=
        '<polyline class="road proposal" points="' +
        linePoints(r.line) +
        '" data-id="' +
        esc(r.id || "") +
        '" />';
    });
    g.innerHTML = html;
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
      html +=
        '<polyline class="road draft" points="' + linePoints(draft) + '" />';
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
        "Draw a new road proposal. Studio reviews before it hits the world.";
      if (loadOfficial) loadOfficial.disabled = true;
      if (submitRoad) submitRoad.disabled = draft.length < MIN_POINTS;
      return;
    }
    if (isTargetLocked(id)) {
      roadStatus.textContent =
        (pol.label || id) +
        " is locked. Owner fit passes are done — proposals for this corridor are closed.";
      if (loadOfficial) loadOfficial.disabled = true;
      if (submitRoad) submitRoad.disabled = true;
      return;
    }
    const left =
      pol.owner_edits_left != null ? pol.owner_edits_left : "?";
    roadStatus.textContent =
      (pol.label || id) +
      " open for fit. Owner edits left before lock: " +
      left +
      ". Click to place points along the new path.";
    if (loadOfficial) loadOfficial.disabled = !(pack && pack.layers && pack.layers.roads && pack.layers.roads[id]);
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
          '"' +
          (locked ? ' data-locked="1"' : "") +
          ">" +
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

  function setMode(next) {
    mode = next;
    if (modePin) modePin.setAttribute("aria-pressed", mode === "pin" ? "true" : "false");
    if (modeDraw) modeDraw.setAttribute("aria-pressed", mode === "draw" ? "true" : "false");
    if (pinPanel) pinPanel.hidden = mode !== "pin";
    if (drawPanel) drawPanel.hidden = mode !== "draw";
    svg.classList.toggle("draw-mode", mode === "draw");
    if (mode === "draw") {
      clearPick();
      renderOfficialRoads();
      renderDraft();
      updateRoadStatus();
    } else {
      const draftG = document.getElementById("layerDraft");
      if (draftG) draftG.innerHTML = "";
      // Keep official roads visible faintly only in draw mode
      const roadsG = document.getElementById("layerRoads");
      if (roadsG) roadsG.innerHTML = "";
    }
  }

  function renderPack(data) {
    pack = data;
    lastRev = data.rev;
    view.w = data.frame_m[0];
    view.h = data.frame_m[1];
    svg.setAttribute("viewBox", "0 0 " + view.w + " " + view.h);

    const img = document.getElementById("mapBasemap");
    if (img && data.basemap && data.basemap.image) {
      img.setAttribute("href", data.basemap.image + "?r=" + encodeURIComponent(data.rev));
      img.setAttribute("width", view.w);
      img.setAttribute("height", view.h);
      img.setAttribute("preserveAspectRatio", "none");
    }

    const cellM = data.cell_m || 2000;
    const cols = (data.cells && data.cells.cols) || 13;
    const rows = (data.cells && data.cells.rows) || 13;
    renderGrid(document.getElementById("layerGrid"), cellM, cols, rows);

    const marks = document.getElementById("layerMarks");
    const parcels = document.getElementById("layerParcels");
    marks.innerHTML = data.center
      ? marker(data.center.x, data.center.z, "center", "CENTER")
      : "";

    parcels.innerHTML = (data.parcels || [])
      .map((p) => {
        if (p.ring) {
          return (
            '<polygon class="parcel" data-label="' +
            esc(p.id || p.label || "parcel") +
            '" points="' +
            polyPoints(p.ring) +
            '" />'
          );
        }
        if (p.x != null && p.z != null) {
          return marker(p.x, p.z, "parcel-pt", p.id || p.label || "lot");
        }
        return "";
      })
      .join("");

    const pickG = document.getElementById("layerPick");
    if (pickG && !pick) pickG.innerHTML = "";
    if (revEl) revEl.textContent = data.rev;
    if (updatedEl) {
      try {
        const d = new Date(data.updated);
        updatedEl.textContent =
          d.toLocaleString("en-US", { timeZone: "America/Denver" }) +
          " America/Denver";
      } catch (_) {
        updatedEl.textContent = data.updated || "";
      }
    }

    fillTargets();
    if (mode === "draw") {
      renderOfficialRoads();
      renderDraft();
      updateRoadStatus();
    }
    if (pick) setPick(pick.x, pick.z, false);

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

  function setPick(x, z) {
    x = Math.round(Math.max(0, Math.min(view.w, x)));
    z = Math.round(Math.max(0, Math.min(view.h, z)));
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
      created: new Date().toLocaleString("en-US", { timeZone: "America/Denver" }) + " America/Denver",
      note: "Drawn on crimeonstream.live/map — studio applies via tools/apply_road_edit.py",
    };
    const blob = new Blob([JSON.stringify(body, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "COS_road_" + target + "_" + stamp + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);

    const note =
      "Road " +
      (target === "local" ? "proposal" : "adjust " + target) +
      ": " +
      body.length_m +
      " m, " +
      body.point_count +
      " pts. Attached JSON from map draw.";
    const mid = Math.floor(draft.length / 2);
    const href =
      "/submit/?category=idea&x=" +
      encodeURIComponent(draft[mid][0]) +
      "&z=" +
      encodeURIComponent(draft[mid][1]) +
      "&note=" +
      encodeURIComponent(note);
    if (submitRoad) {
      submitRoad.removeAttribute("aria-disabled");
      // keep as button; also offer submit link
    }
    const go = document.getElementById("submitRoadLink");
    if (go) {
      go.href = href;
      go.hidden = false;
    }
  }

  svg.addEventListener("pointermove", (evt) => {
    const sp = clientToSvg(evt);
    if (!sp || !hoverEl) return;
    const w = svgToWorld(sp.x, sp.y);
    if (w.x < 0 || w.z < 0 || w.x > view.w || w.z > view.h) {
      hoverEl.textContent = "Outside frame";
      return;
    }
    const cellM = (pack && pack.cell_m) || 2000;
    const cols = (pack && pack.cells && pack.cells.cols) || 13;
    const rows = (pack && pack.cells && pack.cells.rows) || 13;
    let msg =
      "X " +
      Math.round(w.x).toLocaleString() +
      " · Z " +
      Math.round(w.z).toLocaleString() +
      " · " +
      cellId(w.x, w.z, cellM, cols, rows);
    if (mode === "draw") msg += " · click to add point";
    hoverEl.textContent = msg;
  });

  svg.addEventListener("click", (evt) => {
    const sp = clientToSvg(evt);
    if (!sp) return;
    const w = svgToWorld(sp.x, sp.y);
    if (w.x < 0 || w.z < 0 || w.x > view.w || w.z > view.h) return;
    if (mode === "draw") addDraftPoint(w.x, w.z);
    else setPick(w.x, w.z);
  });

  if (clearBtn) clearBtn.addEventListener("click", clearPick);
  if (modePin) modePin.addEventListener("click", () => setMode("pin"));
  if (modeDraw) modeDraw.addEventListener("click", () => setMode("draw"));
  if (roadTarget) roadTarget.addEventListener("change", () => {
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
      const line = pack && pack.layers && pack.layers.roads && pack.layers.roads[id] && pack.layers.roads[id].line;
      if (!line) return;
      draft = line.map((p) => [p[0], p[1]]);
      renderDraft();
      updateRoadStatus();
    });
  if (submitRoad) submitRoad.addEventListener("click", downloadProposal);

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
      if (meta.rev && meta.rev === lastRev && pack) return;
      const url = meta.url || FALLBACK_MAP;
      renderPack(await loadMap(url));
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
    if (Number.isFinite(qx) && Number.isFinite(qz) && mode === "pin") setPick(qx, qz);
  });
  if (window.LiveStudio && LiveStudio.poll) LiveStudio.poll(refresh, POLL_MS);
  else setInterval(refresh, POLL_MS);
})();
