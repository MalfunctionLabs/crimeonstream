/* Crime on Stream — website submit (F8-shaped reports) */
(function () {
  const cfgUrl = "/submit/config.json";
  const $ = (id) => document.getElementById(id);
  const status = (msg, ok) => {
    const el = $("status");
    if (!el) return;
    el.textContent = msg;
    el.dataset.ok = ok ? "1" : "0";
  };

  let cfg = null;
  let imageBlob = null;
  let imageName = "screenshot.jpg";

  function shortId() {
    return Math.random().toString(36).slice(2, 6);
  }

  function stampLocal() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return (
      d.getFullYear() +
      p(d.getMonth() + 1) +
      p(d.getDate()) +
      "_" +
      p(d.getHours()) +
      p(d.getMinutes()) +
      p(d.getSeconds())
    );
  }

  function stampIso() {
    return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }

  function fillCategories(list) {
    const sel = $("category");
    sel.innerHTML = "";
    list.forEach((c) => {
      const o = document.createElement("option");
      o.value = c.id;
      o.textContent = c.label;
      sel.appendChild(o);
    });
    updateHint();
  }

  function updateHint() {
    const c = (cfg.categories || []).find((x) => x.id === $("category").value);
    $("catHint").textContent = c ? c.hint : "";
  }

  function loadPreview(file) {
    if (!file) {
      imageBlob = null;
      $("preview").hidden = true;
      $("preview").removeAttribute("src");
      return;
    }
    const maxEdge = cfg.maxImageEdge || 1600;
    const maxBytes = cfg.maxImageBytes || 900000;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      const scale = Math.min(1, maxEdge / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      let q = 0.85;
      const tryEncode = () =>
        new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", q));
      (async () => {
        let blob = await tryEncode();
        while (blob && blob.size > maxBytes && q > 0.45) {
          q -= 0.1;
          blob = await tryEncode();
        }
        if (!blob) {
          status("Could not read that image.", false);
          return;
        }
        imageBlob = blob;
        imageName = "screenshot.jpg";
        $("preview").src = URL.createObjectURL(blob);
        $("preview").hidden = false;
        status(
          "Image ready · " + Math.round(blob.size / 1024) + " KB (F8-sized).",
          true
        );
      })();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      status("Could not load that image.", false);
    };
    img.src = url;
  }

  function cellFromXZ(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return "";
    const col = Math.max(0, Math.min(12, Math.floor(x / 2000)));
    const row = Math.max(0, Math.min(12, Math.floor(z / 2000)));
    return "C" + String(col).padStart(2, "0") + String(row).padStart(2, "0");
  }

  function readCoords() {
    const x = Number(($("coordX") && $("coordX").value) || "");
    const z = Number(($("coordZ") && $("coordZ").value) || "");
    let cell = (($("coordCell") && $("coordCell").value) || "").trim();
    if (Number.isFinite(x) && Number.isFinite(z)) {
      if (!cell) cell = cellFromXZ(x, z);
      return { x: Math.round(x), z: Math.round(z), cell };
    }
    return null;
  }

  function reportText(meta) {
    const lines = [
      "CRIME ON STREAM / LIVE CITY — REPORT",
      "source: website",
      "time: " + meta.timeLabel,
      "category: " + meta.category,
      "player: " + (meta.player || "guest"),
      "build: web",
      "scene: " + (meta.doing || "(not said)"),
      "platform: web",
    ];
    if (meta.coords) {
      lines.push(
        "location_x_m: " + meta.coords.x,
        "location_z_m: " + meta.coords.z,
        "cell: " + meta.coords.cell
      );
    }
    lines.push(
      "",
      meta.category === "bug" ? "WHAT WENT WRONG" : "PITCH / REQUEST",
      meta.note,
      "",
      "CONTEXT",
      meta.doing || "(not said)",
      "",
      "Attachments: " + (meta.hasImage ? "screenshot" : "none"),
      ""
    );
    return lines.join("\r\n");
  }

  async function blobToBase64(blob) {
    const buf = await blob.arrayBuffer();
    let binary = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function downloadBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function buildZip(folder, text, imgBlob) {
    // Minimal ZIP (store only) — no external deps.
    const files = [{ name: folder + "/report.txt", data: new TextEncoder().encode(text) }];
    if (imgBlob) {
      files.push({
        name: folder + "/screenshot.jpg",
        data: new Uint8Array(await imgBlob.arrayBuffer()),
      });
    }
    const parts = [];
    const central = [];
    let offset = 0;
    const u16 = (n) => {
      const b = new Uint8Array(2);
      new DataView(b.buffer).setUint16(0, n, true);
      return b;
    };
    const u32 = (n) => {
      const b = new Uint8Array(4);
      new DataView(b.buffer).setUint32(0, n, true);
      return b;
    };
    const crcTable = (() => {
      const t = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
      }
      return t;
    })();
    const crc32 = (data) => {
      let c = 0xffffffff;
      for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };

    for (const f of files) {
      const nameBytes = new TextEncoder().encode(f.name);
      const crc = crc32(f.data);
      const local = new Uint8Array(30 + nameBytes.length);
      local.set([0x50, 0x4b, 0x03, 0x04], 0);
      local.set(u16(20), 4);
      local.set(u16(0), 6);
      local.set(u16(0), 8);
      local.set(u16(0), 10);
      local.set(u16(0), 12);
      local.set(u32(crc), 14);
      local.set(u32(f.data.length), 18);
      local.set(u32(f.data.length), 22);
      local.set(u16(nameBytes.length), 26);
      local.set(u16(0), 28);
      local.set(nameBytes, 30);
      parts.push(local, f.data);

      const cen = new Uint8Array(46 + nameBytes.length);
      cen.set([0x50, 0x4b, 0x01, 0x02], 0);
      cen.set(u16(20), 4);
      cen.set(u16(20), 6);
      cen.set(u16(0), 8);
      cen.set(u16(0), 10);
      cen.set(u16(0), 12);
      cen.set(u16(0), 14);
      cen.set(u32(crc), 16);
      cen.set(u32(f.data.length), 20);
      cen.set(u32(f.data.length), 24);
      cen.set(u16(nameBytes.length), 28);
      cen.set(u16(0), 30);
      cen.set(u16(0), 32);
      cen.set(u16(0), 34);
      cen.set(u16(0), 36);
      cen.set(u32(0), 38);
      cen.set(u32(offset), 42);
      cen.set(nameBytes, 46);
      central.push(cen);
      offset += local.length + f.data.length;
    }
    const centralSize = central.reduce((n, b) => n + b.length, 0);
    const end = new Uint8Array(22);
    end.set([0x50, 0x4b, 0x05, 0x06], 0);
    end.set(u16(0), 4);
    end.set(u16(0), 6);
    end.set(u16(files.length), 8);
    end.set(u16(files.length), 10);
    end.set(u32(centralSize), 12);
    end.set(u32(offset), 16);
    end.set(u16(0), 20);
    const total = offset + centralSize + 22;
    const out = new Uint8Array(total);
    let p = 0;
    for (const b of parts) {
      out.set(b, p);
      p += b.length;
    }
    for (const b of central) {
      out.set(b, p);
      p += b.length;
    }
    out.set(end, p);
    return new Blob([out], { type: "application/zip" });
  }

  async function onSubmit(e) {
    e.preventDefault();
    const category = $("category").value;
    const note = ($("note").value || "").trim();
    const doing = ($("doing").value || "").trim();
    const player = ($("player").value || "").trim() || "guest";
    if (note.length < 3) {
      status("Add a short note (like F8).", false);
      return;
    }
    if (note.length > 600) {
      status("Keep the note under 600 characters.", false);
      return;
    }
    if ((category === "model" || category === "art") && !imageBlob) {
      status("Attach a reference image for model / art submissions.", false);
      return;
    }

    const coords = readCoords();
    const stamp = stampLocal();
    const folder = "COS_" + category + "_" + stamp + "_" + shortId();
    const timeLabel =
      new Date().toLocaleString("en-US", { timeZone: "America/Denver" }) +
      " America/Denver";
    const text = reportText({
      category,
      note,
      doing,
      player,
      timeLabel,
      hasImage: !!imageBlob,
      coords,
    });

    $("send").disabled = true;
    status("Sending report to the Lab…", true);

    try {
      const payload = {
        report_id: "web:cos:" + category + ":" + stampIso() + ":" + shortId(),
        game: cfg.game || "COS",
        category,
        source: "website",
        text: note,
        doing,
        player,
        build: "web",
        scene: doing,
        platform: "web",
        path: "website-submit",
      };
      if (coords) {
        payload.location_x_m = coords.x;
        payload.location_z_m = coords.z;
        payload.cell = coords.cell;
      }
      if (imageBlob) {
        payload.screenshot_jpeg_base64 = await blobToBase64(imageBlob);
      }

      if (!cfg.intakeUrl) {
        throw new Error("Lab intake URL is not configured.");
      }
      const res = await fetch(cfg.intakeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Intake returned " + res.status);
      }
      // Keep a local F8-shaped ZIP as a personal copy after successful send.
      try {
        const zip = await buildZip(folder, text, imageBlob);
        downloadBlob(zip, folder + ".zip");
      } catch (_) {
        /* send already succeeded */
      }
      status(
        "Report sent to the Lab" +
          (data.id ? " (" + data.id + ")" : "") +
          ". A ZIP copy was saved on this device. Thank you.",
        true
      );
      $("form").reset();
      imageBlob = null;
      $("preview").hidden = true;
      updateHint();
    } catch (err) {
      status("Send failed: " + (err.message || err) + " — nothing was filed with the Lab.", false);
    } finally {
      $("send").disabled = false;
    }
  }

  fetch(cfgUrl)
    .then((r) => r.json())
    .then((data) => {
      cfg = data;
      fillCategories(data.categories || []);
      $("category").addEventListener("change", updateHint);
      $("image").addEventListener("change", (ev) => loadPreview(ev.target.files[0]));
      $("form").addEventListener("submit", onSubmit);

      const syncCell = () => {
        const c = readCoords();
        if (c && $("coordCell")) $("coordCell").value = c.cell;
      };
      if ($("coordX")) $("coordX").addEventListener("change", syncCell);
      if ($("coordZ")) $("coordZ").addEventListener("change", syncCell);

      const params = new URLSearchParams(location.search);
      if (params.get("category") && $("category")) {
        $("category").value = params.get("category");
        updateHint();
      }
      if (params.get("x") && $("coordX")) $("coordX").value = params.get("x");
      if (params.get("z") && $("coordZ")) $("coordZ").value = params.get("z");
      if (params.get("cell") && $("coordCell")) $("coordCell").value = params.get("cell");
      else syncCell();
      if (params.get("note") && $("note")) $("note").value = params.get("note");

      status("Ready — same idea as F8: note + optional screenshot + map coords.", true);
    })
    .catch(() => status("Could not load submit config.", false));
})();
