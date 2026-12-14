/* Live City Social — club hub on site chrome */
(function () {
  const FRIENDS_KEY = "cos.social.friends.v1";
  const SETTINGS_KEY = "cos.social.settings.v1";
  const SUB_DRAFT_KEY = "cos.submit.lastDraft.v1";

  const LINK_PROVIDERS = [
    { id: "google", label: "Google / Gmail", icon: "google" },
    { id: "youtube", label: "YouTube", icon: "youtube" },
    { id: "discord", label: "Discord", icon: "discord" },
    { id: "twitch", label: "Twitch", icon: "twitch" },
    { id: "tiktok", label: "TikTok", icon: "tiktok" },
  ];

  const els = {
    status: document.getElementById("status"),
    linkStatus: document.getElementById("linkStatus"),
    signedOut: document.getElementById("signedOut"),
    signedIn: document.getElementById("signedIn"),
    mastTitle: document.getElementById("mastTitle"),
    mastLede: document.getElementById("mastLede"),
    mastId: document.getElementById("mastId"),
    whoTitle: document.getElementById("whoTitle"),
    whoMeta: document.getElementById("whoMeta"),
    homeName: document.getElementById("homeName"),
    homeBlurb: document.getElementById("homeBlurb"),
    homeFriendCount: document.getElementById("homeFriendCount"),
    linkList: document.getElementById("linkList"),
    friendList: document.getElementById("friendList"),
    friendStatus: document.getElementById("friendStatus"),
    submissionList: document.getElementById("submissionList"),
    submissionHint: document.getElementById("submissionHint"),
  };

  let cfg = { auth: {} };
  let session = null;

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "social-status" + (kind ? " " + kind : "");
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
      { publicFriends: true, displayName: "" },
      loadJson(SETTINGS_KEY, {})
    );
  }

  function displayName() {
    const s = getSettings();
    return (s.displayName && s.displayName.trim()) ||
      (session && session.displayName) ||
      "Player";
  }

  function paintHeader() {
    if (!session) return;
    const name = displayName();
    const meta =
      (session.provider || "account") +
      (session.guest ? " · guest" : "") +
      " · Live City Social";
    // Brand mast stays brand — never swap the H1 for a personal name
    if (els.mastTitle) els.mastTitle.textContent = "Live City Social";
    if (els.mastLede)
      els.mastLede.textContent =
        "Friends, crew, submissions, linked apps, and settings — your Social home for Live City.";
    if (els.whoTitle) els.whoTitle.textContent = name;
    if (els.whoMeta) els.whoMeta.textContent = meta;
    if (els.mastId) els.mastId.hidden = false;
    if (els.homeName) els.homeName.textContent = name;
    if (els.homeBlurb) els.homeBlurb.textContent = meta;
    if (els.homeFriendCount) {
      const n = getFriends().length;
      const show = getSettings().publicFriends;
      els.homeFriendCount.textContent = show
        ? n + " on this device"
        : "List hidden in settings";
    }
  }

  function paintLinks() {
    if (!els.linkList || !session) return;
    const links = session.links || {};
    const ready = CosAuth.providerStatus(cfg);
    els.linkList.innerHTML = LINK_PROVIDERS.map((p) => {
      const row = links[p.id];
      const connected = !!(row && row.connected);
      const can = !!ready[p.id];
      const detail = connected
        ? esc(row.displayName || "Connected")
        : can
          ? "Not connected"
          : "Needs setup";
      const action = connected
        ? `<button type="button" class="btn-slim danger" data-unlink="${p.id}">Disconnect</button>`
        : `<button type="button" class="btn-slim" data-link="${p.id}" ${can ? "" : "disabled"}>Connect</button>`;
      const ico = p.icon
        ? `<img class="prov-ico" src="/media/social/${p.icon}.png" srcset="/media/social/${p.icon}.png 1x, /media/social/${p.icon}@2x.png 2x" width="28" height="28" alt="">`
        : `<span class="prov-ico ico-letter" aria-hidden="true">${esc(p.label.charAt(0))}</span>`;
      return (
        `<li>${ico}<span class="meta"><strong>${esc(p.label)}</strong><span>${detail}</span></span>${action}</li>`
      );
    }).join("");
  }

  function paintFriends() {
    if (!els.friendList) return;
    const friends = getFriends();
    if (!friends.length) {
      els.friendList.innerHTML =
        '<li><span class="meta"><strong>No friends yet</strong><span>Add a handle above</span></span></li>';
      return;
    }
    els.friendList.innerHTML = friends
      .map(
        (f) =>
          `<li><span class="meta"><strong>${esc(f.handle)}</strong><span>${esc(
            f.at || ""
          )}</span></span>` +
          `<button type="button" class="btn-slim danger" data-unfriend="${esc(
            f.handle
          )}">Remove</button></li>`
      )
      .join("");
  }

  function paintSubmissions() {
    if (!els.submissionList) return;
    const draft = loadJson(SUB_DRAFT_KEY, null);
    if (!draft || !(draft.note || draft.category)) {
      els.submissionList.innerHTML =
        '<li><span class="meta"><strong>No local drafts</strong><span>File a submission to send one to the Lab</span></span></li>';
      if (els.submissionHint)
        els.submissionHint.textContent =
          "Accepted packages go to Lab triage — they show here once Social sync is live.";
      return;
    }
    els.submissionList.innerHTML =
      `<li><span class="meta"><strong>${esc(
        draft.category || "tip"
      )}</strong><span>${esc((draft.note || "").slice(0, 140))}</span></span>` +
      `<a class="btn-slim" href="/submit/">Open</a></li>`;
    if (els.submissionHint)
      els.submissionHint.textContent = "Local draft on this browser.";
  }

  function showPanel(id) {
    const panel = id || "home";
    document.querySelectorAll("[data-panel-view]").forEach((el) => {
      el.hidden = el.getAttribute("data-panel-view") !== panel;
    });
    document.querySelectorAll(".social-rail button").forEach((btn) => {
      btn.setAttribute(
        "aria-current",
        btn.getAttribute("data-panel") === panel ? "page" : "false"
      );
    });
    if (location.hash !== "#" + panel) history.replaceState(null, "", "#" + panel);
    if (panel === "home") paintHeader();
    if (panel === "friends") paintFriends();
    if (panel === "submissions") paintSubmissions();
    if (panel === "connected") paintLinks();
    if (panel === "settings") {
      const s = getSettings();
      const name = document.getElementById("settingName");
      const pub = document.getElementById("settingPublicFriends");
      if (name) name.value = s.displayName || (session && session.displayName) || "";
      if (pub) pub.checked = !!s.publicFriends;
    }
  }

  function showSignedIn(next) {
    session = next;
    els.signedOut.hidden = true;
    els.signedIn.hidden = false;
    document.body.classList.remove("is-signed-out");
    document.body.classList.add("is-signed-in");
    paintHeader();
    paintLinks();
    paintFriends();
    paintSubmissions();
    const hash = (location.hash || "#home").replace(/^#/, "") || "home";
    showPanel(hash);
  }

  function showSignedOut(opts) {
    session = null;
    els.signedIn.hidden = true;
    els.signedOut.hidden = false;
    document.body.classList.add("is-signed-out");
    document.body.classList.remove("is-signed-in");
    if (els.mastId) els.mastId.hidden = true;
    if (els.mastTitle) els.mastTitle.textContent = "Your place in the city";
    if (els.mastLede)
      els.mastLede.textContent =
        "Sign in for friends, crew, submissions, linked apps, and settings.";
    const resume = document.getElementById("resumeSession");
    if (resume) {
      const saved = opts && opts.saved;
      if (saved && saved.displayName) {
        resume.hidden = false;
        resume.textContent =
          "Continue as " + saved.displayName + " (saved on this browser)";
        resume.dataset.resume = "1";
      } else {
        resume.hidden = true;
        delete resume.dataset.resume;
      }
    }
  }

  async function boot() {
    try {
      cfg = await CosAuth.loadConfig();
    } catch (e) {
      setStatus(els.status, "Social config offline.", "err");
    }

    const ready = CosAuth.providerStatus(cfg);
    document.querySelectorAll(".auth-btn[data-provider]").forEach((btn) => {
      const p = btn.getAttribute("data-provider");
      const on = !!ready[p];
      btn.classList.toggle("ready", on);
      btn.title = on ? "Ready" : "Needs setup";
    });

    // Enter hub after OAuth handoff / fresh session. Stale sessions only get Continue.
    const q = new URLSearchParams(location.search);
    const h = location.hash || "";
    let handoff = null;
    try {
      handoff = JSON.parse(sessionStorage.getItem("cos.social.handoff") || "null");
    } catch (_) {
      handoff = null;
    }
    const fromCallback =
      q.get("enter") === "1" ||
      !!handoff ||
      (() => {
        try {
          return sessionStorage.getItem("cos.social.enter") === "1";
        } catch {
          return false;
        }
      })();
    const oauthReturn =
      q.has("code") ||
      h.includes("access_token") ||
      h.includes("error=");
    let justAuthed = null;
    if (oauthReturn) justAuthed = await CosAuth.finishOAuthFromHash();
    if (handoff && handoff.provider) {
      try {
        CosAuth.setSession(handoff);
      } catch (_) {}
    }
    const saved = await CosAuth.verifiedSession();
    function recentlyAuthed(s) {
      if (!s || s.guest || !s.at) return false;
      const t = Date.parse(s.at);
      return Number.isFinite(t) && Date.now() - t < 10 * 60 * 1000;
    }
    const next = (justAuthed && justAuthed.session) || handoff || saved;
    const enterHub =
      (justAuthed && justAuthed.ok) ||
      fromCallback ||
      recentlyAuthed(saved) ||
      recentlyAuthed(handoff);
    if (enterHub && next) {
      try {
        sessionStorage.removeItem("cos.social.enter");
        sessionStorage.removeItem("cos.social.handoff");
      } catch (_) {}
      history.replaceState(null, "", "/social/#home");
      showSignedIn(next);
    } else {
      if (justAuthed && !justAuthed.ok && justAuthed.reason)
        setStatus(els.status, justAuthed.reason, "err");
      else if (fromCallback && !next)
        setStatus(
          els.status,
          "Sign-in didn’t stick. Try Google again (one tab only).",
          "err"
        );
      showSignedOut({ saved: saved || null });
    }

    document.querySelectorAll("#signedOut [data-provider]").forEach((el) => {
      el.addEventListener("click", async () => {
        const provider = el.getAttribute("data-provider");
        setStatus(els.status, "Opening " + provider + "…");
        const result = await CosAuth.start(provider, { mode: "signin" });
        if (!result.ok) {
          setStatus(els.status, result.reason || "Could not start login.", "err");
          return;
        }
        if (result.session) showSignedIn(result.session);
      });
    });

    const resumeBtn = document.getElementById("resumeSession");
    if (resumeBtn) {
      resumeBtn.addEventListener("click", async () => {
        const again = await CosAuth.verifiedSession();
        if (again) showSignedIn(again);
        else {
          showSignedOut({ saved: null });
          setStatus(els.status, "Saved session expired — sign in again.", "err");
        }
      });
    }

    document.querySelectorAll(".social-rail button").forEach((btn) => {
      btn.addEventListener("click", () => showPanel(btn.getAttribute("data-panel")));
    });

    document.getElementById("homeQuick").addEventListener("click", (ev) => {
      const a = ev.target.closest('a[href^="#"]');
      if (!a) return;
      ev.preventDefault();
      showPanel(a.getAttribute("href").slice(1));
    });

    els.linkList.addEventListener("click", async (ev) => {
      const linkBtn = ev.target.closest("[data-link]");
      const unlinkBtn = ev.target.closest("[data-unlink]");
      if (linkBtn) {
        const provider = linkBtn.getAttribute("data-link");
        setStatus(els.linkStatus, "Connecting " + provider + "…");
        const result = await CosAuth.start(provider, { mode: "link" });
        if (!result.ok)
          setStatus(els.linkStatus, result.reason || "Could not connect.", "err");
        return;
      }
      if (unlinkBtn) {
        session = CosAuth.unlinkProvider(unlinkBtn.getAttribute("data-unlink"));
        paintLinks();
        setStatus(els.linkStatus, "Disconnected.", "ok");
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
        setStatus(els.friendStatus, "Use 2–40 letters, numbers, _ . -", "err");
        return;
      }
      const friends = getFriends();
      if (friends.some((f) => f.handle.toLowerCase() === handle.toLowerCase())) {
        setStatus(els.friendStatus, "Already on your list.", "err");
        return;
      }
      friends.unshift({
        handle,
        at: new Date().toLocaleString("en-US", { timeZone: "America/Denver" }),
      });
      saveJson(FRIENDS_KEY, friends.slice(0, 100));
      input.value = "";
      paintFriends();
      paintHeader();
      setStatus(els.friendStatus, "Added " + handle + ".", "ok");
    });

    els.friendList.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-unfriend]");
      if (!btn) return;
      const handle = btn.getAttribute("data-unfriend");
      saveJson(
        FRIENDS_KEY,
        getFriends().filter((f) => f.handle !== handle)
      );
      paintFriends();
      paintHeader();
      setStatus(els.friendStatus, "Removed " + handle + ".", "ok");
    });

    document.getElementById("settingsForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = String(document.getElementById("settingName").value || "")
        .trim()
        .slice(0, 48);
      saveJson(SETTINGS_KEY, {
        displayName: name,
        publicFriends: document.getElementById("settingPublicFriends").checked,
      });
      if (name && session) {
        session = CosAuth.setSession(Object.assign({}, session, { displayName: name }));
      }
      paintHeader();
      setStatus(document.getElementById("settingsStatus"), "Saved.", "ok");
    });

    function doSignOut() {
      CosAuth.clearSession();
      showSignedOut({ saved: null });
      setStatus(els.status, "Signed out.");
      history.replaceState(null, "", "/social/");
    }
    document.getElementById("signOut").addEventListener("click", doSignOut);
    document.getElementById("signOutSettings").addEventListener("click", doSignOut);

    window.addEventListener("hashchange", () => {
      if (!session) return;
      showPanel((location.hash || "#home").replace(/^#/, "") || "home");
    });
  }

  boot();
})();
