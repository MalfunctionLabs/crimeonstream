/* Shared public-state loader for crimeonstream.live site + overlay. */
(function (global) {
  const STATE_URL = "/state.json";
  const SHIPS_URL = "/ships.json";

  async function getJson(url) {
    const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error(url + " " + res.status);
    return res.json();
  }

  function poll(fn, ms) {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try { await fn(); } catch (e) { console.warn("[live]", e); }
      if (!stopped) setTimeout(tick, ms);
    };
    tick();
    return () => { stopped = true; };
  }

  global.LiveStudio = { STATE_URL, SHIPS_URL, getJson, poll };
})(window);
