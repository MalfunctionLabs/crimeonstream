/* Crime on Stream social icons — only mounts where invited (data-cos-socials).
   Never strips Terms/Privacy/footers. Never touches AdSense. */
(function () {
  var LINKS = [
    { name: "Discord", icon: "discord", url: "https://discord.gg/CST65ZJvdr" },
    { name: "YouTube", icon: "youtube", url: "https://www.youtube.com/@MalfunctionLabs" },
    { name: "Twitch", icon: "twitch", url: "https://www.twitch.tv/controversyxtra" },
    { name: "X", icon: "x", url: "https://x.com/ControversyXtra" },
    { name: "TikTok", icon: "tiktok", url: "https://www.tiktok.com/@controversyxtra" },
    { name: "Facebook", icon: "facebook", url: "https://www.facebook.com/MalfunctionLabs" },
    { name: "Instagram", icon: "instagram", url: "" }, // no account yet
    { name: "Site", icon: "website", url: "https://malfunctionlabs.com/" },
  ];
  window.COS_SOCIALS = LINKS;

  var hosts = document.querySelectorAll("[data-cos-socials]");
  if (!hosts.length) return;

  var css = document.createElement("style");
  css.textContent =
    ".cos-socialbar{border-top:1px solid rgba(240,178,40,.16);margin:12px 0 10px;padding-top:12px}" +
    ".cos-socialbar .row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}" +
    ".cos-socialbar .lbl{margin-right:auto;font:600 .7rem/1 \"Chakra Petch\",Bahnschrift,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:rgba(232,224,208,.5)}" +
    ".cos-socialbar a.ic,.cos-socialbar span.ic{display:block;width:32px;height:32px;transition:transform .35s cubic-bezier(.2,.8,.2,1)}" +
    ".cos-socialbar a.ic:hover,.cos-socialbar a.ic:focus-visible{transform:scale(1.12)}" +
    ".cos-socialbar a.ic:focus-visible{outline:2px solid #f0b228;outline-offset:2px}" +
    ".cos-socialbar span.ic{opacity:.35}" +
    ".cos-socialbar img{display:block;width:100%;height:100%;object-fit:contain}";
  document.head.appendChild(css);

  function buildBar() {
    var bar = document.createElement("div");
    bar.className = "cos-socialbar";
    var row = document.createElement("div");
    row.className = "row";
    var lbl = document.createElement("span");
    lbl.className = "lbl";
    lbl.textContent = "Follow Live City";
    row.appendChild(lbl);
    LINKS.forEach(function (s) {
      var a = document.createElement(s.url ? "a" : "span");
      a.className = "ic";
      if (s.url) {
        a.href = s.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      a.setAttribute("aria-label", s.name);
      a.title = s.name;
      var im = document.createElement("img");
      im.src = "/media/social/" + s.icon + ".png";
      im.srcset =
        "/media/social/" + s.icon + ".png 1x, /media/social/" + s.icon + "@2x.png 2x";
      im.alt = "";
      im.width = 32;
      im.height = 32;
      im.decoding = "async";
      a.appendChild(im);
      row.appendChild(a);
    });
    bar.appendChild(row);
    return bar;
  }

  hosts.forEach(function (host) {
    host.appendChild(buildBar());
  });
})();
