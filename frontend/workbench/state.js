// Lattice workbench section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("workbench", function (__lattice_env) {
    "use strict";

    return function initializeSection() {

  __lattice_env.$ = (id) => document.getElementById(id);
  __lattice_env.isLocal = !!window.LatticeRuntime?.hasLocalBackend?.(document, location);
  __lattice_env.keys = Object.create(null);

  window.OSINTv6 = {
    corsConfig: { enabled: __lattice_env.isLocal },
    getKey: async (id) => __lattice_env.keys[id] || "",
  };

  __lattice_env.icons = {
    username:
      '<circle cx="12" cy="8" r="3.3"/><path d="M5 20c.5-3.6 2.9-5.5 7-5.5s6.5 1.9 7 5.5"/>',
    email:
      '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
    phone:
      '<path d="M7 3.5 10 7l-1.7 2.5c1.2 2.6 3.5 4.8 6.2 6.1L17 14l3.5 3c.3.4.3 1 0 1.4l-1.5 1.7c-.6.7-1.6.8-2.4.6C10 18.8 5.2 14 3.3 7.4c-.2-.8 0-1.7.6-2.3L5.6 3.5c.4-.3 1-.3 1.4 0Z"/>',
    ip: '<circle cx="12" cy="12" r="9"/><path d="M3.5 12h17M12 3c2.7 2.6 4 5.6 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.6-4-9s1.3-6.4 4-9Z"/>',
    image:
      '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 18 5-5 3.5 3 3-4 4.5 6"/>',
    crypto:
      '<path d="M12 8.5h-2M12 15.5h2M14 7h-4v1.5h4a1.75 1.75 0 0 1 0 3.5h-4a1.75 1.75 0 0 0 0 3.5h4V17"/><circle cx="12" cy="12" r="8.7"/>',
    text: '<path d="M4 6.5V5h11v1.5M9.5 5v14M7.5 19h4M15 12.5h5.5M17.75 12.5V19M16.5 19h2.5"/>',
    deep: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><path d="M12 12l6.2-6.2"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
    history: '<path d="M12 7v5l3.5 2"/><circle cx="12" cy="12" r="8.5"/>',
  };

  __lattice_env.historyModule = {
    id: "history",
    label: "History",
    sub: "All searches",
    title: "Search history",
    desc: "Review completed lookups saved on this device.",
    hint: "History stores lookup summaries on this device. Do not put secrets in free text.",
    input: "",
    icon: "◷",
  };

  __lattice_env.mods = [
    {
      id: "username",
      label: "Username",
      sub: "Find public profiles",
      title: "Username lookup",
      desc: "Explore public profiles and surface possible matches.",
      hint: "Public APIs are checked. Profile links and HTTP-status matches are candidates—not proof of identity.",
      ph: "Enter an exact username",
      input: "Username",
      icon: "@",
    },
    {
      id: "email",
      label: "Email",
      sub: "Domain & public records",
      title: "Email lookup",
      desc: "Review domain signals and available public records.",
      hint: "The email is sent to XposedOrNot and GitHub; Gravatar receives a hash. DNS providers receive the domain.",
      ph: "name@example.com",
      input: "Email address",
      icon: "✉",
    },
    {
      id: "phone",
      label: "Phone",
      sub: "Numbering & area codes",
      title: "Phone lookup",
      desc: "Inspect numbering-plan details and area-code context.",
      hint: "Pick a country to add its calling code automatically, or paste a number beginning with +. An area-code region is not a current location.",
      ph: "555 123 4567",
      input: "Phone number",
      icon: "+",
    },
    {
      id: "ip",
      label: "IP / Domain",
      sub: "Network & DNS",
      title: "IP & domain lookup",
      desc: "Explore public network information and DNS records.",
      hint: "Queries public records only. An approximate network location is not a person’s location.",
      ph: "8.8.8.8 or example.com",
      input: "IP address or domain",
      icon: "↗",
    },
    {
      id: "image",
      label: "Image",
      sub: "Metadata & research",
      title: "Image analysis",
      desc: "Extract available metadata and explore image research links.",
      hint: "Metadata can be missing, removed or changed. No image is uploaded unless you choose an external service.",
      input: "Image file",
      icon: "↥",
    },
    {
      id: "crypto",
      label: "Crypto",
      sub: "On-chain addresses",
      title: "Crypto address lookup",
      desc: "Check public on-chain statistics for a Bitcoin, Ethereum, Litecoin or Dogecoin address.",
      hint: "Keyless public chain data. On-chain statistics describe an address, not a person.",
      ph: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa or 0x…",
      input: "Crypto address",
      icon: "₿",
    },
    {
      id: "text",
      label: "Text",
      sub: "Local extraction",
      title: "Text extractor",
      desc: "Pull emails, phones, domains, handles, addresses and hashes out of pasted text locally; optionally check discovered emails against the disclosed breach providers.",
      hint: "Text extraction stays local. If enabled, the separate breach pass may send discovered email-shaped values; all extracted identifiers remain unverified candidates.",
      input: "Text to analyze",
      icon: "¶",
    },
    {
      id: "deep",
      label: "Deep Dive",
      sub: "Chain every module",
      title: "Deep investigation",
      desc: "Paste everything you know. Every identifier is extracted, checked with its matching module, and structured discoveries pivot into further rounds — with a soft source-record threshold checked between batches.",
      hint: "Rounds pivot on structured discoveries only (an email's local part, DNS answers, reported fields). A discovered identifier is a lead to verify, never a confirmed link. Configured provider checks run by default when the local server is active; uncheck the option to skip them. Large catalogs run automatically in their standalone modules.",
      ph: "An email, username, phone, domain, IP, crypto address — or a paragraph mixing them…",
      input: "Everything you know about the target",
      icon: "◎",
    },
  ];

  __lattice_env.selected = "username";
  __lattice_env.current = null;
  __lattice_env.controller = null;
  __lattice_env.filter = "all";
  __lattice_env.deepExcluded = new Set();
  __lattice_env.scanProgress = { resolved: 0, latest: null };

  __lattice_env.node = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
    };
  });
})(window.__LatticeFrontend);
