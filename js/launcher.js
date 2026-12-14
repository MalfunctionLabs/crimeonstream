/* Download portal only — accounts live on /social/ (Live City Social). */
(function () {
  const downloadBtn = document.getElementById("downloadBtn");
  const dlStatus = document.getElementById("dlStatus");
  const dlBuild = document.getElementById("dlBuild");
  const dlSize = document.getElementById("dlSize");
  const dlPlatform = document.getElementById("dlPlatform");
  const socialHint = document.getElementById("socialHint");

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "status" + (kind ? " " + kind : "");
  }

  function paintDownload(cfg) {
    const d = (cfg && cfg.download) || {};
    if (dlBuild) dlBuild.textContent = d.label || "Day Zero smoke";
    if (dlSize) dlSize.textContent = d.sizeLabel || "~920 MB";
    if (dlPlatform) dlPlatform.textContent = d.platform || "Windows 10/11 · 64-bit";

    const url = d.windowsUrl || cfg.downloadUrl || "";
    if (url) {
      downloadBtn.href = url;
      downloadBtn.removeAttribute("aria-disabled");
      downloadBtn.textContent = d.cta || "Download for Windows";
      setStatus(dlStatus, d.note || "Direct download for the Live City client.", "ok");
    } else {
      downloadBtn.href = "/updates/";
      downloadBtn.textContent = "Build dropping soon — see Updates";
      setStatus(
        dlStatus,
        "Day Zero Windows build is packing for the portal. Check Updates or the studio stream for the drop link.",
        ""
      );
    }
  }

  async function boot() {
    let cfg = { auth: {}, download: {} };
    try {
      cfg = await CosAuth.loadConfig();
    } catch (e) {
      setStatus(dlStatus, "Portal config offline.", "err");
    }
    paintDownload(cfg);

    try {
      const session = await CosAuth.verifiedSession();
      if (session && socialHint) {
        socialHint.innerHTML =
          "Signed in as <strong>" +
          String(session.displayName || "Player").replace(/[<>&]/g, (c) =>
            ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])
          ) +
          "</strong> on <a href=\"/social/\">Live City Social</a> — manage connected apps there.";
      }
    } catch (_) { /* social hint optional */ }
  }

  boot();
})();
