/* Live City live map — Leaflet CRS.Simple over Unity X/Z metres.
   LiveMap.mount(el, { src: "/media/livemap/latest.json" })
   Owner: CR Launch Dev (Job 14). */
(function (global) {
  "use strict";

  var FRAME = 26000;
  var TYPES = {
    landmark: "#f0b228",
    spawn: "#3dd6e0",
    garage: "#f07828",
    hangar: "#a0b0c0",
    runway: "#e8e8e8",
    road: "#c8a060",
    zone: "#68c878",
    structure: "#d0d0d0"
  };

  function bounds() {
    // Leaflet CRS.Simple: [y, x] = [z, x]; NW is top-left → y increases south in image space.
    // We keep world z as "lat" so north is higher numerically; image overlay uses [[FRAME,0],[0,FRAME]]
    // with image flipped so NW is top. Bounds: south-west / north-east in [z,x].
    return [
      [0, 0],
      [FRAME, FRAME]
    ];
  }

  function mount(el, opts) {
    opts = opts || {};
    var src = opts.src || "/media/livemap/latest.json";
    if (typeof el === "string") el = document.querySelector(el);
    if (!el) throw new Error("LiveMap.mount: element required");
    if (!global.L) throw new Error("LiveMap.mount: Leaflet missing");

    el.innerHTML = "";
    el.classList.add("live-map");
    var status = document.createElement("div");
    status.className = "live-map-status";
    status.textContent = "Loading…";
    el.appendChild(status);
    var mapDiv = document.createElement("div");
    mapDiv.className = "live-map-canvas";
    mapDiv.style.cssText = "width:100%;height:100%;min-height:420px;background:#0a0c10";
    el.appendChild(mapDiv);

    var map = global.L.map(mapDiv, {
      crs: global.L.CRS.Simple,
      minZoom: -3,
      maxZoom: 2,
      zoomSnap: 0.25
    });
    var overlay = null;
    var layers = {};
    var control = null;
    var currentRev = "";

    function worldToLatLng(x, z) {
      // PNG NW at top-left; ImageOverlay SW = bottom-left of image = world (0,0).
      // CRS.Simple [y,x] = [z, x] so north (high z) is toward the top of the image.
      return [z, x];
    }

    function setStatus(t) {
      status.textContent = t;
    }

    function apply(latest, data) {
      var rev = latest.rev || "";
      var img =
        latest.image_url ||
        (latest.image
          ? (src.indexOf("http") === 0
              ? src.replace(/[^/]+$/, latest.image)
              : "/media/livemap/" + latest.image)
          : "/media/livemap/world_overview.png");

      if (overlay) map.removeLayer(overlay);
      overlay = global.L.imageOverlay(img, [
        [0, 0],
        [FRAME, FRAME]
      ]).addTo(map);

      Object.keys(layers).forEach(function (k) {
        map.removeLayer(layers[k]);
      });
      layers = {};
      var groups = {};
      (data.features || []).forEach(function (f) {
        var t = f.type || "structure";
        if (!groups[t]) groups[t] = global.L.layerGroup();
        var color = TYPES[t] || "#ccc";
        if (f.points && f.points.length) {
          var latlngs = f.points.map(function (p) {
            return worldToLatLng(p[0], p[1]);
          });
          var line = global.L.polyline(latlngs, { color: color, weight: 2, opacity: 0.85 });
          line.bindPopup(
            "<strong>" +
              esc(f.name || f.id) +
              "</strong><br>" +
              esc(t) +
              "<br>X " +
              Math.round(f.x || f.points[0][0]) +
              " · Z " +
              Math.round(f.z || f.points[0][1])
          );
          groups[t].addLayer(line);
        } else {
          var m = global.L.circleMarker(worldToLatLng(f.x, f.z), {
            radius: 6,
            color: color,
            fillColor: color,
            fillOpacity: 0.9,
            weight: 1
          });
          m.bindPopup(
            "<strong>" +
              esc(f.name || f.id) +
              "</strong><br>" +
              esc(t) +
              "<br>X " +
              Math.round(f.x) +
              " · Z " +
              Math.round(f.z)
          );
          groups[t].addLayer(m);
        }
      });
      layers = groups;
      if (control) map.removeControl(control);
      control = global.L.control.layers(null, groups, { collapsed: false }).addTo(map);
      Object.keys(groups).forEach(function (k) {
        groups[k].addTo(map);
      });

      if (!currentRev) map.fitBounds(bounds());
      currentRev = rev;
      var when = latest.updated ? new Date(latest.updated) : null;
      setStatus(
        "Rev " +
          rev +
          (when && !isNaN(when) ? " · Updated " + when.toLocaleString() : "")
      );
    }

    function esc(s) {
      return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/"/g, "&quot;");
    }

    function refresh() {
      return fetch(src, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("latest " + r.status);
          return r.json();
        })
        .then(function (latest) {
          if (latest.rev && latest.rev === currentRev) return null;
          var dataUrl =
            latest.data_url ||
            (src.indexOf("http") === 0
              ? src.replace(/[^/]+$/, latest.data || "map_data.json")
              : "/media/livemap/" + (latest.data || "map_data.json"));
          return fetch(dataUrl, { cache: "no-store" })
            .then(function (r) {
              if (!r.ok) throw new Error("data " + r.status);
              return r.json();
            })
            .then(function (data) {
              apply(latest, data);
            });
        })
        .catch(function (err) {
          setStatus("Map feed unavailable — " + err.message);
        });
    }

    refresh();
    var timer = setInterval(refresh, 60000);
    return {
      map: map,
      refresh: refresh,
      destroy: function () {
        clearInterval(timer);
        map.remove();
      }
    };
  }

  global.LiveMap = { mount: mount, FRAME: FRAME };
})(typeof window !== "undefined" ? window : this);
