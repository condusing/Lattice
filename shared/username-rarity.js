'use strict';
/*
 * Lattice username rarity: how distinctive a handle is, computed offline.
 *
 * A match on a common handle ("john", "mike123", "alex1990", "qwerty") says
 * little: thousands of different people use it. A match on a distinctive one
 * says more, though never that two accounts are one person.
 *
 * Signals, all local and deterministic:
 *   - length and character-class mix;
 *   - dictionary, first-name and common handle-word detection, including a
 *     handle made only of such words (shared/username-words.js, public domain);
 *   - common handle patterns: name + digits, years 1950-2030, affixes such as
 *     "official", "real", "the", keyboard walks and repeated characters;
 *   - an optional frequency signal from the scan itself: the share of checked
 *     catalog sites that reported the handle. A handle found on a large share
 *     of sites is probably common. Unknown and unchecked sites are left out,
 *     and a low share never raises the score.
 *
 * Output is a score from 0 (common) to 1 (very distinctive), a label and a
 * one-line reason. It is descriptive: callers use weightOf() only to
 * down-weight username-only evidence. Nothing here promotes a candidate to
 * identity, and a missing score (unknown) weighs as 1, never against a link.
 *
 * Usable from Node and the browser (window.LatticeUsernameRarity). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./username-words.js'));
  else root.LatticeUsernameRarity = factory(root.LatticeUsernameWords);
})(typeof globalThis === 'object' ? globalThis : this, function (W) {
  function set(s) { var o = Object.create(null); String(s || '').split(/\s+/).forEach(function (w) { if (w) o[w] = true; }); return o; }
  var WORDS = set(W && W.words), NAMES = set(W && W.names), SURNAMES = set(W && W.surnames);
  // Words common in handles that a general frequency list misses. Lattice's own list.
  var HANDLE_WORDS = set('gamer gaming games game player plays ninja shadow dark dragon wolf king queen prince princess angel master lord boss cool pro noob epic killer sniper hunter ghost demon devil star love lover baby girl boy guy dude life music tech crypto admin user test guest info hello hacker coder code dev bot rock fire ice blue red black white gold silver lucky happy crazy super mega ultra cyber pixel toxic savage legend hero alpha omega beast tiger lion bear panda kitty cat dog sky moon sun storm night death blood soul spirit magic mystic zero max ace jack joker official real gang squad team clan crew army boy boys girls lady mama papa daddy mommy honey sweet cute pretty sexy hot fan fans army vibes vibe art photo photos films film studio media news daily world global online web net channel tube plays clips edits sports soccer football hockey ball runner rider racer driver pilot captain chief doctor nurse coach chef artist writer reader poet singer rapper beats dancer');
  var PREFIXES = ['official', 'real', 'the', 'its', 'iam', 'im', 'mr', 'ms', 'dr', 'xxx', 'xx'];
  var SUFFIXES = ['official', 'real', 'gaming', 'games', 'plays', 'live', 'music', 'ttv', 'tv', 'yt', 'hd', 'xxx', 'xx', 'dev', 'art'];
  var WALKS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'qazwsxedcrfvtgbyhnujmikolp', '1qaz2wsx3edc4rfv', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];
  var LABELS = { common: 'Common handle', moderate: 'Moderately common handle', distinctive: 'Distinctive handle', 'very-distinctive': 'Very distinctive handle' };
  var SHORT = { common: 'common', moderate: 'moderate', distinctive: 'distinctive', 'very-distinctive': 'very distinctive' };
  var WEIGHTS = { common: 0.35, moderate: 0.65, distinctive: 1, 'very-distinctive': 1 };
  var MATCH_NOTES = {
    common: 'Common handle, a match here is weak on its own.',
    moderate: 'Fairly common handle, a match here needs other evidence.',
    distinctive: 'Distinctive handle, a match here carries more weight, but it is still not identity.',
    'very-distinctive': 'Very distinctive handle, matches are more telling, but they are still not identity.',
  };
  var NOTE = 'Rarity is estimated on this device from the handle itself and, when available, how many checked sites reported it. It only weighs username-only matches; it never confirms that two accounts are one person. No estimate counts as neutral.';
  var MIN_SCAN = 40;

  function known(w) { return !!(WORDS[w] || NAMES[w] || SURNAMES[w] || HANDLE_WORDS[w]); }
  function kindOf(w) { return NAMES[w] ? 'common first name' : WORDS[w] ? 'common English word' : SURNAMES[w] ? 'common surname' : 'common handle word'; }
  // Two known words joined, first name + surname first: { a, b } or null.
  function twoWords(s) {
    var best = null;
    for (var i = 3; i <= s.length - 3; i++) {
      var a = s.slice(0, i), b = s.slice(i);
      if (!known(a) || !known(b)) continue;
      if (NAMES[a] && SURNAMES[b]) return { a: a, b: b, person: true };
      best = best || { a: a, b: b, person: false };
    }
    return best;
  }
  function clamp(x) { return Math.max(0, Math.min(1, x)); }

  // Best segmentation of a letters-only string into known words (min length
  // minLen). Returns covered letters and the word count of a full cover.
  function segment(s, minLen) {
    var n = s.length, cov = new Array(n + 1), full = new Array(n + 1), from = new Array(n + 1);
    cov[0] = 0; full[0] = 0;
    for (var i = 1; i <= n; i++) {
      cov[i] = cov[i - 1]; full[i] = Infinity;
      for (var j = Math.max(0, i - 12); j <= i - minLen; j++) {
        if (!known(s.slice(j, i))) continue;
        if (cov[j] + (i - j) > cov[i]) cov[i] = cov[j] + (i - j);
        if (full[j] + 1 < full[i]) { full[i] = full[j] + 1; from[i] = j; }
      }
    }
    var pieces = [];
    if (full[n] < Infinity) for (var e = n; e > 0; e = from[e]) pieces.unshift(s.slice(from[e], e));
    return { covered: cov[n], words: full[n], pieces: pieces };
  }
  // Share of the string covered by keyboard walks or sequences of 4+ characters.
  function walkCover(s) {
    var mark = new Array(s.length).fill(false);
    WALKS.forEach(function (row) {
      [row, row.split('').reverse().join('')].forEach(function (r) {
        for (var len = Math.min(r.length, s.length); len >= 4; len--) for (var a = 0; a + len <= r.length; a++) {
          var piece = r.slice(a, a + len), at = s.indexOf(piece);
          while (at >= 0) { for (var k = at; k < at + len; k++) mark[k] = true; at = s.indexOf(piece, at + 1); }
        }
      });
    });
    return mark.filter(Boolean).length / (s.length || 1);
  }
  function simpleDigits(d) {
    if (/^(19[5-9]\d|20[0-2]\d|2030)$/.test(d)) return 'a year';
    if (d.length <= 3) return 'a short number';
    if (/^(\d)\1+$/.test(d)) return 'a repeated digit';
    if ('01234567890'.indexOf(d) >= 0 || '9876543210'.indexOf(d) >= 0) return 'a number sequence';
    return null;
  }
  function entropyNorm(s) {
    var c = Object.create(null), n = s.length, h = 0;
    for (var i = 0; i < n; i++) c[s[i]] = (c[s[i]] || 0) + 1;
    Object.keys(c).forEach(function (k) { var p = c[k] / n; h -= p * Math.log2(p); });
    return n > 1 ? h / Math.log2(n) : 0;
  }
  function labelOf(score) { return score < 0.3 ? 'common' : score < 0.5 ? 'moderate' : score < 0.72 ? 'distinctive' : 'very-distinctive'; }

  // Scan frequency input from a username site summary (or { found, checked }).
  // Unknown sites are not in the denominator; too few checks gives null.
  function scanSignal(x) {
    if (!x) return null;
    var found, checked;
    if (x.counts) { found = Number(x.counts.found) || 0; checked = found + (Number(x.counts.notFound) || 0); }
    else { found = Number(x.found) || 0; checked = Number(x.checked) || 0; }
    if (!(checked >= MIN_SCAN) || found < 0 || found > checked) return null;
    return { found: found, checked: checked, share: Math.round(found / checked * 1000) / 1000 };
  }

  // Handle-only scores are memoized (bounded); scan-weighted ones are not.
  var memo = new Map();
  function score(handle, opts) {
    if (!(opts && opts.scan)) {
      var mk = String(handle == null ? '' : handle);
      if (memo.has(mk)) return memo.get(mk);
      var r0 = compute(handle, null);
      if (memo.size >= 1000) memo.clear();
      memo.set(mk, r0);
      return r0;
    }
    return compute(handle, opts);
  }
  function compute(handle, opts) {
    var raw = String(handle == null ? '' : handle).replace(/[\u200b-\u200d\u2060\ufeff]/g, '').trim().replace(/^@+/, '');
    if (!raw || Array.from(raw).length > 64) return null;
    // Fold accents, full-width and styled letters to plain Latin ("Jos\u00e9",
    // "\uff4a\uff4f\uff48\uff4e") so they meet the same word lists as ASCII.
    var h = raw.normalize('NFKD').replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g, '').toLowerCase();
    var core = h.replace(/[._\-\s]+/g, '');
    if (!core) return null;
    var ascii = /^[a-z0-9]+$/.test(core), L = Array.from(core).length;
    var cap = 1, capReason = null;
    function capAt(v, why) { if (v < cap) { cap = v; capReason = why; } }

    // Base: length, unexplained letters, character classes, spread.
    var letters = core.replace(/[^a-z]/g, '');
    var seg4 = letters.length ? segment(letters, 4) : { covered: 0, words: Infinity };
    var unexplained = letters.length ? 1 - seg4.covered / letters.length : 1;
    var classes = (/[a-z]/.test(core) ? 1 : 0) + (/\d/.test(core) ? 1 : 0) + (/[^a-z0-9]/.test(core) ? 1 : 0) + (/[._-]/.test(h) ? 1 : 0);
    var base = 0.35 * clamp((L - 3) / 9) + 0.45 * unexplained + 0.1 * clamp((classes - 1) / 2) + 0.1 * entropyNorm(core);
    var baseReason = L + ' characters' + (seg4.covered ? ', partly common words' : letters.length ? ', no common words' : '') + (classes > 1 ? ', mixed character types' : '');

    // Other scripts are not in the word lists: say so, and never claim more
    // than "distinctive" (weight 1, the same as no estimate).
    if (!ascii && /[^\x00-\x7f]/.test(core) && !/[a-z]{3}/.test(core)) { capAt(0.71, Array.from(raw.replace(/[._\-\s]+/g, '')).length + ' characters; other scripts are not checked against the word lists'); }
    if (ascii) {
      if (L >= 6 && /^(.{1,4})\1{2,}$/.test(core)) capAt(0.12, 'repeated pattern');
      if (L <= 3) capAt(0.15, 'very short handle');
      else if (L === 4) capAt(0.35, 'short handle');
      else if (L === 5) capAt(0.55, 'fairly short handle');
      if (new Set(core.split('')).size <= 2 && L >= 4) capAt(0.1, 'repeated characters');
      if (L >= 4 && walkCover(core) >= 0.6) capAt(0.1, 'keyboard walk or sequence');
      if (known(core)) capAt(0.12, kindOf(core));
      // Affixes such as "official", "real", "the" add nothing.
      var rest = core, affix = null;
      for (var pass = 0; pass < 2; pass++) {
        PREFIXES.forEach(function (p) { if (rest.length - p.length >= 3 && rest.indexOf(p) === 0 && !known(rest)) { affix = affix || p; rest = rest.slice(p.length); } });
        SUFFIXES.forEach(function (p) { if (rest.length - p.length >= 3 && rest.slice(-p.length) === p && !known(rest)) { affix = affix || p; rest = rest.slice(0, -p.length); } });
      }
      if (affix && known(rest)) capAt(0.2, kindOf(rest) + ' with "' + affix + '"');
      var m = /^([a-z]+)(\d+)$/.exec(rest) || /^(\d+)([a-z]+)$/.exec(rest);
      if (m) {
        var w = /^\d/.test(m[1]) ? m[2] : m[1], d = /^\d/.test(m[1]) ? m[1] : m[2], sd = simpleDigits(d);
        if (known(w)) capAt(sd ? 0.22 : 0.45, kindOf(w).replace('common ', '') + ' + ' + (sd || 'a long number'));
        else if (w.length >= 6) { var sw = segment(w, 3); if (sw.words <= 2 && sd) capAt(0.36, 'common words + ' + sd); }
      }
      if (/^\d+$/.test(core) && L <= 6) capAt(0.15, 'short number');
      var lettersRest = rest.replace(/\d+$/, '');
      if (/^[a-z]+$/.test(lettersRest) && lettersRest.length >= 6 && !known(lettersRest)) {
        var two = twoWords(lettersRest), s3 = two ? null : segment(lettersRest, 3);
        if (two && two.person) capAt(0.3, 'first name + surname');
        else if (two) capAt(0.38, 'two common words joined');
        else if (s3.words === 3 && NAMES[s3.pieces[0]] && s3.pieces[0].length >= 4 && s3.pieces.slice(1).some(function (p) { return p.length === 3; })) capAt(0.6, 'common first name + a less common part');
        else if (s3.words === 3) capAt(0.55, 'three common words joined');
      }
      // Initial + surname or name ("jsmith", "sarahk", "k.sarah").
      var il = /^([a-z])([a-z]{4,})$/.exec(lettersRest), li = /^([a-z]{4,})([a-z])$/.exec(lettersRest);
      if (il && (SURNAMES[il[2]] || NAMES[il[2]]) && !known(lettersRest)) capAt(0.4, 'initial + ' + (SURNAMES[il[2]] ? 'surname' : 'first name'));
      if (li && NAMES[li[1]] && !known(lettersRest)) capAt(0.32, 'first name + initial');
    }
    var s = Math.min(base, cap), reason = capReason || baseReason;

    // Frequency from the scan: only ever lowers the score.
    var scan = scanSignal(opts && opts.scan);
    if (scan && scan.share > 0.04) {
      var pull = Math.min(0.45, (scan.share - 0.04) / 0.26 * 0.45);
      if (pull >= 0.05) {
        s -= pull;
        var pct = Math.round(scan.share * 100);
        reason = (capReason ? capReason + '; ' : '') + 'reported on ' + pct + '% of checked sites';
      }
    }
    s = Math.round(clamp(s) * 100) / 100;
    var id = labelOf(s);
    reason = reason.charAt(0).toUpperCase() + reason.slice(1);
    return Object.freeze({ handle: raw.toLowerCase(), score: s, id: id, label: LABELS[id], short: SHORT[id], reason: reason, weight: WEIGHTS[id], matchNote: MATCH_NOTES[id], scan: scan ? Object.freeze(scan) : null, descriptive: true });
  }

  // Weight for username-only evidence: 1 when unknown, never above 1.
  function weightOf(r) { return r && WEIGHTS[r.id] != null ? WEIGHTS[r.id] : 1; }
  function matchNote(r) { return r && MATCH_NOTES[r.id] || ''; }
  function brief(r) { return r ? { id: r.id, label: r.label, short: r.short, score: r.score, reason: r.reason, weight: r.weight, matchNote: r.matchNote, scan: r.scan } : null; }

  // Copy of an independence score (shared/source-families.js) carrying the
  // username weight. The family count is untouched; weighted is count x weight.
  // Links the account owner declared (family self-asserted-links) are not
  // username coincidence: the link itself is the evidence, so the handle's
  // rarity never lowers them (weighted stays the family count).
  function weigh(sc, r) {
    if (!sc || !r) return sc || null;
    var out = {};
    Object.keys(sc).forEach(function (k) { out[k] = sc[k]; });
    if ((sc.families || []).some(function (f) { return f && f.id === 'self-asserted-links'; })) {
      out.rarityExempt = 'Handle rarity not applied: the profiles declare this link themselves.';
      out.weighted = sc.count;
      return out;
    }
    out.usernameRarity = { id: r.id, label: r.label, short: r.short, score: r.score, weight: r.weight, reason: r.reason, note: r.matchNote };
    out.weighted = Math.round(sc.count * r.weight * 100) / 100;
    return out;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Chip, with the one-line reason unless opts.reason === false.
  function html(r, opts) {
    if (!r) return '';
    var chip = '<span class="lt-rarity-chip" title="' + esc(r.label + ' (' + (+r.score || 0).toFixed(2) + '): ' + r.reason + '. ' + NOTE) + '">' + esc(r.label) + '</span>';
    var why = opts && opts.reason === false ? '' : '<small class="lt-rarity-why">' + esc(r.reason) + ' \u00b7 ' + esc(r.matchNote) + '</small>';
    return '<span class="lt-rarity lt-rarity-' + esc(r.id) + '" data-rarity="' + esc(r.id) + '" data-rarity-score="' + esc((+r.score || 0).toFixed(2)) + '">' + chip + why + '</span>';
  }
  function element(r, opts, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !r) return null;
    var t = d.createElement('template');
    t.innerHTML = html(r, opts);
    return t.content.firstElementChild;
  }

  return Object.freeze({ LABELS: LABELS, WEIGHTS: WEIGHTS, MATCH_NOTES: MATCH_NOTES, NOTE: NOTE, MIN_SCAN: MIN_SCAN, score: score, scanSignal: scanSignal, weightOf: weightOf, matchNote: matchNote, brief: brief, weigh: weigh, html: html, element: element, labelOf: labelOf });
});
