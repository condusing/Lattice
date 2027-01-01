// Lattice engine section. Private shared state is supplied at initialization.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // defined at registration so detection and validation work wherever
  // the identifiers section is loaded. `digits` is the base-unit exponent.
  __lattice_env.CRYPTO_CHAINS = {
    bitcoin: { re: /^(?:bc1[a-z0-9]{20,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,61})$/, blockchair: "bitcoin", esplora: ["mempool.space", "https://mempool.space/api", "Blockstream", "https://blockstream.info/api"], unit: 1e8, digits: 8, unitName: "BTC", label: "Bitcoin", explorers: (a) => [["Blockchair", "https://blockchair.com/bitcoin/address/" + a], ["mempool.space", "https://mempool.space/address/" + a], ["Blockstream", "https://blockstream.info/address/" + a]] },
    ethereum: { re: /^0x[a-fA-F0-9]{40}$/, blockchair: "ethereum", unit: 1e18, digits: 18, unitName: "ETH", label: "Ethereum / EVM", explorers: (a) => [["Etherscan", "https://etherscan.io/address/" + a], ["Blockchair", "https://blockchair.com/ethereum/address/" + a], ["Blockscout", "https://eth.blockscout.com/address/" + a]] },
    litecoin: { re: /^(?:ltc1[a-z0-9]{20,87}|[LM3][a-km-zA-HJ-NP-Z1-9]{26,33})$/, blockchair: "litecoin", esplora: ["Litecoin Space", "https://litecoinspace.org/api"], unit: 1e8, digits: 8, unitName: "LTC", label: "Litecoin", explorers: (a) => [["Blockchair", "https://blockchair.com/litecoin/address/" + a], ["Litecoin Space", "https://litecoinspace.org/address/" + a]] },
    dogecoin: { re: /^D[a-zA-Z0-9]{32,33}$/, blockchair: "dogecoin", unit: 1e8, digits: 8, unitName: "DOGE", label: "Dogecoin", explorers: (a) => [["Blockchair", "https://blockchair.com/dogecoin/address/" + a], ["Dogechain", "https://dogechain.ca/address/" + a]] },
    tron: { re: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, unit: 1e6, digits: 6, unitName: "TRX", label: "Tron", explorers: (a) => [["Tronscan", "https://tronscan.org/#/address/" + a]] },
    ripple: { re: /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/, unit: 1e6, digits: 6, unitName: "XRP", label: "XRP Ledger", explorers: (a) => [["XRPScan", "https://xrpscan.com/account/" + a], ["Bithomp", "https://bithomp.com/explorer/" + a]] },
    monero: { re: /^(?:[48][1-9A-HJ-NP-Za-km-z]{94}|4[1-9A-HJ-NP-Za-km-z]{105})$/, unit: 1e12, digits: 12, unitName: "XMR", label: "Monero", explorers: () => [] },
    nano: { re: /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/, unit: 1e30, digits: 30, unitName: "XNO", label: "Nano", explorers: (a) => [["Nanolooker", "https://www.nanolooker.com/account/" + a], ["NanExplorer", "https://nanexplorer.com/nano/account/" + a]] },
    solana: { re: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, unit: 1e9, digits: 9, unitName: "SOL", label: "Solana", explorers: (a) => [["Solscan", "https://solscan.io/account/" + a], ["Solana Explorer", "https://explorer.solana.com/address/" + a]] },
  };

  __lattice_env.CRYPTO_ENTITY_KEYS = ["bitcoin", "ethereum", "litecoin", "dogecoin", "monero", "nano", "solana", "tron", "ripple"];
  __lattice_env.CRYPTO_KEY_CHAIN = { bitcoin: "bitcoin", ethereum: "ethereum", litecoin: "litecoin", dogecoin: "dogecoin", monero: "monero", nano: "nano", solana: "solana", tron: "tron", ripple: "ripple" };

  // ASCII top-level domains from the IANA root zone list (snapshot taken
  // December 2026), plus the reserved testing and documentation names
  // .test and .example (RFC 2606), which samples and fixtures use. A dotted word only counts as a domain when its last
  // label is a real TLD, so "jquery.min" or "config.local" never qualify.
  __lattice_env.KNOWN_TLDS = new Set("aaa aarp abb abbott abbvie abc able abogado abudhabi ac academy accenture accountant accountants aco actor ad ads adult ae aeg aero aetna af afl africa ag agakhan agency ai aig airbus airforce airtel akdn al alibaba alipay allfinanz allstate ally alsace alstom am amazon americanexpress americanfamily amex amfam amica amsterdam analytics android anquan anz ao aol apartments app apple aq aquarelle ar arab aramco archi army arpa art arte as asda asia associates at athleta attorney au auction audi audible audio auspost author auto autos aw aws ax axa az azure ba baby baidu banamex band bank bar barcelona barclaycard barclays barefoot bargains baseball basketball bauhaus bayern bb bbc bbt bbva bcg bcn bd be beats beauty beer berlin best bestbuy bet bf bg bh bharti bi bible bid bike bing bingo bio biz bj black blackfriday blockbuster blog bloomberg blue bm bms bmw bn bnpparibas bo boats boehringer bofa bom bond boo book booking bosch bostik boston bot boutique box br bradesco bridgestone broadway broker brother brussels bs bt build builders business buy buzz bv bw by bz bzh ca cab cafe cal call calvinklein cam camera camp canon capetown capital capitalone car caravan cards care career careers cars casa case cash casino cat catering catholic cba cbn cbre cc cd center ceo cern cf cfa cfd cg ch chanel channel charity chase chat cheap chintai christmas chrome church ci cipriani circle cisco citadel citi citic city ck cl claims cleaning click clinic clinique clothing cloud club clubmed cm cn co coach codes coffee college cologne com commbank community company compare computer comsec condos construction consulting contact contractors cooking cool coop corsica country coupon coupons courses cpa cr credit creditcard creditunion cricket crown crs cruise cruises cu cuisinella cv cw cx cy cymru cyou cz dad dance data date dating datsun day dclk dds de deal dealer deals degree delivery dell deloitte delta democrat dental dentist desi design dev dhl diamonds diet digital direct directory discount discover dish diy dj dk dm dnp do docs doctor dog domains dot download drive dtv dubai dupont durban dvag dvr dz earth eat ec eco edeka edu education ee eg email emerck energy engineer engineering enterprises epson equipment er ericsson erni es esq estate et eu eurovision eus events exchange expert exposed express extraspace fage fail fairwinds faith family fan fans farm farmers fashion fast fedex feedback ferrari ferrero fi fidelity fido film final finance financial fire firestone firmdale fish fishing fit fitness fj fk flickr flights flir florist flowers fly fm fo foo food football ford forex forsale forum foundation fox fr free fresenius frl frogans frontier ftr fujitsu fun fund furniture futbol fyi ga gal gallery gallo gallup game games gap garden gay gb gbiz gd gdn ge gea gent genting george gf gg ggee gh gi gift gifts gives giving gl glass gle global globo gm gmail gmbh gmo gmx gn godaddy gold goldpoint golf goodyear goog google gop got gov gp gq gr grainger graphics gratis green gripe grocery group gs gt gu gucci guge guide guitars guru gw gy hair hamburg hangout haus hbo hdfc hdfcbank health healthcare help here hermes hiphop hisamitsu hitachi hiv hk hkt hm hn hockey holdings holiday homedepot homegoods homes homesense honda horse hospital host hosting hot hotels hotmail house how hr hsbc ht hu hughes hyatt hyundai ibm icbc ice icu id ie ieee ifm ikano il im imamat imdb immo immobilien in inc industries infiniti info ing ink institute insurance insure int international intuit investments io ipiranga iq ir irish is ismaili ist istanbul it itau itv jaguar java jcb je jeep jetzt jewelry jio jll jm jmp jnj jo jobs joburg jot joy jp jpmorgan jprs juegos kaufen kddi ke kerryhotels kerryproperties kfh kg kh ki kia kids kim kindle kitchen kiwi km kn koeln komatsu kosher kp kpmg kpn kr krd kred kuokgroup kw ky kyoto kz la lacaixa lamborghini lamer land landrover lanxess lasalle lat latino latrobe law lawyer lb lc lds lease leclerc lefrak legal lego lexus lgbt li lidl life lifeinsurance lifestyle lighting like lilly limited limo lincoln link live living lk llc llp loan loans locker locus lol london lotte lotto love lpl lplfinancial lr ls lt ltd ltda lu lundbeck luxe luxury lv ly ma madrid maif maison makeup man management mango map market marketing markets marriott marshalls mattel mba mc mckinsey md me med media meet melbourne meme memorial men menu merck merckmsd mg mh miami microsoft mil mini mint mit mitsubishi mk ml mlb mls mm mma mn mo mobi mobile moda moe moi mom monash money monster mormon mortgage moscow moto motorcycles mov movie mp mq mr ms msd mt mtn mtr mu museum music mv mw mx my mz na nab nagoya name navy nba nc ne nec net netbank netflix network neustar new news next nextdirect nexus nf nfl ng ngo nhk ni nico nike nikon ninja nissan nissay nl no nokia norton now nowruz nowtv np nr nra nrw ntt nu nyc nz obi observer office okinawa olayan olayangroup ollo om omega one ong onl online ooo open oracle orange org organic origins osaka otsuka ott ovh pa page panasonic paris pars partners parts party pay pccw pe pet pf pfizer pg ph pharmacy phd philips phone photo photography photos physio pics pictet pictures pid pin ping pink pioneer pizza pk pl place play playstation plumbing plus pm pn pnc pohl poker politie porn post pr praxi press prime pro prod productions prof progressive promo properties property protection pru prudential ps pt pub pw pwc py qa qpon quebec quest racing radio re read realestate realtor realty recipes red redumbrella rehab reise reisen reit reliance ren rent rentals repair report republican rest restaurant review reviews rexroth rich richardli ricoh ril rio rip ro rocks rodeo rogers room rs rsvp ru rugby ruhr run rw rwe ryukyu sa saarland safe safety sakura sale salon samsclub samsung sandvik sandvikcoromant sanofi sap sarl sas save saxo sb sbi sbs sc scb schaeffler schmidt scholarships school schule schwarz science scot sd se search seat secure security seek select sener services seven sew sex sexy sfr sg sh shangrila sharp shell shia shiksha shoes shop shopping shouji show si silk sina singles site sj sk ski skin sky skype sl sling sm smart smile sn sncf so soccer social softbank software sohu solar solutions song sony soy spa space sport spot sr srl ss st stada staples star statebank statefarm stc stcgroup stockholm storage store stream studio study style su sucks supplies supply support surf surgery suzuki sv swatch swiss sx sy sydney systems sz tab taipei talk taobao target tatamotors tatar tattoo tax taxi tc tci td tdk team tech technology tel temasek tennis teva tf tg th thd theater theatre tiaa tickets tienda tips tires tirol tj tjmaxx tjx tk tkmaxx tl tm tmall tn to today tokyo tools top toray toshiba total tours town toyota toys tr trade trading training travel travelers travelersinsurance trust trv tt tube tui tunes tushu tv tvs tw tz ua ubank ubs ug uk unicom university uno uol ups us uy uz va vacations vana vanguard vc ve vegas ventures verisign versicherung vet vg vi viajes video vig viking villas vin vip virgin visa vision viva vivo vlaanderen vn vodka volvo vote voting voto voyage vu wales walmart walter wang wanggou watch watches weather weatherchannel web webcam weber website wed wedding weibo weir wf whoswho wien wiki williamhill win windows wine winners wme woodside work works world wow ws wtc wtf xbox xerox xin xxx xyz yachts yahoo yamaxun yandex ye yodobashi yoga yokohama you youtube yt yun za zappos zara zero zip zm zone zuerich zw test example".split(" "));
  // File extensions that are also TLDs (.zip, .mov, .md, .sh, .py ...) or
  // common artifact suffixes: a dotted name ending in one is a file name.
  const FILE_EXT = /\.(?:html?|js|mjs|cjs|ts|tsx|jsx|css|scss|json|txt|png|jpe?g|gif|svg|webp|ico|php|aspx?|jsp|exe|dll|so|pdf|docx?|xlsx?|pptx?|csv|log|ini|cfg|conf|bak|tmp|zip|rar|7z|tar|gz|tgz|py|rb|go|rs|java|kt|swift|sh|bat|ps1|md|xml|ya?ml|toml|lock|mp4|mp3|mov|avi|mkv|wav|flac|heic|dmg|apk|iso|img|bin)$/i;
  // Words that look like handles but are field labels, placeholders, code
  // annotations, chat mentions or JSON-LD keys ("u/name" in help text,
  // "@param", "@everyone", "@type"). Never reported as a username.
  __lattice_env.HANDLE_STOPWORDS = new Set([
    "name", "names", "username", "usernames", "user", "users", "user_name", "handle", "handles", "nick", "nickname", "email", "mail", "e-mail",
    "account", "accounts", "admin", "administrator", "root", "example", "examples", "test", "tests", "demo", "sample", "placeholder", "your_username",
    "yourname", "your_name", "yourhandle", "someone", "somebody", "anyone", "anonymous", "unknown", "null", "undefined", "none", "nil", "true", "false",
    "value", "values", "label", "type", "id", "ids", "key", "field", "here", "everyone", "channel", "all", "me", "you", "him", "her", "them", "us",
    "home", "login", "logout", "signin", "signup", "register", "support", "info", "contact", "help", "team", "staff", "mod", "mods", "bot", "bots",
    "param", "params", "return", "returns", "throws", "author", "since", "see", "link", "deprecated", "override", "todo", "fixme", "note",
    "media", "import", "include", "keyframes", "font-face", "charset", "supports", "page", "apply", "layer", "extend", "mixin", "use", "forward",
    "context", "graph", "language", "vocab", "base", "list", "set", "reverse", "nest", "version", "container", "index", "json",
  ]);
  __lattice_env.isPlausibleHandle = function isPlausibleHandle(raw, opts) {
    const h = String(raw || "").replace(/^@/, "").replace(/[.]+$/, "");
    if (!/^[A-Za-z0-9_.-]{2,40}$/.test(h)) return false;
    const l = h.toLowerCase();
    if (__lattice_env.RESERVED_PATH_WORDS?.has(l) || __lattice_env.HANDLE_STOPWORDS.has(l)) return false;
    if (/^\d+$/.test(h)) return false; // "@2", "u/12345": references, not handles
    if (/^[._-]|[._-]{2}/.test(h)) return false;
    if (FILE_EXT.test(h)) return false;
    // "@example.org" is a domain written after an @, not a handle. A profile
    // URL path may still carry a domain-shaped handle (Bluesky).
    const dot = l.lastIndexOf(".");
    if (!opts?.domainOk && dot > 0 && __lattice_env.KNOWN_TLDS.has(l.slice(dot + 1))) return false;
    return true;
  };
  // Phone words that make a bare digit run a phone number ("tel 2025550143").
  const PHONE_CONTEXT = /(?:\b(?:tel|tele(?:phone)?|phone|ph|mobile|mob|cell|call|text|sms|fax|whatsapp|signal|viber|telegram|contact|hotline|number)\b|☎|📞)[\s.:#-]*(?:\(?\w{0,8}\)?[\s.:#-]*)?$/i;
  // Labels that make a digit run something else (an order, invoice, account
  // or tracking number, an ISBN or a price).
  const NOT_PHONE_CONTEXT = /(?:\b(?:order|invoice|inv|ticket|ref|reference|id|uid|pid|no|nr|serial|sku|isbn|issn|ssn|ein|tin|vat|iban|account|acct|routing|tracking|case|claim|policy|patent|build|version|ver|rev|block|tx|height|timestamp|epoch|zip|postcode|price|total|amount|balance|usd|eur|gbp)\b|[#№$€£¥₹])[\s.:#=-]*$/i;
  // A phone candidate must look like a phone number in its context: dates,
  // dotted IPs and versions, prices, timestamps and long IDs are rejected.
  __lattice_env.phoneCandidateOk = function phoneCandidateOk(value, before, after) {
    const v = String(value || "").trim(), digits = v.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) return false;
    const pre = String(before || "").slice(-28), post = String(after || "").slice(0, 6);
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v) || (v.match(/\./g) || []).length >= 3) return false;
    if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}\b/.test(v) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(v)) return false;
    if (/^[.,]\d|^\s*%|^[:]\d/.test(post) || /[$€£¥₹]\s*$/.test(pre) || /\d[.,]$/.test(pre)) return false;
    if (/[\/=]$/.test(pre) || /^[\/=]/.test(post)) return false; // a path or query segment
    const context = PHONE_CONTEXT.test(pre);
    if (!context && NOT_PHONE_CONTEXT.test(pre)) return false;
    // One run inside a longer row of bare numbers ("2400 604800 1800" in a
    // DNS SOA record, table columns, timers) is not a dialling pattern.
    if (!context && (/(?:^|[\s:,;(\[])\d{1,12}\s+$/.test(pre) || /^\s+\d+(?:\s|$)/.test(post))) return false;
    const plus = /^(?:\+|00)/.test(v);
    const grouped = /[\s().-]/.test(v.replace(/^\+/, ""));
    // A bare run of digits is an ID or timestamp unless a phone word sits right before it.
    if (!plus && !grouped) return context && digits.length <= 13;
    if (plus) return digits.length >= 8;
    // National formats: 10–13 digits with separators. Groups of a single
    // digit only (1-2-3-4) are not a dialling pattern.
    if (digits.length < 10 && !context) return false;
    const groups = v.split(/[\s().-]+/).filter(Boolean);
    if (groups.length > 1 && groups.every((g) => g.length <= 1)) return false;
    return true;
  };
  // "jane [at] example [dot] com", "jane(at)example(dot)com", "jane AT example
  // DOT com" and plain "jane at example dot com" ending in a real TLD.
  const OBFUSCATED_EMAIL = /(?:^|[^A-Za-z0-9._%+-])([A-Za-z0-9][A-Za-z0-9._%+-]{0,63})\s*(?:[\[({<]\s*(?:at|@)\s*[\])}>]|\s(?:at|AT)\s|\s@\s)\s*((?:[A-Za-z0-9-]{1,63}\s*(?:[\[({<]\s*(?:dot|\.)\s*[\])}>]|\s(?:dot|DOT)\s|\s\.\s|\.)\s*)+[A-Za-z]{2,24})(?![A-Za-z0-9])/g;

  __lattice_env.extractEntities = function extractEntities(text) {
    const src = String(text || "");
    const out = {
      emails: [], phones: [], ipv4: [], ipv6: [], urls: [], domains: [],
      handles: [], bitcoin: [], ethereum: [], litecoin: [], dogecoin: [],
      monero: [], nano: [], solana: [], tron: [], ripple: [],
      md5: [], sha1: [], sha256: [], uuids: [], macs: [], ibans: [],
      coordinates: [], base64: [], dates: [], platforms: [],
    };
    if (!src) return out;
    const seen = new Set();
    const push = (key, value, cap) => {
      const v = String(value || "").trim();
      if (!v || seen.has(key + "\u0000" + v) || out[key].length >= cap) return;
      seen.add(key + "\u0000" + v);
      out[key].push(v);
    };
    // Character ranges already claimed by an email or a URL; a domain or a
    // handle inside one of them is part of that identifier, not a second one.
    const claimed = [];
    const claim = (from, to) => claimed.push([from, to]);
    const inClaimed = (i, len) => claimed.some(([a, b]) => i >= a && i + len <= b);
    // every crypto candidate must pass its chain's local checksum
    // (Base58Check, Bech32/Bech32m, EIP-55 for mixed-case hex, Blake2b for
    // Nano, 32-byte decode for Solana). Monero is format-only. One address lands in one
    // chain list: the first chain whose validation passes.
    const cryptoSeen = new Set();
    const pushCrypto = (key, chain, value) => {
      const v = String(value || "");
      if (cryptoSeen.has(v)) return;
      let check;
      try { check = __lattice_env.validateCryptoAddress(v, chain); } catch (_) { check = null; }
      if (!check || check.valid === false) return;
      cryptoSeen.add(v);
      push(key, v, 12);
    };
    const handleSet = new Set();
    const addHandle = (h, opts) => {
      h = String(h || "").replace(/^@/, "").replace(/[.]+$/, "");
      if (__lattice_env.isPlausibleHandle(h, opts) && !handleSet.has(h.toLowerCase()) && out.handles.length < 24) {
        handleSet.add(h.toLowerCase());
        out.handles.push(h);
      }
    };
    for (const m of src.matchAll(/https?:\/\/[^\s<>"'`\\)\]}]+/g)) {
      const u = m[0].replace(/[.,;:!?…]+$/, "");
      claim(m.index, m.index + u.length);
      push("urls", u, 30);
    }
    for (const m of src.matchAll(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,24}/g)) {
      const v = m[0], at = v.indexOf("@"), local = v.slice(0, at), domain = v.slice(at + 1).toLowerCase();
      const before = src.charAt(m.index - 1), after = src.slice(m.index + v.length, m.index + v.length + 2);
      claim(m.index, m.index + v.length);
      // "@alice@mastodon.social" is a fediverse account, not a mailbox.
      if (before === "@") { addHandle(local); continue; }
      // "logo@2x.png" is an asset name; "git@github.com:org/repo" is an SSH remote.
      if (FILE_EXT.test(domain) || (/^:[\w~]/.test(after) && local.toLowerCase() === "git")) continue;
      if (/^\.|\.\.|\.$/.test(local) || /\.\./.test(domain)) continue;
      if (!__lattice_env.KNOWN_TLDS.has(domain.slice(domain.lastIndexOf(".") + 1))) continue;
      push("emails", v, 40);
    }
    // Obfuscated addresses are normalised to their plain form.
    for (const m of src.matchAll(OBFUSCATED_EMAIL)) {
      const local = m[1], rawDomain = m[2];
      const plainWords = !/[\[({<]/.test(m[0]);
      const domain = rawDomain.replace(/\s*(?:[\[({<]\s*(?:dot|\.)\s*[\])}>]|\s(?:dot|DOT)\s|\s\.\s|\.)\s*/g, ".").toLowerCase();
      const tld = domain.slice(domain.lastIndexOf(".") + 1);
      if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,24}$/.test(domain) || !__lattice_env.KNOWN_TLDS.has(tld)) continue;
      // Bare " at ... dot ..." prose needs a common mail TLD to count.
      if (plainWords && !/\b(?:dot|DOT)\b/.test(rawDomain)) continue;
      if (plainWords && !/^(?:com|net|org|edu|gov|io|co|me|info|biz|us|uk|de|fr|nl|ca|au|ru|in|jp|br|it|es|ch|se|no|pl)$/.test(tld)) continue;
      if (/^\.|\.\.|\.$/.test(local)) continue;
      const idx = m.index + m[0].indexOf(local);
      claim(idx, m.index + m[0].length);
      push("emails", local + "@" + domain, 40);
    }
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9.])((?:bc1[a-z0-9]{20,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,61}))(?![A-Za-z0-9])/g)) pushCrypto("bitcoin", "bitcoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(0x[a-fA-F0-9]{40})(?![A-Za-z0-9])/g)) pushCrypto("ethereum", "ethereum", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:ltc1[a-z0-9]{20,87}|[LM][a-km-zA-HJ-NP-Z1-9]{26,33}))(?![A-Za-z0-9])/g)) pushCrypto("litecoin", "litecoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(D[a-km-zA-HJ-NP-Z1-9]{32,33})(?![A-Za-z0-9])/g)) pushCrypto("dogecoin", "dogecoin", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(T[1-9A-HJ-NP-Za-km-z]{33})(?![A-Za-z0-9])/g)) pushCrypto("tron", "tron", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])(r[1-9A-HJ-NP-Za-km-z]{24,34})(?![A-Za-z0-9])/g)) pushCrypto("ripple", "ripple", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:[48][1-9A-HJ-NP-Za-km-z]{94}|4[1-9A-HJ-NP-Za-km-z]{105}))(?![A-Za-z0-9])/g)) pushCrypto("monero", "monero", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9_])((?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59})(?![A-Za-z0-9_])/g)) pushCrypto("nano", "nano", m[1]);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9/._-])([1-9A-HJ-NP-Za-km-z]{32,44})(?![A-Za-z0-9/._-])/g)) {
      // Solana keys are bare base58 with no prefix or checksum; require
      // mixed case and digits so plain words and handles never qualify.
      if (/[a-z]/.test(m[1]) && /[A-Z]/.test(m[1]) && /\d/.test(m[1])) pushCrypto("solana", "solana", m[1]);
    }
    for (const m of src.matchAll(/(?:^|[^0-9A-Za-z.])((?:\d{1,3}\.){3}\d{1,3})(?![0-9A-Za-z.]|\.\d)/g)) {
      const octets = m[1].split(".");
      if (octets.some((n) => Number(n) > 255)) continue;
      // "010.002.003.004" style zero-padded groups are versions or dates.
      if (octets.some((n) => n.length > 1 && n[0] === "0")) continue;
      // Version numbers and user-agent tokens: "v1.2.3.4", "version 10.0.0.1",
      // "Chrome/131.0.0.0", "build 4.1.0.12".
      const start = m.index + m[0].indexOf(m[1]);
      const pre = src.slice(Math.max(0, start - 16), start);
      if (/(?:\bv|\bver\.?|\bversion|\bbuild|\brelease|\brev(?:ision)?|\bupdate|\bpatch|\bfirmware|\bfw|\bsdk|\bapi)\s*:?\s*$/i.test(pre) || /[A-Za-z][\w-]*\/$/.test(pre)) continue;
      push("ipv4", m[1], 24);
    }
    // URL's IPv6 parser validates the entire candidate, including compression
    // and an optional embedded IPv4 suffix. Never accept a partial address.
    for (const m of src.matchAll(/(?:^|[^0-9A-Za-z:.])([0-9A-Fa-f:.]*:[0-9A-Fa-f:.]+)(?![0-9A-Za-z:.])/g)) {
      const candidate = m[1];
      if ((candidate.match(/:/g) || []).length < 2) continue;
      // Clock times ("12:30:45") and MAC addresses are not IPv6.
      if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(candidate) || /^[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}$/.test(candidate)) continue;
      try { new URL("http://[" + candidate + "]/"); push("ipv6", candidate, 12); } catch (_) {}
    }
    const hostLike = /\b((?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24})\b/g;
    for (const m of src.matchAll(hostLike)) {
      // "jane.doe" in "jane.doe@example.org" is an email local part, not a
      // host; the host inside an email or URL belongs to that identifier.
      if (src.charAt(m.index + m[0].length) === "@") continue;
      if (inClaimed(m.index, m[0].length)) continue;
      // "@example.org" written as a mention and "name.php?" style paths.
      if (src.charAt(m.index - 1) === "@" && !/\s/.test(src.charAt(m.index - 2) || " ")) continue;
      const d = m[1].toLowerCase().replace(/^www\./, "");
      // File names such as report.pdf or app.js are not hosts.
      if (FILE_EXT.test(d)) continue;
      if (!__lattice_env.KNOWN_TLDS.has(d.slice(d.lastIndexOf(".") + 1))) continue;
      // Version-like labels ("v1.2.app") and single-letter abbreviations ("e.g").
      if (/^v?\d+(?:\.\d+)+\./.test(d)) continue;
      push("domains", d, 40);
    }
    const phoneDigits = new Set();
    const tryPhone = (value, index) => {
      const v = String(value || "").trim();
      const digits = v.replace(/\D/g, "");
      if (inClaimed(index, v.length)) return;
      if (!__lattice_env.phoneCandidateOk(v, src.slice(Math.max(0, index - 28), index), src.slice(index + v.length, index + v.length + 6))) return;
      for (const d of phoneDigits) if (d === digits || d.endsWith(digits) || digits.endsWith(d)) return;
      if (out.phones.length >= 20) return;
      phoneDigits.add(digits);
      push("phones", v, 20);
    };
    // International numbers in grouped national formats (+44 20 7946 0958,
    // +49 30 123456, +33 1 23 45 67 89, 0044 20 7946 0958).
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9+])((?:\+|00)[1-9]\d{0,2}(?:[\s.-]?\(?\d{1,4}\)?){2,6})(?![A-Za-z0-9])/g)) tryPhone(m[1], m.index + m[0].indexOf(m[1]));
    // North American and other national forms: (202) 555-0143, 202.555.0143, 020 7946 0958.
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9+])((?:1[\s.-]?)?\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4})(?![A-Za-z0-9])/g)) tryPhone(m[1], m.index + m[0].indexOf(m[1]));
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])((?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{2,4}[\s.-]?\d{2,4}[\s.-]?\d{3,4})(?![A-Za-z0-9]|[.,]\d|-\d)/g)) tryPhone(m[1], m.index + m[0].indexOf(m[1]));
    for (const m of src.matchAll(/\b[0-9a-fA-F]{32}\b/g)) push("md5", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{40}\b/g)) push("sha1", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{64}\b/g)) push("sha256", m[0], 12);
    for (const m of src.matchAll(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/g)) push("uuids", m[0], 16);
    for (const m of src.matchAll(/\b[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}\b/g)) push("macs", m[0], 16);
    for (const m of src.matchAll(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g)) push("ibans", m[0], 12);
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9.])(-?\d{1,3}(?:\.\d{1,8})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,8})?)(?![0-9A-Za-z]|\.\d)/g)) {
      if (Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) push("coordinates", m[1] + "," + m[2], 12);
    }
    for (const m of src.matchAll(/(\d{1,3})[°º]\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)?["″]\s*[NSns][,\s]+(\d{1,3})[°º]\s*(\d{1,2})['′]\s*(\d{1,2}(?:\.\d+)?)?["″]\s*[EWew]/g)) {
      const [lat,lm,ls,lon,om,os]=[m[1],m[2],m[3]||0,m[4],m[5],m[6]||0].map(Number);
      if (lat<=90 && lon<=180 && lm<60 && om<60 && ls<60 && os<60 && (lat<90 || (!lm&&!ls)) && (lon<180 || (!om&&!os))) push("coordinates", m[0].replace(/\s+/g," "), 8);
    }
    for (const m of src.matchAll(/(?:^|[^A-Za-z0-9+/=])([A-Za-z0-9+/]{80,}={0,2})(?![A-Za-z0-9+/=])/g)) push("base64", m[1], 6);
    for (const d of __lattice_env.extractDates(src, 24)) push("dates", d, 24);
    for (const [label, re] of __lattice_env.PLATFORM_NAMES) if (re.test(src)) push("platforms", label, 40);
    for (const raw of out.urls) {
      let u; try { u = new URL(raw); } catch { continue; }
      const host = u.hostname.replace(/^www\.|^m\.|^mobile\./, "").toLowerCase();
      if (!__lattice_env.SOCIAL_HOSTS || !(host in __lattice_env.SOCIAL_HOSTS)) continue;
      const parts = u.pathname.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch (_) { return x; } });
      if (!parts.length) continue;
      const prefix = __lattice_env.SOCIAL_HOSTS[host];
      // "/@name" is the handle form on YouTube, TikTok, Medium, Threads and Mastodon.
      if (parts[0].length > 1 && parts[0].startsWith("@")) addHandle(parts[0].slice(1));
      else if (prefix === "@") addHandle(parts[0] === "@" ? parts[1] : parts[0]);
      else if (prefix === null) addHandle(parts[0]);
      else {
        const i = parts.indexOf(prefix);
        if (i !== -1 && parts[i + 1]) addHandle(parts[i + 1], { domainOk: host === "bsky.app" });
      }
    }
    // Scheme-less profile paths (twitter.com/name) and Reddit-style u/name.
    for (const m of src.matchAll(/(?:^|[\s("'])(?:www\.)?((?:twitter|x|instagram|github|gitlab|tiktok|twitch|t|telegram|threads|youtube|medium|keybase|bsky)\.(?:com|me|tv|net|io|app))\/(?:profile\/)?(@?[A-Za-z0-9_.-]{2,40})(?![A-Za-z0-9_.\/-])/g)) addHandle(m[2]);
    for (const m of src.matchAll(/(?:^|[\s("'])\/?u\/([A-Za-z0-9_-]{3,20})(?![A-Za-z0-9_\/-])/g)) addHandle(m[1]);
    for (const m of src.matchAll(/(?:^|[\s("'\[,;>])@([A-Za-z0-9_.]{2,40})(?![A-Za-z0-9_@\/-])/g)) {
      // "@example.org" after a space is a domain, "@babel/core" a package,
      // "@alice@host" a fediverse account (handled with the emails above).
      addHandle(m[1]);
    }
    return out;
  };

  __lattice_env.entityTotals = function entityTotals(entities) {
    const t = {};
    let total = 0;
    for (const [k, v] of Object.entries(entities || {})) {
      if (Array.isArray(v)) { t[k] = v.length; total += v.length; }
    }
    t.total = total;
    return t;
  };

  __lattice_env.detectCryptoChain = function detectCryptoChain(address) {
    const a = String(address || "").trim();
    // the first chain whose format matches AND whose local checksum does
    // not fail wins; if every matching chain fails validation, the first
    // format match is returned so the caller can report the failed checksum.
    let firstMatch = null;
    for (const [chain, cfg] of Object.entries(__lattice_env.CRYPTO_CHAINS)) {
      if (!cfg.re.test(a)) continue;
      if (!firstMatch) firstMatch = chain;
      let v = null;
      try { v = __lattice_env.validateCryptoAddress(a, chain); } catch (_) { v = null; }
      if (!v || v.valid !== false) return chain;
    }
    return firstMatch;
  };

  __lattice_env.requireText = function requireText(query) {
    if (
      typeof query !== "string" ||
      !query.trim() ||
      query.length > 512 ||
      /[\x00-\x1f]/.test(query)
    )
      throw Error(
        "Enter a query of 1–512 characters without control characters.",
      );
    return query.trim();
  };

  __lattice_env.emailQuery = function emailQuery(q) {
    q = __lattice_env.requireText(q);
    // one address only; local part per RFC 5322 atext, dotted domain.
    if (q.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(q) || /^\.|\.\.|\.@/.test(q))
      throw Error("Enter a complete email address, such as name@example.com.");
    return q;
  };

  // Input normalization, applied before a module validates its query.
  // Turns pasted forms people actually copy (profile URLs, mailto: links,
  // "Name <address>", BIP-21 payment URIs) into the bare identifier. Returns
  // the original string when nothing applies; validation still decides.
  const PROFILE_HOSTS = /^(?:www\.|m\.|mobile\.)?(github\.com|gitlab\.com|codeberg\.org|twitter\.com|x\.com|instagram\.com|threads\.net|tiktok\.com|youtube\.com|twitch\.tv|reddit\.com|old\.reddit\.com|medium\.com|dev\.to|keybase\.io|news\.ycombinator\.com|chess\.com|lichess\.org|bsky\.app|t\.me|telegram\.me|pinterest\.com|soundcloud\.com|npmjs\.com|hub\.docker\.com|facebook\.com|linkedin\.com)$/i;
  __lattice_env.normalizeQuery = function normalizeQuery(module, raw) {
    if (typeof raw !== "string") return raw;
    let q = raw.trim();
    if (!q) return raw;
    if (module === "username") {
      let u = null;
      try { if (/^https?:\/\//i.test(q) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(q)) u = new URL(/^https?:/i.test(q) ? q : "https://" + q); } catch (_) {}
      if (u && PROFILE_HOSTS.test(u.hostname)) {
        const parts = u.pathname.split("/").filter(Boolean);
        const skip = ["user", "u", "users", "in", "c", "channel", "profile", "~", "package"];
        let seg = parts.find((p, i) => !(i === 0 && skip.includes(p.toLowerCase())) && !/^(?:@)?$/.test(p));
        if (/news\.ycombinator\.com$/i.test(u.hostname)) seg = u.searchParams.get("id") || seg;
        if (/bsky\.app$/i.test(u.hostname) && parts[0] === "profile") seg = parts[1];
        if (seg) { try { seg = decodeURIComponent(seg); } catch (_) {} return seg.replace(/^[@~]/, ""); }
      }
      return q.replace(/^@/, "");
    }
    if (module === "email") {
      const angle = q.match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/);
      if (angle) q = angle[1];
      q = q.replace(/^mailto:/i, "").replace(/\?.*$/, "").replace(/^[<"'(]+|[>"'),;.]+$/g, "");
      try { if (/%40/i.test(q)) q = decodeURIComponent(q); } catch (_) {}
      const at = q.lastIndexOf("@");
      if (at > 0) q = q.slice(0, at) + "@" + q.slice(at + 1).toLowerCase().replace(/\.$/, "");
      return q;
    }
    if (module === "crypto") {
      const m = q.match(/^(?:bitcoin|litecoin|dogecoin|ethereum|monero|solana|tron|ripple|xrpl|xrp):(?:pay-)?([A-Za-z0-9]+)(?:@\d+)?(?:[/?].*)?$/i);
      if (m) return m[1];
      // nano:<account>?amount=… (the account itself contains an underscore).
      const n = q.match(/^nano:((?:nano|xrb)_[a-z0-9]{60})(?:[/?].*)?$/i);
      return n ? n[1] : q;
    }
    return raw;
  };

  __lattice_env.parseNetwork = function parseNetwork(raw) {
    let q = __lattice_env.requireText(raw);
    let host = q;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) {
      const u = new URL(q);
      if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
        throw Error("Enter a public IP address or domain.");
      host = u.hostname;
    }
    host = host
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "")
      .toLowerCase();
    if (/^\d+(\.\d+){3}$/.test(host)) {
      if (
        host
          .split(".")
          .some((x) => Number(x) > 255 || (x.length > 1 && x.startsWith("0")))
      )
        throw Error("Invalid IPv4 address.");
      return { host, type: "ip" };
    }
    if (host.includes(":")) {
      try {
        new URL("https://[" + host + "]/");
        return { host, type: "ip" };
      } catch (_) {
        throw Error("Invalid IPv6 address.");
      }
    }
    try {
      host = new URL("https://" + host).hostname;
    } catch (_) {
      throw Error("Invalid domain.");
    }
    if (
      host.length > 253 ||
      !host.includes(".") ||
      !host
        .split(".")
        .every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)) ||
      /^\d+(?:\.\d+)+$/.test(host)
    )
      throw Error("Enter a valid domain or IP address.");
    return { host, type: "domain" };
  };

  __lattice_env.dnsQuery = async function dnsQuery(ctx, domain, type) {
    return __lattice_env.source(
      ctx,
      "DNS " + type,
      "https://dns.google/resolve?name=" +
        encodeURIComponent(domain) +
        "&type=" +
        type,
      {},
      (d) => {
        if (d.Status !== 0 && d.Status !== 3)
          throw Error("DNS resolver returned status " + d.Status);
        return {
          dnsStatus: d.Status,
          records: (d.Answer || []).map((a) => ({
            name: a.name,
            type: a.type,
            ttl: a.TTL,
            data: a.data,
          })),
          note:
            d.Status === 3
              ? "NXDOMAIN from this resolver at the request time."
              : "An empty record list does not prove that the domain or mailbox is invalid.",
        };
      },
    );
  };

  __lattice_env.cloudflareDns = async function cloudflareDns(ctx, domain, type) {
    return __lattice_env.source(
      ctx,
      "Cloudflare DNS " + type,
      "https://cloudflare-dns.com/dns-query?name=" +
        encodeURIComponent(domain) +
        "&type=" +
        type,
      { headers: { Accept: "application/dns-json" } },
      (d) => {
        if (d.Status !== 0 && d.Status !== 3)
          throw Error("DNS resolver returned status " + d.Status);
        return {
          dnsStatus: d.Status,
          records: (d.Answer || []).map((a) => ({
            name: a.name,
            type: a.type,
            ttl: a.TTL,
            data: a.data,
          })),
          note: "DNS responses describe the domain, not individual mailboxes.",
        };
      },
    );
  };

  // Optional key for a source that also works without one (urlscan, OTX,
  // EmailRep): sent only with keyed checks on, the local server running and
  // the provider not switched off; otherwise the keyless request runs.
  __lattice_env.optionalKeyHeaders = async function optionalKeyHeaders(ctx, id, header) {
    if (!__lattice_env.isLocalPage || !ctx.options.useKeyed || __lattice_env.providerDisabled(ctx, id)) return {};
    let key = "";
    try { key = (await ctx.key(id)) || ""; } catch (_) { key = ""; }
    return key ? { [header]: key } : {};
  };
  __lattice_env.keyed = async function keyed(ctx, id, name, url, headers = {}, transform = (x) => x) {
    if (__lattice_env.providerDisabled(ctx, id)) {
      __lattice_env.skippedBySettings(ctx, name);
      return null;
    }
    if (!__lattice_env.isLocalPage) {
      __lattice_env.omitted(
        ctx,
        name,
        "This provider requires credentials and a compatible backend; unavailable in the browser-only edition.",
      );
      return null;
    }
    if (!ctx.options.useKeyed) {
      __lattice_env.omitted(
        ctx,
        name,
        "Not checked: optional keyed or paid provider checks were not selected for this run.",
      );
      return null;
    }
    const key = await ctx.key(id);
    if (!key) {
      __lattice_env.omitted(ctx, name, "Optional API key not configured in Settings.");
      return null;
    }
    return __lattice_env.source(
      ctx,
      name,
      typeof url === "function" ? url(key) : url,
      { headers: typeof headers === "function" ? headers(key) : headers },
      transform,
    );
  };

  __lattice_env.keyedPost = async function keyedPost(ctx, id, name, url, body, transform = (x) => x) {
    if (__lattice_env.providerDisabled(ctx, id)) {
      __lattice_env.skippedBySettings(ctx, name);
      return null;
    }
    if (!__lattice_env.isLocalPage) {
      __lattice_env.omitted(
        ctx,
        name,
        "This provider requires credentials and a compatible backend; unavailable in the browser-only edition.",
      );
      return null;
    }
    if (!ctx.options.useKeyed) {
      __lattice_env.omitted(
        ctx,
        name,
        "Not checked: optional keyed or paid provider checks were not selected for this run.",
      );
      return null;
    }
    const key = await ctx.key(id);
    if (!key) {
      __lattice_env.omitted(ctx, name, "Optional API key not configured in Settings.");
      return null;
    }
    const payload = typeof body === "function" ? body(key) : body;
    return __lattice_env.source(
      ctx,
      name,
      url,
      {
        method: "POST",
        headers: { "x-api-key": key, "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      transform,
    );
  };

  // ── Address validation primitives (pure, synchronous, offline) ──────
  // SHA-256 (base58check), Keccak-256 (EIP-55), base58 with a selectable
  // alphabet, and bech32/bech32m (BIP-173/BIP-350). Validation is local and
  // never contacts a network; a passing checksum proves the string is
  // well-formed, not that the address was ever used.
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  __lattice_env.sha256Bytes = function sha256Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input || []);
    const l = bytes.length, n = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(n);
    m.set(bytes); m[l] = 0x80;
    const bitLen = l * 8, hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
    m[n - 8] = hi >>> 24; m[n - 7] = (hi >>> 16) & 255; m[n - 6] = (hi >>> 8) & 255; m[n - 5] = hi & 255;
    m[n - 4] = lo >>> 24; m[n - 3] = (lo >>> 16) & 255; m[n - 2] = (lo >>> 8) & 255; m[n - 1] = lo & 255;
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const w = new Array(64), rotr = (x, k) => (x >>> k) | (x << (32 - k));
    for (let i = 0; i < n; i += 64) {
      for (let t = 0; t < 16; t++) w[t] = ((m[i + 4 * t] << 24) | (m[i + 4 * t + 1] << 16) | (m[i + 4 * t + 2] << 8) | m[i + 4 * t + 3]) >>> 0;
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[t] + w[t]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) { out[4 * i] = H[i] >>> 24; out[4 * i + 1] = (H[i] >>> 16) & 255; out[4 * i + 2] = (H[i] >>> 8) & 255; out[4 * i + 3] = H[i] & 255; }
    return out;
  };

  const KECCAK_RC = [
    "0x0000000000000001", "0x0000000000008082", "0x800000000000808A", "0x8000000080008000",
    "0x000000000000808B", "0x0000000080000001", "0x8000000080008081", "0x8000000000008009",
    "0x000000000000008A", "0x0000000000000088", "0x0000000080008009", "0x000000008000000A",
    "0x000000008000808B", "0x800000000000008B", "0x8000000000008089", "0x8000000000008003",
    "0x8000000000008002", "0x8000000000000080", "0x000000000000800A", "0x800000008000000A",
    "0x8000000080008081", "0x8000000000008080", "0x0000000080000001", "0x8000000080008008",
  ];
  const KECCAK_ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  // Keccak-256 with the original Keccak padding (0x01), as Ethereum uses it.
  __lattice_env.keccak256Bytes = function keccak256Bytes(input) {
    const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input || []);
    const M = (1n << 64n) - 1n, RC = KECCAK_RC.map((x) => BigInt(x)), rate = 136;
    const rot = (v, k) => (k === 0 ? v : ((v << BigInt(k)) | (v >> BigInt(64 - k))) & M);
    const s = new Array(25).fill(0n);
    const padLen = rate - (bytes.length % rate), msg = new Uint8Array(bytes.length + padLen);
    msg.set(bytes); msg[bytes.length] ^= 0x01; msg[msg.length - 1] ^= 0x80;
    for (let off = 0; off < msg.length; off += rate) {
      for (let i = 0; i < rate / 8; i++) {
        let lane = 0n;
        for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(msg[off + i * 8 + b]);
        s[i] ^= lane;
      }
      for (let r = 0; r < 24; r++) {
        const C = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
        for (let x = 0; x < 5; x++) {
          const D = C[(x + 4) % 5] ^ rot(C[(x + 1) % 5], 1);
          for (let y = 0; y < 25; y += 5) s[x + y] ^= D;
        }
        const B = new Array(25);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rot(s[x + 5 * y], KECCAK_ROT[x + 5 * y]);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ (~B[(x + 1) % 5 + 5 * y] & M & B[(x + 2) % 5 + 5 * y]);
        s[0] ^= RC[r];
      }
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++) { let lane = s[i]; for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(lane & 255n); lane >>= 8n; } }
    return out;
  };

  // BLAKE2b (RFC 7693), unkeyed, with a 1–64 byte digest. Nano account
  // checksums are a 5-byte BLAKE2b of the public key.
  const BLAKE2B_IV = ["0x6a09e667f3bcc908", "0xbb67ae8584caa73b", "0x3c6ef372fe94f82b", "0xa54ff53a5f1d36f1", "0x510e527fade682d1", "0x9b05688c2b3e6c1f", "0x1f83d9abfb41bd6b", "0x5be0cd19137e2179"].map((x) => BigInt(x));
  const BLAKE2B_SIGMA = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
    [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4], [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
    [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13], [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
    [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11], [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
    [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5], [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
  ];
  __lattice_env.blake2bBytes = function blake2bBytes(input, outLen = 64) {
    const bytes = input instanceof Uint8Array ? input : Uint8Array.from(input || []);
    if (!Number.isInteger(outLen) || outLen < 1 || outLen > 64) throw Error("BLAKE2b digest length must be 1–64 bytes");
    const M = (1n << 64n) - 1n;
    const rotr = (v, k) => ((v >> BigInt(k)) | (v << BigInt(64 - k))) & M;
    const h = BLAKE2B_IV.slice();
    h[0] ^= 0x01010000n ^ BigInt(outLen);
    const blocks = Math.max(1, Math.ceil(bytes.length / 128));
    for (let blk = 0; blk < blocks; blk++) {
      const last = blk === blocks - 1;
      const m = new Array(16);
      for (let i = 0; i < 16; i++) {
        let w = 0n;
        for (let b = 7; b >= 0; b--) { const at = blk * 128 + i * 8 + b; w = (w << 8n) | BigInt(at < bytes.length ? bytes[at] : 0); }
        m[i] = w;
      }
      const t = BigInt(last ? bytes.length : (blk + 1) * 128);
      const v = h.concat(BLAKE2B_IV);
      v[12] ^= t & M;
      v[13] ^= t >> 64n;
      if (last) v[14] ^= M;
      const g = (a, b, c, d, x, y) => {
        v[a] = (v[a] + v[b] + x) & M; v[d] = rotr(v[d] ^ v[a], 32);
        v[c] = (v[c] + v[d]) & M; v[b] = rotr(v[b] ^ v[c], 24);
        v[a] = (v[a] + v[b] + y) & M; v[d] = rotr(v[d] ^ v[a], 16);
        v[c] = (v[c] + v[d]) & M; v[b] = rotr(v[b] ^ v[c], 63);
      };
      for (let r = 0; r < 12; r++) {
        const s = BLAKE2B_SIGMA[r % 10];
        g(0, 4, 8, 12, m[s[0]], m[s[1]]); g(1, 5, 9, 13, m[s[2]], m[s[3]]);
        g(2, 6, 10, 14, m[s[4]], m[s[5]]); g(3, 7, 11, 15, m[s[6]], m[s[7]]);
        g(0, 5, 10, 15, m[s[8]], m[s[9]]); g(1, 6, 11, 12, m[s[10]], m[s[11]]);
        g(2, 7, 8, 13, m[s[12]], m[s[13]]); g(3, 4, 9, 14, m[s[14]], m[s[15]]);
      }
      for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
    }
    const out = new Uint8Array(outLen);
    for (let i = 0; i < outLen; i++) out[i] = Number((h[i >> 3] >> BigInt(8 * (i & 7))) & 255n);
    return out;
  };

  // Nano account: "nano_" (or legacy "xrb_") + 60 base32 characters =
  // 4 zero pad bits, the 256-bit ed25519 public key, and a 40-bit checksum
  // that is the 5-byte BLAKE2b of the key with its bytes reversed.
  const NANO_B32 = "13456789abcdefghijkmnopqrstuwxyz";
  __lattice_env.nanoAccountDecode = function nanoAccountDecode(address) {
    const match = /^(?:nano|xrb)_([13][13456789abcdefghijkmnopqrstuwxyz]{59})$/.exec(String(address || ""));
    if (!match) return null;
    let n = 0n;
    for (const ch of match[1]) n = (n << 5n) | BigInt(NANO_B32.indexOf(ch));
    const checksum = n & ((1n << 40n) - 1n);
    let key = n >> 40n;
    if (key >> 256n) return null;
    const publicKey = new Uint8Array(32);
    for (let i = 31; i >= 0; i--) { publicKey[i] = Number(key & 255n); key >>= 8n; }
    const digest = __lattice_env.blake2bBytes(publicKey, 5);
    let expected = 0n;
    for (let i = 4; i >= 0; i--) expected = (expected << 8n) | BigInt(digest[i]);
    return { publicKey, checksumValid: expected === checksum };
  };

  __lattice_env.bytesToHex = (b) => Array.from(b || [], (x) => x.toString(16).padStart(2, "0")).join("");

  const B58_BTC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const B58_XRP = "rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz";
  __lattice_env.base58Decode = function base58Decode(str, alphabet = B58_BTC) {
    const s = String(str || "");
    if (!s || s.length > 128) return null;
    let n = 0n;
    for (const ch of s) {
      const v = alphabet.indexOf(ch);
      if (v < 0) return null;
      n = n * 58n + BigInt(v);
    }
    const body = [];
    while (n > 0n) { body.unshift(Number(n & 255n)); n >>= 8n; }
    let zeros = 0;
    while (zeros < s.length && s[zeros] === alphabet[0]) zeros++;
    return Uint8Array.from([...new Array(zeros).fill(0), ...body]);
  };
  // Returns { version, payload } for a valid base58check string, else null.
  __lattice_env.base58CheckDecode = function base58CheckDecode(str, alphabet = B58_BTC) {
    const raw = __lattice_env.base58Decode(str, alphabet);
    if (!raw || raw.length < 5) return null;
    const body = raw.slice(0, -4), sum = __lattice_env.sha256Bytes(__lattice_env.sha256Bytes(body));
    for (let i = 0; i < 4; i++) if (sum[i] !== raw[raw.length - 4 + i]) return null;
    return { version: body[0], payload: body.slice(1), length: body.length };
  };

  const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function bech32Polymod(values) {
    const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
    }
    return chk >>> 0;
  }
  // Decodes a bech32/bech32m segwit address. Returns
  // { hrp, version, program, spec } or { error } for a malformed string.
  __lattice_env.bech32DecodeAddress = function bech32DecodeAddress(addr) {
    const a = String(addr || "");
    if (a.length < 8 || a.length > 90) return { error: "length" };
    if (a !== a.toLowerCase() && a !== a.toUpperCase()) return { error: "mixed case" };
    const s = a.toLowerCase(), pos = s.lastIndexOf("1");
    if (pos < 1 || pos + 7 > s.length) return { error: "separator" };
    const hrp = s.slice(0, pos), data = [];
    for (const ch of s.slice(pos + 1)) {
      const v = BECH32_CHARSET.indexOf(ch);
      if (v < 0) return { error: "character" };
      data.push(v);
    }
    const expand = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
    const pm = bech32Polymod([...expand, ...data]);
    const spec = pm === 1 ? "bech32" : pm === 0x2bc830a3 ? "bech32m" : null;
    if (!spec) return { error: "checksum", hrp };
    const words = data.slice(0, -6);
    if (!words.length) return { error: "empty", hrp };
    const version = words[0];
    let acc = 0, bits = 0;
    const program = [];
    for (const w of words.slice(1)) {
      acc = (acc << 5) | w; bits += 5;
      while (bits >= 8) { bits -= 8; program.push((acc >> bits) & 255); }
    }
    if (bits >= 5 || ((acc << (8 - bits)) & 255)) return { error: "padding", hrp };
    if (version > 16 || program.length < 2 || program.length > 40) return { error: "program", hrp };
    if (version === 0 && program.length !== 20 && program.length !== 32) return { error: "program", hrp };
    if ((version === 0 && spec !== "bech32") || (version !== 0 && spec !== "bech32m")) return { error: "checksum variant", hrp };
    return { hrp, version, program: Uint8Array.from(program), spec };
  };

  __lattice_env.eip55Checksum = function eip55Checksum(address) {
    const lower = String(address || "").replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(lower)) return null;
    const hash = __lattice_env.bytesToHex(__lattice_env.keccak256Bytes(new Uint8Array([...lower].map((c) => c.charCodeAt(0)))));
    let out = "0x";
    for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
    return out;
  };

  // Local validation for one address. Returns
  // { chain, valid: true|false|null, checksum, encoding, addressType, network, note }.
  // valid null means format-only: the format matched but no checksum was
  // verified (Monero) — unknown, never treated as invalid.
  __lattice_env.validateCryptoAddress = function validateCryptoAddress(address, chainHint) {
    const a = String(address || "").trim();
    const chain = chainHint || __lattice_env.detectCryptoChain(a);
    const res = (valid, checksum, encoding, addressType, note) => ({ chain: chain || null, valid, checksum, encoding, addressType: addressType || null, network: chain ? "mainnet" : null, note: note || null });
    if (!chain) return res(false, "unknown", null, null, "No supported address format matched.");
    const b58 = (versions, alphabet, payloadLen = 20) => {
      const d = __lattice_env.base58CheckDecode(a, alphabet);
      if (!d) return res(false, "invalid", "base58check", null, "Base58Check checksum does not match (likely a typo or truncated address).");
      if (d.payload.length !== payloadLen || !(d.version in versions)) return res(false, "invalid", "base58check", null, "Checksum is valid but the version byte or length is not a mainnet address for this chain.");
      return res(true, "valid", "base58check", versions[d.version]);
    };
    const seg = (hrp) => {
      const d = __lattice_env.bech32DecodeAddress(a);
      if (d.error || d.hrp !== hrp) return res(false, "invalid", "bech32", null, "Bech32/Bech32m check failed (" + (d.error || "wrong prefix") + ").");
      const type = d.version === 0 ? (d.program.length === 20 ? "P2WPKH (native SegWit)" : "P2WSH (native SegWit script)") : d.version === 1 && d.program.length === 32 ? "P2TR (Taproot)" : "SegWit v" + d.version;
      return res(true, "valid", d.spec, type);
    };
    switch (chain) {
      case "bitcoin":
        return /^bc1/i.test(a) ? seg("bc") : b58({ 0: "P2PKH (legacy)", 5: "P2SH (script)" });
      case "litecoin":
        return /^ltc1/i.test(a) ? seg("ltc") : b58({ 48: "P2PKH (legacy, L…)", 50: "P2SH (M…)", 5: "P2SH (legacy 3…, shared prefix with Bitcoin)" });
      case "dogecoin":
        return b58({ 30: "P2PKH (D…)", 22: "P2SH" });
      case "tron":
        return b58({ 65: "Base58Check account (T…)" });
      case "ripple":
        return b58({ 0: "Classic address (r…)" }, B58_XRP);
      case "ethereum": {
        const body = a.slice(2);
        if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return res(false, "invalid", "hex", null, "Not a 20-byte hex address.");
        if (body === body.toLowerCase() || body === body.toUpperCase())
          return res(true, "none", "hex", "Account (EVM)", "Single-case address: no EIP-55 checksum is encoded, so typos cannot be detected locally.");
        return __lattice_env.eip55Checksum(a) === a
          ? res(true, "valid", "hex-eip55", "Account (EVM)")
          : res(false, "invalid", "hex-eip55", null, "Mixed-case address fails the EIP-55 checksum (likely a typo).");
      }
      case "solana": {
        const raw = __lattice_env.base58Decode(a);
        return raw && raw.length === 32
          ? res(true, "none", "base58", "Ed25519 public key / account", "Solana addresses carry no checksum; a 32-byte decode is the only local check.")
          : res(false, "invalid", "base58", null, "Does not decode to a 32-byte Solana public key.");
      }
      case "nano": {
        const d = __lattice_env.nanoAccountDecode(a);
        if (!d) return res(false, "invalid", "nano-base32", null, "Not a Nano account (nano_ or xrb_ followed by 60 base32 characters).");
        return d.checksumValid
          ? res(true, "valid", "nano-base32-blake2b", /^xrb_/.test(a) ? "Account (legacy xrb_ prefix)" : "Account")
          : res(false, "invalid", "nano-base32-blake2b", null, "The Blake2b checksum does not match (likely a typo or truncated address).");
      }
      case "monero":
        return res(null, "format_only", "monero-base58", a.length === 106 ? "Integrated address" : a[0] === "8" ? "Subaddress" : "Standard address", "Format check only; the Monero checksum is not verified locally.");
      default:
        return res(null, "format_only", null, null, null);
    }
  };

  // Defanged indicators (hxxp, [.], (dot), [@]) back to their live form, so
  // threat-intel style pastes extract normally. Returns the text and count.
  __lattice_env.refangText = function refangText(text) {
    let count = 0;
    const out = String(text || "")
      .replace(/\bhxxp(s?)(\[:\]|:)\/\//gi, (_m, s) => { count++; return "http" + s + "://"; })
      .replace(/\bh\[tt\]p(s?):\/\//gi, (_m, s) => { count++; return "http" + s + "://"; })
      .replace(/\b(https?)\[:\]\/\//gi, (_m, p) => { count++; return p + "://"; })
      .replace(/\s?(?:\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)|\{dot\})\s?/gi, () => { count++; return "."; })
      .replace(/\s?(?:\[@\]|\(@\)|\{@\}|\[at\]|\(at\)|\{at\})\s?/gi, () => { count++; return "@"; })
      .replace(/\[:\]/g, () => { count++; return ":"; });
    return { text: out, replacements: count };
  };
  // Safe-to-share form of a live indicator.
  __lattice_env.defang = function defang(value) {
    return String(value || "").replace(/^http/i, (m) => (m[0] === "H" ? "HXXP" : "hxxp")).replace(/\./g, "[.]").replace(/@/g, "[@]");
  };

  // Small calling-code table for a country hint when the bundled
  // libphonenumber is not loaded. A hint is not a verified region.
  const CALLING_CODES = { 1: "US/CA/NANP", 7: "RU/KZ", 20: "EG", 27: "ZA", 30: "GR", 31: "NL", 32: "BE", 33: "FR", 34: "ES", 36: "HU", 39: "IT", 40: "RO", 41: "CH", 43: "AT", 44: "GB", 45: "DK", 46: "SE", 47: "NO", 48: "PL", 49: "DE", 51: "PE", 52: "MX", 53: "CU", 54: "AR", 55: "BR", 56: "CL", 57: "CO", 58: "VE", 60: "MY", 61: "AU", 62: "ID", 63: "PH", 64: "NZ", 65: "SG", 66: "TH", 81: "JP", 82: "KR", 84: "VN", 86: "CN", 90: "TR", 91: "IN", 92: "PK", 93: "AF", 94: "LK", 95: "MM", 98: "IR", 212: "MA", 213: "DZ", 216: "TN", 234: "NG", 254: "KE", 351: "PT", 352: "LU", 353: "IE", 354: "IS", 355: "AL", 358: "FI", 359: "BG", 370: "LT", 371: "LV", 372: "EE", 380: "UA", 381: "RS", 385: "HR", 420: "CZ", 421: "SK", 852: "HK", 886: "TW", 961: "LB", 962: "JO", 966: "SA", 971: "AE", 972: "IL", 974: "QA" };
  __lattice_env.phoneCountryHint = function phoneCountryHint(raw) {
    const v = String(raw || "").trim(), digits = v.replace(/\D/g, "");
    const lib = typeof window !== "undefined" ? window.libphonenumber : null;
    if (/^\+/.test(v) || /^00/.test(v)) {
      const intl = "+" + digits.replace(/^00/, "");
      if (lib?.parsePhoneNumberFromString) {
        try {
          const p = lib.parsePhoneNumberFromString(intl);
          if (p) return { value: v, e164: p.number || intl, countryHint: p.country || null, callingCode: p.countryCallingCode || null, validRange: typeof p.isValid === "function" ? p.isValid() : null, source: "libphonenumber numbering plan (offline)" };
        } catch (_) {}
      }
      const d = intl.slice(1);
      for (const len of [3, 2, 1]) {
        const cc = d.slice(0, len);
        if (CALLING_CODES[cc]) return { value: v, e164: intl, countryHint: CALLING_CODES[cc], callingCode: cc, validRange: null, source: "calling-code prefix table (hint only)" };
      }
      return { value: v, e164: intl, countryHint: null, callingCode: null, validRange: null, source: "unknown calling code" };
    }
    if (digits.length === 10 && /^[2-9]\d{2}[2-9]\d{6}$/.test(digits))
      return { value: v, e164: null, countryHint: "US/CA/NANP (assumed from 10-digit format)", callingCode: null, validRange: null, source: "national format guess — no country code present" };
    return { value: v, e164: null, countryHint: null, callingCode: null, validRange: null, source: "no country code present" };
  };

  // Known platform names mentioned in free text (canonical label → pattern).
  __lattice_env.PLATFORM_NAMES = [
    ["GitHub", /\bgithub\b/i], ["GitLab", /\bgitlab\b/i], ["Twitter / X", /\btwitter\b|\btweet(?:ed|s)?\b/i], ["Telegram", /\btelegram\b/i],
    ["Discord", /\bdiscord\b/i], ["Instagram", /\binstagram\b/i], ["Facebook", /\bfacebook\b/i], ["Reddit", /\breddit\b/i],
    ["TikTok", /\btiktok\b/i], ["YouTube", /\byoutube\b/i], ["LinkedIn", /\blinkedin\b/i], ["WhatsApp", /\bwhatsapp\b/i],
    ["Signal", /\bsignal (?:app|messenger)\b/i], ["Snapchat", /\bsnapchat\b/i], ["Mastodon", /\bmastodon\b/i], ["Bluesky", /\bbluesky\b|\bbsky\b/i],
    ["Twitch", /\btwitch\b/i], ["Steam", /\bsteam(?:community)?\b/i], ["Roblox", /\broblox\b/i], ["Keybase", /\bkeybase\b/i],
    ["PayPal", /\bpaypal\b/i], ["Cash App", /\bcash ?app\b/i], ["Venmo", /\bvenmo\b/i], ["Binance", /\bbinance\b/i],
    ["Coinbase", /\bcoinbase\b/i], ["Kraken", /\bkraken\b/i], ["OnlyFans", /\bonlyfans\b/i], ["Patreon", /\bpatreon\b/i],
    ["Medium", /\bmedium\.com\b/i], ["Pastebin", /\bpastebin\b/i], ["Hacker News", /\bhacker ?news\b/i], ["Stack Overflow", /\bstack ?overflow\b/i],
    ["Pinterest", /\bpinterest\b/i], ["Tumblr", /\btumblr\b/i], ["VK", /\bvk\.com\b|\bvkontakte\b/i], ["WeChat", /\bwechat\b/i],
    ["Threads", /\bthreads\.net\b/i], ["Skype", /\bskype\b/i], ["Matrix", /\bmatrix\.org\b/i], ["Session", /\bsession messenger\b/i],
  ];

  // Dates written in common forms. Ambiguous day/month numerics are kept as
  // written and flagged; nothing is converted to a timezone.
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  __lattice_env.extractDates = function extractDates(src, cap = 24) {
    const out = [], seen = new Set();
    const ok = (y, m, d) => y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
    const push = (v) => { v = v.trim(); if (!seen.has(v) && out.length < cap) { seen.add(v); out.push(v); } };
    const s = String(src || "");
    for (const m of s.matchAll(/(?<![\d.:-])(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\d-])/g))
      if (ok(+m[1], +m[2], +m[3]) && (!m[4] || (+m[4] < 24 && +m[5] < 60))) push(m[0]);
    for (const m of s.matchAll(/(?<![\d/.:])(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?![\d/.])/g))
      if (ok(+m[3], +m[2], +m[1]) || ok(+m[3], +m[1], +m[2])) push(m[0]);
    for (const m of s.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi))
      if (ok(+m[3], MONTHS[m[1].toLowerCase()], +m[2])) push(m[0]);
    for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})\b/gi))
      if (ok(+m[3], MONTHS[m[2].toLowerCase()], +m[1])) push(m[0]);
    return out;
  };

  // Typed seeds from mixed input, shared by Deep Dive and its seed chips so
  // pre-send exclusion matches what the engine would run.
  __lattice_env.typedSeeds = function typedSeeds(raw, opts = {}) {
    const ref = __lattice_env.refangText(String(raw || ""));
    const text = ref.text;
    const ents = __lattice_env.extractEntities(text);
    const freemail = (d) => !!__lattice_env.DEEP_FREEMAIL?.has?.(String(d || "").toLowerCase());
    const out = [], seen = new Set();
    const push = (kind, value, extra) => {
      const v = String(value || "").trim();
      if (!v || seen.has(kind + "\u0000" + v.toLowerCase())) return;
      seen.add(kind + "\u0000" + v.toLowerCase());
      out.push({ kind, value: v, ...(extra || {}) });
    };
    for (const v of ents.emails) push("email", v);
    for (const v of ents.handles) push("handle", v);
    for (const v of ents.phones) push("phone", v);
    for (const v of ents.domains) if (!freemail(v)) push("domain", v);
    // The mail domain of a work address is still a useful seed even though
    // the extractor no longer lists it as a separate domain mention.
    for (const v of ents.emails) { const d = String(v).split("@")[1]?.toLowerCase(); if (d && !freemail(d)) push("domain", d); }
    for (const u of ents.urls) {
      try {
        const host = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u + "/").hostname.toLowerCase().replace(/^www\./, "");
        if (host && !freemail(host)) push("domain", host);
      } catch (_) {}
    }
    for (const v of [...ents.ipv4, ...ents.ipv6]) push("ip", v);
    for (const k of __lattice_env.CRYPTO_ENTITY_KEYS) for (const v of ents[k] || []) push("crypto", v, { chain: __lattice_env.CRYPTO_KEY_CHAIN[k] });
    if (opts.includeHashes !== false) for (const k of ["md5", "sha1", "sha256"]) for (const v of ents[k] || []) push("hash", v, { algorithm: k });
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (t.length < 4 || t.length > 160) continue;
      const k = __lattice_env.deepClassify ? __lattice_env.deepClassify(t) : null;
      if (k === "name" || k === "address") push(k, t);
    }
    if (!out.length) {
      const kind = __lattice_env.deepClassify ? __lattice_env.deepClassify(text.trim()) : null;
      if (kind) push(kind, text.trim());
    }
    return out;
  };

  // Shared shape for the entity-graph emission every module writes to
  // ctx.local.graph: typed entities plus labelled links with their source.
  __lattice_env.graphEmitter = function graphEmitter() {
    const entities = [], links = [], index = new Map(), linkIndex = new Map();
    const key = (type, value) => type + "\u0000" + String(value).trim().toLowerCase();
    const api = {
      entities, links,
      entity(type, value, props) {
        const v = String(value == null ? "" : value).trim();
        if (!v) return null;
        const k = key(type, v);
        let e = index.get(k);
        if (!e) {
          if (entities.length >= 400) return null;
          e = { type, value: v.slice(0, 400), props: {}, sources: [] };
          index.set(k, e); entities.push(e);
        }
        for (const [pk, pv] of Object.entries(props || {})) {
          if (pk === "source") { if (pv && !e.sources.includes(pv) && e.sources.length < 12) e.sources.push(String(pv)); continue; }
          if (pv != null && e.props[pk] == null) e.props[pk] = pv;
        }
        return e;
      },
      link(from, to, label, props = {}) {
        if (!from || !to || from === to) return null;
        const k = key(from.type, from.value) + "|" + key(to.type, to.value) + "|" + label;
        let l = linkIndex.get(k);
        if (l) { l.weight++; if (props.source && !l.sources.includes(props.source) && l.sources.length < 12) l.sources.push(String(props.source)); return l; }
        if (links.length >= 600) return null;
        l = { from: { type: from.type, value: from.value }, to: { type: to.type, value: to.value }, label: String(label || "linked"), kind: props.kind || "observed", weight: 1, sources: props.source ? [String(props.source)] : [] };
        linkIndex.set(k, l); links.push(l);
        return l;
      },
      toJSON() { return { entities, links }; },
    };
    return api;
  };

    return function initializeSection() {

  // read-only helpers for UI code (seed chips, renderers). Separate from
  // window.LatticeEngine so its frozen export line stays unchanged.
  window.LatticeIdentifiers = {
    typedSeeds: __lattice_env.typedSeeds,
    validateCryptoAddress: __lattice_env.validateCryptoAddress,
    refangText: __lattice_env.refangText,
    defang: __lattice_env.defang,
    phoneCountryHint: __lattice_env.phoneCountryHint,
    cryptoEntityKeys: __lattice_env.CRYPTO_ENTITY_KEYS.slice(),
  };


  __lattice_env.SUBDOMAIN_WORDS = ["www","mail","webmail","smtp","imap","pop","pop3","ns1","ns2","vpn","remote","portal","api","dev","test","stage","staging","beta","demo","admin","administrator","cpanel","webdisk","ftp","git","svn","hg","jenkins","ci","cd","build","jira","confluence","wiki","docs","help","support","kb","status","monitor","grafana","kibana","elastic","db","sql","mysql","postgres","postgresql","redis","mongo","app","apps","cdn","static","assets","img","images","media","video","files","share","downloads","shop","store","cart","blog","news","forum","community","board","chat","irc","mumble","sso","auth","login","id","oauth","ldap","ad","proxy","gateway","router","internal","intranet","extranet","backup","backups","old","new","legacy","sandbox","lab","labs","secure","ssl","vpn2","office","owa","exchange","autodiscover","mx","relay","sender","track","tracking","analytics","stats","crash","sentry","logs","log"];
    };
  });
})(window.__LatticeFrontend);
