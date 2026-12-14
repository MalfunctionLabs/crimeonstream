/* Load donate/config.json and wire CTA + goal meter. */
(function () {
  const cfgUrl = "/donate/config.json";
  const titleEl = document.getElementById("donateTitle");
  const blurbEl = document.getElementById("donateBlurb");
  const goalEl = document.getElementById("donateGoal");
  const meterEl = document.getElementById("donateMeter");
  const fillEl = document.getElementById("donateFill");
  const ctaEl = document.getElementById("donateCta");
  const paypalEl = document.getElementById("donatePaypal");
  const statusEl = document.getElementById("donateStatus");
  const thanksEl = document.getElementById("donateThanks");

  function httpsUrl(u) {
    return typeof u === "string" && /^https:\/\//i.test(u.trim()) ? u.trim() : "";
  }

  function setBtn(el, url, label) {
    if (!el) return false;
    if (url) {
      el.href = url;
      el.hidden = false;
      el.removeAttribute("aria-disabled");
      el.classList.remove("is-disabled");
      if (label) el.textContent = label;
      return true;
    }
    el.hidden = true;
    el.href = "#";
    el.setAttribute("aria-disabled", "true");
    el.classList.add("is-disabled");
    return false;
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

      const stripe = httpsUrl(cfg.stripePaymentLink);
      const paypal = httpsUrl(cfg.paypalUrl);
      const kofi = httpsUrl(cfg.kofiUrl);
      const enabled = !!cfg.enabled;

      let any = false;
      if (enabled && stripe) {
        any = setBtn(ctaEl, stripe, "Donate with card (Stripe)") || any;
      } else if (enabled && kofi && !stripe) {
        any = setBtn(ctaEl, kofi, "Donate to upgrade workstation") || any;
      } else if (enabled && paypal && !stripe && !kofi) {
        any = setBtn(ctaEl, paypal, "Donate with PayPal") || any;
      } else if (!enabled || (!stripe && !paypal && !kofi)) {
        setBtn(ctaEl, "", "");
        if (ctaEl) {
          ctaEl.hidden = false;
          ctaEl.textContent = "Donation link coming online";
          ctaEl.addEventListener("click", (e) => e.preventDefault());
        }
      }

      if (enabled && paypal && stripe) {
        any = setBtn(paypalEl, paypal, "PayPal") || any;
      } else if (enabled && paypal && !stripe) {
        setBtn(paypalEl, "", "");
      } else {
        setBtn(paypalEl, "", "");
      }

      if (statusEl && !thanksParam) {
        const bits = [];
        if (enabled && stripe) bits.push("Stripe");
        if (enabled && paypal) bits.push("PayPal");
        if (enabled && kofi) bits.push("Ko-fi");
        statusEl.textContent = bits.length
          ? "Checkout opens in a new tab · " + bits.join(" · ")
          : "Owner: set stripePaymentLink or paypalUrl in /donate/config.json and enabled: true.";
      }
    })
    .catch(() => {
      if (statusEl) statusEl.textContent = "Could not load donate config.";
    });
})();
