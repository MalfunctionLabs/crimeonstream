/* World naming poll — PREVIEW until Worker is permanent on studio CF account (Lead Job 17). */
(function () {
  const POLL_URL = "/name/poll.json";
  const CLOSE_FALLBACK = "2026-12-19T23:59:00-07:00";
  const PREVIEW = true; // Lead: vote/submit off until permanent Worker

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

  function allOptions(poll) {
    const list = (poll.candidates || []).map((c) => ({ ...c, kind: "studio" }));
    (poll.submissions || [])
      .filter((s) => s.eligible === true)
      .forEach((s) => list.push({ ...s, kind: "community" }));
    return list;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function render(poll) {
    const closeAt = Date.parse(poll.closesAt || CLOSE_FALLBACK);
    const openAt = Date.parse(poll.opensAt || 0);
    const now = Date.now();
    const windowOpen = now >= openAt && now <= closeAt;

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
      authNote.textContent = "Voting opens soon. Votes will be counted on our server.";
    }

    const totalEl = $("#pollTotal");
    if (totalEl) totalEl.textContent = PREVIEW ? "Preview — not counting yet" : "";

    const list = $("#pollList");
    if (!list) return;
    list.innerHTML = "";
    allOptions(poll).forEach((opt, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "name-option";
      row.disabled = true;
      row.setAttribute("aria-disabled", "true");
      row.innerHTML =
        '<span class="name-rank">' +
        String(i + 1).padStart(2, "0") +
        '</span><span class="name-label">' +
        escapeHtml(opt.label) +
        (opt.kind === "community" ? ' <em class="name-tag">community</em>' : "") +
        '</span><span class="name-count">—</span>';
      list.appendChild(row);
    });

    const form = $("#nameForm");
    if (form) {
      form.querySelectorAll("input, button").forEach((el) => {
        el.disabled = true;
      });
    }

    const toast = $("#pollToast");
    if (toast && PREVIEW) {
      toast.hidden = false;
      toast.textContent = "Voting opens soon. Votes will be counted on our server.";
    }

    void windowOpen;
  }

  async function boot() {
    let poll;
    try {
      const res = await fetch(POLL_URL + "?t=" + Date.now(), { cache: "no-store" });
      if (!res.ok) throw new Error("poll " + res.status);
      poll = await res.json();
    } catch (e) {
      poll = {
        closesAt: CLOSE_FALLBACK,
        opensAt: "2026-12-14T00:00:00-07:00",
        candidates: [
          { id: "san-veyra", label: "San Veyra" },
          { id: "redhaven", label: "Redhaven" },
          { id: "calder-bay", label: "Calder Bay" },
          { id: "sierra-vale", label: "Sierra Vale" },
          { id: "blackridge", label: "Blackridge" },
          { id: "grand-meridian", label: "Grand Meridian" },
        ],
        submissions: [],
      };
    }
    render(poll);
    setInterval(() => render(poll), 30000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
