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
    monero: 'wallet', solana: 'wallet', tron: 'wallet', ripple: 'wallet', crypto: 'wallet', md5: 'hash', sha1: 'hash',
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

  return { TYPES: TYPES, typeOf: typeOf, normalize: normalize, detectType: detectType, providerMailbox: providerMailbox,
    emailDomain: emailDomain, urlHost: urlHost, isCorrelatable: isCorrelatable, canonicalIPv6: ipv6, canonicalIPv4: ipv4 };
});
