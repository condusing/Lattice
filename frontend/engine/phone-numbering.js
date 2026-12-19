// Lattice engine section. Private shared state is supplied at initialization.
// Offline numbering-plan geography: NANP area codes (US, Canada, US territories
// and NANP countries), a short list of well-known international geographic
// prefixes, country time zones, vanity-letter conversion and multi-number input
// parsing. Everything here describes where a number range was ALLOCATED; it is
// never a subscriber's live or physical location.
(function (loader) {
  loader.register("engine", function (__lattice_env) {

  // "NPA ST TZ principal city/area" or "NPA =PARENT" for an overlay that
  // shares its parent's geography. TZ letters are decoded by NANP_TZ.
  // Compiled from public NANPA/CNA area-code assignments; the major
  // city is the principal city of the allocation area, not an exchange.
  const NANP_RAW = [
    "201 NJ E Jersey City, Hackensack", "202 DC E Washington", "203 CT E New Haven, Bridgeport, Stamford",
    "204 MB C Winnipeg (Manitoba)", "205 AL C Birmingham, Tuscaloosa", "206 WA P Seattle",
    "207 ME E Portland (statewide)", "208 ID MP Boise (statewide)", "209 CA P Stockton, Modesto",
    "210 TX C San Antonio", "212 NY E New York City (Manhattan)", "213 CA P Los Angeles (downtown)",
    "214 TX C Dallas", "215 PA E Philadelphia", "216 OH E Cleveland", "217 IL C Springfield, Champaign",
    "218 MN C Duluth (northern Minnesota)", "219 IN C Gary, Hammond (northwestern Indiana)", "220 =740",
    "223 =717", "224 =847", "225 LA C Baton Rouge", "226 =519", "227 =301", "228 MS C Gulfport, Biloxi",
    "229 GA E Albany, Valdosta", "231 MI E Muskegon, Traverse City", "234 =330",
    "236 BC PM British Columbia (overlay of 604 and 250)", "239 FL E Fort Myers, Naples", "240 =301",
    "248 MI E Troy, Pontiac (Oakland County)", "249 =705",
    "250 BC PM Victoria, Kelowna (British Columbia outside Vancouver)", "251 AL C Mobile",
    "252 NC E Greenville, Rocky Mount", "253 WA P Tacoma", "254 TX C Waco, Killeen",
    "256 AL C Huntsville, northern Alabama", "260 IN E Fort Wayne", "262 WI C Kenosha, Waukesha", "263 =514",
    "267 =215", "269 MI E Kalamazoo, Battle Creek", "270 KY CE Bowling Green, Paducah (western Kentucky)",
    "272 =570", "274 =920", "276 VA E Bristol, Martinsville (southwestern Virginia)", "279 =916",
    "281 TX C Houston", "289 =905", "301 MD E Rockville, Silver Spring (western Maryland)",
    "302 DE E Wilmington (statewide)", "303 CO M Denver, Boulder", "304 WV E Charleston (statewide)",
    "305 FL E Miami, Florida Keys", "306 SK R Saskatoon, Regina (Saskatchewan)",
    "307 WY M Cheyenne, Casper (statewide)", "308 NE CM Grand Island, North Platte (western Nebraska)",
    "309 IL C Peoria, Bloomington", "310 CA P West Los Angeles, Santa Monica, Torrance",
    "312 IL C Chicago (downtown)", "313 MI E Detroit, Dearborn", "314 MO C St. Louis",
    "315 NY E Syracuse, Utica", "316 KS C Wichita", "317 IN E Indianapolis", "318 LA C Shreveport, Monroe",
    "319 IA C Cedar Rapids, Iowa City", "320 MN C St. Cloud", "321 FL E Orlando, Space Coast",
    "323 CA P Los Angeles", "325 TX C Abilene, San Angelo", "327 =870", "330 OH E Akron, Canton, Youngstown",
    "331 =630", "332 =212", "334 AL C Montgomery, southeastern Alabama", "336 NC E Greensboro, Winston-Salem",
    "337 LA C Lafayette, Lake Charles", "339 =781", "340 VI S U.S. Virgin Islands", "343 =613", "346 =281",
    "347 =718", "350 =209", "351 =978", "352 FL E Gainesville, Ocala", "353 =608", "354 =450",
    "360 WA P Vancouver, Olympia, Bellingham (western Washington)", "361 TX C Corpus Christi", "364 =270",
    "365 =905", "367 =418", "368 =587", "380 =614", "382 =519", "385 =801", "386 FL E Daytona Beach",
    "401 RI E Providence (statewide)", "402 NE C Omaha, Lincoln", "403 AB M Calgary, southern Alberta",
    "404 GA E Atlanta", "405 OK C Oklahoma City", "406 MT M Billings, Missoula (statewide)",
    "407 FL E Orlando", "408 CA P San Jose", "409 TX C Beaumont, Galveston",
    "410 MD E Baltimore, Annapolis (eastern Maryland)", "412 PA E Pittsburgh",
    "413 MA E Springfield (western Massachusetts)", "414 WI C Milwaukee", "415 CA P San Francisco",
    "416 ON E Toronto", "417 MO C Springfield, Joplin", "418 QC EX Quebec City, eastern Quebec",
    "419 OH E Toledo", "423 TN E Chattanooga, Johnson City", "424 =310", "425 WA P Bellevue, Everett",
    "428 =506", "430 =903", "431 =204", "432 TX C Midland, Odessa", "434 VA E Lynchburg, Charlottesville",
    "435 UT M St. George, Logan (rural Utah)", "437 =416", "438 =514", "440 OH E Cleveland suburbs, Lorain",
    "442 =760", "443 =410", "445 =215", "447 =217", "448 =850",
    "450 QC E Laval, Longueuil (Montreal suburbs)", "458 =541", "463 =317", "464 =708", "468 =819",
    "469 =214", "470 =404", "472 =910", "474 =306", "475 =203", "478 GA E Macon",
    "479 AR C Fort Smith, Fayetteville (northwestern Arkansas)",
    "480 AZ A Mesa, Scottsdale, Chandler (East Valley)", "484 =610", "501 AR C Little Rock",
    "502 KY E Louisville, Frankfort", "503 OR P Portland, Salem", "504 LA C New Orleans",
    "505 NM M Albuquerque, Santa Fe", "506 NB X Moncton, Saint John (New Brunswick)",
    "507 MN C Rochester, Mankato (southern Minnesota)", "508 MA E Worcester, New Bedford",
    "509 WA P Spokane, Yakima (eastern Washington)", "510 CA P Oakland, Berkeley, Fremont", "512 TX C Austin",
    "513 OH E Cincinnati", "514 QC E Montreal", "515 IA C Des Moines", "516 NY E Nassau County (Long Island)",
    "517 MI E Lansing", "518 NY E Albany, Schenectady",
    "519 ON E London, Windsor, Kitchener (southwestern Ontario)", "520 AZ A Tucson, southern Arizona",
    "530 CA P Redding, Chico, Davis (northern California)", "531 =402", "534 =715", "539 =918",
    "540 VA E Roanoke, Fredericksburg", "541 OR PM Eugene, Bend, Medford", "548 =519", "551 =201", "557 =314",
    "559 CA P Fresno", "561 FL E West Palm Beach, Boca Raton", "562 CA P Long Beach",
    "563 IA C Davenport, Dubuque", "564 =360", "567 =419", "570 PA E Scranton, Wilkes-Barre", "571 =703",
    "572 =405", "573 MO C Columbia, Jefferson City, Cape Girardeau", "574 IN E South Bend, Elkhart",
    "575 NM M Las Cruces, Roswell (southern and rural New Mexico)", "579 =450",
    "580 OK C Lawton, Enid (western and southern Oklahoma)", "581 =418", "584 =204", "585 NY E Rochester",
    "586 MI E Warren, Sterling Heights (Macomb County)", "587 AB M Alberta (overlay of 403 and 780)",
    "601 MS C Jackson, Hattiesburg", "602 AZ A Phoenix", "603 NH E Manchester, Nashua (statewide)",
    "604 BC P Vancouver, Lower Mainland", "605 SD CM Sioux Falls, Rapid City (statewide)",
    "606 KY E Ashland, eastern Kentucky", "607 NY E Binghamton, Ithaca", "608 WI C Madison",
    "609 NJ E Trenton, Atlantic City", "610 PA E Allentown, Reading", "612 MN C Minneapolis",
    "613 ON E Ottawa, Kingston", "614 OH E Columbus", "615 TN C Nashville", "616 MI E Grand Rapids",
    "617 MA E Boston, Cambridge", "618 IL C Belleville, Carbondale (southern Illinois)", "619 CA P San Diego",
    "620 KS CM Hutchinson, Dodge City (southern Kansas)", "623 AZ A Glendale, Peoria (West Valley)",
    "626 CA P Pasadena, San Gabriel Valley", "628 =415", "629 =615",
    "630 IL C Aurora, Naperville (DuPage County)", "631 NY E Suffolk County (Long Island)",
    "636 MO C St. Charles, St. Louis outer suburbs", "639 =306", "640 =609", "641 IA C Mason City, Ottumwa",
    "645 =305", "646 =212", "647 =416", "650 CA P San Mateo, Palo Alto", "651 MN C St. Paul", "656 =813",
    "657 =714", "659 =205", "660 MO C Sedalia, Kirksville (rural northern Missouri)",
    "661 CA P Bakersfield, Santa Clarita", "662 MS C Tupelo, Southaven (northern Mississippi)", "667 =410",
    "669 =408", "670 MP G Northern Mariana Islands", "671 GU G Guam", "672 =236", "678 =404", "679 =313",
    "680 =315", "681 =304", "682 =817", "683 =705", "684 AS B American Samoa", "686 =804", "689 =407",
    "701 ND CM Fargo, Bismarck (statewide)", "702 NV P Las Vegas, Henderson",
    "703 VA E Arlington, Alexandria (Northern Virginia)", "704 NC E Charlotte",
    "705 ON E Sudbury, Barrie (northeastern Ontario)", "706 GA E Augusta, Columbus, Athens",
    "707 CA P Santa Rosa, Napa, Eureka (North Coast)",
    "708 IL C Cicero, Oak Lawn (Chicago south and west suburbs)",
    "709 NL NX St. John's (Newfoundland and Labrador)", "712 IA C Sioux City, Council Bluffs", "713 =281",
    "714 CA P Anaheim, Santa Ana (north Orange County)", "715 WI C Eau Claire, Wausau (northern Wisconsin)",
    "716 NY E Buffalo, Niagara Falls", "717 PA E Harrisburg, Lancaster, York",
    "718 NY E New York City (Brooklyn, Queens, Bronx, Staten Island)", "719 CO M Colorado Springs, Pueblo",
    "720 =303", "724 PA E Pittsburgh outer suburbs, Washington", "725 =702", "726 =210",
    "727 FL E St. Petersburg, Clearwater", "730 =618", "731 TN C Jackson (western Tennessee)",
    "732 NJ E New Brunswick, Toms River", "734 MI E Ann Arbor, Livonia", "737 =512",
    "740 OH E Zanesville, Athens (southeastern Ohio)", "742 =905", "743 =336", "747 =818", "753 =613",
    "754 =954", "757 VA E Virginia Beach, Norfolk",
    "760 CA P Oceanside, Palm Springs, inland southern California", "762 =706",
    "763 MN C Minneapolis northwest suburbs", "765 IN E Lafayette, Muncie", "769 =601",
    "770 GA E Atlanta suburbs", "771 =202", "772 FL E Port St. Lucie, Treasure Coast", "773 IL C Chicago",
    "774 =508", "775 NV P Reno, Carson City (northern Nevada)", "778 =236", "779 =815",
    "780 AB M Edmonton, northern Alberta", "781 MA E Boston suburbs (Lynn, Waltham)", "782 =902",
    "785 KS CM Topeka, Lawrence (northern Kansas)", "786 =305", "787 PR S Puerto Rico",
    "801 UT M Salt Lake City, Provo", "802 VT E Burlington (statewide)", "803 SC E Columbia",
    "804 VA E Richmond", "805 CA P Santa Barbara, Ventura, San Luis Obispo", "806 TX C Lubbock, Amarillo",
    "807 ON EC Thunder Bay (northwestern Ontario)", "808 HI H Honolulu (statewide)",
    "810 MI E Flint, Port Huron", "812 IN EC Evansville, Bloomington (southern Indiana)", "813 FL E Tampa",
    "814 PA E Erie, Altoona, State College", "815 IL C Rockford, Joliet",
    "816 MO C Kansas City area, St. Joseph (northwestern Missouri)", "817 TX C Fort Worth, Arlington",
    "818 CA P San Fernando Valley, Burbank, Glendale",
    "819 QC E Gatineau, Sherbrooke (western and northern Quebec)", "820 =805", "825 =587", "826 =540",
    "828 NC E Asheville", "830 TX C New Braunfels, Del Rio (Hill Country)",
    "831 CA P Salinas, Monterey, Santa Cruz", "832 =281", "838 =518", "839 =803", "840 =909",
    "843 SC E Charleston, Myrtle Beach", "845 NY E Hudson Valley (Poughkeepsie, Newburgh)",
    "847 IL C Evanston, Elgin (Chicago north suburbs)", "848 =732",
    "850 FL CE Tallahassee, Pensacola (Panhandle)", "854 =843",
    "856 NJ E Camden, Vineland (southern New Jersey)", "857 =617", "858 CA P San Diego (northern)",
    "859 KY E Lexington, northern Kentucky", "860 CT E Hartford", "862 =973", "863 FL E Lakeland",
    "864 SC E Greenville, Spartanburg", "865 TN E Knoxville",
    "867 NT YMEC Yukon, Northwest Territories, Nunavut",
    "870 AR C Jonesboro, Pine Bluff (eastern and southern Arkansas)", "872 =312", "873 =819", "878 =412",
    "879 =709", "901 TN C Memphis", "902 NS X Halifax (Nova Scotia and Prince Edward Island)",
    "903 TX C Tyler, Texarkana (northeast Texas)", "904 FL E Jacksonville",
    "905 ON E Mississauga, Hamilton (Toronto suburbs)", "906 MI EC Marquette (Upper Peninsula)",
    "907 AK K Anchorage (statewide)", "908 NJ E Elizabeth, Somerville", "909 CA P San Bernardino, Pomona",
    "910 NC E Fayetteville, Wilmington", "912 GA E Savannah", "913 KS C Kansas City, Kansas; Overland Park",
    "914 NY E Westchester County (Yonkers, White Plains)", "915 TX M El Paso", "916 CA P Sacramento",
    "917 NY E New York City (all boroughs; mobile overlay)", "918 OK C Tulsa", "919 NC E Raleigh, Durham",
    "920 WI C Green Bay, Appleton", "925 CA P Concord, Walnut Creek (East Bay)",
    "928 AZ AM Flagstaff, Yuma, northern and western Arizona", "929 =718", "930 =812",
    "931 TN CE Clarksville, Cookeville", "934 =631", "936 TX C Conroe, Huntsville, Nacogdoches",
    "937 OH E Dayton", "938 =256", "939 =787", "940 TX C Denton, Wichita Falls", "941 FL E Sarasota",
    "942 =416", "945 =214", "947 =248", "948 =757", "949 CA P Irvine (south Orange County)",
    "951 CA P Riverside", "952 MN C Bloomington, Minneapolis southwest suburbs", "954 FL E Fort Lauderdale",
    "956 TX C Laredo, Brownsville, McAllen", "959 =860",
    "970 CO M Fort Collins, Grand Junction (northern and western Colorado)", "971 =503", "972 =214",
    "973 NJ E Newark, Paterson", "975 =816", "978 MA E Lowell, Lawrence (northeastern Massachusetts)",
    "979 TX C Bryan, College Station", "980 =704", "983 =303", "984 =919",
    "985 LA C Houma, Hammond (southeastern Louisiana)", "986 =208", "989 MI E Saginaw, Bay City",
  ].join("\n");

  const NANP_TZ = {
    E: "America/New_York", C: "America/Chicago", M: "America/Denver", A: "America/Phoenix",
    P: "America/Los_Angeles", K: "America/Anchorage", H: "Pacific/Honolulu", R: "America/Regina",
    X: "America/Halifax", N: "America/St_Johns", Y: "America/Whitehorse", S: "America/Puerto_Rico",
    G: "Pacific/Guam", B: "Pacific/Pago_Pago",
  };

  const NANP_REGION_NAMES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
    HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
    KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
    MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
    NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
    OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
    WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
    PR: "Puerto Rico", VI: "U.S. Virgin Islands", GU: "Guam", MP: "Northern Mariana Islands", AS: "American Samoa",
    AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick",
    NL: "Newfoundland and Labrador", NS: "Nova Scotia", ON: "Ontario", PE: "Prince Edward Island",
    QC: "Quebec", SK: "Saskatchewan", NT: "Northwest Territories", NU: "Nunavut", YT: "Yukon",
  };
  const NANP_CA = new Set(["AB", "BC", "MB", "NB", "NL", "NS", "ON", "PE", "QC", "SK", "NT", "NU", "YT"]);
  const NANP_TERRITORY = { PR: "PR", VI: "VI", GU: "GU", MP: "MP", AS: "AS" };

  // NANP country codes outside the US/Canada: ISO region and time zone.
  const NANP_COUNTRIES = {
    242: ["BS", "America/Nassau"], 246: ["BB", "America/Barbados"], 264: ["AI", "America/Anguilla"],
    268: ["AG", "America/Antigua"], 284: ["VG", "America/Tortola"], 345: ["KY", "America/Cayman"],
    441: ["BM", "Atlantic/Bermuda"], 473: ["GD", "America/Grenada"], 649: ["TC", "America/Grand_Turk"],
    658: ["JM", "America/Jamaica"], 876: ["JM", "America/Jamaica"], 664: ["MS", "America/Montserrat"],
    721: ["SX", "America/Lower_Princes"], 758: ["LC", "America/St_Lucia"], 767: ["DM", "America/Dominica"],
    784: ["VC", "America/St_Vincent"], 809: ["DO", "America/Santo_Domingo"], 829: ["DO", "America/Santo_Domingo"],
    849: ["DO", "America/Santo_Domingo"], 868: ["TT", "America/Port_of_Spain"], 869: ["KN", "America/St_Kitts"],
  };

  // Non-geographic NANP service codes.
  const NANP_SERVICE = {
    800: ["Toll-free, non-geographic", "toll_free"], 833: ["Toll-free, non-geographic", "toll_free"],
    844: ["Toll-free, non-geographic", "toll_free"], 855: ["Toll-free, non-geographic", "toll_free"],
    866: ["Toll-free, non-geographic", "toll_free"], 877: ["Toll-free, non-geographic", "toll_free"],
    888: ["Toll-free, non-geographic", "toll_free"],
    900: ["Premium-rate, non-geographic", "premium_rate"],
    500: ["Personal communications service, non-geographic", "personal_number"],
    521: ["Personal communications service, non-geographic", "personal_number"],
    522: ["Personal communications service, non-geographic", "personal_number"],
    533: ["Personal communications service, non-geographic", "personal_number"],
    544: ["Personal communications service, non-geographic", "personal_number"],
    566: ["Personal communications service, non-geographic", "personal_number"],
    577: ["Personal communications service, non-geographic", "personal_number"],
    588: ["Personal communications service, non-geographic", "personal_number"],
    600: ["Canadian non-geographic services", "non_geographic"],
    622: ["Canadian non-geographic services", "non_geographic"],
    633: ["Canadian non-geographic services", "non_geographic"],
    644: ["Canadian non-geographic services", "non_geographic"],
    655: ["Canadian non-geographic services", "non_geographic"],
    677: ["Canadian non-geographic services", "non_geographic"],
    688: ["Canadian non-geographic services", "non_geographic"],
    700: ["Carrier-specific services, non-geographic", "non_geographic"],
    710: ["U.S. government emergency services (GETS), non-geographic", "non_geographic"],
    456: ["Inbound international carrier services, non-geographic", "non_geographic"],
  };

  // Well-known geographic prefixes of the national significant number for a
  // few large numbering plans (longest prefix wins). Only applied to
  // fixed-line numbers unless the plan also gives mobiles an area code.
  const INTL_PREFIXES = {
    GB: { fixedOnly: true, list: [["20", "London"], ["121", "Birmingham"], ["131", "Edinburgh"], ["141", "Glasgow"], ["151", "Liverpool"], ["161", "Manchester"], ["113", "Leeds"], ["114", "Sheffield"], ["115", "Nottingham"], ["116", "Leicester"], ["117", "Bristol"], ["118", "Reading"], ["191", "Tyneside / Newcastle upon Tyne"], ["23", "Southampton and Portsmouth"], ["24", "Coventry"], ["28", "Northern Ireland"], ["29", "Cardiff"]] },
    IE: { fixedOnly: true, list: [["1", "Dublin"], ["21", "Cork"], ["61", "Limerick"], ["91", "Galway"]] },
    FR: { fixedOnly: true, list: [["1", "Île-de-France (Paris region)"], ["2", "North-west France"], ["3", "North-east France"], ["4", "South-east France"], ["5", "South-west France"]] },
    DE: { fixedOnly: true, list: [["30", "Berlin"], ["40", "Hamburg"], ["89", "Munich"], ["69", "Frankfurt am Main"], ["221", "Cologne"], ["211", "Düsseldorf"], ["711", "Stuttgart"]] },
    IT: { fixedOnly: true, list: [["02", "Milan"], ["06", "Rome"], ["011", "Turin"], ["081", "Naples"], ["055", "Florence"]] },
    ES: { fixedOnly: true, list: [["91", "Madrid"], ["93", "Barcelona"], ["96", "Valencia region"], ["922", "Santa Cruz de Tenerife (Canary Islands)", "Atlantic/Canary"], ["928", "Las Palmas (Canary Islands)", "Atlantic/Canary"]] },
    AU: { fixedOnly: true, list: [["2", "New South Wales / ACT", "Australia/Sydney"], ["3", "Victoria / Tasmania", "Australia/Melbourne"], ["7", "Queensland", "Australia/Brisbane"], ["89", "Western Australia", "Australia/Perth"], ["88", "South Australia / Northern Territory", "Australia/Adelaide|Australia/Darwin"]] },
    IN: { fixedOnly: true, list: [["11", "Delhi"], ["22", "Mumbai"], ["33", "Kolkata"], ["44", "Chennai"], ["80", "Bengaluru"], ["40", "Hyderabad"], ["20", "Pune"], ["79", "Ahmedabad"]] },
    RU: { fixedOnly: true, list: [["495", "Moscow", "Europe/Moscow"], ["499", "Moscow", "Europe/Moscow"], ["812", "Saint Petersburg", "Europe/Moscow"], ["343", "Yekaterinburg", "Asia/Yekaterinburg"], ["383", "Novosibirsk", "Asia/Novosibirsk"], ["423", "Vladivostok", "Asia/Vladivostok"]] },
    BR: { fixedOnly: false, list: [["11", "São Paulo", "America/Sao_Paulo"], ["21", "Rio de Janeiro", "America/Sao_Paulo"], ["27", "Vitória", "America/Sao_Paulo"], ["31", "Belo Horizonte", "America/Sao_Paulo"], ["41", "Curitiba", "America/Sao_Paulo"], ["48", "Florianópolis", "America/Sao_Paulo"], ["51", "Porto Alegre", "America/Sao_Paulo"], ["61", "Brasília", "America/Sao_Paulo"], ["62", "Goiânia", "America/Sao_Paulo"], ["65", "Cuiabá", "America/Cuiaba"], ["67", "Campo Grande", "America/Campo_Grande"], ["68", "Rio Branco", "America/Rio_Branco"], ["69", "Porto Velho", "America/Porto_Velho"], ["71", "Salvador", "America/Bahia"], ["81", "Recife", "America/Recife"], ["85", "Fortaleza", "America/Fortaleza"], ["91", "Belém", "America/Belem"], ["92", "Manaus", "America/Manaus"], ["95", "Boa Vista", "America/Boa_Vista"], ["98", "São Luís", "America/Fortaleza"]] },
    MX: { fixedOnly: false, list: [["55", "Mexico City", "America/Mexico_City"], ["33", "Guadalajara", "America/Mexico_City"], ["81", "Monterrey", "America/Monterrey"], ["222", "Puebla", "America/Mexico_City"], ["442", "Querétaro", "America/Mexico_City"], ["614", "Chihuahua", "America/Chihuahua"], ["656", "Ciudad Juárez", "America/Ciudad_Juarez"], ["662", "Hermosillo", "America/Hermosillo"], ["664", "Tijuana", "America/Tijuana"], ["686", "Mexicali", "America/Tijuana"], ["998", "Cancún", "America/Cancun"], ["999", "Mérida", "America/Merida"]] },
  };

  // Country -> IANA zone(s). A country with several zones lists them all and
  // the number alone does not say which applies.
  const COUNTRY_TZ = {
    GB: "Europe/London", IE: "Europe/Dublin", FR: "Europe/Paris", DE: "Europe/Berlin", IT: "Europe/Rome",
    ES: "Europe/Madrid|Atlantic/Canary", PT: "Europe/Lisbon|Atlantic/Azores", NL: "Europe/Amsterdam",
    BE: "Europe/Brussels", LU: "Europe/Luxembourg", CH: "Europe/Zurich", AT: "Europe/Vienna",
    DK: "Europe/Copenhagen", SE: "Europe/Stockholm", NO: "Europe/Oslo", FI: "Europe/Helsinki",
    IS: "Atlantic/Reykjavik", PL: "Europe/Warsaw", CZ: "Europe/Prague", SK: "Europe/Bratislava",
    HU: "Europe/Budapest", RO: "Europe/Bucharest", BG: "Europe/Sofia", GR: "Europe/Athens",
    HR: "Europe/Zagreb", SI: "Europe/Ljubljana", RS: "Europe/Belgrade", UA: "Europe/Kyiv",
    LT: "Europe/Vilnius", LV: "Europe/Riga", EE: "Europe/Tallinn", TR: "Europe/Istanbul",
    CY: "Asia/Nicosia", MT: "Europe/Malta", IL: "Asia/Jerusalem", AE: "Asia/Dubai", SA: "Asia/Riyadh",
    QA: "Asia/Qatar", KW: "Asia/Kuwait", EG: "Africa/Cairo", MA: "Africa/Casablanca", NG: "Africa/Lagos",
    GH: "Africa/Accra", KE: "Africa/Nairobi", ZA: "Africa/Johannesburg", ET: "Africa/Addis_Ababa",
    IN: "Asia/Kolkata", PK: "Asia/Karachi", BD: "Asia/Dhaka", LK: "Asia/Colombo", NP: "Asia/Kathmandu",
    CN: "Asia/Shanghai", HK: "Asia/Hong_Kong", TW: "Asia/Taipei", JP: "Asia/Tokyo", KR: "Asia/Seoul",
    SG: "Asia/Singapore", MY: "Asia/Kuala_Lumpur", TH: "Asia/Bangkok", VN: "Asia/Ho_Chi_Minh",
    PH: "Asia/Manila", ID: "Asia/Jakarta|Asia/Makassar|Asia/Jayapura", NZ: "Pacific/Auckland",
    AU: "Australia/Sydney|Australia/Brisbane|Australia/Adelaide|Australia/Darwin|Australia/Perth",
    RU: "Europe/Moscow|Asia/Yekaterinburg|Asia/Novosibirsk|Asia/Vladivostok", KZ: "Asia/Almaty",
    BR: "America/Sao_Paulo|America/Manaus|America/Rio_Branco", MX: "America/Mexico_City|America/Tijuana|America/Hermosillo|America/Cancun",
    AR: "America/Argentina/Buenos_Aires", CL: "America/Santiago", CO: "America/Bogota", PE: "America/Lima",
    VE: "America/Caracas", EC: "America/Guayaquil", UY: "America/Montevideo", PY: "America/Asuncion",
    BO: "America/La_Paz", CR: "America/Costa_Rica", PA: "America/Panama", GT: "America/Guatemala",
    CU: "America/Havana",
  };

  let NANP_TABLE = null;
  function nanpTable() {
    if (NANP_TABLE) return NANP_TABLE;
    const base = Object.create(null), overlays = Object.create(null);
    for (const line of NANP_RAW.split("\n")) {
      const m = line.match(/^(\d{3}) (?:=(\d{3})|([A-Z]{2}) ([A-Z]+) (.+))$/);
      if (!m) continue;
      if (m[2]) overlays[m[1]] = m[2];
      else base[m[1]] = { regionCode: m[3], zones: m[4].split("").map((x) => NANP_TZ[x]).filter(Boolean), area: m[5] };
    }
    for (const [code, parent] of Object.entries(overlays))
      if (base[parent]) base[code] = { ...base[parent], overlayOf: parent };
    NANP_TABLE = base;
    return base;
  }

  __lattice_env.countryDisplayName = function countryDisplayName(iso) {
    try {
      if (iso && typeof Intl.DisplayNames === "function")
        return new Intl.DisplayNames(["en"], { type: "region" }).of(iso) || iso;
    } catch (_) {}
    return iso || null;
  };

  // Area-code reference. `region` keeps the earlier human-readable label;
  // structured fields were added later. A numeric code is an allocation
  // area, never a current location.
  __lattice_env.areaCodeInfo = function areaCodeInfo(code) {
    code = String(code || "");
    if (Object.prototype.hasOwnProperty.call(NANP_SERVICE, code)) {
      const [region, service] = NANP_SERVICE[code];
      return { region, kind: "non-geographic", service, timeZones: [] };
    }
    const row = nanpTable()[code];
    if (row) {
      const country = NANP_CA.has(row.regionCode) ? "CA" : NANP_TERRITORY[row.regionCode] || "US";
      const regionName = NANP_REGION_NAMES[row.regionCode] || row.regionCode;
      const area = row.area;
      return {
        region: area + (area.includes(regionName) ? "" : " — " + regionName) + (row.overlayOf ? " (overlay of " + row.overlayOf + ")" : ""),
        kind: "geographic",
        country,
        regionCode: row.regionCode,
        regionName,
        area,
        overlayOf: row.overlayOf || null,
        timeZones: row.zones.slice(),
      };
    }
    if (Object.prototype.hasOwnProperty.call(NANP_COUNTRIES, code)) {
      const [iso, tz] = NANP_COUNTRIES[code];
      const name = __lattice_env.countryDisplayName(iso);
      return { region: name + " (NANP country code " + code + ")", kind: "geographic", country: iso, regionCode: null, regionName: name, area: null, overlayOf: null, timeZones: [tz] };
    }
    return {
      region: "Not available in the bundled area-code list",
      kind: "unknown",
      timeZones: [],
    };
  };

  __lattice_env.nanpAreaCodeCount = () => Object.keys(nanpTable()).length;

  // Longest-prefix match of a national significant number in INTL_PREFIXES.
  __lattice_env.intlPrefixInfo = function intlPrefixInfo(country, nationalNumber, type) {
    const plan = INTL_PREFIXES[country];
    if (!plan || !nationalNumber) return null;
    if (plan.fixedOnly && !["FIXED_LINE", "FIXED_LINE_OR_MOBILE"].includes(type)) return null;
    let best = null;
    for (const row of plan.list)
      if (String(nationalNumber).startsWith(row[0]) && (!best || row[0].length > best[0].length)) best = row;
    if (!best) return null;
    return { prefix: best[0], area: best[1], timeZones: best[2] ? best[2].split("|") : null };
  };

  __lattice_env.countryTimeZones = function countryTimeZones(iso) {
    const z = COUNTRY_TZ[iso];
    return z ? z.split("|") : [];
  };

  // Current local time in each zone (device clock). Returns [] when Intl
  // cannot resolve a zone.
  __lattice_env.phoneLocalTimes = function phoneLocalTimes(zones, now) {
    const at = now instanceof Date ? now : new Date();
    const out = [];
    for (const timeZone of zones || []) {
      try {
        const localTime = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
        let utcOffset = null;
        try {
          utcOffset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value || null;
        } catch (_) {}
        let abbreviation = null;
        try {
          abbreviation = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value || null;
        } catch (_) {}
        out.push({ timeZone, localTime, utcOffset: utcOffset === "GMT" ? "GMT+00:00" : utcOffset, abbreviation });
      } catch (_) {}
    }
    return out;
  };

  // Telephone keypad letters (ITU E.161).
  const KEYPAD = { A: 2, B: 2, C: 2, D: 3, E: 3, F: 3, G: 4, H: 4, I: 4, J: 5, K: 5, L: 5, M: 6, N: 6, O: 6, P: 7, Q: 7, R: 7, S: 7, T: 8, U: 8, V: 8, W: 9, X: 9, Y: 9, Z: 9 };
  __lattice_env.phoneVanityToDigits = function phoneVanityToDigits(s) {
    return String(s || "").toUpperCase().replace(/[A-Z]/g, (c) => String(KEYPAD[c]));
  };

  const EXT_RE = /^(.*\d.*?)\s*[,;]?\s*(?:ext\.?|extn\.?|extension|x|#)\s*[:.]?\s*(\d{1,7})\s*$/i;
  const NANP_NATIONAL = /^1?([2-9]\d{2}[2-9]\d{6})$/;

  function libParse(lib, text, region) {
    try {
      return region ? lib.parsePhoneNumberFromString(text, region) : lib.parsePhoneNumberFromString(text);
    } catch (_) {
      return null;
    }
  }

  // Parse one candidate segment into {e164, ext, ...} or {error}.
  function parseSegment(seg, opts) {
    const lib = (typeof window !== "undefined" && window.libphonenumber) || null;
    const input = seg;
    let s = seg.trim(), ext = null, vanity = false;
    const em = s.match(EXT_RE);
    if (em && !/[A-Za-z]{2,}\s*$/.test(em[1])) {
      s = em[1];
      ext = em[2];
    }
    s = s.replace(/^tel:/i, "").replace(/[\s().\-\u2010-\u2015\u00a0\u2212/]/g, "");
    if (/^00[1-9]/.test(s)) s = "+" + s.slice(2);
    else if (/^011[1-9]\d{6,}/.test(s) && !(opts.region && opts.region !== "US" && opts.region !== "CA")) s = "+" + s.slice(3);
    if (/[A-Za-z]/.test(s)) {
      const letters = (s.match(/[A-Za-z]/g) || []).length, digits = (s.match(/\d/g) || []).length;
      // Vanity numbers start with digits (1-800-FLOWERS, +1 800 GO FEDEX).
      if (!/^\+?\d{3,}[0-9A-Za-z]*$/.test(s) || letters < 2 || s.replace(/^\+/, "").length > 15) return { input, error: "Not a phone number." };
      s = __lattice_env.phoneVanityToDigits(s);
      vanity = true;
    }
    if (!/^\+?\d+$/.test(s)) return { input, error: "Not a phone number." };
    let candidate = s, countryInference = null, region = opts.region || null;
    if (s.startsWith("+")) {
      if (vanity && s.startsWith("+1") && s.length > 12) candidate = s.slice(0, 12);
      countryInference = "international prefix in the input";
    } else if (region) {
      countryInference = "country selected in the picker";
      if (vanity && (region === "US" || region === "CA")) {
        const d = s.replace(/^1/, "");
        if (d.length > 10) candidate = d.slice(0, 10);
      }
    } else {
      let d = s;
      if (vanity) d = (d.startsWith("1") ? d.slice(1) : d).slice(0, 10);
      const m = d.match(NANP_NATIONAL);
      if (m) {
        candidate = "+1" + m[1];
        countryInference = "North American (NANP) number shape; country taken from the area code";
      } else if (opts.localeRegion) {
        region = opts.localeRegion;
        countryInference = "browser locale region " + opts.localeRegion;
      } else {
        return { input, error: "National number without a country: add + and the country code or choose the country." };
      }
    }
    if (vanity && candidate.startsWith("+") && !candidate.startsWith("+1") && candidate.length > 16) candidate = candidate.slice(0, 16);
    const p = lib ? libParse(lib, candidate, candidate.startsWith("+") ? null : region) : null;
    let e164 = null;
    if (p && p.number) e164 = p.number;
    else if (/^\+[1-9]\d{6,14}$/.test(candidate)) e164 = candidate;
    if (!e164 || !/^\+[1-9]\d{6,14}$/.test(e164)) return { input, error: "Could not read a phone number." };
    if (p && p.ext && !ext) ext = p.ext;
    return {
      input,
      e164,
      ext,
      vanity,
      vanityDigits: vanity ? candidate : null,
      countryInference,
      country: p?.country || null,
      valid: p ? p.isValid() : null,
      possible: p ? p.isPossible() : null,
    };
  }

  // Parse a pasted value that may hold several numbers in national or
  // international form, with extensions or vanity letters.
  __lattice_env.parsePhoneInput = function parsePhoneInput(raw, opts = {}) {
    const region = opts.region && opts.region !== "auto" ? String(opts.region).toUpperCase() : null;
    const o = { region, localeRegion: opts.localeRegion || null };
    let text = String(raw == null ? "" : raw).slice(0, 4000);
    text = text.replace(/;ext=/gi, " ext ").replace(/;isub=[^;,\s]*/gi, "").replace(/\btel:/gi, " ");
    const segments = text
      .split(/[\r\n,;|]+|\s+(?:or|and|\/)\s+|\s+(?=\+\d)|\t+/i)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 40);
    const items = [], rejected = [], seen = new Set();
    const lib = (typeof window !== "undefined" && window.libphonenumber) || null;
    const push = (it) => {
      const key = it.e164 + "|" + (it.ext || "");
      if (seen.has(key)) return;
      seen.add(key);
      items.push(it);
    };
    for (const seg of segments) {
      const one = parseSegment(seg, o);
      if (one.e164) { push(one); continue; }
      // Free text around a number ("call 816-555-0100 today"): let the
      // vendored matcher find numbers inside the segment.
      let found = [];
      if (lib && typeof lib.findPhoneNumbersInText === "function") {
        try {
          const def = region || (opts.localeRegion || undefined);
          found = def ? lib.findPhoneNumbersInText(seg, def) : lib.findPhoneNumbersInText(seg);
        } catch (_) { found = []; }
      }
      if (found.length) {
        for (const f of found.slice(0, 10)) {
          const n = f.number;
          push({ input: seg.slice(f.startsAt, f.endsAt), e164: n.number, ext: n.ext || null, vanity: false, vanityDigits: null, countryInference: n.country ? "found in free text" : null, country: n.country || null, valid: n.isValid(), possible: n.isPossible() });
        }
      } else rejected.push({ input: seg.slice(0, 80), reason: one.error });
    }
    return { items: items.slice(0, 20), rejected: rejected.slice(0, 20), truncated: items.length > 20 };
  };

  // Offline numbering-plan geography for one E.164 number.
  __lattice_env.phoneGeography = function phoneGeography(e164, now) {
    const lib = (typeof window !== "undefined" && window.libphonenumber) || null;
    const p = lib ? libParse(lib, e164, null) : null;
    const out = {
      label: "Numbering-plan location (allocation/registration area, not the subscriber's live location)",
      description: null,
      country: p?.country || null,
      countryName: null,
      region: null,
      regionCode: null,
      area: null,
      areaCode: null,
      overlayOf: null,
      service: null,
      timeZones: [],
      localTimes: [],
      precision: "unknown",
      source: null,
      caveat: "Derived from the number's prefix only. Numbers are portable and mobile/VoIP numbers move with the subscriber, so this is where the range was allocated, not where the person or device is. Exchange-level (NPA-NXX rate-center) data is not bundled.",
    };
    const type = p ? p.getType() || null : null;
    if (/^\+1\d{10}$/.test(e164)) {
      const code = e164.slice(2, 5);
      const info = __lattice_env.areaCodeInfo(code);
      out.areaCode = code;
      if (info.kind === "geographic") {
        out.country = info.country || out.country;
        out.region = info.regionName;
        out.regionCode = info.regionCode;
        out.area = info.area;
        out.overlayOf = info.overlayOf;
        out.timeZones = info.timeZones;
        out.precision = info.area ? "area code (NPA): state/province and principal city of the allocation area" : "area code (NPA): country";
        out.source = "Bundled NANP area-code reference (" + __lattice_env.nanpAreaCodeCount() + " codes; may lag new overlays)";
      } else if (info.kind === "non-geographic") {
        out.service = info.region;
        out.precision = "non-geographic service code; no location is encoded";
        out.source = "Bundled NANP service-code list";
      } else {
        out.precision = "country only (area code not in the bundled reference)";
        out.source = "libphonenumber-js numbering-plan metadata";
      }
    } else if (p?.country) {
      const pre = __lattice_env.intlPrefixInfo(p.country, p.nationalNumber, type);
      if (pre) {
        out.area = pre.area;
        out.areaCode = pre.prefix;
        out.precision = "geographic prefix of the national number";
        out.source = "Bundled list of well-known geographic prefixes (partial)";
        if (pre.timeZones) out.timeZones = pre.timeZones;
      } else {
        out.precision = type === "MOBILE" ? "country only (mobile numbers in this plan carry no area)" : "country only";
        out.source = "libphonenumber-js numbering-plan metadata";
      }
    }
    if (out.country) {
      out.countryName = __lattice_env.countryDisplayName(out.country);
      if (!out.timeZones.length && !out.service) out.timeZones = __lattice_env.countryTimeZones(out.country);
    }
    out.localTimes = __lattice_env.phoneLocalTimes(out.timeZones, now);
    if (out.timeZones.length > 1)
      out.timeZoneNote = "This allocation area spans more than one time zone; the number does not say which applies.";
    out.description = [out.area && out.area !== out.region ? out.area : null, out.region, out.countryName].filter(Boolean).join(", ") || out.service || null;
    return out;
  };

  // Small read-only bridge for the lookup form (input parsing and country
  // inference only; it never starts a lookup).
  // NANP region names for shared/phone-agreement.js (state-level region comparison).
  if (typeof window !== "undefined" && !window.LatticeNanpRegions) window.LatticeNanpRegions = Object.freeze(Object.assign({}, NANP_REGION_NAMES));
  if (typeof window !== "undefined" && !window.LatticePhoneInput) {
    window.LatticePhoneInput = Object.freeze({
      parse: (raw, region) => __lattice_env.parsePhoneInput(raw, { region, localeRegion: null }),
      // Valid numbers as "E164[ ext. N]" joined by ", " for the Phone module;
      // "" when nothing valid was found.
      forLookup(raw, region) {
        const r = __lattice_env.parsePhoneInput(raw, { region });
        return r.items.filter((x) => x.valid !== false).map((x) => x.e164 + (x.ext ? " ext. " + x.ext : "")).join(", ");
      },
      inferCountry(raw, region) {
        const r = __lattice_env.parsePhoneInput(raw, { region });
        const first = r.items[0];
        if (!first) return null;
        if (first.country) return first.country;
        const info = /^\+1\d{10}$/.test(first.e164) ? __lattice_env.areaCodeInfo(first.e164.slice(2, 5)) : null;
        return info?.country || null;
      },
      vanityToDigits: (s) => __lattice_env.phoneVanityToDigits(s),
    });
  }

    return function initializeSection() {

  ("use strict");
    };
  });
})(window.__LatticeFrontend);
