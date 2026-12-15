/* World naming poll — one changeable vote per signed-in account. */
(function () {
  const POLL_URL = "/name/poll.json";
  const STORE_KEY = "cos.worldname.poll.v1";
  const CLOSE_FALLBACK = "2026-12-19T23:59:00-07:00";

  function $(sel) {
    return document.querySelector(sel);
  }

  function accountKey(session) {
    if (!session || session.guest) return null;
    const links = session.links || {};
    const parts = [session.provider || "acct"];
    if (session.email) parts.push(session.email.toLowerCase());
    if (session.displayName) parts.push(session.displayName);
    for (const p of ["google", "discord", "twitch", "tiktok", "youtube"]) {
      const L = links[p];
      if (L && (L.id || L.openId || L.userId)) parts.push(p + ":" + (L.id || L.openId || L.userId));
    }
    return parts.join("|").slice(0, 240);
  }

  function loadLocal() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveLocal(data) {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  }

  function slug(label) {
    return String(label || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
  }

  function isOpen(poll) {
    const now = Date.now();
    const open = Date.parse(poll.opensAt || 0);
    const close = Date.parse(poll.closesAt || CLOSE_FALLBACK);
    return now >= open && now <= close;
  }

  function tally(poll, local) {
    const counts = {};
    (poll.candidates || []).forEach((c) => {
      counts[c.id] = 0;
    });
    (poll.submissions || []).forEach((s) => {
      if (s.eligible !== false) counts[s.id] = counts[s.id] || 0;
    });
    // Server-side votes object (when present)
    const votes = Object.assign({}, poll.votes || {});
    // Overlay this browser's account vote from local store
    const ak = accountKey(window.CosLauncherAuth && window.CosLauncherAuth.getSession());
    if (ak && local.vote && local.vote.choice) {
      votes[ak] = { choice: local.vote.choice, at: local.vote.at };
    }
    // Also merge all local peer tallies if we stored a cache of community votes
    Object.values(votes).forEach((v) => {
      if (v && v.choice && counts[v.choice] !== undefined) counts[v.choice] += 1;
      else if (v && v.choice) counts[v.choice] = (counts[v.choice] || 0) + 1;
    });
    // Include other accounts recorded in shared local aggregate (same device demos)
    const shared = local.sharedVotes || {};
    Object.keys(shared).forEach((key) => {
      if (votes[key]) return;
      const choice = shared[key];
      if (choice) counts[choice] = (counts[choice] || 0) + 1;
    });
    return counts;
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
      .filter((s) => s.eligible !== false)
      .forEach((s) => list.push({ ...s, kind: "community" }));
    return list;
  }

  function render(poll) {
    const local = loadLocal();
    const session = window.CosLauncherAuth && window.CosLauncherAuth.getSession();
    const ak = accountKey(session);
    const open = isOpen(poll);
    const closeAt = Date.parse(poll.closesAt || CLOSE_FALLBACK);
    const counts = tally(poll, local);
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 0;
    const myChoice = ak && local.vote && local.vote.account === ak ? local.vote.choice : null;

    const clock = $("#pollClock");
    if (clock) {
      if (open) {
        clock.textContent =
          "Closes " +
          new Date(closeAt).toLocaleString(undefined, {
            timeZone: "America/Denver",
            dateStyle: "medium",
            timeStyle: "short",
          }) +
          " (America/Denver) · " +
          formatCountdown(closeAt - Date.now());
      } else {
        const eligible = allOptions(poll).map((o) => o.id);
        const votes = Object.assign({}, poll.votes || {});
        const ak2 = accountKey(session);
        if (ak2 && local.vote && local.vote.choice) {
          votes[ak2] = { choice: local.vote.choice, at: local.vote.at };
        }
        const decision =
          window.CosNamePollTally && window.CosNamePollTally.decideWinner
            ? window.CosNamePollTally.decideWinner(votes, eligible)
            : null;
        const win = decision && decision.result ? labelFor(poll, decision.result) : "—";
        clock.textContent =
          "Poll closed · official world name: " + win + " (most votes; ties → first to final count)";
      }
    }

    const authNote = $("#pollAuth");
    if (authNote) {
      if (!session || session.guest) {
        authNote.innerHTML =
          'Sign in on <a href="/social/">Live City Social</a> to cast your one changeable vote.';
      } else {
        authNote.textContent =
          "Voting as " +
          (session.displayName || session.email || session.provider) +
          (myChoice ? " · your vote: " + labelFor(poll, myChoice) : " · no vote yet");
      }
    }

    const list = $("#pollList");
    if (!list) return;
    list.innerHTML = "";
    const options = allOptions(poll);
    const max = Math.max(1, ...Object.values(counts));

    options.forEach((opt, i) => {
      const n = counts[opt.id] || 0;
      const pct = total ? Math.round((n / total) * 100) : 0;
      const row = document.createElement("button");
      row.type = "button";
      row.className = "name-option" + (myChoice === opt.id ? " is-mine" : "");
      row.disabled = !open || !ak;
      row.setAttribute("data-id", opt.id);
      row.innerHTML =
        '<span class="name-rank">' +
        String(i + 1).padStart(2, "0") +
        '</span><span class="name-label">' +
        escapeHtml(opt.label) +
        (opt.kind === "community" ? ' <em class="name-tag">community</em>' : "") +
        '</span><span class="name-count">' +
        n +
        " · " +
        pct +
        '%</span><span class="name-bar" style="--w:' +
        (n / max) * 100 +
        '%"></span>';
      row.addEventListener("click", () => castVote(poll, opt.id));
      list.appendChild(row);
    });

    const totalEl = $("#pollTotal");
    if (totalEl) totalEl.textContent = total + " vote" + (total === 1 ? "" : "s");
  }

  function labelFor(poll, id) {
    const hit = allOptions(poll).find((o) => o.id === id);
    return hit ? hit.label : id;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function castVote(poll, choiceId) {
    const session = window.CosLauncherAuth && window.CosLauncherAuth.getSession();
    const ak = accountKey(session);
    if (!ak) {
      alert("Sign in on Live City Social first — one vote per account.");
      location.href = "/social/?next=/name/";
      return;
    }
    if (!isOpen(poll)) {
      alert("This poll is closed.");
      return;
    }
    const local = loadLocal();
    local.vote = { account: ak, choice: choiceId, at: new Date().toISOString() };
    local.sharedVotes = local.sharedVotes || {};
    local.sharedVotes[ak] = choiceId;
    // Persist into in-memory poll.votes for this page session
    poll.votes = poll.votes || {};
    poll.votes[ak] = { choice: choiceId, at: local.vote.at };
    saveLocal(local);
    // Best-effort: keep a public-looking tally blob for later server sync
    try {
      sessionStorage.setItem("cos.worldname.last", JSON.stringify({ id: choiceId, at: local.vote.at }));
    } catch (_) {}
    render(poll);
    const toast = $("#pollToast");
    if (toast) {
      toast.hidden = false;
      toast.textContent = "Vote saved — you can change it any time before close.";
      clearTimeout(toast._t);
      toast._t = setTimeout(() => {
        toast.hidden = true;
      }, 3200);
    }
  }

  function submitName(poll) {
    const input = $("#nameSubmit");
    const session = window.CosLauncherAuth && window.CosLauncherAuth.getSession();
    const ak = accountKey(session);
    if (!ak) {
      alert("Sign in to submit a name.");
      location.href = "/social/?next=/name/";
      return;
    }
    if (!isOpen(poll)) {
      alert("Submissions closed with the poll.");
      return;
    }
    const label = (input && input.value || "").trim().replace(/\s+/g, " ");
    if (label.length < 3 || label.length > 40) {
      alert("Name must be 3–40 characters.");
      return;
    }
    if (!/^[A-Za-z][A-Za-z0-9 '\-]+$/.test(label)) {
      alert("Use letters, numbers, spaces, apostrophes, or hyphens.");
      return;
    }
    const id = slug(label);
    if (!id) return;
    const exists = allOptions(poll).some(
      (o) => o.id === id || o.label.toLowerCase() === label.toLowerCase()
    );
    if (exists) {
      alert("That name is already on the ballot — cast a vote for it.");
      return;
    }
    // Held for moderation (WO2 sec. 2) — not shown on ballot until eligible:true
    const entry = {
      id,
      label,
      source: "community",
      eligible: false,
      held: true,
      by: ak.slice(0, 32),
      at: new Date().toISOString(),
    };
    poll.submissions = poll.submissions || [];
    poll.submissions.push(entry);
    const local = loadLocal();
    local.pendingSubmissions = local.pendingSubmissions || [];
    local.pendingSubmissions.push(entry);
    saveLocal(local);
    if (input) input.value = "";
    render(poll);
    const toast = $("#pollToast");
    if (toast) {
      toast.hidden = false;
      toast.textContent = "“" + label + "” submitted — held for moderation before it joins the ballot.";
      clearTimeout(toast._t);
      toast._t = setTimeout(() => {
        toast.hidden = true;
      }, 4200);
    }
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
        votes: {},
      };
    }
    // Merge held community submissions from this browser (not shown until eligible)
    const local = loadLocal();
    (local.pendingSubmissions || []).forEach((s) => {
      if (!(poll.submissions || []).some((x) => x.id === s.id)) {
        poll.submissions = poll.submissions || [];
        poll.submissions.push({
          id: s.id,
          label: s.label,
          source: "community",
          eligible: false,
          held: true,
        });
      }
    });

    render(poll);
    setInterval(() => render(poll), 30000);

    const form = $("#nameForm");
    if (form) {
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        submitName(poll);
      });
    }

    window.__cosNamePoll = poll;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
