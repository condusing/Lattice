'use strict';
/*
 * Lattice contradiction flags: attribute values that disagree across
 * accounts, findings and case links a result already links together.
 *
 * Compared, and only when the profiles publish them themselves:
 *   display name - clearly different people, not formatting or nickname
 *                  variants (case, diacritics, spacing, punctuation,
 *                  initials, honorifics, short forms such as Jon/Jonathan,
 *                  a small list of common nicknames; first name only vs a
 *                  full name with that first name is compatible);
 *   location     - self-reported free-text location fields, compared at
 *                  country level when a country can be read from the text;
 *   languages, pronouns, gender - only when the profile itself states them.
 *
 * Never: geolocation, inference of where anyone is, IP or phone numbering
 * plan regions (those are not a person's location). Unknown, missing, handle
 * like or cross-script values never count as a conflict.
 *
 * Conflict record:
 *   { attribute, values: [{ value, source, family, group, ref }],
 *     severity: 'minor' | 'major', note, refs }
 * Values are kept side by side, never merged and never resolved; the record
 * never promotes or demotes an identity or a link.
 *
 * Usable from Node and the browser (window.LatticeContradictions). No I/O.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(function () { try { return require('./source-families.js'); } catch (_) { return null; } });
  else root.LatticeContradictions = factory(function () { return root.LatticeSourceFamilies || null; });
})(typeof globalThis === 'object' ? globalThis : this, function (getSF) {
  var SCHEMA = 'lattice-conflicts/1';
  var NOTE = 'Conflicts show self-reported values that disagree across linked accounts or findings, side by side. Lattice does not pick a value, never geolocates anyone, and a conflict does not decide identity either way.';
  var MAX_RECORDS = 120, MAX_VALUES = 12, MAX_ITEMS = 40;

  function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 140); }
  var FOLD_EXTRA = { '\u00df': 'ss', '\u00f8': 'o', '\u0142': 'l', '\u00e6': 'ae', '\u0153': 'oe', '\u0111': 'd', '\u00f0': 'd', '\u00fe': 'th', '\u0131': 'i' };
  /* Lowercase, no diacritics, compatibility forms folded (full-width, styled). */
  function fold(s) {
    var t = str(s, 200).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return t.replace(/[\u00df\u00f8\u0142\u00e6\u0153\u0111\u00f0\u00fe\u0131]/g, function (c) { return FOLD_EXTRA[c]; });
  }

  // ------------------------------------------------------------------ names

  var HONORIFIC = { mr: 1, mrs: 1, ms: 1, miss: 1, mx: 1, dr: 1, prof: 1, sir: 1, dame: 1, jr: 1, sr: 1, ii: 1, iii: 1, iv: 1, phd: 1, md: 1, esq: 1 };
  // Small list of common nickname pairs (either direction). Short forms that
  // are a prefix of the full name (Jon/Jonathan, Alex/Alexander) need no entry.
  var NICK = {};
  [['bob', 'robert'], ['rob', 'robert'], ['bobby', 'robert'], ['bill', 'william'], ['will', 'william'], ['billy', 'william'], ['liam', 'william'],
    ['jim', 'james'], ['jimmy', 'james'], ['jamie', 'james'], ['mike', 'michael'], ['mick', 'michael'], ['dick', 'richard'], ['rick', 'richard'], ['rich', 'richard'],
    ['ted', 'edward'], ['ed', 'edward'], ['ned', 'edward'], ['chuck', 'charles'], ['charlie', 'charles'], ['jack', 'john'], ['johnny', 'john'], ['jon', 'john'],
    ['tony', 'anthony'], ['tom', 'thomas'], ['dave', 'david'], ['dan', 'daniel'], ['steve', 'steven'], ['steve', 'stephen'], ['joe', 'joseph'], ['pete', 'peter'],
    ['sam', 'samuel'], ['ben', 'benjamin'], ['nick', 'nicholas'], ['matt', 'matthew'], ['andy', 'andrew'], ['drew', 'andrew'], ['greg', 'gregory'], ['larry', 'lawrence'],
    ['hank', 'henry'], ['harry', 'henry'], ['sasha', 'alexander'], ['sasha', 'alexandra'], ['alex', 'alexandra'], ['sandy', 'alexandra'],
    ['liz', 'elizabeth'], ['beth', 'elizabeth'], ['betty', 'elizabeth'], ['lisa', 'elizabeth'], ['eliza', 'elizabeth'], ['kate', 'katherine'], ['katie', 'katherine'], ['kathy', 'katherine'],
    ['kate', 'catherine'], ['cathy', 'catherine'], ['peggy', 'margaret'], ['maggie', 'margaret'], ['meg', 'margaret'], ['jenny', 'jennifer'], ['jen', 'jennifer'],
    ['sue', 'susan'], ['susie', 'susan'], ['patty', 'patricia'], ['trish', 'patricia'], ['becky', 'rebecca'], ['abby', 'abigail'], ['mandy', 'amanda'], ['vicky', 'victoria'],
    ['nikki', 'nicole'], ['debbie', 'deborah'], ['annie', 'anne'], ['molly', 'mary'], ['polly', 'mary'], ['jess', 'jessica'], ['chris', 'christina'], ['tina', 'christina']
  ].forEach(function (p) { (NICK[p[0]] = NICK[p[0]] || {})[p[1]] = 1; (NICK[p[1]] = NICK[p[1]] || {})[p[0]] = 1; });

  /* Name tokens: folded, punctuation removed (O'Brien = OBrien), hyphens
     split (Mary-Jane = Mary Jane), honorifics and suffixes dropped. */
  function nameTokens(s) {
    var t = fold(s).replace(/['\u2019`\u00b4]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!t) return [];
    return t.split(' ').filter(function (x) { return x && !HONORIFIC[x]; });
  }
  /* Writing system of a folded name: Latin, one other script, or mixed. Names in different scripts are never compared. */
  var SCRIPTS = [['latin', /^[a-z0-9]$/], ['cyrillic', /\p{Script=Cyrillic}/u], ['greek', /\p{Script=Greek}/u], ['han', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u], ['hangul', /\p{Script=Hangul}/u], ['arabic', /\p{Script=Arabic}/u], ['hebrew', /\p{Script=Hebrew}/u], ['devanagari', /\p{Script=Devanagari}/u], ['thai', /\p{Script=Thai}/u]];
  function scriptOf(t) {
    var seen = null;
    for (var ch of String(t || '')) {
      var k = 'other';
      for (var i = 0; i < SCRIPTS.length; i++) if (SCRIPTS[i][1].test(ch)) { k = SCRIPTS[i][0]; break; }
      if (seen && seen !== k) return 'mixed';
      seen = k;
    }
    return seen || 'none';
  }
  function editDistanceLE1(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, d = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return d + (a.length - i) + (b.length - j) <= 1;
  }
  /* One token against another: same, initial, nickname, short form, or a one-letter spelling variant of a long name. */
  function tokenMatch(x, y) {
    if (x === y) return true;
    if (x.length === 1 || y.length === 1) return x[0] === y[0];
    if (NICK[x] && NICK[x][y]) return true;
    var s = x.length < y.length ? x : y, l = s === x ? y : x;
    if (s.length >= 3 && l.indexOf(s) === 0) return true;
    return s.length >= 5 && editDistanceLE1(x, y);
  }
  /*
   * compareNames(a, b) -> { result: 'compatible'|'conflict'|'unknown', severity, matched }
   * unknown: empty, contains digits (handle-like), different scripts, or two
   * single words (too little to call two people). Conflict needs at least one
   * full name: no shared name at all between two full names is major, a
   * partial overlap or a lone word that matches nothing is minor.
   */
  function compareNames(a, b) {
    var ta = nameTokens(a), tb = nameTokens(b);
    if (!ta.length || !tb.length) return { result: 'unknown', reason: 'missing' };
    if (/\d/.test(ta.join('') + tb.join(''))) return { result: 'unknown', reason: 'handle-like' };
    var sa = scriptOf(ta.join('')), sb = scriptOf(tb.join(''));
    if (sa !== sb || sa === 'mixed' || sa === 'other') return { result: 'unknown', reason: 'different scripts' };
    if (ta.join('') === tb.join('')) return { result: 'compatible', matched: Math.min(ta.length, tb.length) };
    var S = ta.length <= tb.length ? ta : tb, L = S === ta ? tb : ta;
    var used = [], matched = 0;
    S.forEach(function (x) {
      for (var i = 0; i < L.length; i++) if (!used[i] && tokenMatch(x, L[i])) { used[i] = true; matched++; return; }
    });
    if (matched === S.length) return { result: 'compatible', matched: matched };
    if (S.length === 1 && L.length === 1) return { result: 'unknown', reason: 'single words' };
    if (S.length >= 2 && matched === 0) return { result: 'conflict', severity: 'major', matched: 0 };
    return { result: 'conflict', severity: 'minor', matched: matched };
  }

  // -------------------------------------------------------------- locations

  // ISO 3166 alpha-2 -> names and common aliases (folded). Endonyms for the
  // most common ones. Two-letter codes count only when the whole field is
  // the code (so a region abbreviation after a city is never read as one).
  var COUNTRY_TEXT = 'AF:afghanistan|AL:albania|DZ:algeria|AD:andorra|AO:angola|AR:argentina|AM:armenia|AU:australia|AT:austria,osterreich|AZ:azerbaijan|BS:bahamas|BH:bahrain|BD:bangladesh|BY:belarus|BE:belgium,belgie,belgique|BZ:belize|BJ:benin|BT:bhutan|BO:bolivia|BA:bosnia and herzegovina,bosnia|BW:botswana|BR:brazil,brasil|BN:brunei|BG:bulgaria|BF:burkina faso|KH:cambodia|CM:cameroon|CA:canada|CL:chile|CN:china,prc,zhongguo,\u4e2d\u56fd|CO:colombia|CR:costa rica|HR:croatia,hrvatska|CU:cuba|CY:cyprus|CZ:czechia,czech republic,cesko|DK:denmark,danmark|DO:dominican republic|EC:ecuador|EG:egypt|SV:el salvador|EE:estonia,eesti|ET:ethiopia|FI:finland,suomi|FR:france|GE:sakartvelo|DE:germany,deutschland|GH:ghana|GR:greece,hellas|GT:guatemala|HN:honduras|HK:hong kong|HU:hungary,magyarorszag|IS:iceland|IN:india,bharat|ID:indonesia|IR:iran|IQ:iraq|IE:ireland,eire|IL:israel|IT:italy,italia|JM:jamaica|JP:japan,nippon,nihon,\u65e5\u672c|JO:jordan|KZ:kazakhstan|KE:kenya|KR:south korea,korea,republic of korea,\ud55c\uad6d|KW:kuwait|KG:kyrgyzstan|LA:laos|LV:latvia|LB:lebanon|LY:libya|LI:liechtenstein|LT:lithuania|LU:luxembourg|MO:macau,macao|MG:madagascar|MY:malaysia|MV:maldives|MT:malta|MX:mexico|MD:moldova|MC:monaco|MN:mongolia|ME:montenegro|MA:morocco|MZ:mozambique|MM:myanmar,burma|NA:namibia|NP:nepal|NL:netherlands,the netherlands,holland,nederland|NZ:new zealand,aotearoa|NI:nicaragua|NG:nigeria|MK:north macedonia|NO:norway,norge|OM:oman|PK:pakistan|PA:panama|PY:paraguay|PE:peru|PH:philippines|PL:poland,polska|PT:portugal|PR:puerto rico|QA:qatar|RO:romania|RU:russia,russian federation,rossiya,\u0440\u043e\u0441\u0441\u0438\u044f|RW:rwanda|SA:saudi arabia|SN:senegal|RS:serbia,srbija|SG:singapore|SK:slovakia|SI:slovenia|ZA:south africa|ES:spain,espana|LK:sri lanka|SE:sweden,sverige|CH:switzerland,schweiz,suisse,svizzera|SY:syria|TW:taiwan|TJ:tajikistan|TZ:tanzania|TH:thailand|TN:tunisia|TR:turkey,turkiye|TM:turkmenistan|UG:uganda|UA:ukraine,ukraina,\u0443\u043a\u0440\u0430\u0457\u043d\u0430|AE:united arab emirates,uae|GB:united kingdom,uk,u.k.,great britain,britain,england,scotland,wales,northern ireland|US:united states,united states of america,usa,u.s.a.,u.s.,america|UY:uruguay|UZ:uzbekistan|VE:venezuela|VN:vietnam,viet nam|YE:yemen|ZM:zambia|ZW:zimbabwe';
  // Major world cities -> country, read only when no country is named.
  var CITY_TEXT = 'DE:berlin,munich,munchen,hamburg,cologne,koln,frankfurt,stuttgart,dusseldorf,leipzig,dresden|JP:tokyo,osaka,kyoto,yokohama,nagoya,sapporo,fukuoka,\u6771\u4eac|FR:paris,lyon,marseille,toulouse,nice,bordeaux,lille,nantes|GB:london,manchester,birmingham,edinburgh,glasgow,liverpool,bristol,leeds,cardiff,belfast|ES:madrid,barcelona,valencia,seville,sevilla,bilbao|IT:rome,roma,milan,milano,naples,napoli,turin,torino,florence,firenze|NL:amsterdam,rotterdam,the hague,utrecht,eindhoven|BE:brussels,bruxelles,antwerp|AT:vienna,wien|CH:zurich,geneva,geneve,basel,bern|SE:stockholm,gothenburg,goteborg,malmo|NO:oslo,bergen|DK:copenhagen,kobenhavn|FI:helsinki|PL:warsaw,warszawa,krakow,wroclaw,gdansk|CZ:prague,praha,brno|HU:budapest|PT:lisbon,lisboa,porto|IE:dublin,cork|GR:athens|TR:istanbul,ankara,izmir|RU:moscow,moskva,saint petersburg,st petersburg|UA:kyiv,kiev,kharkiv,lviv,odesa|IN:mumbai,delhi,new delhi,bangalore,bengaluru,hyderabad,chennai,kolkata,pune|CN:beijing,shanghai,shenzhen,guangzhou,chengdu,hangzhou|KR:seoul,busan|TW:taipei|SG:singapore|ID:jakarta,bali|TH:bangkok|VN:hanoi,ho chi minh city,saigon|PH:manila|MY:kuala lumpur|AU:sydney,melbourne,brisbane,perth,adelaide,canberra|NZ:auckland,wellington|CA:toronto,montreal,vancouver,ottawa,calgary|MX:mexico city,guadalajara,monterrey|BR:sao paulo,rio de janeiro,brasilia|AR:buenos aires|CL:santiago de chile|CO:bogota,medellin|EG:cairo|NG:lagos,abuja|KE:nairobi|ZA:cape town,johannesburg|IL:tel aviv,jerusalem|AE:dubai,abu dhabi|US:new york,new york city,nyc,los angeles,san francisco,seattle,boston';
  var COUNTRY = Object.create(null), COUNTRY_NAME = Object.create(null), CITY = Object.create(null), CODE = Object.create(null);
  COUNTRY_TEXT.split('|').forEach(function (e) {
    var code = e.slice(0, 2), names = e.slice(3).split(',');
    CODE[code.toLowerCase()] = code; COUNTRY_NAME[code] = names[0].replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    names.forEach(function (n) { COUNTRY[n] = code; });
  });
  COUNTRY_NAME.US = 'United States'; COUNTRY_NAME.GB = 'United Kingdom';
  var ALPHA3 = { deu: 'DE', gbr: 'GB', usa: 'US', fra: 'FR', jpn: 'JP', esp: 'ES', ita: 'IT', nld: 'NL', can: 'CA', aus: 'AU', bra: 'BR', ind: 'IN', chn: 'CN', rus: 'RU', che: 'CH', aut: 'AT', swe: 'SE', nor: 'NO', pol: 'PL', mex: 'MX', kor: 'KR' };
  CITY_TEXT.split('|').forEach(function (e) { var code = e.slice(0, 2); e.slice(3).split(',').forEach(function (n) { CITY[n] = code; }); });
  // Two-letter fields that are also US state, territory or Canadian province
  // postal codes ("CA", "IN", "GA") are ambiguous, so never read as a country.
  // DE and NL are kept: as a bare field they almost always mean Germany and the Netherlands.
  var REGION_CODE = Object.create(null);
  'al ak az ar ca co ct fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc pr gu vi as mp ab bc mb nb ns nt nu on pe qc sk yt'.split(' ').forEach(function (c) { REGION_CODE[c] = 1; });
  var NOT_A_PLACE = /^(?:earth|planet earth|the earth|world|the world|worldwide|global|internet|the internet|online|cyberspace|the web|web|remote|everywhere|anywhere|nowhere|somewhere|here|there|home|localhost|127\.0\.0\.1|\/dev\/null|null|none|n\/a|na|unknown|private|secret|mars|the moon|moon|space|outer space|the cloud|cloud|matrix|the matrix|metaverse|universe|milky way|on the internet|in your walls|behind you|your mom'?s house)$/;

  /* parseLocation(text) -> { raw, countries: ['DE', ...], via: 'country'|'city'|null } or null when it names no place at all. */
  function parseLocation(text) {
    var raw = str(text, 140);
    if (!raw) return null;
    var countries = [];
    // Flag emoji: regional indicator pairs.
    var flags = raw.match(/[\ud83c][\udde6-\uddff][\ud83c][\udde6-\uddff]/g) || [];
    flags.forEach(function (f) { var c = String.fromCharCode(f.codePointAt(0) - 0x1f1e6 + 65, f.codePointAt(2) - 0x1f1e6 + 65); if (COUNTRY_NAME[c] && countries.indexOf(c) < 0) countries.push(c); });
    var t = fold(raw.replace(/[\ud83c][\udde6-\uddff]/g, ' ')).replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27bf]/gu, ' ').trim();
    if (!t || NOT_A_PLACE.test(t.replace(/[.!]+$/, ''))) return countries.length ? { raw: raw, countries: countries, via: 'country' } : null;
    var parts = t.split(/\s*(?:[,;\/|\u00b7\u2022()\n]|\s[-\u2013\u2014]\s|\s&\s|\sand\s|\sor\s)\s*/).map(function (p) { return p.replace(/^[\s.]+|[\s.]+$/g, '').replace(/\s+/g, ' '); }).filter(Boolean);
    var whole = parts.length === 1 ? parts[0] : null;
    parts.forEach(function (p) {
      var c = COUNTRY[p] || COUNTRY[p + '.'] || ALPHA3[p] || (whole && p.length === 2 && !REGION_CODE[p] ? CODE[p] : null);
      if (c && countries.indexOf(c) < 0) countries.push(c);
    });
    if (countries.length) return { raw: raw, countries: countries, via: 'country' };
    // A city name is read only when every part of the field is a known city:
    // "Paris, TX" or "London, Ontario" name a namesake elsewhere, so a part
    // Lattice cannot read leaves the whole field unknown.
    var cities = [], unread = false;
    parts.forEach(function (p) { var c = CITY[p] || CITY[p.replace(/^(?:greater|downtown|central)\s+/, '')]; if (!c) { unread = true; return; } if (cities.indexOf(c) < 0) cities.push(c); });
    if (unread) cities = [];
    return { raw: raw, countries: cities, via: cities.length ? 'city' : null };
  }
  function countryLabel(c) { return COUNTRY_NAME[c] || c; }
  /* Country level only: disjoint country sets conflict; anything unreadable is unknown. */
  function compareLocations(a, b) {
    var pa = parseLocation(a), pb = parseLocation(b);
    if (!pa || !pb || !pa.countries.length || !pb.countries.length) return { result: 'unknown' };
    var common = pa.countries.filter(function (c) { return pb.countries.indexOf(c) >= 0; });
    return common.length ? { result: 'compatible' } : { result: 'conflict', severity: 'minor', countries: [pa.countries, pb.countries] };
  }

  // ---------------------------------------- languages, pronouns and gender

  var LANG_TEXT = 'en:english,eng|de:german,deutsch,ger,deu|fr:french,francais,fra,fre|es:spanish,espanol,castellano,spa|it:italian,italiano,ita|pt:portuguese,portugues,por|ru:russian,russkiy,rus|ja:japanese,nihongo,jpn,\u65e5\u672c\u8a9e|zh:chinese,mandarin,cantonese,zho,chi,\u4e2d\u6587|ko:korean,kor,\ud55c\uad6d\uc5b4|ar:arabic,ara|hi:hindi,hin|nl:dutch,nederlands,nld|sv:swedish,svenska,swe|no:norwegian,norsk,nb,nn|da:danish,dansk|fi:finnish,suomi|pl:polish,polski,pol|tr:turkish,turkce,tur|uk:ukrainian,ukr|cs:czech,cestina,ces|el:greek,ell|he:hebrew,heb|id:indonesian,bahasa indonesia,ind|vi:vietnamese,vie|th:thai|fa:persian,farsi,fas|hu:hungarian,magyar|ro:romanian,romana|bn:bengali,bangla|ur:urdu|ta:tamil|ms:malay,bahasa melayu';
  var LANG = Object.create(null);
  LANG_TEXT.split('|').forEach(function (e) { var code = e.split(':')[0]; LANG[code] = code; e.split(':')[1].split(',').forEach(function (n) { LANG[n] = code; }); });
  function langOf(v) {
    var t = fold(v).replace(/[_]/g, '-').trim();
    if (!t) return null;
    var base = t.split(/[-\s(]/)[0];
    return LANG[t] || (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(t) ? LANG[base] || null : null) || LANG[t.replace(/\s*\(.*\)$/, '')] || null;
  }
  function langList(v) {
    var arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\/|]|\s+and\s+/) : [];
    var out = [];
    arr.slice(0, 20).forEach(function (x) { var c = langOf(x && typeof x === 'object' ? x.code || x.name : x); if (c && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  function compareLanguages(a, b) {
    var la = langList(a), lb = langList(b);
    if (!la.length || !lb.length) return { result: 'unknown' };
    return la.some(function (c) { return lb.indexOf(c) >= 0; }) ? { result: 'compatible' } : { result: 'conflict', severity: 'minor' };
  }
  var PRONOUN = { he: 'he', him: 'he', his: 'he', she: 'she', her: 'she', hers: 'she', they: 'they', them: 'they', theirs: 'they', their: 'they', xe: 'xe', xem: 'xe', ze: 'ze', zir: 'ze', hir: 'ze', it: 'it', its: 'it' };
  /* Pronoun set, or null when the text is not a pronoun statement. "any" is compatible with everything. */
  function pronounSet(v) {
    var t = fold(v).replace(/pronouns?\s*:?/g, ' ').trim();
    if (!t) return null;
    if (/^(?:any|any pronouns|all|all pronouns)$/.test(t)) return ['any'];
    var words = t.split(/[^a-z]+/).filter(Boolean), out = [];
    for (var i = 0; i < words.length; i++) { var p = PRONOUN[words[i]]; if (!p) return null; if (out.indexOf(p) < 0) out.push(p); }
    return out.length ? out : null;
  }
  function comparePronouns(a, b) {
    var pa = pronounSet(a), pb = pronounSet(b);
    if (!pa || !pb) return { result: 'unknown' };
    if (pa.indexOf('any') >= 0 || pb.indexOf('any') >= 0 || pa.some(function (p) { return pb.indexOf(p) >= 0; })) return { result: 'compatible' };
    return { result: 'conflict', severity: 'minor' };
  }
  var GENDER = { male: 'male', man: 'male', m: 'male', female: 'female', woman: 'female', f: 'female' };
  /* Only the two values schema.org documents are compared; any other stated value is never called a conflict. */
  function compareGender(a, b) {
    var ga = GENDER[fold(a).replace(/^https?:\/\/schema\.org\//, '')], gb = GENDER[fold(b).replace(/^https?:\/\/schema\.org\//, '')];
    if (!ga || !gb) return { result: 'unknown' };
    return ga === gb ? { result: 'compatible' } : { result: 'conflict', severity: 'minor' };
  }

  var ATTRS = [
    { key: 'name', label: 'display name', cmp: compareNames, notes: { major: 'Full display names with no name in common: these may be different people. Kept side by side; Lattice does not pick one.', minor: 'Display names only partly agree (for example the same surname with a different first name, or a single name that matches neither part).' } },
    { key: 'location', label: 'location', cmp: compareLocations, notes: { minor: 'Self-reported locations name different countries. Profiles go out of date and people move; compared at country level only, and Lattice never geolocates anyone.' } },
    { key: 'languages', label: 'languages', cmp: compareLanguages, notes: { minor: 'The languages each profile lists have none in common. One person can list different languages on different sites.' } },
    { key: 'pronouns', label: 'pronouns', cmp: comparePronouns, notes: { minor: 'Pronouns the profiles state differ. Pronouns can change over time; shown only because the profiles state them.' } },
    { key: 'gender', label: 'gender', cmp: compareGender, notes: { minor: 'Gender the profiles themselves state differs. Shown only because the profiles state it.' } },
  ];
  var ATTR_BY_KEY = {}; ATTRS.forEach(function (a) { ATTR_BY_KEY[a.key] = a; });
  var SEV = { minor: 1, major: 2 };

  function valueText(key, v) {
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(function (x) { return x && typeof x === 'object' ? x.name || x.code : x; }).filter(Boolean).map(function (x) { return str(x, 40); }).join(', ').slice(0, 140);
    return str(v, 140);
  }
  /* Record: { id, source, family, attrs: { name, location, languages, pronouns, gender } }. */
  function normRecord(r) {
    if (!r || typeof r !== 'object' || !r.attrs) return null;
    var attrs = {};
    ATTRS.forEach(function (a) { var t = valueText(a.key, r.attrs[a.key]); if (t) attrs[a.key] = a.key === 'languages' ? r.attrs[a.key] : t; });
    return Object.keys(attrs).length ? { id: str(r.id, 120) || null, source: str(r.source, 80) || 'Unknown source', family: str(r.family, 120) || null, attrs: attrs } : null;
  }
  function valueOf(rec, key, group) {
    return { value: valueText(key, rec.attrs[key]), source: rec.source, family: rec.family, group: group, ref: rec.id };
  }

  /* Conflicts for one linked pair (a fingerprint match, a case link): one record per attribute. */
  function comparePair(ra, rb) {
    var a = normRecord(ra), b = normRecord(rb), out = [];
    if (!a || !b) return out;
    ATTRS.forEach(function (at) {
      if (a.attrs[at.key] == null || b.attrs[at.key] == null) return;
      var c = at.cmp(a.attrs[at.key], b.attrs[at.key]);
      if (c.result !== 'conflict') return;
      out.push({ attribute: at.label, values: [valueOf(a, at.key, 0), valueOf(b, at.key, 1)], severity: c.severity, note: at.notes[c.severity] || at.notes.minor, refs: [a.id, b.id].filter(Boolean) });
    });
    return out;
  }

  /*
   * Conflicts across every record a result links together, grouped per
   * attribute: values that agree form one group; groups that conflict are
   * listed side by side. Groups that are only unknown against the rest are
   * left out.
   */
  function summarize(records) {
    var recs = (Array.isArray(records) ? records : []).slice(0, MAX_RECORDS).map(normRecord).filter(Boolean);
    var out = [];
    ATTRS.forEach(function (at) {
      var entries = recs.filter(function (r) { return r.attrs[at.key] != null; });
      if (entries.length < 2) return;
      if (at.key === 'name') entries.sort(function (x, y) { return nameTokens(y.attrs.name).length - nameTokens(x.attrs.name).length; });
      var groups = [];
      entries.forEach(function (r) {
        for (var i = 0; i < groups.length; i++) if (at.cmp(groups[i].rep.attrs[at.key], r.attrs[at.key]).result === 'compatible') { groups[i].members.push(r); return; }
        groups.push({ rep: r, members: [r] });
      });
      if (groups.length < 2) return;
      var sev = 0, hit = [];
      for (var i = 0; i < groups.length; i++) for (var j = i + 1; j < groups.length; j++) {
        var c = at.cmp(groups[i].rep.attrs[at.key], groups[j].rep.attrs[at.key]);
        if (c.result !== 'conflict') continue;
        sev = Math.max(sev, SEV[c.severity] || 1);
        if (hit.indexOf(i) < 0) hit.push(i);
        if (hit.indexOf(j) < 0) hit.push(j);
      }
      if (!hit.length) return;
      hit.sort(function (x, y) { return x - y; });
      var values = [], refs = [];
      hit.forEach(function (gi, n) { groups[gi].members.forEach(function (r) { if (values.length < MAX_VALUES) values.push(valueOf(r, at.key, n)); if (r.id && refs.indexOf(r.id) < 0) refs.push(r.id); }); });
      var severity = sev >= 2 ? 'major' : 'minor';
      out.push({ attribute: at.label, values: values, severity: severity, note: at.notes[severity] || at.notes.minor, refs: refs });
    });
    return out.sort(function (x, y) { return (SEV[y.severity] || 0) - (SEV[x.severity] || 0); }).slice(0, MAX_ITEMS);
  }

  // ------------------------------------------------ records from a result

  function familyFor(src) {
    var SF = getSF();
    try { var f = SF && SF.resolve(src); return f ? f.label : null; } catch (_) { return null; }
  }
  function profileLabel(p) { return p.kind === 'email' ? 'Gravatar' : p.site || p.id; }
  /* Fingerprint profiles (server/profile-fingerprint.cjs): display name (not
     when it only repeats the searched handle) and the self-declared fields. */
  function profileRecord(p) {
    if (!p || p.status !== 'read') return null;
    var d = p.declared && typeof p.declared === 'object' ? p.declared : {};
    var attrs = { name: p.nameIsHandle ? null : p.displayName, location: d.location, languages: d.languages, pronouns: d.pronouns, gender: d.gender };
    return { id: 'profile:' + p.id, source: profileLabel(p), family: p.kind === 'email' ? familyFor({ name: 'Gravatar' }) || 'Gravatar' : familyFor({ site: p.site, url: p.url }) || (p.site ? p.site + ' (site data)' : null), attrs: attrs };
  }
  // Deep Dive attributes that are a person's own published values. Location
  // only from a profile's free-text "location" field; city, region and
  // country reported for IPs or phone numbers are never compared.
  var DEEP_KEYS = { 'display name': 'name', location: 'location' };
  var DEEP_SEED_KINDS = { handle: 1, email: 1, name: 1 };
  function deepRecords(inv) {
    var out = [];
    if (!inv || !Array.isArray(inv.attributes)) return out;
    var kindOf = Object.create(null);
    (inv.findings || []).forEach(function (f) { if (f && f.id) kindOf[f.id] = f.excluded ? null : f.kind; });
    inv.attributes.slice(0, 200).forEach(function (a, i) {
      var key = a && DEEP_KEYS[a.label];
      if (!key || !DEEP_SEED_KINDS[kindOf[a.seedId]]) return;
      var attrs = {}; attrs[key] = a.value;
      out.push({ id: 'attr:' + i, source: str(a.source, 60) + (a.seedValue ? ' \u00b7 ' + str(a.seedValue, 40) : ''), family: familyFor({ name: a.source, providerId: a.providerId }) || str(a.evidenceGroup, 80) || null, attrs: attrs, seedId: a.seedId, label: a.label });
    });
    return out;
  }
  function recordsFor(r) {
    var local = r && r.data && r.data.local || {};
    var recs = [];
    var fp = local.profileFingerprints;
    if (fp && Array.isArray(fp.profiles)) fp.profiles.slice(0, 60).forEach(function (p) { var x = profileRecord(p); if (x) recs.push(x); });
    if (local.investigation) recs = recs.concat(deepRecords(local.investigation));
    return recs;
  }
  var cache = typeof WeakMap === 'function' ? new WeakMap() : null;
  /*
   * forRun(r) -> { schema, note, compared, items, matches: [{ a, b, conflicts }] }
   * items: grouped conflicts across the result; matches: conflicts for each
   * fingerprint match pair (the links Lattice scored).
   */
  function forRun(r) {
    if (!r || typeof r !== 'object') return { schema: SCHEMA, note: NOTE, compared: 0, items: [], matches: [] };
    var local = r.data && r.data.local;
    var key = local && typeof local === 'object' ? local : null;
    if (cache && key && cache.has(key)) { var hit = cache.get(key); if (hit.fp === local.profileFingerprints && hit.inv === local.investigation) return hit.value; }
    var recs = recordsFor(r);
    var matches = [];
    var fp = local && local.profileFingerprints;
    if (fp && Array.isArray(fp.matches) && Array.isArray(fp.profiles)) {
      var byId = Object.create(null); fp.profiles.forEach(function (p) { if (p) byId[p.id] = p; });
      fp.matches.slice(0, 100).forEach(function (m) {
        var c = comparePair(profileRecord(byId[m.a]), profileRecord(byId[m.b]));
        if (c.length) matches.push({ a: m.a, b: m.b, conflicts: c });
      });
    }
    var value = { schema: SCHEMA, note: NOTE, compared: recs.length, items: summarize(recs), matches: matches };
    if (cache && key) cache.set(key, { fp: local.profileFingerprints, inv: local.investigation, value: value });
    return value;
  }
  function forMatch(run, m) {
    if (!m) return [];
    var x = (run && run.matches || []).filter(function (y) { return y.a === m.a && y.b === m.b; })[0];
    return x ? x.conflicts : [];
  }
  /* Conflicts touching one record (a profile row, a Deep Dive attribute). */
  function forRef(run, ref) {
    return (run && run.items || []).filter(function (c) { return c.refs.indexOf(ref) >= 0; });
  }
  /* Case link between two person entities, identity-type links only (a
     "knows" link between two different people is not a contradiction). */
  function forCaseLink(rel, src, tgt, isIdentityType) {
    if (!rel || !src || !tgt) return [];
    if (typeof isIdentityType === 'function' && !isIdentityType(rel.type)) return [];
    if (src.type !== 'person' || tgt.type !== 'person') return [];
    return comparePair({ id: src.key, source: str(src.display || src.value, 60), family: (src.sources || []).slice(0, 2).join(', ') || null, attrs: { name: src.display || src.value } },
      { id: tgt.key, source: str(tgt.display || tgt.value, 60), family: (tgt.sources || []).slice(0, 2).join(', ') || null, attrs: { name: tgt.display || tgt.value } });
  }

  /* Caution entries for a Why? breakdown: listed under "Lowered it" with no
     delta, so they never change the displayed score. */
  function cautions(list) {
    return (Array.isArray(list) ? list : []).map(function (c) {
      return { text: 'Conflict (caution, not scored): ' + c.attribute + ' ' + groupsOf(c).map(function (g) { return g.map(function (v) { return '\u201c' + v.value + '\u201d (' + v.source + ')'; }).join(', '); }).join(' vs '), delta: null };
    });
  }
  function groupsOf(c) {
    var g = [];
    (c.values || []).forEach(function (v) { var i = Number(v.group) || 0; (g[i] = g[i] || []).push(v); });
    return g.filter(Boolean);
  }

  // ---------------------------------------------------------------- render

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* Source and family on one line, without repeating the source ("GitHub (site data)", not "GitHub \u00b7 GitHub (site data)"). */
  function sourceText(v) {
    var src = String(v.source || ''), fam = String(v.family || '');
    if (!fam || fam === src) return src;
    return fam.toLowerCase().indexOf(src.toLowerCase()) === 0 ? fam : src + ' \u00b7 ' + fam;
  }
  /* One conflict: attribute, severity, the differing values side by side (one column per group), note. */
  function cardHtml(c) {
    var cols = groupsOf(c).map(function (g) {
      return '<div class="lt-conflict-col">' + g.map(function (v) { return '<p class="lt-conflict-val"><b>' + esc(v.value) + '</b><small>' + esc(sourceText(v)) + '</small></p>'; }).join('') + '</div>';
    });
    return '<div class="lt-conflict-card" data-conflict-attr="' + esc(c.attribute) + '" data-severity="' + esc(c.severity) + '">' +
      '<p class="lt-conflict-head"><b>' + esc(c.attribute.charAt(0).toUpperCase() + c.attribute.slice(1)) + '</b><span class="lt-conflict-sev lt-conflict-sev-' + esc(c.severity) + '">' + esc(c.severity) + '</span></p>' +
      '<div class="lt-conflict-vals">' + cols.join('<span class="lt-conflict-vs" aria-hidden="true">vs</span>') + '</div>' +
      '<p class="lt-conflict-note">' + esc(c.note) + '</p></div>';
  }
  /* "Conflict" badge disclosure for a link, match or finding. */
  function badgeHtml(list) {
    if (!Array.isArray(list) || !list.length) return '';
    var major = list.some(function (c) { return c.severity === 'major'; });
    var what = list.map(function (c) { return c.attribute; }).join(', ');
    return '<details class="lt-conflict" data-severity="' + (major ? 'major' : 'minor') + '" data-conflicts="' + list.length + '">' +
      '<summary class="lt-conflict-badge" aria-label="' + esc('Conflict: ' + what + ', values differ. Show side by side') + '" title="' + esc('Conflicting ' + what) + '">Conflict</summary>' +
      '<div class="lt-conflict-pop">' + list.map(cardHtml).join('') + '</div></details>';
  }
  function element(list, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = badgeHtml(list);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  /* "Conflicts" summary section for a result. */
  function sectionHtml(run) {
    if (!run || run.compared < 2) return '';
    var items = run.items || [];
    return '<section class="result-section lt-conflicts" data-conflicts="' + items.length + '"><h3>Conflicts</h3>' +
      (items.length ? '<div class="lt-conflict-list">' + items.map(cardHtml).join('') + '</div>' :
        '<p class="ua-empty lt-conflicts-none">No conflicting self-reported values among the ' + run.compared + ' profiles and findings compared. Missing values are never counted as agreement or conflict.</p>') +
      '<p class="result-note lt-conflicts-note">' + esc(NOTE) + '</p></section>';
  }
  function sectionElement(run, doc) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    var h = sectionHtml(run);
    if (!d || !h) return null;
    var t = d.createElement('template'); t.innerHTML = h;
    return t.content.firstElementChild;
  }
  function mdEsc(s) { return String(s == null ? '' : s).replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/\n+/g, ' '); }
  function markdownSection(list) {
    if (!Array.isArray(list) || !list.length) return '';
    var out = ['## Conflicts', '', NOTE, ''];
    list.forEach(function (c) {
      out.push('**' + mdEsc(c.attribute) + '** (' + c.severity + '): ' + groupsOf(c).map(function (g) { return g.map(function (v) { return mdEsc(v.value) + ' (' + mdEsc(v.source) + ')'; }).join(', '); }).join(' **vs** '));
      out.push('- Note: ' + mdEsc(c.note), '');
    });
    return out.join('\n');
  }
  function htmlSection(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return '<h2>Conflicts</h2><p class="note">' + esc(NOTE) + '</p><div class="lt-conflict-list">' + list.map(cardHtml).join('') + '</div>';
  }
  /* Styles for exported HTML (the app uses frontend/styles/results.css). */
  var EXPORT_CSS = '.lt-conflict-card{border:1px solid #f0d58a;border-radius:8px;padding:8px 10px;margin:6px 0;background:#fffaf0}.lt-conflict-head{display:flex;justify-content:space-between;margin:0 0 4px}.lt-conflict-sev{font-size:11px;text-transform:uppercase;color:#b25000}.lt-conflict-vals{display:flex;gap:10px;flex-wrap:wrap}.lt-conflict-col{flex:1 1 140px;min-width:0}.lt-conflict-val{margin:0 0 4px;overflow-wrap:anywhere}.lt-conflict-val small{display:block;color:#6e6e73}.lt-conflict-vs{align-self:center;color:#6e6e73;font-size:11px}.lt-conflict-note{margin:4px 0 0;color:#6e6e73;font-size:11.5px}';

  return {
    SCHEMA: SCHEMA, NOTE: NOTE, EXPORT_CSS: EXPORT_CSS,
    fold: fold, nameTokens: nameTokens, compareNames: compareNames, parseLocation: parseLocation, compareLocations: compareLocations, countryLabel: countryLabel,
    langList: langList, compareLanguages: compareLanguages, pronounSet: pronounSet, comparePronouns: comparePronouns, compareGender: compareGender,
    comparePair: comparePair, summarize: summarize, profileRecord: profileRecord, deepRecords: deepRecords, forRun: forRun, forMatch: forMatch, forRef: forRef, forCaseLink: forCaseLink,
    cautions: cautions, groupsOf: groupsOf, cardHtml: cardHtml, badgeHtml: badgeHtml, element: element, sectionHtml: sectionHtml, sectionElement: sectionElement,
    markdownSection: markdownSection, htmlSection: htmlSection, esc: esc,
  };
});
