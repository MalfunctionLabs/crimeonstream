/* Crime on Stream launcher auth — browser OAuth + local session.
   Secrets never live here. Fill public client IDs in /launcher/config.json. */
(function (global) {
  const SESSION_KEY = "cos.launcher.session.v1";
  const STATE_KEY = "cos.launcher.oauth.state";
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

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
  }

  function redirectUri(cfg) {
    return (cfg.auth && cfg.auth.redirectUri) || location.origin + "/launcher/callback/";
  }

  function startGoogle(cfg, intent) {
    const clientId = cfg.auth && cfg.auth.googleClientId;
    if (!clientId) return { ok: false, reason: "Add googleClientId in /launcher/config.json (Google Cloud OAuth Web client)." };
    const state = randomState();
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, provider: intent || "google", at: Date.now() }));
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

  function startDiscord(cfg) {
    const clientId = cfg.auth && cfg.auth.discordClientId;
    if (!clientId) return { ok: false, reason: "Add discordClientId in /launcher/config.json (Discord Developer Portal → OAuth2)." };
    const state = randomState();
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, provider: "discord", at: Date.now() }));
    const u = new URL("https://discord.com/api/oauth2/authorize");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", "identify email");
    u.searchParams.set("state", state);
    location.href = u.toString();
    return { ok: true };
  }

  function startTwitch(cfg) {
    const clientId = cfg.auth && cfg.auth.twitchClientId;
    if (!clientId) return { ok: false, reason: "Add twitchClientId in /launcher/config.json (Twitch Dev Console → Public client)." };
    const state = randomState();
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, provider: "twitch", at: Date.now() }));
    const u = new URL("https://id.twitch.tv/oauth2/authorize");
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "token");
    u.searchParams.set("scope", "user:read:email");
    u.searchParams.set("state", state);
    location.href = u.toString();
    return { ok: true };
  }

  function startTikTok(cfg) {
    const clientKey = cfg.auth && cfg.auth.tiktokClientKey;
    if (!clientKey) {
      return {
        ok: false,
        reason: "TikTok Login Kit needs a TikTok developer app + client key, then tiktokClientKey in config. Approval can take time.",
      };
    }
    const state = randomState();
    sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, provider: "tiktok", at: Date.now() }));
    const u = new URL("https://www.tiktok.com/v2/auth/authorize/");
    u.searchParams.set("client_key", clientKey);
    u.searchParams.set("redirect_uri", redirectUri(cfg));
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", "user.info.basic");
    u.searchParams.set("state", state);
    location.href = u.toString();
    return { ok: true };
  }

  async function startEmail(cfg, email) {
    const endpoint = cfg.auth && cfg.auth.emailEndpoint;
    const clean = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, reason: "Enter a valid email." };
    if (!endpoint) {
      return {
        ok: false,
        reason: "Email magic-link needs a mail endpoint (emailEndpoint in config). Gmail OAuth works today once googleClientId is set.",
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

  function guestSession() {
    return setSession({
      provider: "guest",
      displayName: "Guest",
      email: null,
      at: new Date().toISOString(),
      guest: true,
    });
  }

  function finishOAuthFromHash() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(location.search);
    const access = hash.get("access_token");
    const state = hash.get("state") || query.get("state");
    const err = hash.get("error") || query.get("error");
    const code = query.get("code");
    const saved = (() => {
      try {
        return JSON.parse(sessionStorage.getItem(STATE_KEY) || "null");
      } catch {
        return null;
      }
    })();

    if (err) return { ok: false, reason: err };
    if (!saved || !state || saved.state !== state) return { ok: false, reason: "Login state mismatch. Try again from the launcher." };

    if (access) {
      const provider = saved.provider || "oauth";
      setSession({
        provider,
        displayName: provider.charAt(0).toUpperCase() + provider.slice(1) + " player",
        email: null,
        accessToken: access,
        tokenType: hash.get("token_type") || "Bearer",
        at: new Date().toISOString(),
        guest: false,
      });
      sessionStorage.removeItem(STATE_KEY);
      history.replaceState({}, "", location.pathname);
      return { ok: true, session: getSession() };
    }

    if (code && saved.provider === "tiktok") {
      return {
        ok: false,
        reason: "TikTok returned an auth code. A small backend must exchange it (client secret cannot live in the browser).",
      };
    }

    return { ok: false, reason: "No login token in the callback." };
  }

  async function start(provider, opts) {
    const cfg = await loadConfig();
    switch (provider) {
      case "google":
      case "youtube":
        return startGoogle(cfg, provider);
      case "discord":
        return startDiscord(cfg);
      case "twitch":
        return startTwitch(cfg);
      case "tiktok":
        return startTikTok(cfg);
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
      tiktok: !!a.tiktokClientKey,
      email: !!a.emailEndpoint,
    };
  }

  global.CosAuth = {
    PROVIDERS,
    loadConfig,
    getSession,
    setSession,
    clearSession,
    start,
    finishOAuthFromHash,
    providerStatus,
    guestSession,
  };
})(window);
