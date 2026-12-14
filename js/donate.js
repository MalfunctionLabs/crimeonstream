/* Load donate/config.json and wire CTA + goal meter. */
(function () {
  const cfgUrl = "/donate/config.json";
  const titleEl = document.getElementById("donateTitle");
  const blurbEl = document.getElementById("donateBlurb");
  const goalEl = document.getElementById("donateGoal");
  const meterEl = document.getElementById("donateMeter");
  const fillEl = document.getElementById("donateFill");
  const ctaEl = document.getElementById("donateCta");
  const statusEl = document.getElementById("donateStatus");
  const thanksEl = document.getElementById("donateThanks");

  function esc(s) {
    return String(s == null ? "" : s).replace(/[<>&"]/g, (c) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c])
    );
  }

  function pickUrl(cfg) {
    const links = [cfg.stripePaymentLink, cfg.kofiUrl, cfg.paypalUrl].filter(
      (u) => typeof u === "string" && /^https:\/\//i.test(u.trim())
    );
    return links[0] || "";
  }

  const thanksParam = new URLSearchParams(location.search).get("thanks") === "1";

  fetch(cfgUrl + "?t=" + Date.now())
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((cfg) => {
      if (titleEl && cfg.title) titleEl.textContent = cfg.title;
      if (blurbEl && cfg.blurb) blurbEl.textContent = cfg.blurb;
      if (thanksEl && cfg.thanksNote) thanksEl.textContent = cfg.thanksNote;
      if (thanksParam && statusEl) {
        statusEl.setAttribute("data-ok", "1");
        statusEl.textContent = "Payment received — thank you for backing the workstation.";
      }

      const goal = Number(cfg.goalUsd) || 0;
      const raised = cfg.raisedUsd != null ? Number(cfg.raisedUsd) : null;
      if (goalEl) {
        goalEl.textContent =
          raised != null && goal > 0
            ? "$" +
              raised.toLocaleString("en-US") +
              " / $" +
              goal.toLocaleString("en-US") +
              " · " +
              (cfg.goalLabel || "goal")
            : goal > 0
              ? "Goal · $" + goal.toLocaleString("en-US") + " · " + (cfg.goalLabel || "")
              : cfg.goalLabel || "";
      }
      if (meterEl && fillEl && goal > 0 && raised != null) {
        meterEl.hidden = false;
        const pct = Math.max(0, Math.min(100, Math.round((raised / goal) * 100)));
        fillEl.style.width = pct + "%";
        fillEl.setAttribute("aria-valuenow", String(pct));
      }

      const url = pickUrl(cfg);
      const live = !!(cfg.enabled && url);
      if (ctaEl) {
        if (live) {
          ctaEl.href = url;
          ctaEl.removeAttribute("aria-disabled");
          ctaEl.classList.remove("is-disabled");
          ctaEl.textContent = "Donate to upgrade workstation";
        } else {
          ctaEl.href = "#";
          ctaEl.setAttribute("aria-disabled", "true");
          ctaEl.classList.add("is-disabled");
          ctaEl.textContent = "Donation link coming online";
          ctaEl.addEventListener("click", (e) => e.preventDefault());
        }
      }
      if (statusEl) {
        statusEl.textContent = live
          ? "Checkout opens in a new tab. Secure payment via your chosen provider."
          : "Owner: set stripePaymentLink (or kofiUrl / paypalUrl) in /donate/config.json and set enabled: true.";
      }
    })
    .catch(() => {
      if (statusEl) statusEl.textContent = "Could not load donate config.";
    });
})();
