/* Live City Social — Social Club hub (overview, friends, submissions, apps, settings). */
(function () {
  const FRIENDS_KEY = "cos.social.friends.v1";
  const SETTINGS_KEY = "cos.social.settings.v1";
  const SUB_DRAFT_KEY = "cos.submit.lastDraft.v1";

  const status = document.getElementById("status");
  const linkStatus = document.getElementById("linkStatus");
  const signedOut = document.getElementById("signedOut");
  const signedIn = document.getElementById("signedIn");
  const whoTitle = document.getElementById("whoTitle");
  const whoMeta = document.getElementById("whoMeta");
  const linkList = document.getElementById("linkList");
  const friendList = document.getElementById("friendList");
  const friendStatus = document.getElementById("friendStatus");
  const submissionList = document.getElementById("submissionList");
  const submissionHint = document.getElementById("submissionHint");
  const overviewTiles = document.getElementById("overviewTiles");

  const LINK_PROVIDERS = [
    { id: "google", label: "Google / Gmail" },
    { id: "youtube", label: "YouTube" },
    { id: "discord", label: "Discord" },
    { id: "twitch", label: "Twitch" },
    { id: "tiktok", label: "TikTok" },
  ];

  let cfg = { auth: {} };
  let session = null;

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "status" + (kind ? " " + kind : "");
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&]/g, (c) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c])
    );
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getFriends() {
    const list = loadJson(FRIENDS_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function getSettings() {
    return Object.assign(
      { publicFriends: true, notifyDesk: true, displayName: "" },
      loadJson(SETTINGS_KEY, {})
    );
  }

  function displayName() {
    const s = getSettings();
    return (s.displayName && s.displayName.trim()) ||
      (session && session.displayName) ||
      "Player";
  }

  function paintLinks() {
    if (!linkList || !session) return;
    const links = session.links || {};
    const ready = CosAuth.providerStatus(cfg);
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

  function paintFriends() {
    if (!friendList) return;
    const friends = getFriends();
    if (!friends.length) {
      friendList.innerHTML =
        '<li class="club-empty-row">No friends yet — add a handle above.</li>';
      return;
    }
    friendList.innerHTML = friends
      .map(
        (f) =>
          `<li class="club-row">` +
          `<div class="link-name"><strong>${esc(f.handle)}</strong>` +
          `<span>Added ${esc(f.at || "")}</span></div>` +
          `<button type="button" class="link-btn danger" data-unfriend="${esc(f.handle)}">Remove</button>` +
          `</li>`
      )
      .join("");
  }

  function paintSubmissions() {
    if (!submissionList) return;
    const draft = loadJson(SUB_DRAFT_KEY, null);
    const items = [];
    if (draft && (draft.note || draft.category)) {
      items.push(draft);
    }
    if (!items.length) {
      submissionList.innerHTML =
        '<li class="club-empty-row">No local drafts. Open New submission to file a tip.</li>';
      if (submissionHint)
        submissionHint.textContent =
          "Submitted packages go to the Lab triage desk — they won’t appear here until Social sync is live.";
      return;
    }
    submissionList.innerHTML = items
      .map((d) => {
        const title = d.category || "tip";
        const note = (d.note || "").slice(0, 120);
        return (
          `<li class="club-row">` +
          `<div class="link-name"><strong>${esc(title)}</strong><span>${esc(note)}</span></div>` +
          `<a class="link-btn" href="/submit/">Open</a>` +
          `</li>`
        );
      })
      .join("");
    if (submissionHint)
      submissionHint.textContent =
        "Local draft only. Use New submission to send the F8-style package.";
  }

  function paintOverview() {
    if (!overviewTiles) return;
    const friends = getFriends();
    const links = (session && session.links) || {};
    const linked = LINK_PROVIDERS.filter((p) => links[p.id] && links[p.id].connected).length;
    const settings = getSettings();
    overviewTiles.innerHTML = [
      {
        label: "Friends",
        value: String(friends.length),
        href: "#friends",
        note: settings.publicFriends ? "Visible on Overview" : "Hidden on Overview",
      },
      {
        label: "Connected apps",
        value: linked + " / " + LINK_PROVIDERS.length,
        href: "#connected",
        note: "Discord · Twitch · more",
      },
      {
        label: "Submissions",
        value: "Desk",
        href: "#submissions",
        note: "Tips, art, road ideas",
      },
      {
        label: "City desk",
        value: "Live",
        href: "/city-desk/",
        note: settings.notifyDesk ? "Pinned" : "Open desk",
      },
      {
        label: "Download",
        value: "Client",
        href: "/launcher/",
        note: "Windows Day Zero",
      },
      {
        label: "Settings",
        value: "ID",
        href: "#settings",
        note: "Display name & privacy",
      },
    ]
      .map((t) => {
        const tag = t.href.startsWith("#") ? "button" : "a";
        const attr =
          tag === "a"
            ? `href="${t.href}"`
            : `type="button" data-jump="${t.href.slice(1)}"`;
        return (
          `<${tag} class="club-tile" ${attr}>` +
          `<span class="club-tile-lab">${esc(t.label)}</span>` +
          `<strong>${esc(t.value)}</strong>` +
          `<span class="club-tile-note">${esc(t.note)}</span>` +
          `</${tag}>`
        );
      })
      .join("");
  }

  function paintHeader() {
    if (whoTitle) whoTitle.textContent = displayName();
    if (whoMeta) {
      whoMeta.textContent =
        (session.provider || "account") +
        (session.guest ? " · guest" : "") +
        " · Live City Social";
    }
  }

  function paintSettingsForm() {
    const s = getSettings();
    const name = document.getElementById("settingName");
    const pub = document.getElementById("settingPublicFriends");
    const desk = document.getElementById("settingNotifyDesk");
    if (name) name.value = s.displayName || session.displayName || "";
    if (pub) pub.checked = !!s.publicFriends;
    if (desk) desk.checked = !!s.notifyDesk;
  }

  function showPanel(id) {
    const panel = id || "overview";
    document.querySelectorAll("[data-panel-view]").forEach((el) => {
      el.hidden = el.getAttribute("data-panel-view") !== panel;
    });
    document.querySelectorAll(".club-nav-btn").forEach((btn) => {
      const on = btn.getAttribute("data-panel") === panel;
      btn.setAttribute("aria-current", on ? "page" : "false");
    });
    if (location.hash !== "#" + panel) {
      history.replaceState(null, "", "#" + panel);
    }
    if (panel === "overview") paintOverview();
    if (panel === "friends") paintFriends();
    if (panel === "submissions") paintSubmissions();
    if (panel === "connected") paintLinks();
    if (panel === "settings") paintSettingsForm();
  }

  function showSignedIn(next) {
    session = next;
    signedOut.hidden = true;
    signedIn.hidden = false;
    paintHeader();
    paintLinks();
    paintFriends();
    paintSubmissions();
    paintOverview();
    const hash = (location.hash || "#overview").replace(/^#/, "") || "overview";
    showPanel(hash);
  }

  function showSignedOut() {
    signedIn.hidden = true;
    signedOut.hidden = false;
  }

  async function boot() {
    try {
      cfg = await CosAuth.loadConfig();
    } catch (e) {
      setStatus(status, "Social config offline.", "err");
    }

    const ready = CosAuth.providerStatus(cfg);
    document.querySelectorAll(".auth-btn[data-provider]").forEach((btn) => {
      const p = btn.getAttribute("data-provider");
      const on = !!ready[p];
      btn.classList.toggle("ready", on);
      btn.classList.toggle("needs", !on);
      const meta = btn.querySelector(".meta");
      if (meta) meta.textContent = on ? "Ready" : "Needs setup";
    });

    session = await CosAuth.verifiedSession();
    if (session) showSignedIn(session);
    else showSignedOut();

    document.querySelectorAll("#signedOut [data-provider]").forEach((el) => {
      el.addEventListener("click", async () => {
        const provider = el.getAttribute("data-provider");
        setStatus(status, "Opening " + provider + "…");
        const result = await CosAuth.start(provider, { mode: "signin" });
        if (!result.ok) {
          setStatus(status, result.reason || "Could not start login.", "err");
          return;
        }
        if (result.session) showSignedIn(result.session);
      });
    });

    document.querySelectorAll(".club-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => showPanel(btn.getAttribute("data-panel")));
    });

    overviewTiles.addEventListener("click", (ev) => {
      const jump = ev.target.closest("[data-jump]");
      if (jump) showPanel(jump.getAttribute("data-jump"));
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
        session = CosAuth.unlinkProvider(provider);
        paintLinks();
        paintOverview();
        setStatus(linkStatus, provider + " disconnected.", "ok");
      }
    });

    document.getElementById("friendForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const input = document.getElementById("friendHandle");
      const handle = String(input.value || "")
        .trim()
        .replace(/\s+/g, "_")
        .slice(0, 40);
      if (!/^[A-Za-z0-9_\-.]{2,40}$/.test(handle)) {
        setStatus(friendStatus, "Use 2–40 letters, numbers, _ . -", "err");
        return;
      }
      const friends = getFriends();
      if (friends.some((f) => f.handle.toLowerCase() === handle.toLowerCase())) {
        setStatus(friendStatus, "Already on your list.", "err");
        return;
      }
      friends.unshift({
        handle,
        at: new Date().toLocaleString("en-US", { timeZone: "America/Denver" }),
      });
      saveJson(FRIENDS_KEY, friends.slice(0, 100));
      input.value = "";
      paintFriends();
      paintOverview();
      setStatus(friendStatus, "Added " + handle + ".", "ok");
    });

    friendList.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-unfriend]");
      if (!btn) return;
      const handle = btn.getAttribute("data-unfriend");
      saveJson(
        FRIENDS_KEY,
        getFriends().filter((f) => f.handle !== handle)
      );
      paintFriends();
      paintOverview();
      setStatus(friendStatus, "Removed " + handle + ".", "ok");
    });

    document.getElementById("settingsForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = String(document.getElementById("settingName").value || "").trim().slice(0, 48);
      const next = {
        displayName: name,
        publicFriends: document.getElementById("settingPublicFriends").checked,
        notifyDesk: document.getElementById("settingNotifyDesk").checked,
      };
      saveJson(SETTINGS_KEY, next);
      if (name && session) {
        session = CosAuth.setSession(Object.assign({}, session, { displayName: name }));
      }
      paintHeader();
      paintOverview();
      setStatus(document.getElementById("settingsStatus"), "Settings saved.", "ok");
    });

    function doSignOut() {
      CosAuth.clearSession();
      session = null;
      showSignedOut();
      setStatus(status, "Signed out of Live City Social.");
      history.replaceState(null, "", "/social/");
    }
    document.getElementById("signOut").addEventListener("click", doSignOut);
    document.getElementById("signOutSettings").addEventListener("click", doSignOut);

    window.addEventListener("hashchange", () => {
      if (!session) return;
      showPanel((location.hash || "#overview").replace(/^#/, "") || "overview");
    });
  }

  boot();
})();
