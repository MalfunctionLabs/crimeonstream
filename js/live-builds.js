/* Chat's !builds from the city server, shared by /map/ and /map/live/. Public names only.
   Main Street lots come from the game's chatfield_layout.json (same table as the stream build map). */
(function () {
  const URL_BUILDS = "https://city.crimeonstream.live/builds";
  const TOWN = [3815, 22307];
  const LOTS = { BUILD_LOT_01: [3664.4, 22326], BUILD_LOT_02: [3669.4, 22288], BUILD_LOT_03: [3734.4, 22326],
    BUILD_LOT_04: [3739.4, 22288], BUILD_LOT_05: [3875.4, 22326], BUILD_LOT_06: [3880.4, 22288],
    BUILD_LOT_07: [3945.4, 22326], BUILD_LOT_08: [3950.4, 22288] };

  async function load() {
    const res = await fetch(URL_BUILDS, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("builds " + res.status);
    const j = await res.json();
    const all = (j.builds || []).map((b) => ({ ...b, state: b.stage }))
      .concat((j.queue || []).map((b) => ({ ...b, state: "waiting" })));
    // district buildings are drawn as real footprints, so their finished builds get no extra dot or block
    const drawn = new Set();
    if (window.CosDistricts) {
      try {
        (await window.CosDistricts.load()).forEach((d) => d.buildings.forEach((x) => drawn.add(x.id)));
      } catch (e) { /* no district file: show every build as before */ }
    }
    return all.filter((b) => !(b.state === "finished" && drawn.has("build-" + b.build_id))).map((b) => {
      const at = b.x != null ? [b.x, b.z] : LOTS[b.lot_id] || TOWN;
      const kind = String((b.sheet && b.sheet.kind) || "build").replace(/_/g, " ");
      const sheet = b.sheet || {};
      return { id: b.build_id, x: at[0], z: at[1], state: b.state, kind,
        floors: Math.max(1, Math.min(60, Number(sheet.floors) || 1)), size: sheet.size || "medium",
        label: "#" + b.build_id + " " + kind + " · " + b.state + (b.credit ? " · by " + b.credit : "") };
    });
  }

  window.CosBuilds = { load };
})();
