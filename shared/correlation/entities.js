'use strict';
/*
 * Lattice correlation: entity normalization.
 *
 * One canonical key per identifier so the same email, domain, handle, phone,
 * IP or wallet found by different modules, providers and investigations is
 * recognised as the same entity. Pure functions, usable from Node and the
 * browser. Normalization never folds provider-specific equivalences (Gmail
 * dots, plus tags) into the key: those become inferred relationships that an
 * analyst can see and judge (see rules.js).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.LatticeCorrelation = root.LatticeCorrelation || {}).entities = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  // Same ids as LatticeGraph.TYPES so graph nodes and correlation entities share a vocabulary.
  var TYPES = ['person', 'alias', 'email', 'phone', 'location', 'organization', 'domain', 'url', 'ip', 'mac',
    'wallet', 'iban', 'hash', 'uuid', 'image', 'document', 'breach', 'run', 'asn', 'chain', 'ens', 'device',
    'software', 'date', 'platform', 'phrase'];
  var TYPE_SET = Object.create(null); TYPES.forEach(function (t) { TYPE_SET[t] = true; });
  // Types that identify something on their own and therefore take part in cross-investigation correlation.
  var CORRELATABLE = { email: 1, alias: 1, phone: 1, domain: 1, url: 1, ip: 1, wallet: 1, iban: 1, hash: 1, mac: 1, uuid: 1, ens: 1, person: 1, organization: 1, asn: 1 };
  var ALIASES = {
    emails: 'email', phones: 'phone', handles: 'alias', handle: 'alias', username: 'alias', domains: 'domain',
    urls: 'url', ipv4: 'ip', ipv6: 'ip', bitcoin: 'wallet', ethereum: 'wallet', litecoin: 'wallet', dogecoin: 'wallet',
    monero: 'wallet', nano: 'wallet', solana: 'wallet', tron: 'wallet', ripple: 'wallet', crypto: 'wallet', md5: 'hash', sha1: 'hash',
    sha256: 'hash', uuids: 'uuid', macs: 'mac', ibans: 'iban', coordinates: 'location', address: 'location',
    name: 'person', dates: 'date', platforms: 'platform', base64: 'phrase'
  };

  function typeOf(kind) {
    var k = String(kind == null ? '' : kind).toLowerCase();
    if (TYPE_SET[k]) return k;
    return ALIASES[k] || 'phrase';
  }

  var EMAIL_RE = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  var DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
  var HANDLE_RE = /^[a-z0-9._-]{1,64}$/;

  function toAsciiDomain(d) {
    d = String(d || '').trim().toLowerCase().replace(/\.+$/, '');
    if (!/[^\x00-\x7f]/.test(d)) return d;
    try { return new URL('http://' + d + '/').hostname; } catch (_) { return d; }
  }

  function ipv4(v) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
    if (!m) return null;
    var parts = m.slice(1).map(Number);
    if (parts.some(function (p) { return p > 255; })) return null;
    return parts.join('.');
  }

  function ipv6(v) {
    v = String(v).toLowerCase().replace(/^\[|\]$/g, '');
    if (!/^[0-9a-f:.]+$/.test(v) || v.indexOf(':') < 0) return null;
    var tail4 = null;
    var m = /(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (m) { tail4 = ipv4(m[1]); if (!tail4) return null; var p = tail4.split('.').map(Number); v = v.slice(0, -m[1].length) + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16); }
    var halves = v.split('::');
    if (halves.length > 2) return null;
    var head = halves[0] ? halves[0].split(':') : [], tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    if (halves.length === 1 && head.length !== 8) return null;
    var fill = 8 - head.length - tail.length;
    if (fill < (halves.length === 2 ? 1 : 0)) return null;
    var words = head.concat(new Array(halves.length === 2 ? fill : 0).fill('0'), tail);
    if (words.length !== 8 || words.some(function (w) { return !/^[0-9a-f]{1,4}$/.test(w); })) return null;
    words = words.map(function (w) { return parseInt(w, 16).toString(16); });
    // RFC 5952: compress the longest run of zero words (length >= 2).
    var best = -1, bestLen = 0;
    for (var i = 0; i < 8;) { if (words[i] === '0') { var j = i; while (j < 8 && words[j] === '0') j++; if (j - i > bestLen) { best = i; bestLen = j - i; } i = j; } else i++; }
    if (bestLen < 2) return words.join(':');
    return words.slice(0, best).join(':') + '::' + words.slice(best + bestLen).join(':');
  }

  function canonical(type, raw) {
    var s = String(raw == null ? '' : raw).trim();
    var notes = [];
    var valid = true;
    switch (type) {
      case 'email': {
        s = s.replace(/^mailto:/i, '').toLowerCase();
        var at = s.lastIndexOf('@');
        if (at > 0) s = s.slice(0, at) + '@' + toAsciiDomain(s.slice(at + 1));
        valid = EMAIL_RE.test(s) && s.indexOf('..') < 0 && s.length <= 254;
        break;
      }
      case 'domain': {
        var d = s.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[\/?#]/)[0].replace(/:\d+$/, '');
        d = toAsciiDomain(d.replace(/^\*\./, ''));
        if (/^www\./.test(d) && d.split('.').length > 2) { d = d.slice(4); notes.push('www. removed'); }
        s = d; valid = DOMAIN_RE.test(s) && s.length <= 253;
        break;
      }
      case 'url': {
        try {
          var u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
          if (u.protocol !== 'http:' && u.protocol !== 'https:') valid = false;
          u.hash = '';
          if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
          s = u.protocol + '//' + u.host.toLowerCase() + (u.pathname === '/' ? '' : u.pathname) + u.search;
          if (u.username || u.password) { valid = false; notes.push('credentials in URL'); s = u.protocol + '//' + u.host.toLowerCase() + u.pathname + u.search; }
        } catch (_) { valid = false; s = s.toLowerCase(); }
        break;
      }
      case 'ip': {
        var v4 = ipv4(s), v6 = v4 ? null : ipv6(s);
        if (v6 && /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.test(v6)) {
          var mm = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v6), hi = parseInt(mm[1], 16), lo = parseInt(mm[2], 16);
          v4 = [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'); v6 = null; notes.push('IPv4-mapped IPv6 reduced to IPv4');
        }
        s = v4 || v6 || s.toLowerCase(); valid = !!(v4 || v6);
        break;
      }
      case 'phone': {
        var plus = /^\s*(\+|00)/.test(s);
        var digits = s.replace(/(?:ext\.?|x|#)\s*\d+$/i, '').replace(/\D/g, '');
        if (/^00/.test(s.trim())) digits = digits.slice(2);
        if (!plus && digits.length === 10 && /^[2-9]\d{2}[2-9]/.test(digits)) { digits = '1' + digits; plus = true; notes.push('assumed +1 (NANP)'); }
        if (!plus && digits.length === 11 && digits[0] === '1') plus = true;
        s = (plus ? '+' : '') + digits; valid = digits.length >= 7 && digits.length <= 15;
        break;
      }
      case 'alias': {
        s = s.replace(/^@+/, '').toLowerCase();
        valid = HANDLE_RE.test(s);
        break;
      }
      case 'wallet': {
        if (/^0x[0-9a-f]{40}$/i.test(s)) s = s.toLowerCase();
        else if (/^(bc1|ltc1|tb1)[0-9a-z]+$/i.test(s)) s = s.toLowerCase();
        valid = s.length >= 25 && s.length <= 100 && /^[0-9A-Za-z]+$/.test(s);
        break;
      }
      case 'hash': s = s.toLowerCase(); valid = /^[0-9a-f]{32}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(s); break;
      case 'mac': s = s.toLowerCase().replace(/[-.]/g, ':'); valid = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(s); break;
      case 'uuid': s = s.toLowerCase(); valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s); break;
      case 'iban': s = s.replace(/\s+/g, '').toUpperCase(); valid = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s); break;
      case 'asn': s = 'AS' + s.replace(/^as/i, '').replace(/\D/g, ''); valid = /^AS\d{1,10}$/.test(s); break;
      case 'ens': s = s.toLowerCase(); valid = /\.eth$/.test(s); break;
      case 'person': case 'organization': case 'location': case 'platform': case 'breach':
        s = s.replace(/\s+/g, ' '); valid = s.length > 0 && s.length <= 200; break;
      default: s = s.replace(/\s+/g, ' ');
    }
    return { value: s, valid: valid && s.length > 0, notes: notes };
  }

  // Key comparison is case-insensitive for free-text types only.
  function keyPart(type, value) {
    if (type === 'person' || type === 'organization' || type === 'location' || type === 'platform' || type === 'breach' || type === 'phrase' || type === 'document') return value.toLowerCase();
    return value;
  }

  function normalize(type, raw) {
    var t = typeOf(type);
    var display = String(raw == null ? '' : raw).trim().slice(0, 400);
    var c = canonical(t, raw);
    return { type: t, value: c.value.slice(0, 400), key: t + ':' + keyPart(t, c.value).slice(0, 400), display: display, valid: c.valid, notes: c.notes };
  }

  function detectType(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    if (/^mailto:/i.test(s) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return 'email';
    if (/^https?:\/\//i.test(s)) return 'url';
    if (ipv4(s) || ipv6(s)) return 'ip';
    if (/^0x[0-9a-f]{40}$/i.test(s) || /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(s)) return 'wallet';
    if (/^[0-9a-f]{32}$|^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(s)) return 'hash';
    if (/^\+?[\d\s().-]{7,20}$/.test(s) && s.replace(/\D/g, '').length >= 7) return 'phone';
    if (/^as\d{1,10}$/i.test(s)) return 'asn';
    if (/\.eth$/i.test(s)) return 'ens';
    if (DOMAIN_RE.test(s.toLowerCase())) return 'domain';
    if (/^@?[A-Za-z0-9._-]{2,64}$/.test(s)) return 'alias';
    return 'phrase';
  }

  // Gmail and Googlemail ignore dots and +tags; returns the provider-canonical mailbox or null.
  function providerMailbox(email) {
    var m = /^([^@]+)@(gmail\.com|googlemail\.com)$/.exec(String(email || '').toLowerCase());
    if (!m) return null;
    return m[1].split('+')[0].replace(/\./g, '') + '@gmail.com';
  }

  function emailDomain(email) { var at = String(email || '').lastIndexOf('@'); return at > 0 ? String(email).slice(at + 1) : null; }
  function urlHost(url) { try { return new URL(url).hostname.toLowerCase(); } catch (_) { return null; } }
  function isCorrelatable(type) { return !!CORRELATABLE[type]; }

  /*
   * Common infrastructure: values many unrelated people share, so two cases
   * (or two domains) having one in common says nothing about a common owner.
   * Free and disposable mail domains (a disposable inbox is public: anyone can
   * use the same address), big platforms and CDNs, CDN/shared-hosting and
   * public-resolver IP ranges, and private/reserved addresses. Such a value is
   * shown as common infrastructure, never as shared evidence.
   */
  var COMMON_DOMAIN_LIST = ('gmail.com googlemail.com yahoo.com yahoo.co.uk yahoo.fr yahoo.de ymail.com outlook.com hotmail.com hotmail.co.uk live.com msn.com ' +
    'icloud.com me.com mac.com aol.com proton.me protonmail.com protonmail.ch pm.me gmx.com gmx.de gmx.net mail.com mail.ru yandex.com yandex.ru ' +
    'zoho.com tutanota.com tutanota.de tuta.io fastmail.com hey.com qq.com 163.com 126.com web.de ' +
    'mailinator.com guerrillamail.com yopmail.com sharklasers.com trashmail.com 10minutemail.com dispostable.com maildrop.cc mailnesia.com ' +
    'temp-mail.org throwawaymail.com getnada.com inboxbear.com mohmal.com fakeinbox.com mytemp.email emailondeck.com spam4.me trbvm.com ' +
    'grr.la mailcatch.com mintemail.com tempinbox.com discard.email spambog.com tempmail.net ' +
    'github.com github.io gitlab.com bitbucket.org twitter.com x.com facebook.com fb.com instagram.com youtube.com youtu.be linkedin.com ' +
    'reddit.com tiktok.com medium.com substack.com wordpress.com blogspot.com tumblr.com linktr.ee google.com apple.com microsoft.com ' +
    'amazon.com amazonaws.com cloudfront.net cloudflare.com akamaihd.net fastly.net herokuapp.com netlify.app vercel.app pages.dev ' +
    'discord.com discord.gg t.me telegram.org twitch.tv bsky.app mastodon.social wikipedia.org gravatar.com googleusercontent.com ' +
    'gstatic.com googleapis.com bit.ly t.co').split(' ');
  var COMMON_DOMAINS = Object.create(null); COMMON_DOMAIN_LIST.forEach(function (d) { COMMON_DOMAINS[d] = 1; });
  // Hosts under these are the provider's machines, not a person's site.
  var INFRA_SUFFIXES = ['amazonaws.com', 'cloudfront.net', 'akamaihd.net', 'akamaiedge.net', 'edgekey.net', 'fastly.net', 'googleusercontent.com', 'cloudflare.net', 'azureedge.net', 'gstatic.com'];
  // CIDR ranges: Cloudflare, Fastly, GitHub Pages, Vercel, Netlify load
  // balancer, public DNS resolvers, private/reserved space.
  var INFRA_V4 = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20',
    '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
    '151.101.0.0/16', '199.232.0.0/16', '185.199.108.0/22', '76.76.21.0/24', '75.2.60.5/32', '99.83.190.102/32',
    '8.8.8.8/32', '8.8.4.4/32', '1.1.1.1/32', '1.0.0.1/32', '9.9.9.9/32', '149.112.112.112/32', '208.67.222.222/32', '208.67.220.220/32',
    '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16',
    '198.18.0.0/15', '224.0.0.0/3'].map(function (c) {
    var p = c.split('/'), n = ipNum(p[0]), bits = Number(p[1]);
    var mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return [(n & mask) >>> 0, mask];
  });
  function ipNum(v) { return v.split('.').reduce(function (a, x) { return ((a * 256) + Number(x)) >>> 0; }, 0); }
  function isCommonDomain(d) {
    d = toAsciiDomain(String(d || '')).replace(/^www\./, '');
    if (!d) return false;
    if (COMMON_DOMAINS[d]) return true;
    return INFRA_SUFFIXES.some(function (s) { return d.length > s.length && d.slice(-s.length - 1) === '.' + s; });
  }
  function isCommonIp(v) {
    var s = String(v || '').trim().toLowerCase();
    var four = ipv4(s);
    if (four) { var n = ipNum(four); return INFRA_V4.some(function (r) { return ((n & r[1]) >>> 0) === r[0]; }); }
    var six = ipv6(s);
    if (!six) return false;
    // Cloudflare 2606:4700::/32, 2400:cb00::/32, 2803:f800::/32, 2405:b500::/32, 2405:8100::/32, 2a06:98c0::/29, 2c0f:f248::/32;
    // Fastly 2a04:4e40::/32; GitHub Pages 2606:50c0::/32; Google/Cloudflare/Quad9 resolvers; private/link-local/loopback.
    if (/^(?:2606:4700|2400:cb00|2803:f800|2405:b500|2405:8100|2c0f:f248|2a04:4e40|2606:50c0):/.test(six)) return true;
    if (/^2a06:98c[0-7]:/.test(six)) return true;
    if (/^(?:2001:4860:4860::88(?:88|44)|2606:4700:4700::1(?:111|001)|2620:fe::(?:fe|9))$/.test(six)) return true;
    return /^(?:::1?$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(six);
  }
  function isCommonInfrastructure(type, value) {
    var t = typeOf(type), v = String(value == null ? '' : value).trim().toLowerCase();
    if (t === 'domain') return isCommonDomain(v);
    if (t === 'ip') return isCommonIp(v);
    if (t === 'email') { var d = emailDomain(v); return !!d && isDisposableAddress(d); }
    return false;
  }
  // A full address on a disposable domain is a public inbox; anyone can use it.
  var DISPOSABLE = Object.create(null);
  COMMON_DOMAIN_LIST.slice(COMMON_DOMAIN_LIST.indexOf('mailinator.com'), COMMON_DOMAIN_LIST.indexOf('tempmail.net') + 1).forEach(function (d) { DISPOSABLE[d] = 1; });
  function isDisposableAddress(d) { return !!DISPOSABLE[d]; }

  return { TYPES: TYPES, typeOf: typeOf, normalize: normalize, detectType: detectType, providerMailbox: providerMailbox,
    emailDomain: emailDomain, urlHost: urlHost, isCorrelatable: isCorrelatable, canonicalIPv6: ipv6, canonicalIPv4: ipv4,
    isCommonInfrastructure: isCommonInfrastructure, isCommonDomain: isCommonDomain, isCommonIp: isCommonIp, isDisposableDomain: function (d) { return !!DISPOSABLE[toAsciiDomain(d)]; } };
});
