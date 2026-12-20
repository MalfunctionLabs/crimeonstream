/* Live City live map — Leaflet CRS.Simple over Unity X/Z metres.
   LiveMap.mount(el, { src: "/media/livemap/latest.json" })
   Basemap is always the Unity LiveMap plate (world_overview_2k.png).
   Never fall back to a design-plan diagram.
   Owner: CR Launch Dev (Job 14). */
(function (global) {
  "use strict";

  var FRAME = 26000;
  var LIVE_PLATE = "/media/livemap/world_overview_2k.png";
  var BG = "#12161c";
  var AMBER = "#f0b228";
  var TYPES = {
    landmark: AMBER,
    spawn: "#3dd6e0",
    garage: "#f07828",
    hangar: "#c8b89a",
    runway: "#d8d0c0",
    road: "#c8a060",
    zone: "#68c878",
    structure: "#d0d0d0"
  };

  function bounds() {
    return [
      [0, 0],
      [FRAME, FRAME]
    ];
  }

  function imageIsUsable(url) {
    return new Promise(function (resolve) {
      if (!url) {
        resolve(false);
        return;
      }
      var img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = function () {
        try {
          var c = document.createElement("canvas");
          var w = Math.min(64, img.naturalWidth || 64);
          var h = Math.min(64, img.naturalHeight || 64);
          c.width = w;
          c.height = h;
          var ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          var data = ctx.getImageData(0, 0, w, h).data;
          var unique = Object.create(null);
          var count = 0;
          var sum = 0;
          var samples = 0;
          for (var i = 0; i < data.length; i += 16) {
            var r = data[i],
              g = data[i + 1],
              b = data[i + 2];
            sum += (r + g + b) / 3;
            samples++;
            var key = (r >> 3) + "," + (g >> 3) + "," + (b >> 3);
            if (!unique[key]) {
              unique[key] = 1;
              count++;
            }
          }
          var mean = samples ? sum / samples : 255;
          // Refuse flat colour OR blown-out near-white plate
          resolve(count > 6 && mean > 18 && mean < 220);
        } catch (e) {
          resolve(false);
        }
      };
      img.onerror = function () {
        resolve(false);
      };
      img.src = url + (url.indexOf("?") >= 0 ? "&" : "?") + "v=probe";
    });
  }

  function mount(el, opts) {
    opts = opts || {};
    var src = opts.src || "/media/livemap/latest.json";
    var plate = opts.classic || opts.plate || LIVE_PLATE;
    if (typeof el === "string") el = document.querySelector(el);
    if (!el) throw new Error("LiveMap.mount: element required");
    if (!global.L) throw new Error("LiveMap.mount: Leaflet missing");

    el.innerHTML = "";
    el.classList.add("live-map");
    el.style.background = BG;
    var status = document.createElement("div");
    status.className = "live-map-status";
    status.textContent = "Loading…";
    el.appendChild(status);
    var mapDiv = document.createElement("div");
    mapDiv.className = "live-map-canvas";
    mapDiv.style.cssText =
      "width:100%;height:100%;min-height:420px;background:" + BG;
    el.appendChild(mapDiv);

    var map = global.L.map(mapDiv, {
      crs: global.L.CRS.Simple,
      minZoom: -3,
      maxZoom: 2,
      zoomSnap: 0.25
    });
    map.getContainer().style.background = BG;
    var overlay = null;
    var layers = {};
    var control = null;
    var currentRev = "";
    var usingFallback = false;

    function worldToLatLng(x, z) {
      return [z, x];
    }

    // run-time districts (not in the picture): streets at their real width, buildings as footprints
    if (global.CosDistricts) global.CosDistricts.load().then(function (districts) {
      var D = global.CosDistricts, group = global.L.layerGroup().addTo(map), streets = [];
      districts.forEach(function (d) {
        d.streets.forEach(function (s) {
          var line = global.L.polyline(s.points.map(function (p) { return worldToLatLng(p[0], p[1]); }),
            { color: D.ROAD, opacity: 1, lineCap: "round", weight: 1 }).bindTooltip(esc(s.name), { sticky: true });
          streets.push({ line: line, width: s.width });
          group.addLayer(line);
        });
        d.buildings.forEach(function (b) {
          group.addLayer(global.L.polygon(D.corners(b).map(function (p) { return worldToLatLng(p[0], p[1]); }),
            { color: "#2b2f36", weight: 0.5, fillColor: D.shade(b.floors), fillOpacity: 1 })
            .bindTooltip(esc(D.label(b, d)), { sticky: true }));
        });
      });
      function fit() {
        var perM = Math.pow(2, map.getZoom());
        streets.forEach(function (s) { s.line.setStyle({ weight: Math.max(1, s.width * perM) }); });
      }
      map.on("zoomend", fit);
      if (map._loaded) fit(); else map.once("load", fit);
    }).catch(function () {});

    function setStatus(t) {
      status.textContent = t;
    }

    function pinStyle(color) {
      return {
        radius: 6,
        color: "#0a0c10",
        weight: 2,
        fillColor: color || AMBER,
        fillOpacity: 1
      };
    }

    function popupHtml(f, t) {
      return (
        '<div class="live-map-popup"><strong>' +
        esc(f.name || f.id) +
        "</strong><br>" +
        esc(t) +
        "<br>X " +
        Math.round(f.x || (f.points && f.points[0] ? f.points[0][0] : 0)) +
        " · Z " +
        Math.round(f.z || (f.points && f.points[0] ? f.points[0][1] : 0)) +
        "</div>"
      );
    }

    function apply(latest, data, imgUrl, degraded) {
      var rev = latest.rev || "";
      if (overlay) map.removeLayer(overlay);
      overlay = global.L.imageOverlay(imgUrl, [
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
        var color = TYPES[t] || AMBER;
        if (f.points && f.points.length) {
          var latlngs = f.points.map(function (p) {
            return worldToLatLng(p[0], p[1]);
          });
          var shape =
            t === "zone"
              ? global.L.polygon(latlngs, {
                  color: color,
                  weight: 1.5,
                  opacity: 0.95,
                  fillColor: color,
                  fillOpacity: 0.16
                })
              : global.L.polyline(latlngs, {
                  color: color,
                  weight: 2.25,
                  opacity: 0.9
                });
          shape.bindPopup(popupHtml(f, t));
          groups[t].addLayer(shape);
        } else {
          var m = global.L.circleMarker(worldToLatLng(f.x, f.z), pinStyle(color));
          m.bindPopup(popupHtml(f, t));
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
      usingFallback = !!degraded;
      var when = latest.updated ? new Date(latest.updated) : null;
      setStatus(
        (degraded ? "Live plate · " : "") +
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

    function candidateUrl(latest) {
      // Never use a design-plan diagram. Prefer Unity LiveMap plate URLs only.
      if (latest.image_url && latest.image_url.indexOf("livemap") >= 0) return latest.image_url;
      if (latest.image_2k)
        return latest.image_2k.indexOf("/") === 0
          ? latest.image_2k
          : "/media/livemap/" + latest.image_2k;
      if (latest.image && String(latest.image).indexOf("world_overview") >= 0)
        return latest.image.indexOf("/") === 0
          ? latest.image
          : "/media/livemap/" + latest.image;
      return plate;
    }

    function refresh() {
      return fetch(src, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("latest " + r.status);
          return r.json();
        })
        .then(function (latest) {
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
              var cand = candidateUrl(latest) || plate;
              return imageIsUsable(cand).then(function (ok) {
                var img = ok ? cand : plate;
                var same =
                  latest.rev &&
                  latest.rev === currentRev &&
                  !!ok === !usingFallback;
                if (same && ok) return;
                apply(latest, data, img, !ok);
              });
            });
        })
        .catch(function (err) {
          apply(
            { rev: "offline", updated: new Date().toISOString() },
            { features: [] },
            plate,
            true
          );
          setStatus("Live plate — feed unavailable (" + err.message + ")");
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

  global.LiveMap = { mount: mount, FRAME: FRAME, LIVE_PLATE: LIVE_PLATE };
})(typeof window !== "undefined" ? window : this);
