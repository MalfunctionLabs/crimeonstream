/* Crime Hub profile (UserSubmit 2026-12-19): Booking No., profile name = in-game name, friend code.
   Talks to the city server's /profile/* with the x-cos-session header from CosAuth.citySession(). */
(function () {
  const CITY = "https://city.crimeonstream.live";
  const $ = (id) => document.getElementById(id);
  let profile = null, checkTimer = 0, loading = false;

  function say(msg, kind) {
    const el = $("profStatus");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "social-status" + (kind ? " " + kind : "");
  }

  async function call(path, body) {
    const token = await window.CosAuth.citySession();
    if (!token) { const e = Error("no_session"); e.code = "no_session"; throw e; }
    const res = await fetch(CITY + path, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "x-cos-session": token },
      body: JSON.stringify(body || {}), signal: AbortSignal.timeout(10000),
    });
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!data) { const e = Error("offline"); e.code = "offline"; throw e; }
    return data;
  }

  const WHY = { length: "3 to 24 characters.", characters: "Letters, numbers, spaces and _ only.",
    reserved: "That name is reserved.", words: "That name isn't allowed." };
  function why(r) {
    if (r.error === "name_taken") return "That name is taken.";
    if (r.error === "bad_name") return WHY[r.why] || "That name isn't allowed.";
    if (r.error === "rename_too_soon") return "You can change it again on " + new Date(r.next_rename_at).toLocaleDateString() + ".";
    return "Couldn't save that name.";
  }

  function paint() {
    if (!profile) return;
    $("profBooking").textContent = profile.mugshot_no || String(profile.booking_no || "").padStart(6, "0");
    $("profFriend").textContent = profile.friend_code || "-";
    $("profDev").hidden = !profile.dev;
    $("profBookingLabel").textContent = profile.dev ? "Studio No." : "Booking No.";
    const n = $("profName");
    if (document.activeElement !== n) n.value = profile.name || "";
    $("profNameHint").textContent = profile.can_rename
      ? "3 to 24 letters, numbers, spaces or _. You can change it once every 30 days."
      : "Next change: " + new Date(profile.next_rename_at).toLocaleDateString() + " (capital letters can change any time).";
  }

  async function load() {
    if (loading || !$("crimeProfile")) return;
    loading = true;
    say("Loading your profile…");
    try {
      const s = window.CosAuth.getSession && window.CosAuth.getSession();
      const r = await call("/profile/get", { platform_name: (s && s.displayName) || undefined });
      if (!r.ok) throw Object.assign(Error(r.error), { code: r.error });
      profile = r.profile;
      paint();
      say("");
      loadChars(); loadFriends();
      const st = (window.CosAuth.linkStatus && window.CosAuth.linkStatus()) || {};
      const names = { twitch: "Twitch", discord: "Discord", google: "Google", youtube: "YouTube" };
      const good = Object.keys(st).filter((k) => st[k] === "ok").map((k) => names[k] || k);
      const stale = Object.keys(st).filter((k) => st[k] === "token").map((k) => names[k] || k);
      const taken = Object.keys(st).filter((k) => st[k] === "linked_elsewhere").map((k) => names[k] || k);
      const bits = [];
      if (good.length) bits.push("Linked to this player: " + good.join(", ") + ".");
      if (stale.length) bits.push("Reconnect " + stale.join(", ") + " in Linked apps to tie it to this player.");
      if (taken.length) bits.push(taken.join(", ") + " is already tied to another player.");
      if (bits.length) say(bits.join(" "), stale.length || taken.length ? "err" : "ok");
    } catch (e) {
      if (e.code === "no_session") say("Sign in again to load your profile (your sign-in has expired).", "err");
      else say("The profile service is offline right now. Try again soon.", "err");
    } finally { loading = false; }
  }

  // ---- characters (slot A-E, mugshot 000042-B) ----
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  async function loadChars() {
    const ul = $("charList"); if (!ul) return;
    try {
      const r = await call("/characters/list", {});
      const list = (r.ok && (r.characters || (r.profile && r.profile.characters))) || [];
      const active = r.active_char || (profile && profile.active_char);
      ul.innerHTML = list.length ? list.map((c) =>
        '<li><span class="mug">' + esc(c.mugshot_no || c.slot) + '</span> <strong>' + esc(c.name) + '</strong>' +
        (c.char_id === active ? ' <em>playing</em>' : ' <button type="button" class="btn-slim" data-sel="' + esc(c.char_id) + '">Play as</button>') +
        ' <button type="button" class="btn-slim danger" data-del="' + esc(c.char_id) + '">Delete</button></li>').join("")
        : '<li class="quiet">No characters yet.</li>';
      $("charForm").hidden = list.length >= 5;
    } catch (_) { ul.innerHTML = '<li class="quiet">Characters are offline right now.</li>'; }
  }
  async function loadFriends() {
    const ul = $("cityFriendList"); if (!ul) return;
    try {
      const r = await call("/friends/list", {});
      if (!r.ok) throw Error(r.error);
      const row = (f, extra) => '<li><span class="mug">' + esc(f.mugshot_no || f.friend_code) + '</span> <strong>' + esc(f.name) + '</strong>' +
        (f.dev ? ' <em class="dev-badge">DEV</em>' : '') + (f.playing_as ? ' <span class="quiet">playing as ' + esc(f.playing_as) + '</span>' : '') + extra + '</li>';
      const html = []
        .concat((r.incoming || []).map((f) => row(f, ' <button type="button" class="btn-slim" data-acc="' + esc(f.friend_code) + '">Accept</button>')))
        .concat((r.friends || []).map((f) => row(f, ' <button type="button" class="btn-slim danger" data-rem="' + esc(f.friend_code) + '">Remove</button>')))
        .concat((r.outgoing || []).map((f) => row(f, ' <span class="quiet">request sent</span>')));
      ul.innerHTML = html.length ? html.join("") : '<li class="quiet">No friends yet. Share your Booking No.</li>';
    } catch (_) { ul.innerHTML = '<li class="quiet">Friends are offline right now.</li>'; }
  }
  const FERR = { no_free_slot: "All 5 character slots are used.", no_character: "That character is gone.", bad_name: "That name isn't allowed.",
    not_found: "No player with that number or name.", self: "That's you." };
  async function act(path, body, after) {
    try { const r = await call(path, body); if (!r.ok) say(FERR[r.error] || why(r), "err"); else { say(""); after(); } }
    catch (_) { say("The profile service is offline right now. Try again soon.", "err"); }
  }

  function wire() {
    const form = $("profileForm"), name = $("profName");
    if (!form) return;
    name.addEventListener("input", () => {
      clearTimeout(checkTimer);
      const v = name.value.trim();
      if (!profile || v === profile.name) return say("");
      checkTimer = setTimeout(async () => {
        try { const r = await call("/profile/check", { name: v }); say(r.ok ? "Available." : why(r), r.ok ? "ok" : "err"); }
        catch (_) { /* typing check is optional */ }
      }, 400);
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = name.value.trim();
      if (!profile || v === profile.name) return;
      say("Saving…");
      try {
        const r = await call("/profile/rename", { name: v });
        if (r.ok) { profile = r.profile; paint(); say("Saved. Your in-game name is now " + profile.name + ".", "ok"); }
        else say(why(r), "err");
      } catch (_) { say("The profile service is offline right now. Try again soon.", "err"); }
    });
    $("profCopy").addEventListener("click", () => {
      if (profile && profile.friend_code && navigator.clipboard) navigator.clipboard.writeText(profile.friend_code).then(() => say("Friend code copied.", "ok"), () => {});
    });
    $("charForm").addEventListener("submit", (ev) => {
      ev.preventDefault(); const v = $("charName").value.trim(); if (!v) return;
      act("/characters/create", { name: v, look: {} }, () => { $("charName").value = ""; loadChars(); });
    });
    $("charList").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      if (b.dataset.sel) act("/characters/select", { char_id: b.dataset.sel }, loadChars);
      if (b.dataset.del && confirm("Delete this character? This can't be undone.")) act("/characters/delete", { char_id: b.dataset.del }, loadChars);
    });
    $("cityFriendForm").addEventListener("submit", (ev) => {
      ev.preventDefault(); const v = $("cityFriendCode").value.trim(); if (!v) return;
      const body = /\d/.test(v) ? { code: v } : { name: v };
      act("/friends/add", body, () => { $("cityFriendCode").value = ""; say("Friend request sent.", "ok"); loadFriends(); });
    });
    $("cityFriendList").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      if (b.dataset.acc) act("/friends/accept", { code: b.dataset.acc }, loadFriends);
      if (b.dataset.rem) act("/friends/remove", { code: b.dataset.rem }, loadFriends);
    });
    // load when the Settings tab is shown (and right away if it already is)
    document.querySelectorAll('.social-rail [data-panel="settings"]').forEach((b) => b.addEventListener("click", load));
    window.addEventListener("hashchange", () => { if (location.hash === "#settings") load(); });
    if (location.hash === "#settings") setTimeout(load, 600);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
})();
