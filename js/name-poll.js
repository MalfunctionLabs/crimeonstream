/* World naming poll — Job 17 Worker+D1 (workers.dev; CORS site origin only).
   2026-12-16 (UserSubmit): opens Fri Dec 19 12:00 AM, runs 7 days, closes Thu Dec 25 11:59 PM America/Denver.
   The schedule in /name/poll.json is the page's source of truth: voting is only offered when the schedule says
   open AND the poll server says open, so a server still carrying old dates can never show "closed" or open early. */
(function () {
  const API_BASE = "https://cos-name-poll.swanky-sauroposeidon.workers.dev/api/poll";
  const OPEN_FALLBACK = "2026-12-19T00:00:00-07:00";
  const CLOSE_FALLBACK = "2026-12-25T23:59:00-07:00";
  let schedule = { opensAt: OPEN_FALLBACK, closesAt: CLOSE_FALLBACK };

  async function loadSchedule() {
    try {
      const res = await fetch("/name/poll.json?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) return;
      const p = await res.json();
      if (Date.parse(p.opensAt) && Date.parse(p.closesAt)) schedule = { opensAt: p.opensAt, closesAt: p.closesAt };
    } catch (e) { /* keep fallback */ }
  }

  function whenText(ms) {
    return new Date(ms).toLocaleString("en-US", {
      timeZone: "America/Denver", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    }) + " MT";
  }

  function $(sel) {
    return document.querySelector(sel);
  }

  function formatCountdown(ms) {
    if (ms <= 0) return "Closed";
    const s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return d + "d " + h + "h " + m + "m";
    return h + "h " + m + "m";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toast(msg, kind) {
    const el = $("#pollToast");
    if (!el) return;
    el.hidden = false;
    el.textContent = msg;
    el.className = "name-toast" + (kind ? " " + kind : "");
  }

  function optionLabel(opt) {
    return opt.name || opt.label || opt.id;
  }

  function tallyTotal(tally) {
    return Object.keys(tally || {}).reduce((n, k) => n + (tally[k] || 0), 0);
  }

  async function fetchStatus() {
    const res = await fetch(API_BASE + "/status?t=" + Date.now(), {
      cache: "no-store",
      credentials: "omit",
    });
    if (!res.ok) throw new Error("status " + res.status);
    return res.json();
  }

  /** Build vote/submit auth body from CosAuth session. */
  async function authBody() {
    const CosAuth = window.CosAuth;
    if (!CosAuth) return { error: "Sign in on Live City Social first." };
    const session = (await CosAuth.verifiedSession?.()) || CosAuth.getSession?.();
    if (!session || session.guest) return { error: "Sign in on Live City Social to vote." };

    if (session.provider === "tiktok" || session.links?.tiktok) {
      const r = await CosAuth.mintPollToken();
      if (!r.ok) {
        return {
          error:
            r.reason ||
            "TikTok poll token unavailable (auth tunnel must be up). Try Google, Discord, or Twitch.",
        };
      }
      return { provider: "tiktok", pollToken: r.token };
    }

    const provider = session.provider;
    const accessToken = session.accessToken || session.token || session.oauthAccessToken;
    if (["google", "discord", "twitch"].includes(provider) && accessToken) {
      return { provider, accessToken };
    }
    return {
      error:
        "Vote with Google, Discord, Twitch, or TikTok (TikTok needs the auth tunnel). Open Live City Social to sign in.",
    };
  }

  function render(status) {
    const closeAt = Date.parse(schedule.closesAt);
    const openAt = Date.parse(schedule.opensAt);
    const now = Date.now();
    const phase = now < openAt ? "before" : now > closeAt ? "after" : "open";
    const serverReady = status.reason !== "offline" && !!status.open;
    const windowOpen = phase === "open" && serverReady;
    const tally = status.tally || {};

    const clock = $("#pollClock");
    if (clock) {
      clock.textContent =
        phase === "before" ? "Voting opens " + whenText(openAt) + " · in " + formatCountdown(openAt - now)
        : phase === "open" ? "Voting closes " + whenText(closeAt) + " · " + formatCountdown(closeAt - now) + " left"
        : "Voting closed " + whenText(closeAt);
    }

    const authNote = $("#pollAuth");
    if (authNote) {
      authNote.textContent =
        phase === "before" ? "Voting opens " + whenText(openAt) + " and runs 7 days, until " + whenText(closeAt) + "."
        : phase === "after" ? "Voting is closed. The winning name will be announced on the site and in Discord."
        : windowOpen ? "Voting is open. Sign in with Google, Discord, Twitch or TikTok on Live City Social, then pick a name."
        : "Voting is open, but the poll server is not answering right now. Try again in a few minutes.";
    }

    const totalEl = $("#pollTotal");
    if (totalEl) {
      const n = tallyTotal(tally);
      totalEl.textContent = phase === "before" ? "" : n ? n + " vote" + (n === 1 ? "" : "s") : "No votes yet";
    }

    const list = $("#pollList");
    if (!list) return;
    list.innerHTML = "";
    const options = (status.options && status.options.length) ? status.options : FALLBACK_OPTIONS;
    const ranked = options.slice().sort((a, b) => (tally[b.id] || 0) - (tally[a.id] || 0));
    ranked.forEach((opt, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "name-option";
      row.dataset.id = opt.id;
      row.disabled = !windowOpen;
      if (!windowOpen) row.setAttribute("aria-disabled", "true");
      const count = phase === "before" ? "—" : tally[opt.id] || 0;
      row.innerHTML =
        '<span class="name-rank">' +
        String(i + 1).padStart(2, "0") +
        '</span><span class="name-label">' +
        escapeHtml(optionLabel(opt)) +
        '</span><span class="name-count">' +
        count +
        "</span>";
      if (windowOpen) {
        row.addEventListener("click", () => castVote(opt.id));
      }
      list.appendChild(row);
    });

    const form = $("#nameForm");
    if (form) {
      form.querySelectorAll("input, button").forEach((el) => {
        el.disabled = !windowOpen;
      });
    }
  }

  async function castVote(choice) {
    toast("Sending vote…");
    const auth = await authBody();
    if (auth.error) {
      toast(auth.error, "err");
      return;
    }
    try {
      const res = await fetch(API_BASE + "/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({ ...auth, choice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast(data.error || "Vote failed (" + res.status + ")", "err");
        return;
      }
      toast("Vote recorded for " + choice + ".", "ok");
      const status = await fetchStatus();
      render(status);
    } catch (e) {
      toast("Vote failed (network).", "err");
    }
  }

  async function submitName(name) {
    toast("Submitting…");
    const auth = await authBody();
    if (auth.error) {
      toast(auth.error, "err");
      return;
    }
    try {
      const res = await fetch(API_BASE + "/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({ ...auth, name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast(data.error || "Submit failed (" + res.status + ")", "err");
        return;
      }
      toast("Submitted — pending moderation. Voting for " + data.id + "…", "ok");
      await castVote(data.id);
    } catch (e) {
      toast("Submit failed (network).", "err");
    }
  }

  const FALLBACK_OPTIONS = [
    { id: "san-veyra", name: "San Veyra" }, { id: "redhaven", name: "Redhaven" },
    { id: "calder-bay", name: "Calder Bay" }, { id: "sierra-vale", name: "Sierra Vale" },
    { id: "blackridge", name: "Blackridge" }, { id: "grand-meridian", name: "Grand Meridian" },
  ];

  async function boot() {
    await loadSchedule();
    let status;
    try {
      status = await fetchStatus();
    } catch (e) {
      status = {
        open: false,
        reason: "offline",
        options: [],
        tally: {},
      };
    }
    render(status);
    setInterval(async () => {
      try {
        status = await fetchStatus();
      } catch {
        /* keep last */
      }
      render(status);
    }, 30000);

    const form = $("#nameForm");
    if (form) {
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const input = $("#nameSubmit");
        const name = (input && input.value) || "";
        submitName(name);
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
