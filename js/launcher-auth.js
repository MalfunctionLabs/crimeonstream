/* Crime on Stream portal auth — OAuth sign-in + Social Club-style app links.
   Secrets never live here. Public client IDs only in /launcher/config.json. */
(function (global) {
  const SESSION_KEY = "cos.launcher.session.v1";
  const STATE_KEY = "cos.launcher.oauth.state";
  const TIKTOK_FLOW_KEY = "cos.tiktok.flow";
  const TIKTOK_SESSION_KEY = "cos.tiktok.session";
  const PROVIDERS = {
    google: { label: "Gmail / Google", kind: "oauth" },
    youtube: { label: "YouTube", kind: "oauth", via: "google" },
    email: { label: "Email", kind: "email" },
    discord: { label: "Discord", kind: "oauth" },
    twitch: { label: "Twitch", kind: "oauth" },
    tiktok: { label: "TikTok", kind: "oauth" },
  };

  function randomState() {
    const a = new Uint8Array(24);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function loadConfig() {
    const res = await fetch("/launcher/config.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("config " + res.status);
    return res.json();
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setSession(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function clearTikTokTokens() {
    sessionStorage.removeItem(TIKTOK_FLOW_KEY);
    sessionStorage.removeItem(TIKTOK_SESSION_KEY);
  }

  function clearSession() {
    if (getSession()?.links?.tiktok) tikPost("logout").catch(() => {});
    clearTikTokTokens();
    localStorage.removeItem(SESSION_KEY);
  }

  function redirectUri(cfg) {
    return (cfg.auth && cfg.auth.redirectUri) || location.origin + "/launcher/callback/";
  }

  function ensureLinks(session) {
    if (!session.links) session.links = {};
    return session;
  }

  function guestSession() {
    return setSession(
      ensureLinks({
        provider: "guest",
        displayName: "Guest",
        email: null,
        at: new Date().toISOString(),
        guest: true,
        links: {},
      })
    );
  }

  function linkProvider(provider, patch) {
    const session = ensureLinks(getSession() || guestSession());
    session.links[provider] = Object.assign(
      { connected: true, at: new Date().toISOString() },
      patch || {}
    );
    if (session.guest && patch && patch.displayName) {
      session.displayName = patch.displayName;
    }
    return setSession(session);
  }

  function unlinkProvider(provider) {
    if (provider === "tiktok") {
      tikPost("logout").catch(() => {});
      clearTikTokTokens();
    }
    const session = ensureLinks(getSession() || { links: {} });
    if (session.links) delete session.links[provider];
    return setSession(session);
  }

  function beginOAuthState(provider, mode) {
    const state = randomState();
    const payload = JSON.stringify({
      state,
      provider,
      mode: mode || "signin",
      at: Date.now(),
    });
    // sessionStorage + localStorage backup — some returns drop sessionStorage
    sessionStorage.setItem(STATE_KEY, payload);
    try {
      localStorage.setItem(STATE_KEY, payload);
    } catch (_) {}
    return state;
  }

  function readOAuthState() {
    try {
      const a = sessionStorage.getItem(STATE_KEY);
      if (a) return JSON.parse(a);
    } catch (_) {}
    try {
      const b = localStorage.getItem(STATE_KEY);
      if (b) return JSON.parse(b);
    } catch (_) {}
    return null;
  }

  function clearOAuthState() {
    sessionStorage.removeItem(STATE_KEY);
    try {
      localStorage.removeItem(STATE_KEY);
    } catch (_) {}
  }

  function markSocialEnter(session) {
    try {
      sessionStorage.setItem("cos.social.enter", "1");
      if (session)
        sessionStorage.setItem("cos.social.handoff", JSON.stringify(session));
    } catch (_) {}
  }

  function startGoogle(cfg, intent, mode) {
    const clientId = cfg.auth && cfg.auth.googleClientId;
    if (!clientId) return { ok: false, reason: "Add googleClientId in /launcher/config.json (Google Cloud OAuth Web client)." };
    const state = beginOAuthState(intent || "google", mode);
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", "openid email profile");
    u.searchParams.set("include_granted_scopes", "true");
    u.searchParams.set("state", state);
    u.searchParams.set("prompt", "select_account");
    location.href = u.toString();
    return { ok: true };
  }

  function startDiscord(cfg, mode) {
    const clientId = cfg.auth && cfg.auth.discordClientId;
    if (!clientId) return { ok: false, reason: "Add discordClientId in /launcher/config.json (Discord Developer Portal → OAuth2)." };
    const state = beginOAuthState("discord", mode);
    const u = new URL("https://discord.com/api/oauth2/authorize");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", "identify email");
    u.searchParams.set("state", state);
    location.href = u.toString();
    return { ok: true };
  }

  function startTwitch(cfg, mode) {
    const clientId = cfg.auth && cfg.auth.twitchClientId;
    if (!clientId) return { ok: false, reason: "Add twitchClientId in /launcher/config.json (Twitch Dev Console → Public client)." };
    const state = beginOAuthState("twitch", mode);
    const u = new URL("https://id.twitch.tv/oauth2/authorize");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", "user:read:email");
    u.searchParams.set("state", state);
    location.href = u.toString();
    return { ok: true };
  }

  function sandboxEnabled() {
    if (new URLSearchParams(location.search).get("tiktokSandbox") === "1")
      sessionStorage.setItem("cos.tiktok.test", "1");
    return sessionStorage.getItem("cos.tiktok.test") === "1";
  }

  function allowedAuthOrigin(origin) {
    try {
      const u = new URL(origin);
      return (
        u.protocol === "https:" &&
        (u.hostname === "auth.crimeonstream.live" ||
          u.hostname.endsWith(".trycloudflare.com") ||
          u.hostname.endsWith(".cfargotunnel.com") ||
          u.hostname.endsWith(".loca.lt"))
      );
    } catch {
      return false;
    }
  }

  function authBase(cfg) {
    if (sandboxEnabled()) {
      const q = new URLSearchParams(location.search).get("tiktokAuth");
      if (q && allowedAuthOrigin(q))
        sessionStorage.setItem("cos.tiktok.authBase", new URL(q).origin);
      const stored = sessionStorage.getItem("cos.tiktok.authBase");
      if (stored && allowedAuthOrigin(stored)) return stored.replace(/\/$/, "") + "/";
    }
    const fromCfg = cfg && cfg.auth && cfg.auth.tiktokAuthBase;
    const base = fromCfg && allowedAuthOrigin(fromCfg) ? fromCfg : "https://auth.crimeonstream.live";
    return String(base).replace(/\/$/, "") + "/";
  }

  async function tikPost(path, body = {}, cfg) {
    const payload = Object.assign({}, body);
    const flow = sessionStorage.getItem(TIKTOK_FLOW_KEY);
    const session = sessionStorage.getItem(TIKTOK_SESSION_KEY);
    // Body tokens: cross-site tunnel hosts block __Host- cookies from the portal.
    if (flow && payload.flow == null) payload.flow = flow;
    if (session && payload.session == null) payload.session = session;
    const res = await fetch(authBase(cfg) + path, {
      method: "POST", credentials: "include", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000), keepalive: path === "logout"
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const err = Error("TikTok unavailable");
      err.code = data && data.error;
      throw err;
    }
    return data;
  }

  async function verifiedSession() {
    const s = getSession();
    if (!s || !(s.provider === "tiktok" || s.links?.tiktok)) return s;
    try {
      const cfg = await loadConfig();
      const { displayName } = await tikPost("session", {}, cfg);
      if (s.provider === "tiktok") s.displayName = displayName;
      if (s.links?.tiktok) s.links.tiktok.displayName = displayName;
      return setSession(s);
    } catch {
      if (s.provider === "tiktok") return null;
      delete s.links.tiktok;
      return s;
    }
  }

  // A sign-in-server session for any platform (UserSubmit 2026-12-19: all four sign-ins count for the game).
  // TikTok makes one at sign-in. Twitch, Discord and Google hand their token to /verify, which checks it with the
  // platform (issued to our app, to whom) and makes the same kind of session. Returns true when one is held.
  const VERIFIABLE = { twitch: 1, discord: 1, google: 1 };
  // Linked apps are one game account: each app linked in the hub is tied, once, to the signed-in account.
  const LINK_SYNC_KEY = "cos.link.sync";
  function linkStatus() {
    try { return JSON.parse(sessionStorage.getItem(LINK_SYNC_KEY) || "{}"); } catch (_) { return {}; }
  }
  async function syncLinks() {
    const s = getSession();
    if (!s || !s.links) return;
    const done = linkStatus();
    const cfg = await loadConfig();
    for (const p of Object.keys(s.links)) {
      const l = s.links[p];
      if (p === s.provider || p === "tiktok" || done[p] === "ok" || !l || !l.accessToken) continue;
      if (!(p === "twitch" || p === "discord" || p === "google" || p === "youtube")) continue;
      try { await tikPost("link", { provider: p, token: l.accessToken }, cfg); done[p] = "ok"; }
      catch (e) { done[p] = (e && e.code) || "error"; }
    }
    sessionStorage.setItem(LINK_SYNC_KEY, JSON.stringify(done));
  }
  async function serverSession() {
    const ok = await serverSessionOnly();
    if (ok) { try { await syncLinks(); } catch (_) {} }
    return ok;
  }
  async function serverSessionOnly() {
    const s = getSession();
    if (!s) return false;
    if (s.provider === "tiktok" || (s.links && s.links.tiktok)) {
      const v = await verifiedSession();
      return !!(v && (v.provider === "tiktok" || (v.links && v.links.tiktok)));
    }
    if (!VERIFIABLE[s.provider] || !s.accessToken) return false;
    const cfg = await loadConfig();
    if (sessionStorage.getItem(TIKTOK_SESSION_KEY)) {
      try { await tikPost("session", {}, cfg); return true; } catch (_) { sessionStorage.removeItem(TIKTOK_SESSION_KEY); }
    }
    try {
      const data = await tikPost("verify", { provider: s.provider, token: s.accessToken }, cfg);
      if (!data || !data.session) return false;
      sessionStorage.setItem(TIKTOK_SESSION_KEY, data.session);
      sessionStorage.removeItem(CITY_KEY);
      return true;
    } catch (_) { return false; }
  }

  /** Mint 15-minute HMAC for naming poll (POST /poll/token). Needs TikTok session + auth tunnel. */
  async function mintPollToken() {
    const session = await verifiedSession();
    if (!session || !(session.provider === "tiktok" || session.links?.tiktok)) {
      return { ok: false, reason: "Sign in with TikTok on Crime Hub first." };
    }
    try {
      const cfg = await loadConfig();
      const data = await tikPost("poll/token", {}, cfg);
      if (!data || typeof data.token !== "string" || !data.token) {
        return { ok: false, reason: "Auth did not return a poll token (is the tunnel up?)." };
      }
      return { ok: true, token: data.token, exp: data.exp };
    } catch (e) {
      const code = e && e.code;
      if (code === "session") return { ok: false, reason: "TikTok session expired. Sign in again." };
      if (code === "poll_secret_unset")
        return { ok: false, reason: "POLL_TOKEN_SECRET unset on auth host." };
      return { ok: false, reason: "Could not mint poll token (auth host/tunnel)." };
    }
  }

  // A city session for the Crime Hub itself (profile, characters, friends), the same token the game gets:
  // /handoff/start -> one-time code -> /handoff, then /renew before it runs out. TikTok only until the auth
  // service also checks Twitch, Discord and Google. Kept in sessionStorage, never a cookie.
  const CITY_KEY = "cos.city.session";
  async function citySession() {
    if (!(await serverSession())) return null;
    let held = null;
    try { held = JSON.parse(sessionStorage.getItem(CITY_KEY) || "null"); } catch (_) { held = null; }
    if (held && held.token && held.expiresAt - Date.now() > 60000) return held.token;
    const cfg = await loadConfig();
    let got = null;
    if (held && held.refresh) {
      try { got = await tikPost("renew", { refresh: held.refresh }, cfg); } catch (_) { got = null; }
    }
    if (!got) {
      const start = await tikPost("handoff/start", {}, cfg);
      got = await tikPost("handoff", { code: start.code }, cfg);
    }
    if (!got || !got.token) return null;
    sessionStorage.setItem(CITY_KEY, JSON.stringify({ token: got.token, expiresAt: got.expiresAt, refresh: got.refresh }));
    return got.token;
  }

  /** Mint a one-time city handoff code (POST /handoff/start). Optional — play does not require sign-in. */
  async function startGameHandoff() {
    if (!(await serverSession())) {
      return { ok: false, reason: "no_session" };
    }
    try {
      const cfg = await loadConfig();
      const data = await tikPost("handoff/start", {}, cfg);
      if (!data || typeof data.code !== "string" || !data.code) {
        return { ok: false, reason: "Auth did not return a handoff code." };
      }
      return { ok: true, code: data.code };
    } catch (e) {
      const code = e && e.code;
      if (code === "session") return { ok: false, reason: "Your sign-in expired. Sign in again on the Crime Hub." };
      if (code === "city" || code === "city_unset")
        return { ok: false, reason: "City session issuer is offline (CITY_ISSUE_* on auth host)." };
      return { ok: false, reason: "Could not start linked handoff — opening as guest." };
    }
  }

  /** Open the Windows client via custom scheme. Code is optional (guest play). */
  function openGameWithCode(code) {
    if (code) {
      location.href = "crimeonstream://play?code=" + encodeURIComponent(String(code));
    } else {
      location.href = "crimeonstream://play";
    }
    return true;
  }

  /**
   * Open Live City. Sign-in is optional: with TikTok linked we mint a handoff code;
   * without it we still launch the client as guest.
   */
  async function playLiveCity() {
    const r = await startGameHandoff();
    if (r.ok && r.code) {
      openGameWithCode(r.code);
      return { ok: true, code: r.code, guest: false };
    }
    // Guest / no Social session — play anyway.
    openGameWithCode(null);
    return { ok: true, guest: true, note: r.reason && r.reason !== "no_session" ? r.reason : null };
  }

  async function startTikTok(cfg, mode) {
    try {
      clearTikTokTokens();
      const {clientKey, state, flow} = await tikPost("start", {}, cfg);
      if (flow) sessionStorage.setItem(TIKTOK_FLOW_KEY, flow);
      sessionStorage.setItem(STATE_KEY, JSON.stringify({state,provider:"tiktok",mode,flow,at:Date.now()}));
      const u = new URL("https://www.tiktok.com/v2/auth/authorize/");
      u.searchParams.set("client_key", clientKey);
      u.searchParams.set("redirect_uri", redirectUri(cfg));
      u.searchParams.set("response_type", "code");
      u.searchParams.set("scope", "user.info.basic");
      u.searchParams.set("state", state);
      // Always show TikTok auth UI (needed to re-pick / switch sandbox target user)
      u.searchParams.set("disable_auto_auth", "1");
      location.href = u.toString();
      return { ok: true };
    } catch {
      return {ok:false, reason:"TikTok sign-in is offline right now. Try again soon, or play as a guest."};
    }
  }

  async function finishTikTok(saved, code) {
    try {
      const cfg = await loadConfig();
      const flow = saved.flow || sessionStorage.getItem(TIKTOK_FLOW_KEY);
      if (!flow) {
        return {
          ok: false,
          reason: "TikTok login session expired. Open the sandbox portal link and start again.",
        };
      }
      const {displayName, session} = await tikPost(
        "exchange",
        {code, state:saved.state, flow, link: saved.mode === "link"},
        cfg
      );
      sessionStorage.removeItem(TIKTOK_FLOW_KEY);
      if (session) sessionStorage.setItem(TIKTOK_SESSION_KEY, session);
      if (saved.mode === "link") linkProvider("tiktok", {displayName});
      else setSession({provider:"tiktok",displayName,guest:false,at:new Date().toISOString(),
        links:{tiktok:{connected:true,displayName,at:new Date().toISOString()}}});
      return {ok:true};
    } catch (e) {
      const code = e && e.code;
      if (code === "flow")
        return {ok:false, reason:"TikTok login session expired. Open the sandbox portal link and start again."};
      if (code === "token")
        return {ok:false, reason:"TikTok rejected the authorization code. Start again from the portal (sandbox target user only)."};
      if (code === "profile")
        return {ok:false, reason:"TikTok signed in but profile was incomplete. Retry once from the portal."};
      return {ok:false,reason:"TikTok could not verify this login. Start again from the portal."};
    }
  }

  async function startEmail(cfg, email) {
    const endpoint = cfg.auth && cfg.auth.emailEndpoint;
    const clean = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, reason: "Enter a valid email." };
    if (!endpoint) {
      return {
        ok: false,
        reason: "Email magic-link needs a mail endpoint (emailEndpoint in config).",
      };
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: clean, redirect: redirectUri(cfg) }),
    });
    if (!res.ok) return { ok: false, reason: "Mail service returned " + res.status };
    return { ok: true, reason: "Check your inbox for the login link." };
  }

  async function resolveDisplayName(provider, accessToken, fallback) {
    try {
      if (provider === "google" || provider === "youtube") {
        const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: "Bearer " + accessToken },
        });
        if (res.ok) {
          const u = await res.json();
          return (u.name || u.email || fallback).trim();
        }
      }
      if (provider === "discord") {
        const res = await fetch("https://discord.com/api/users/@me", {
          headers: { Authorization: "Bearer " + accessToken },
        });
        if (res.ok) {
          const u = await res.json();
          return (u.global_name || u.username || fallback).trim();
        }
      }
      if (provider === "twitch") {
        const cfg = await loadConfig();
        const res = await fetch("https://api.twitch.tv/helix/users", {
          headers: {
            Authorization: "Bearer " + accessToken,
            "Client-Id": cfg.auth.twitchClientId,
          },
        });
        if (res.ok) {
          const u = await res.json();
          const row = u.data && u.data[0];
          return ((row && (row.display_name || row.login)) || fallback).trim();
        }
      }
    } catch (_) {}
    return fallback;
  }

  async function finishOAuthFromHash() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(location.search);
    const access = hash.get("access_token");
    const state = hash.get("state") || query.get("state");
    const err = hash.get("error") || query.get("error");
    const code = query.get("code");
    const saved = readOAuthState();

    if (saved?.provider === "tiktok") {
      history.replaceState({}, "", location.pathname);
      if (!state || saved.state !== query.get("state") || access)
        return { ok: false, reason: "Invalid TikTok callback." };
      clearOAuthState();
      if (err || !code || Date.now() - saved.at > 600000)
        return { ok: false, reason: "TikTok sign-in cancelled or expired." };
      const r = await finishTikTok(saved, code);
      if (r && r.ok) markSocialEnter(getSession());
      return r;
    }
    if (err) return { ok: false, reason: err };
    if (!saved || !state || saved.state !== state) {
      return {
        ok: false,
        reason: "Login state mismatch. Close extra tabs and try Google again from Crime Hub.",
      };
    }

    if (access) {
      const provider = saved.provider || "oauth";
      const fallback =
        provider.charAt(0).toUpperCase() + provider.slice(1) + " player";
      const label = await resolveDisplayName(provider, access, fallback);
      const mode = saved.mode || "signin";

      if (mode === "link") {
        linkProvider(provider, {
          displayName: label,
          accessToken: access,
          tokenType: hash.get("token_type") || "Bearer",
        });
      } else {
        const prev = getSession();
        setSession(
          ensureLinks({
            provider,
            displayName: label,
            email: null,
            accessToken: access,
            tokenType: hash.get("token_type") || "Bearer",
            at: new Date().toISOString(),
            guest: false,
            links: Object.assign({}, (prev && prev.links) || {}, {
              [provider]: {
                connected: true,
                displayName: label,
                at: new Date().toISOString(),
              },
            }),
          })
        );
      }
      clearOAuthState();
      const session = getSession();
      markSocialEnter(session);
      history.replaceState({}, "", location.pathname);
      return { ok: true, session };
    }

    return { ok: false, reason: "No login token in the callback." };
  }

  const RETURN_PANEL_KEY = "cos.social.returnPanel";
  const PANELS = ["home","friends","crew","submissions","feed","games","connected","settings"];
  // Which Crime Hub tab to land on after a provider round trip (linking an app used to drop you on Home).
  function returnPanel(consume) {
    let p = null;
    try { p = localStorage.getItem(RETURN_PANEL_KEY); if (consume) localStorage.removeItem(RETURN_PANEL_KEY); } catch (_) {}
    return PANELS.indexOf(p) >= 0 ? p : "home";
  }

  async function start(provider, opts) {
    const cfg = await loadConfig();
    const mode = (opts && opts.mode) || "signin";
    try {
      const here = (location.hash || "").replace(/^#/, "");
      if (location.pathname.indexOf("/social/") === 0 && PANELS.indexOf(here) >= 0)
        localStorage.setItem(RETURN_PANEL_KEY, here);
      else localStorage.removeItem(RETURN_PANEL_KEY);
    } catch (_) {}
    switch (provider) {
      case "google":
      case "youtube":
        return startGoogle(cfg, provider, mode);
      case "discord":
        return startDiscord(cfg, mode);
      case "twitch":
        return startTwitch(cfg, mode);
      case "tiktok":
        return startTikTok(cfg, mode);
      case "email":
        return startEmail(cfg, opts && opts.email);
      case "guest":
        return { ok: true, session: guestSession() };
      default:
        return { ok: false, reason: "Unknown provider" };
    }
  }

  function providerStatus(cfg) {
    const a = (cfg && cfg.auth) || {};
    return {
      google: !!a.googleClientId,
      youtube: !!a.googleClientId,
      discord: !!a.discordClientId,
      twitch: !!a.twitchClientId,
      // TikTok production approved (UserSubmit 2026-12-19); ?tiktokSandbox=1 still picks a test auth host.
      tiktok: true,
      email: !!a.emailEndpoint,
    };
  }

  global.CosAuth = {
    returnPanel,
    PROVIDERS,
    loadConfig,
    getSession,
    setSession,
    verifiedSession,
    citySession,
    serverSession,
    linkStatus,
    clearSession,
    start,
    finishOAuthFromHash,
    providerStatus,
    guestSession,
    linkProvider,
    unlinkProvider,
    markSocialEnter,
    startGameHandoff,
    openGameWithCode,
    playLiveCity,
    mintPollToken,
  };
})(window);
