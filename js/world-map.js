/* Live City public map — frame metres, click to pick X/Z for ideas. */
(function () {
  const META_URL = "/map/world-map.meta.json";
  const FALLBACK_MAP = "/map/world-map.json";
  const POLL_MS = 45000;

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

  if (!stage || !svg) return;

  let pack = null;
  let lastRev = null;
  let pick = null;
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
    // SVG Y grows down; world Z grows north — flip Z for display.
    const W = view.w;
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
      '" data-label="' +
      esc(label || "") +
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

    const L = data.layers || {};
    const coast = document.getElementById("layerCoast");
    const lake = document.getElementById("layerLake");
    const islets = document.getElementById("layerIslets");
    const roads = document.getElementById("layerRoads");
    const river = document.getElementById("layerRiver");
    const marks = document.getElementById("layerMarks");
    const parcels = document.getElementById("layerParcels");
    const pickG = document.getElementById("layerPick");

    coast.innerHTML = L.coast
      ? '<polygon class="coast" points="' + polyPoints(L.coast.ring) + '" />'
      : "";
    lake.innerHTML = L.lake
      ? '<polygon class="lake" points="' + polyPoints(L.lake.ring) + '" />'
      : "";
    islets.innerHTML = (L.islets || [])
      .map((i) => '<polygon class="islet" points="' + polyPoints(i.ring) + '" />')
      .join("");

    let roadHtml = "";
    if (L.roads && L.roads.I01)
      roadHtml +=
        '<polyline class="road i01" points="' + linePoints(L.roads.I01.line) + '" />';
    if (L.roads && L.roads.H01)
      roadHtml +=
        '<polyline class="road h01" points="' + linePoints(L.roads.H01.line) + '" />';
    if (L.runway)
      roadHtml +=
        '<polygon class="runway" points="' + polyPoints(L.runway.ring) + '" />';
    roads.innerHTML = roadHtml;

    river.innerHTML = (L.river || [])
      .map((r) => '<polyline class="river" points="' + linePoints(r.line) + '" />')
      .join("");

    let mk = "";
    (L.junctions || []).forEach((j) => {
      mk += marker(j.x, j.z, "junction", j.id || "J");
    });
    if (L.bridge) mk += marker(L.bridge.x, L.bridge.z, "bridge", L.bridge.id || "B01");
    (L.plateaus || []).forEach((p) => {
      mk += marker(p.x, p.z, "plateau", p.id || "");
    });
    (L.nodes || []).forEach((n) => {
      mk += marker(n.x, n.z, "node", n.id || "");
    });
    if (data.center) mk += marker(data.center.x, data.center.z, "center", "CENTER");
    marks.innerHTML = mk;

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

    pickG.innerHTML = "";
    if (revEl) revEl.textContent = data.rev;
    if (updatedEl) {
      try {
        const d = new Date(data.updated);
        updatedEl.textContent = d.toLocaleString("en-US", {
          timeZone: "America/Denver",
        }) + " America/Denver";
      } catch (_) {
        updatedEl.textContent = data.updated || "";
      }
    }
    if (pick) setPick(pick.x, pick.z, false);
  }

  function setPick(x, z, scroll) {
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
    document.getElementById("layerPick").innerHTML = "";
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
    const sp = pt.matrixTransform(ctm.inverse());
    return sp;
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
    hoverEl.textContent =
      "X " +
      Math.round(w.x).toLocaleString() +
      " · Z " +
      Math.round(w.z).toLocaleString() +
      " · " +
      cellId(w.x, w.z, cellM, cols, rows);
  });

  svg.addEventListener("click", (evt) => {
    const sp = clientToSvg(evt);
    if (!sp) return;
    const w = svgToWorld(sp.x, sp.y);
    if (w.x < 0 || w.z < 0 || w.x > view.w || w.z > view.h) return;
    setPick(w.x, w.z, false);
  });

  if (clearBtn) clearBtn.addEventListener("click", clearPick);

  function applyManual() {
    if (!xInput || !zInput) return;
    const x = Number(xInput.value);
    const z = Number(zInput.value);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    setPick(x, z, false);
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
      const data = await loadMap(url);
      renderPack(data);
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

  // Deep link ?x=&z=
  const params = new URLSearchParams(location.search);
  const qx = Number(params.get("x"));
  const qz = Number(params.get("z"));

  refresh().then(() => {
    if (Number.isFinite(qx) && Number.isFinite(qz)) setPick(qx, qz, false);
  });
  if (window.LiveStudio && LiveStudio.poll) LiveStudio.poll(refresh, POLL_MS);
  else setInterval(refresh, POLL_MS);
})();
