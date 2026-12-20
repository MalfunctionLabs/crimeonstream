/* Palm City and Chatfield Westside are built when the game runs, so they are not in the island picture.
   Their streets and buildings come from media/livemap/districts.json (tools/publish_districts.py).
   Shared by the 3D map, the flat fallback and /map/. */
(function () {
  const ROAD = "#8d9092"; // same grey as the roads in the island picture
  const shade = (floors) => {
    // low = sand, tall = slate blue
    const t = Math.min(1, Math.max(0, (Number(floors) - 1) / 14));
    const mix = (a, b) => Math.round(a + (b - a) * t);
    return "rgb(" + mix(224, 74) + "," + mix(204, 92) + "," + mix(160, 128) + ")";
  };
  // footprint corners in world metres; yaw in degrees, 0 = facing +z, clockwise
  const corners = (b) => {
    const a = (b.yaw * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
      b.x + (i * b.w * c + j * b.d * s) / 2,
      b.z + (-i * b.w * s + j * b.d * c) / 2,
    ]);
  };
  const label = (b, d) =>
    String(b.kind).replace(/_/g, " ") + " · " + b.floors + (b.floors == 1 ? " floor" : " floors") + " · " + d.name;

  let cache = null;
  function load() {
    cache = cache || fetch("/media/livemap/districts.json", { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("districts " + r.status); return r.json(); })
      .then((j) => j.districts || [])
      .catch((e) => { cache = null; throw e; });
    return cache;
  }
  window.CosDistricts = { load, corners, shade, label, ROAD };
})();
