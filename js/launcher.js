(function () {
  const status = document.getElementById("status");
  const authPane = document.getElementById("authPane");
  const desk = document.getElementById("desk");
  const who = document.getElementById("who");
  const playBtn = document.getElementById("playBtn");
  const streamBtn = document.getElementById("streamBtn");
  const deskNote = document.getElementById("deskNote");

  function setStatus(msg, kind) {
    if (!status) return;
    status.textContent = msg || "";
    status.className = "status" + (kind ? " " + kind : "");
  }

  function showDesk(session, cfg) {
    authPane.classList.add("hidden");
    authPane.hidden = true;
    desk.hidden = false;
    desk.classList.add("on");
    who.textContent =
      (session.displayName || "Player") +
      " · " +
      (session.provider || "session") +
      (session.guest ? " · guest" : "");
    const playUrl = (cfg && cfg.playUrl) || "";
    if (playUrl) {
      playBtn.href = playUrl;
      playBtn.removeAttribute("aria-disabled");
      playBtn.textContent = "Play Live City";
      deskNote.textContent = "";
    } else {
      playBtn.href = "/play/";
      playBtn.textContent = "How to play (build link soon)";
      deskNote.textContent = "No verified play URL yet — desk stays open for commands and updates.";
    }
    if (cfg && cfg.streamUrl) {
      streamBtn.hidden = false;
      streamBtn.href = cfg.streamUrl;
    }
  }

  function showAuth() {
    desk.hidden = true;
    desk.classList.remove("on");
    authPane.hidden = false;
    authPane.classList.remove("hidden");
  }

  async function paintReady(cfg) {
    const ready = CosAuth.providerStatus(cfg);
    document.querySelectorAll(".auth-btn[data-provider]").forEach((btn) => {
      const p = btn.getAttribute("data-provider");
      const on = !!ready[p];
      btn.classList.toggle("ready", on);
      btn.classList.toggle("needs", !on);
      const meta = btn.querySelector(".meta");
      if (meta && p !== "youtube") meta.textContent = on ? "Ready" : "Needs setup";
      if (meta && p === "youtube") meta.textContent = on ? "Ready" : "Needs Google ID";
    });
    const emailBtn = document.getElementById("emailBtn");
    if (emailBtn) emailBtn.disabled = !ready.email;
  }

  async function boot() {
    let cfg = { auth: {}, playUrl: "", streamUrl: "" };
    try {
      cfg = await CosAuth.loadConfig();
    } catch (e) {
      setStatus("Launcher config offline.", "err");
    }
    await paintReady(cfg);

    const session = CosAuth.getSession();
    if (session) showDesk(session, cfg);
    else showAuth();

    document.querySelectorAll("[data-provider]").forEach((el) => {
      el.addEventListener("click", async () => {
        const provider = el.getAttribute("data-provider");
        setStatus("Opening " + provider + "…");
        const result = await CosAuth.start(provider);
        if (!result.ok) {
          setStatus(result.reason || "Could not start login.", "err");
          return;
        }
        if (result.session) showDesk(result.session, cfg);
      });
    });

    document.getElementById("emailBtn").addEventListener("click", async () => {
      const email = document.getElementById("emailInput").value;
      setStatus("Sending…");
      const result = await CosAuth.start("email", { email });
      setStatus(result.reason || (result.ok ? "Check your email." : "Failed."), result.ok ? "ok" : "err");
    });

    document.getElementById("signOut").addEventListener("click", () => {
      CosAuth.clearSession();
      showAuth();
      setStatus("Signed out.");
    });
  }

  boot();
})();
