(function () {
  const status = document.getElementById("status");
  const linkStatus = document.getElementById("linkStatus");
  const signedOut = document.getElementById("signedOut");
  const signedIn = document.getElementById("signedIn");
  const who = document.getElementById("who");
  const linkList = document.getElementById("linkList");
  const downloadBtn = document.getElementById("downloadBtn");
  const dlStatus = document.getElementById("dlStatus");
  const dlBuild = document.getElementById("dlBuild");
  const dlSize = document.getElementById("dlSize");
  const dlPlatform = document.getElementById("dlPlatform");

  const LINK_PROVIDERS = [
    { id: "google", label: "Google / Gmail" },
    { id: "youtube", label: "YouTube" },
    { id: "discord", label: "Discord" },
    { id: "twitch", label: "Twitch" },
    { id: "tiktok", label: "TikTok" },
  ];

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

  function paintLinks(session, ready) {
    const links = (session && session.links) || {};
    linkList.innerHTML = LINK_PROVIDERS.map((p) => {
      const row = links[p.id];
      const connected = !!(row && row.connected);
      const can = !!ready[p.id];
      const meta = connected
        ? esc(row.displayName || "Connected")
        : can
          ? "Not connected"
          : "Needs setup";
      const action = connected
        ? `<button type="button" class="link-btn danger" data-unlink="${p.id}">Disconnect</button>`
        : `<button type="button" class="link-btn" data-link="${p.id}" ${can ? "" : "disabled"}>Connect</button>`;
      return (
        `<li class="link-row ${connected ? "on" : ""}">` +
        `<div class="link-name"><strong>${esc(p.label)}</strong><span>${meta}</span></div>` +
        action +
        `</li>`
      );
    }).join("");
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
  }

  function showSignedIn(session, cfg) {
    signedOut.hidden = true;
    signedIn.hidden = false;
    who.textContent =
      (session.displayName || "Player") +
      " · " +
      (session.provider || "account") +
      (session.guest ? " · guest" : "");
    paintLinks(session, CosAuth.providerStatus(cfg));
  }

  function showSignedOut() {
    signedIn.hidden = true;
    signedOut.hidden = false;
  }

  async function boot() {
    let cfg = { auth: {}, download: {} };
    try {
      cfg = await CosAuth.loadConfig();
    } catch (e) {
      setStatus(status, "Portal config offline.", "err");
    }
    paintDownload(cfg);

    const ready = CosAuth.providerStatus(cfg);
    document.querySelectorAll(".auth-btn[data-provider]").forEach((btn) => {
      const p = btn.getAttribute("data-provider");
      const on = !!ready[p];
      btn.classList.toggle("ready", on);
      btn.classList.toggle("needs", !on);
      const meta = btn.querySelector(".meta");
      if (meta) meta.textContent = on ? "Ready" : "Needs setup";
    });

    const session = await CosAuth.verifiedSession();
    if (session) showSignedIn(session, cfg);
    else showSignedOut();

    document.querySelectorAll("[data-provider]").forEach((el) => {
      el.addEventListener("click", async () => {
        const provider = el.getAttribute("data-provider");
        setStatus(status, "Opening " + provider + "…");
        const result = await CosAuth.start(provider, { mode: "signin" });
        if (!result.ok) {
          setStatus(status, result.reason || "Could not start login.", "err");
          return;
        }
        if (result.session) showSignedIn(result.session, cfg);
      });
    });

    linkList.addEventListener("click", async (ev) => {
      const linkBtn = ev.target.closest("[data-link]");
      const unlinkBtn = ev.target.closest("[data-unlink]");
      if (linkBtn) {
        const provider = linkBtn.getAttribute("data-link");
        setStatus(linkStatus, "Connecting " + provider + "…");
        const result = await CosAuth.start(provider, { mode: "link" });
        if (!result.ok) setStatus(linkStatus, result.reason || "Could not connect.", "err");
        return;
      }
      if (unlinkBtn) {
        const provider = unlinkBtn.getAttribute("data-unlink");
        const next = CosAuth.unlinkProvider(provider);
        showSignedIn(next, cfg);
        setStatus(linkStatus, provider + " disconnected.", "ok");
      }
    });

    document.getElementById("signOut").addEventListener("click", () => {
      CosAuth.clearSession();
      showSignedOut();
      setStatus(status, "Signed out.");
    });
  }

  boot();
})();
