(function () {
  const ADSENSE_CLIENT = "ca-pub-7273535826340846";
  const path = (location.pathname.replace(/\/+$/, "") || "/").toLowerCase();
  // No ads on hidden overlays or on utility screens without site content (sign-in return, in-launcher play screen): AdSense policy.
  const hideAds = path.indexOf("/ml-cos/") === 0 || path === "/launcher/play" || path === "/launcher/callback";

  document.querySelectorAll(".nav a").forEach((a) => {
    const href = (a.getAttribute("href") || "").replace(/\/+$/, "") || "/";
    const abs = href.startsWith("http") ? href : href;
    const target = abs === "/" || abs === "" ? "/" : abs.toLowerCase();
    if (path === target || (target !== "/" && path.endsWith(target))) {
      a.setAttribute("aria-current", "page");
    }
  });

  // Copyright + trademark line on every public footer — never remove Terms/Privacy
  const COPY_MARK = "© 2026 Malfunction Labs · Crime on Stream™ · Live City™";
  // Public footers (.foot) and launcher portal foot (.launch-foot)
  document.querySelectorAll(".foot, .launch-foot").forEach((foot) => {
    if (!/©\s*2026\s*Malfunction Labs/.test(foot.textContent) || !/Crime on Stream™/.test(foot.textContent)) {
      const lead = document.createElement("span");
      lead.className = "copy-mark";
      lead.textContent = COPY_MARK + " · ";
      foot.prepend(lead);
    }
    const html = foot.innerHTML;
    const hasTerms = /\/terms\//i.test(html);
    const hasPrivacy = /\/privacy\//i.test(html);
    if (!hasTerms || !hasPrivacy) {
      if (!hasTerms) {
        foot.append(document.createTextNode(" · "));
        const terms = document.createElement("a");
        terms.href = "/terms/";
        terms.textContent = "Terms";
        foot.append(terms);
      }
      if (!hasPrivacy) {
        foot.append(document.createTextNode(" · "));
        const privacy = document.createElement("a");
        privacy.href = "/privacy/";
        privacy.textContent = "Privacy";
        foot.append(privacy);
      }
    }
    // About / Contact / FAQ on every public footer (AdSense reviewers look for them)
    [["/about/", "About"], ["/contact/", "Contact"], ["/faq/", "FAQ"]].forEach(([href, text]) => {
      if (foot.querySelector('a[href="' + href + '"]')) return;
      foot.append(document.createTextNode(" · "));
      const a = document.createElement("a");
      a.href = href;
      a.textContent = text;
      foot.append(a);
    });
    foot.dataset.legal = "1";
  });

  // Google AdSense (Malfunction Labs publisher) — Auto ads on public pages
  if (!hideAds) {
    if (!document.querySelector('meta[name="google-adsense-account"]')) {
      const meta = document.createElement("meta");
      meta.name = "google-adsense-account";
      meta.content = ADSENSE_CLIENT;
      document.head.appendChild(meta);
    }
    if (!document.querySelector('script[src*="adsbygoogle.js"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADSENSE_CLIENT;
      s.crossOrigin = "anonymous";
      document.head.appendChild(s);
    }
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
  }

  const desk = document.getElementById("deskList");
  const deskSub = document.getElementById("deskSub");
  const playCta = document.getElementById("playCta");
  const shipList = document.getElementById("shipList");

  function renderDesk(state) {
    if (!desk) return;
    const sl = state.swarmlink || {};
    const studio = state.studio || {};
    if (playCta && studio.playUrl) playCta.href = studio.playUrl;
    if (deskSub) {
      deskSub.textContent =
        (studio.focusLabel || "Live City") +
        " · queue " +
        (sl.queue != null ? sl.queue : 0) +
        (sl.activeSeat ? " · " + sl.activeSeat + " " + (sl.activeStatus || "") : "");
    }
    const tickets = sl.tickets || [];
    desk.innerHTML = tickets.length
      ? tickets
          .map(
            (t) =>
              '<div class="desk-row">' +
              '<div class="seat">' +
              esc(t.command) +
              "</div>" +
              '<div class="txt">' +
              esc(t.text) +
              '<span class="who">' +
              esc(t.from) +
              " → " +
              esc(t.seat) +
              "</span></div>" +
              '<span class="pill ' +
              esc((t.state || "queued").toLowerCase()) +
              '">' +
              esc(t.state || "queued") +
              "</span></div>"
          )
          .join("")
      : '<p class="status" style="margin:0">City desk quiet. Be first with !idea in chat.</p>';
  }

  function renderShips(data) {
    if (!shipList) return;
    const ships = (data && data.ships) || [];
    shipList.innerHTML = ships.length
      ? ships
          .map(
            (s) =>
              '<div class="ship">' +
              '<div class="when">' +
              esc(s.at) +
              (s.credit ? " · " + esc(s.credit) : "") +
              "</div>" +
              "<div><div class=\"ver\">" +
              esc(s.game) +
              " · " +
              esc(s.version) +
              "</div><p>" +
              esc(s.notes) +
              "</p>" +
              (s.playUrl ? '<p><a href="' + esc(s.playUrl) + '">Play</a></p>' : "") +
              "</div></div>"
          )
          .join("")
      : '<p class="status" style="margin:0">No verified Live City release yet.</p>';
  }

  if (desk && globalThis.LiveStudio) {
    LiveStudio.poll(async () => {
      renderDesk(await LiveStudio.getJson(LiveStudio.STATE_URL));
    }, 5000);
  }
  if (shipList && globalThis.LiveStudio) {
    // Releases come from the same feed the launcher and Discord read, so publishing a build's news card updates this page.
    LiveStudio.poll(async () => {
      try {
        const news = await LiveStudio.getJson("https://updates.malfunctionlabs.com/cos/news.json");
        renderShips({ ships: (news.items || []).map((n) => ({ at: n.date, game: "Crime on Stream", version: n.title, notes: n.body || n.summary || "" })) });
      } catch (e) {
        shipList.innerHTML = '<p class="status" style="margin:0">Bulletin offline.</p>';
      }
    }, 60000);
  }

  const choices = document.getElementById("choices");
  const outcome = document.getElementById("outcome");
  if (choices && outcome) {
    const options = [
      ["A / Night diner", "If A wins, the pier gets a night shift and a delivery route. The garage waits for another lot."],
      ["B / Repair garage", "If B wins, the pier gets a repair bay and tow jobs. The diner moves to the next site shortlist."],
    ];
    options.forEach(([name, line], i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.setAttribute("aria-pressed", "false");
      b.onclick = () => {
        [...choices.children].forEach((t) => t.setAttribute("aria-pressed", String(t === b)));
        outcome.textContent = line;
      };
      choices.append(b);
      if (!i) b.click();
    });
  }

  const find = document.getElementById("find");
  const names = document.getElementById("names");
  if (find && names) {
    const sample = ["ArcLamp", "DockFox", "NightBus", "PierSeven", "RainCheck", "Westbound"];
    const draw = () => {
      const q = find.value.toLowerCase().trim();
      const hits = sample.filter((n) => n.toLowerCase().includes(q));
      names.replaceChildren(
        ...(hits.length ? hits : ["No sample names match. Try a shorter search."]).map((n) => {
          const li = document.createElement("li");
          li.textContent = n;
          return li;
        })
      );
    };
    find.oninput = draw;
    draw();
  }

  const steps = document.getElementById("steps");
  const detail = document.getElementById("detail");
  if (steps && detail) {
    const flow = [
      ["Heard", "The suggestion has a ticket. Matching pitches share credit."],
      ["Reviewed", "The lot is available. Chat picked a direction in the sample vote."],
      ["Queued", "Next after the pier road repair."],
      ["Building", "World team is fitting the space and testing the route."],
      ["Testing", "A hold at reconnect — spawn point under review."],
      ["Ready", "Checks passed. Waiting for the release window."],
      ["Shipped", "Opening night. See Updates for the bulletin."],
    ];
    flow.forEach(([name, line], i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.setAttribute("aria-pressed", "false");
      b.onclick = () => {
        [...steps.children].forEach((t) => t.setAttribute("aria-pressed", String(t === b)));
        detail.textContent = line;
      };
      steps.append(b);
      if (!i) b.click();
    });
  }
})();
