/* World naming poll — Job 17 Worker+D1 (workers.dev; CORS site origin only). */
(function () {
  const API_BASE = "https://cos-name-poll.swanky-sauroposeidon.workers.dev/api/poll";
  const CLOSE_FALLBACK = "2026-12-19T23:59:00-07:00";
  const PREVIEW = false;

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
    const closeAt = Date.parse(status.closesAt || CLOSE_FALLBACK);
    const openAt = Date.parse(status.opensAt || 0);
    const now = Date.now();
    const windowOpen = !!status.open && now >= openAt && now <= closeAt;
    const tally = status.tally || {};

    const clock = $("#pollClock");
    if (clock) {
      clock.textContent =
        "Closes " +
        new Date(closeAt).toLocaleString(undefined, {
          timeZone: "America/Denver",
          dateStyle: "medium",
          timeStyle: "short",
        }) +
        " (America/Denver) · " +
        formatCountdown(closeAt - now);
    }

    const authNote = $("#pollAuth");
    if (authNote) {
      authNote.textContent = windowOpen
        ? "Signed-in vote: Google, Discord, Twitch, or TikTok (TikTok needs Live City Social + auth host)."
        : status.reason === "closed"
          ? "Voting is closed."
          : "Voting opens soon.";
    }

    const totalEl = $("#pollTotal");
    if (totalEl) {
      const n = tallyTotal(tally);
      totalEl.textContent = n ? n + " vote" + (n === 1 ? "" : "s") : "No votes yet";
    }

    const list = $("#pollList");
    if (!list) return;
    list.innerHTML = "";
    const options = status.options || [];
    const ranked = options.slice().sort((a, b) => (tally[b.id] || 0) - (tally[a.id] || 0));
    ranked.forEach((opt, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "name-option";
      row.dataset.id = opt.id;
      row.disabled = !windowOpen;
      if (!windowOpen) row.setAttribute("aria-disabled", "true");
      const count = tally[opt.id] || 0;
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

  async function boot() {
    let status;
    try {
      status = await fetchStatus();
    } catch (e) {
      status = {
        open: false,
        reason: "offline",
        opensAt: "2026-12-14T21:45:00-07:00",
        closesAt: CLOSE_FALLBACK,
        options: [],
        tally: {},
      };
      toast("Poll API offline — try again shortly.", "err");
    }
    render(status);
    setInterval(async () => {
      try {
        render(await fetchStatus());
      } catch {
        /* keep last */
      }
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

  void PREVIEW;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
