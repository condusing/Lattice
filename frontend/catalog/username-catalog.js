/* Lattice site catalog for status-probe scanning (auto-pruned against live behavior).
 * Username entries: [name, category, urlTemplate, foundStatus, missingStatus]
 *  - missingStatus 404: the site returned HTTP 404 for a nonexistent handle.
 *  - missingStatus 0: the site returned HTTP 403 for a nonexistent handle (bot
 *    protection is possible); 403 is reported as blocked/inconclusive, never
 *    as not-found.
 *  - missingStatus -1: subdomain-based site; DNS resolution failure means no
 * such account site exists.
 * {u} is replaced with the URL-encoded handle. A status match is evidence a
 * profile URL resolves — not identity verification, not activity proof, and
 * not proof the same handle is the same person across sites.
 * Expanded with additional public profile and manual research links on 2026-11-09 against a nonexistent handle; site behavior and
 * bot protection change without notice.
 */
(function () {
  "use strict";
  const U = [
  [
    "GitHub",
    "dev",
    "https://github.com/{u}",
    200,
    404
  ],
  [
    "Codeberg",
    "dev",
    "https://codeberg.org/{u}",
    200,
    404
  ],
  [
    "BitBucket",
    "dev",
    "https://bitbucket.org/{u}/",
    200,
    404
  ],
  [
    "SourceForge",
    "dev",
    "https://sourceforge.net/u/{u}/profile/",
    200,
    0
  ],
  [
    "Gitea (gitea.com)",
    "dev",
    "https://gitea.com/{u}",
    200,
    404
  ],
  [
    "CodePen",
    "dev",
    "https://codepen.io/{u}",
    200,
    0
  ],
  [
    "Replit (profile)",
    "dev",
    "https://replit.com/@{u}",
    200,
    404
  ],
  [
    "freeCodeCamp",
    "dev",
    "https://www.freecodecamp.org/{u}",
    200,
    404
  ],
  [
    "Exercism",
    "dev",
    "https://exercism.org/profiles/{u}",
    200,
    404
  ],
  [
    "Codewars",
    "dev",
    "https://www.codewars.com/users/{u}",
    200,
    404
  ],
  [
    "LeetCode",
    "dev",
    "https://leetcode.com/{u}/",
    200,
    0
  ],
  [
    "HackerOne",
    "dev",
    "https://hackerone.com/{u}",
    200,
    404
  ],
  [
    "Bugcrowd",
    "dev",
    "https://bugcrowd.com/{u}",
    200,
    404
  ],
  [
    "Docker Hub",
    "dev",
    "https://hub.docker.com/u/{u}",
    200,
    404
  ],
  [
    "RubyGems",
    "dev",
    "https://rubygems.org/profiles/{u}",
    200,
    404
  ],
  [
    "Packagist",
    "dev",
    "https://packagist.org/users/{u}/",
    200,
    404
  ],
  [
    "Keybase",
    "dev",
    "https://keybase.io/{u}",
    200,
    404
  ],
  [
    "DeviantArt",
    "art",
    "https://www.deviantart.com/{u}",
    200,
    404
  ],
  [
    "ArtStation",
    "art",
    "https://www.artstation.com/{u}",
    200,
    0
  ],
  [
    "Sketchfab",
    "art",
    "https://sketchfab.com/{u}",
    200,
    404
  ],
  [
    "Carbonmade",
    "art",
    "https://{u}.carbonmade.com",
    200,
    0
  ],
  [
    "Cargo",
    "art",
    "https://{u}.cargocollective.com",
    200,
    -1
  ],
  [
    "Behance",
    "art",
    "https://www.behance.net/{u}",
    200,
    404
  ],
  [
    "Reddit",
    "social",
    "https://www.reddit.com/user/{u}",
    200,
    0
  ],
  [
    "Chess.com",
    "gaming",
    "https://www.chess.com/member/{u}",
    200,
    404
  ],
  [
    "Lichess",
    "gaming",
    "https://lichess.org/@/{u}",
    200,
    0
  ],
  [
    "Codeforces",
    "gaming",
    "https://codeforces.com/profile/{u}",
    200,
    0
  ],
  [
    "osu!",
    "gaming",
    "https://osu.ppy.sh/users/{u}",
    200,
    404
  ],
  [
    "Speedrun.com",
    "gaming",
    "https://www.speedrun.com/user/{u}",
    200,
    0
  ],
  [
    "Newgrounds",
    "gaming",
    "https://{u}.newgrounds.com",
    200,
    0
  ],
  [
    "itch.io",
    "gaming",
    "https://{u}.itch.io",
    200,
    404
  ],
  [
    "MyAnimeList",
    "gaming",
    "https://myanimelist.net/profile/{u}",
    200,
    404
  ],
  [
    "SoundCloud",
    "music",
    "https://soundcloud.com/{u}",
    200,
    404
  ],
  [
    "Mixcloud",
    "music",
    "https://www.mixcloud.com/{u}/",
    200,
    404
  ],
  [
    "Genius",
    "music",
    "https://genius.com/{u}",
    200,
    0
  ],
  [
    "Freesound",
    "music",
    "https://freesound.org/people/{u}/",
    200,
    404
  ],
  [
    "ReverbNation",
    "music",
    "https://www.reverbnation.com/{u}",
    200,
    404
  ],
  [
    "Audiojungle (Envato)",
    "music",
    "https://audiojungle.net/user/{u}",
    200,
    404
  ],
  [
    "Vimeo",
    "video",
    "https://vimeo.com/{u}",
    200,
    404
  ],
  [
    "Dailymotion",
    "video",
    "https://www.dailymotion.com/{u}",
    200,
    404
  ],
  [
    "Coub",
    "video",
    "https://coub.com/{u}",
    200,
    404
  ],
  [
    "Rumble",
    "video",
    "https://rumble.com/user/{u}",
    200,
    0
  ],
  [
    "Medium (manual)",
    "writing",
    "https://medium.com/@{u}",
    200,
    0
  ],
  [
    "Wattpad",
    "writing",
    "https://www.wattpad.com/user/{u}",
    200,
    404
  ],
  [
    "Royal Road",
    "writing",
    "https://www.royalroad.com/profile/{u}",
    200,
    0
  ],
  [
    "Goodreads",
    "reading",
    "https://www.goodreads.com/{u}",
    200,
    404
  ],
  [
    "Letterboxd",
    "reading",
    "https://letterboxd.com/{u}/",
    200,
    0
  ],
  [
    "LibraryThing",
    "reading",
    "https://www.librarything.com/profile/{u}",
    200,
    0
  ],
  [
    "Academia.edu",
    "reading",
    "https://independent.academia.edu/{u}",
    200,
    0
  ],
  [
    "Kobo (writing life)",
    "reading",
    "https://www.kobo.com/{u}",
    200,
    0
  ],
  [
    "Flickr",
    "photo",
    "https://www.flickr.com/people/{u}/",
    200,
    404
  ],
  [
    "Memrise",
    "learning",
    "https://app.memrise.com/user/{u}/",
    200,
    404
  ],
  [
    "Brilliant",
    "learning",
    "https://brilliant.org/profile/{u}/",
    200,
    404
  ],
  [
    "Twoo",
    "social",
    "https://www.twoo.com/{u}",
    200,
    0
  ],
  [
    "We Heart It",
    "social",
    "https://weheartit.com/{u}",
    200,
    0
  ],
  [
    "Tellonym",
    "social",
    "https://tellonym.me/{u}",
    200,
    0
  ],
  [
    "Smule",
    "music",
    "https://www.smule.com/{u}/",
    200,
    0
  ],
  [
    "Soundation",
    "music",
    "https://soundation.com/user/{u}",
    200,
    404
  ],
  [
    "LoopLogic (audio)",
    "music",
    "https://www.looperman.com/profiles/{u}",
    200,
    404
  ],
  [
    "Datpiff",
    "music",
    "https://www.datpiff.com/profiles/{u}",
    200,
    404
  ],
  [
    "Rate Your Music",
    "music",
    "https://rateyourmusic.com/~{u}",
    200,
    0
  ],
  [
    "Album of the Year",
    "music",
    "https://www.albumoftheyear.org/user/{u}/",
    200,
    0
  ],
  [
    "Resident Advisor",
    "music",
    "https://ra.co/people/{u}",
    200,
    404
  ],
  [
    "Discogs (lists)",
    "music",
    "https://www.discogs.com/user/{u}",
    200,
    0
  ],
  [
    "BookCrossing",
    "reading",
    "https://www.bookcrossing.com/mybookshelf/{u}/",
    200,
    0
  ],
  [
    "Instructables",
    "maker",
    "https://www.instructables.com/member/{u}/",
    200,
    404
  ],
  [
    "Hackaday.io",
    "maker",
    "https://hackaday.io/{u}",
    200,
    404
  ],
  [
    "Thingiverse",
    "maker",
    "https://www.thingiverse.com/{u}/designs",
    200,
    0
  ],
  [
    "Printables",
    "maker",
    "https://www.printables.com/@{u}",
    200,
    0
  ],
  [
    "Blender Artists",
    "art",
    "https://blenderartists.org/u/{u}",
    200,
    404
  ],
  [
    "Dribbble",
    "art",
    "https://dribbble.com/{u}",
    200,
    404
  ],
  [
    "Figma community",
    "art",
    "https://www.figma.com/@{u}",
    200,
    0
  ],
  [
    "Coroflot",
    "art",
    "https://www.coroflot.com/{u}",
    200,
    0
  ],
  [
    "Fotomoto",
    "photo",
    "https://www.fotomoto.com/user/{u}",
    200,
    0
  ],
  [
    "Slashdot",
    "forum",
    "https://slashdot.org/~{u}",
    200,
    404
  ],
  [
    "OpenStreetMap",
    "map",
    "https://www.openstreetmap.org/user/{u}",
    200,
    404
  ],
  [
    "Gravatar profile",
    "social",
    "https://gravatar.com/{u}",
    200,
    404
  ],
  [
    "Spotify (open)",
    "music",
    "https://open.spotify.com/user/{u}",
    200,
    404
  ],
  [
    "Product Hunt",
    "news",
    "https://www.producthunt.com/@{u}",
    200,
    0
  ],
  [
    "Indie Hackers",
    "news",
    "https://www.indiehackers.com/{u}",
    200,
    0
  ],
  [
    "AngelList/Wellfound",
    "news",
    "https://wellfound.com/u/{u}",
    200,
    404
  ],
  [
    "Gumroad",
    "shopping",
    "https://{u}.gumroad.com",
    200,
    404
  ],
  [
    "Ko-fi",
    "shopping",
    "https://ko-fi.com/{u}",
    200,
    0
  ],
  [
    "Liberapay",
    "shopping",
    "https://liberapay.com/{u}",
    200,
    404
  ],
  [
    "OpenCollective",
    "shopping",
    "https://opencollective.com/{u}",
    200,
    404
  ],
  [
    "Patreon",
    "shopping",
    "https://www.patreon.com/{u}",
    200,
    404
  ],
  [
    "Picfair",
    "photo",
    "https://picfair.com/p/{u}",
    200,
    0
  ],
  [
    "Vero",
    "social",
    "https://vero.co/{u}",
    200,
    404
  ],
  [
    "Pixiv",
    "art",
    "https://www.pixiv.net/en/users/{u}",
    200,
    404
  ],
  [
    "FanFiction",
    "writing",
    "https://www.fanfiction.net/u/{u}",
    200,
    0
  ],
  [
    "ChessBase",
    "gaming",
    "https://en.chessbase.com/user/{u}",
    200,
    404
  ],
  [
    "Chess Tempo",
    "gaming",
    "https://chesstempo.com/user/{u}",
    200,
    0
  ],
  [
    "GitBook",
    "dev",
    "https://{u}.gitbook.io",
    200,
    404
  ],
  [
    "Tumblr",
    "blog",
    "https://{u}.tumblr.com",
    200,
    404
  ],
  [
    "LiveJournal",
    "blog",
    "https://{u}.livejournal.com",
    200,
    404
  ],
  [
    "Dreamwidth",
    "blog",
    "https://{u}.dreamwidth.org",
    200,
    -1
  ],
  [
    "Substack",
    "writing",
    "https://{u}.substack.com",
    200,
    404
  ],
  [
    "Ghost",
    "blog",
    "https://{u}.ghost.io",
    200,
    404
  ],
  [
    "Readymag",
    "design",
    "https://{u}.readymag.com",
    200,
    -1
  ],
  [
    "Cargo Sites",
    "design",
    "https://{u}.cargo.site",
    200,
    404
  ],
  [
    "Framer",
    "design",
    "https://{u}.framer.website",
    200,
    404
  ],
  [
    "Webflow",
    "design",
    "https://{u}.webflow.io",
    200,
    404
  ],
  [
    "Portfoliobox",
    "design",
    "https://{u}.portfoliobox.net",
    200,
    404
  ],
  [
    "Zazzle",
    "shopping",
    "https://www.zazzle.com/store/{u}",
    200,
    0
  ],
  [
    "Etsy shop",
    "shopping",
    "https://www.etsy.com/shop/{u}",
    200,
    0
  ],
  [
    "Redbubble",
    "shopping",
    "https://www.redbubble.com/people/{u}/shop",
    200,
    0
  ],
  [
    "TeePublic",
    "shopping",
    "https://www.teepublic.com/user/{u}",
    200,
    0
  ],
  [
    "Society6",
    "shopping",
    "https://society6.com/{u}",
    200,
    404
  ],
  [
    "Inprnt",
    "art",
    "https://www.inprnt.com/profile/{u}/",
    200,
    0
  ],
  [
    "Threadless",
    "art",
    "https://www.threadless.com/discover/{u}",
    200,
    0
  ],
  [
    "DesignCrowd",
    "design",
    "https://www.designcrowd.com/designer/{u}",
    200,
    404
  ],
  [
    "99designs",
    "design",
    "https://99designs.com/profiles/{u}",
    200,
    404
  ],
  [
    "Minter (designer)",
    "design",
    "https://www.minted.com/store/{u}",
    200,
    0
  ],
  [
    "Stack Overflow (users)",
    "dev",
    "https://stackoverflow.com/users/{u}",
    200,
    404
  ],
  [
    "Super User",
    "dev",
    "https://superuser.com/users/{u}",
    200,
    404
  ],
  [
    "Server Fault",
    "dev",
    "https://serverfault.com/users/{u}",
    200,
    404
  ],
  [
    "Ask Ubuntu",
    "dev",
    "https://askubuntu.com/users/{u}",
    200,
    404
  ],
  [
    "MathOverflow",
    "dev",
    "https://mathoverflow.net/users/{u}",
    200,
    404
  ],
  [
    "CryptPad",
    "dev",
    "https://cryptpad.fr/user/{u}",
    200,
    404
  ],
  [
    "Futurelearn",
    "learning",
    "https://www.futurelearn.com/profiles/{u}",
    200,
    0
  ],
  [
    "OpenLearn profile",
    "learning",
    "https://www.open.edu/openlearn/profiles/{u}",
    200,
    0
  ],
  [
    "OpenStreetMap diary",
    "map",
    "https://www.openstreetmap.org/diary/{u}",
    200,
    404
  ],
  [
    "Strava (athletes)",
    "health",
    "https://www.strava.com/athletes/{u}",
    200,
    404
  ],
  [
    "Untappd",
    "health",
    "https://untappd.com/user/{u}",
    200,
    404
  ],
  [
    "Fabrik",
    "design",
    "https://{u}.fabrik.io",
    200,
    -1
  ],
  [
    "Etsy Germany",
    "shopping",
    "https://www.etsy.com/de/shop/{u}",
    200,
    0
  ],
  [
    "Greasy Fork",
    "dev",
    "https://greasyfork.org/en/users/{u}",
    200,
    0
  ],
  [
    "OpenUserJS",
    "dev",
    "https://openuserjs.org/users/{u}",
    200,
    404
  ],
  [
    "Node package author",
    "dev",
    "https://www.npmjs.com/~{u}",
    200,
    0
  ],
  [
    "Crates.io",
    "dev",
    "https://crates.io/users/{u}",
    200,
    404
  ],
  [
    "Go pkg user",
    "dev",
    "https://pkg.go.dev/dev/{u}",
    200,
    404
  ],
  [
    "Phabricator",
    "dev",
    "https://phabricator.wikimedia.org/p/{u}/",
    200,
    404
  ],
  [
    "Launchpad",
    "dev",
    "https://launchpad.net/~{u}",
    200,
    404
  ],
  [
    "Codeberg (pages)",
    "dev",
    "https://{u}.codeberg.page",
    200,
    404
  ],
  [
    "GitHub Pages",
    "dev",
    "https://{u}.github.io",
    200,
    404
  ],
  [
    "Netlify",
    "dev",
    "https://{u}.netlify.app",
    200,
    404
  ],
  [
    "Vercel",
    "dev",
    "https://{u}.vercel.app",
    200,
    404
  ],
  [
    "Herokuapp",
    "dev",
    "https://{u}.herokuapp.com",
    200,
    404
  ],
  [
    "Replit app",
    "dev",
    "https://{u}.repl.co",
    200,
    -1
  ],
  [
    "Glitch",
    "dev",
    "https://{u}.glitch.me",
    200,
    -1
  ],
  [
    "Render",
    "dev",
    "https://{u}.onrender.com",
    200,
    404
  ],
  [
    "Fly.dev",
    "dev",
    "https://{u}.fly.dev",
    200,
    -1
  ],
  [
    "Cloudflare Pages",
    "dev",
    "https://{u}.pages.dev",
    200,
    -1
  ],
  [
    "Surge.sh",
    "dev",
    "https://{u}.surge.sh",
    200,
    404
  ],
  [
    "Neocities",
    "dev",
    "https://{u}.neocities.org",
    200,
    404
  ],
  [
    "Wix site",
    "dev",
    "https://{u}.wixsite.com",
    200,
    404
  ],
  [
    "Weebly",
    "dev",
    "https://{u}.weebly.com",
    200,
    404
  ],
  [
    "Gitee",
    "dev",
    "https://gitee.com/{u}",
    200,
    404
  ],
  [
    "SourceHut",
    "dev",
    "https://sr.ht/~{u}",
    200,
    404
  ],
  [
    "Hugging Face",
    "dev",
    "https://huggingface.co/{u}",
    200,
    404
  ],
  [
    "Observable",
    "dev",
    "https://observablehq.com/@{u}",
    200,
    404
  ],
  [
    "CodeSandbox",
    "dev",
    "https://codesandbox.io/u/{u}",
    200,
    404
  ],
  [
    "StackBlitz",
    "dev",
    "https://stackblitz.com/@{u}",
    200,
    404
  ],
  [
    "JSFiddle",
    "dev",
    "https://jsfiddle.net/user/{u}",
    200,
    404
  ],
  [
    "Gitpod",
    "dev",
    "https://gitpod.io/@{u}",
    200,
    404
  ],
  [
    "Read the Docs",
    "dev",
    "https://readthedocs.org/profiles/{u}/",
    200,
    404
  ],
  [
    "PyPI user",
    "dev",
    "https://pypi.org/user/{u}/",
    200,
    404
  ],
  [
    "NuGet profile",
    "dev",
    "https://www.nuget.org/profiles/{u}",
    200,
    404
  ],
  [
    "Devpost",
    "dev",
    "https://devpost.com/{u}",
    200,
    404
  ],
  [
    "DZone",
    "dev",
    "https://dzone.com/users/{u}.html",
    200,
    404
  ],
  [
    "Lobsters",
    "forum",
    "https://lobste.rs/~{u}",
    200,
    404
  ],
  [
    "Minds",
    "social",
    "https://www.minds.com/{u}",
    200,
    404
  ],
  [
    "Gab",
    "social",
    "https://gab.com/{u}",
    200,
    404
  ],
  [
    "MeWe",
    "social",
    "https://mewe.com/i/{u}",
    200,
    404
  ],
  [
    "Truth Social",
    "social",
    "https://truthsocial.com/@{u}",
    200,
    404
  ],
  [
    "Parler",
    "social",
    "https://parler.com/{u}",
    200,
    404
  ],
  [
    "Ello",
    "social",
    "https://ello.co/{u}",
    200,
    404
  ],
  [
    "Plurk",
    "social",
    "https://www.plurk.com/{u}",
    200,
    404
  ],
  [
    "Diaspora directory",
    "social",
    "https://diaspora.social/people/{u}",
    200,
    404
  ],
  [
    "Lemmy (lemmy.world)",
    "social",
    "https://lemmy.world/u/{u}",
    200,
    404
  ],
  [
    "Hi5",
    "social",
    "https://www.hi5.com/{u}",
    200,
    404
  ],
  [
    "Tagged",
    "social",
    "https://www.tagged.com/{u}",
    200,
    404
  ],
  [
    "MeetMe",
    "social",
    "https://www.meetme.com/{u}",
    200,
    404
  ],
  [
    "Badoo",
    "social",
    "https://badoo.com/profile/{u}",
    200,
    404
  ],
  [
    "Plenty of Fish",
    "social",
    "https://www.pof.com/viewprofile.aspx?profile_id={u}",
    200,
    0
  ],
  [
    "Audius",
    "music",
    "https://audius.co/{u}",
    200,
    404
  ],
  [
    "BandLab",
    "music",
    "https://www.bandlab.com/{u}",
    200,
    404
  ],
  [
    "Audiomack",
    "music",
    "https://audiomack.com/{u}",
    200,
    404
  ],
  [
    "Jamendo",
    "music",
    "https://www.jamendo.com/artist/{u}",
    200,
    404
  ],
  [
    "HearThisAt",
    "music",
    "https://hearthis.at/{u}/",
    200,
    404
  ],
  [
    "SoundClick",
    "music",
    "https://www.soundclick.com/{u}",
    200,
    404
  ],
  [
    "Kompoz",
    "music",
    "https://www.kompoz.com/music/artist/{u}",
    200,
    404
  ],
  [
    "Vocalizr",
    "music",
    "https://vocalizr.com/{u}",
    200,
    404
  ],
  [
    "Audiotool",
    "music",
    "https://www.audiotool.com/user/{u}",
    200,
    404
  ],
  [
    "3D Warehouse",
    "art",
    "https://3dwarehouse.sketchup.com/user.html?id={u}",
    200,
    0
  ],
  [
    "Crevado portfolio",
    "design",
    "https://{u}.crevado.com",
    200,
    -1
  ],
  [
    "Format portfolio",
    "design",
    "https://{u}.format.com",
    200,
    -1
  ],
  [
    "Krop",
    "design",
    "https://www.krop.com/{u}",
    200,
    404
  ],
  [
    "Awwwards profile",
    "design",
    "https://www.awwwards.com/{u}",
    200,
    404
  ],
  [
    "Designspiration",
    "design",
    "https://www.designspiration.com/{u}",
    200,
    404
  ],
  [
    "Canva creator",
    "design",
    "https://www.canva.com/p/{u}",
    200,
    0
  ],
  [
    "Pixabay",
    "photo",
    "https://pixabay.com/users/{u}/",
    200,
    404
  ],
  [
    "Pexels",
    "photo",
    "https://www.pexels.com/@{u}",
    200,
    404
  ],
  [
    "Unsplash",
    "photo",
    "https://unsplash.com/@{u}",
    200,
    404
  ],
  [
    "EyeEm",
    "photo",
    "https://www.eyeem.com/u/{u}",
    200,
    404
  ],
  [
    "VSCO",
    "photo",
    "https://vsco.co/{u}/gallery",
    200,
    404
  ],
  [
    "Scribophile",
    "writing",
    "https://www.scribophile.com/authors/{u}",
    200,
    404
  ],
  [
    "Inkitt",
    "writing",
    "https://www.inkitt.com/{u}",
    200,
    404
  ],
  [
    "Penana",
    "writing",
    "https://www.penana.com/user/{u}",
    200,
    404
  ],
  [
    "StoryGraph",
    "reading",
    "https://app.thestorygraph.com/profile/{u}",
    200,
    404
  ],
  [
    "BookWyrm (social)",
    "reading",
    "https://bookwyrm.social/user/{u}",
    200,
    404
  ],
  [
    "Buy Me a Coffee",
    "shopping",
    "https://buymeacoffee.com/{u}",
    200,
    404
  ],
  [
    "Sellfy storefront",
    "shopping",
    "https://{u}.sellfy.store",
    200,
    -1
  ],
  [
    "Big Cartel storefront",
    "shopping",
    "https://{u}.bigcartel.com",
    200,
    -1
  ],
  [
    "Depop",
    "shopping",
    "https://www.depop.com/{u}/",
    200,
    404
  ],
  [
    "Poshmark",
    "shopping",
    "https://poshmark.com/closet/{u}",
    200,
    404
  ],
  [
    "Vinted",
    "shopping",
    "https://www.vinted.com/member/{u}",
    200,
    404
  ],
  [
    "Mercari",
    "shopping",
    "https://www.mercari.com/u/{u}/",
    200,
    404
  ],
  [
    "Shopify storefront",
    "shopping",
    "https://{u}.myshopify.com",
    200,
    -1
  ],
  [
    "Lemon Squeezy store",
    "shopping",
    "https://{u}.lemonsqueezy.com",
    200,
    -1
  ],
  [
    "BuySellAds publisher",
    "shopping",
    "https://www.buysellads.com/publishers/{u}",
    200,
    404
  ],
  [
    "About.me",
    "professional",
    "https://about.me/{u}",
    200,
    404
  ],
  [
    "Linktree",
    "professional",
    "https://linktr.ee/{u}",
    200,
    404
  ],
  [
    "Carrd site",
    "professional",
    "https://{u}.carrd.co",
    200,
    -1
  ],
  [
    "Beacons",
    "professional",
    "https://beacons.ai/{u}",
    200,
    404
  ],
  [
    "Solo.to",
    "professional",
    "https://solo.to/{u}",
    200,
    404
  ],
  [
    "Bio.link",
    "professional",
    "https://bio.link/{u}",
    200,
    404
  ],
  [
    "Lnk.Bio",
    "professional",
    "https://lnk.bio/{u}",
    200,
    404
  ],
  [
    "Taplink",
    "professional",
    "https://taplink.cc/{u}",
    200,
    404
  ],
  [
    "Koji",
    "professional",
    "https://withkoji.com/@{u}",
    200,
    404
  ],
  [
    "Milkshake",
    "professional",
    "https://msha.ke/{u}",
    200,
    404
  ],
  [
    "Faceit",
    "gaming",
    "https://www.faceit.com/en/players/{u}",
    200,
    404
  ],
  [
    "ESEA",
    "gaming",
    "https://play.esea.net/users/{u}",
    200,
    404
  ],
  [
    "Steam Community vanity",
    "gaming",
    "https://steamcommunity.com/id/{u}",
    200,
    0
  ],
  [
    "Guilded",
    "gaming",
    "https://www.guilded.gg/u/{u}",
    200,
    404
  ],
  [
    "Trackmania",
    "gaming",
    "https://trackmania.io/#/player/{u}",
    200,
    0
  ],
  [
    "BoardGameGeek",
    "gaming",
    "https://boardgamegeek.com/user/{u}",
    200,
    404
  ],
  [
    "MobyGames",
    "gaming",
    "https://www.mobygames.com/user/{u}/",
    200,
    404
  ],
  [
    "Tabletopia",
    "gaming",
    "https://tabletopia.com/user/{u}",
    200,
    404
  ],
  [
    "Semantic Scholar",
    "science",
    "https://www.semanticscholar.org/author/{u}",
    200,
    404
  ],
  [
    "Garmin Connect",
    "health",
    "https://connect.garmin.com/modern/profile/{u}",
    200,
    0
  ],
  [
    "MapMyRun",
    "health",
    "https://www.mapmyrun.com/user/{u}",
    200,
    404
  ],
  [
    "Runkeeper",
    "health",
    "https://runkeeper.com/user/{u}",
    200,
    404
  ],
  [
    "Wikiloc",
    "map",
    "https://www.wikiloc.com/wikiloc/user.do?id={u}",
    200,
    0
  ],
  [
    "Geocaching",
    "map",
    "https://www.geocaching.com/p/?u={u}",
    200,
    0
  ],
  [
    "Mapillary",
    "map",
    "https://www.mapillary.com/app/user/{u}",
    200,
    0
  ],
  [
    "Internet Archive user",
    "media",
    "https://archive.org/details/@{u}",
    200,
    404
  ],
  [
    "Fandom user",
    "media",
    "https://community.fandom.com/wiki/User:{u}",
    200,
    404
  ],
  [
    "Miraheze user",
    "media",
    "https://meta.miraheze.org/wiki/User:{u}",
    200,
    404
  ],
  [
    "Inkbunny",
    "art",
    "https://inkbunny.net/{u}",
    200,
    404
  ],
  [
    "Fur Affinity",
    "art",
    "https://www.furaffinity.net/user/{u}/",
    200,
    404
  ],
  [
    "Toyhouse",
    "art",
    "https://toyhou.se/{u}",
    200,
    404
  ],
  [
    "AllTrails",
    "health",
    "https://www.alltrails.com/members/{u}",
    200,
    404
  ],
  [
    "Main Instagram profile",
    "social",
    "https://www.instagram.com/{u}/",
    200,
    0
  ],
  [
    "Main X profile",
    "social",
    "https://x.com/{u}",
    200,
    0
  ],
  [
    "Main TikTok profile",
    "social",
    "https://www.tiktok.com/@{u}",
    200,
    0
  ],
  [
    "Main YouTube handle",
    "video",
    "https://www.youtube.com/@{u}",
    200,
    0
  ],
  [
    "Main Twitch channel",
    "video",
    "https://www.twitch.tv/{u}",
    200,
    0
  ],
  [
    "Main Facebook profile",
    "social",
    "https://www.facebook.com/{u}",
    200,
    0
  ],
  [
    "Main LinkedIn profile",
    "professional",
    "https://www.linkedin.com/in/{u}",
    200,
    0
  ],
  [
    "Main Snapchat profile",
    "social",
    "https://www.snapchat.com/add/{u}",
    200,
    0
  ],
  [
    "Main Threads profile",
    "social",
    "https://www.threads.net/@{u}",
    200,
    0
  ],
  [
    "Main Telegram handle",
    "social",
    "https://t.me/{u}",
    200,
    0
  ],
  [
    "Main Pinterest profile",
    "social",
    "https://www.pinterest.com/{u}/",
    200,
    0
  ],
  [
    "Main Quora profile",
    "social",
    "https://www.quora.com/profile/{u}",
    200,
    0
  ],
  [
    "Main VK profile",
    "social",
    "https://vk.com/{u}",
    200,
    0
  ],
  [
    "Main Weibo profile",
    "social",
    "https://weibo.com/{u}",
    200,
    0
  ],
  [
    "Main Bilibili space",
    "video",
    "https://space.bilibili.com/{u}",
    200,
    0
  ],
  [
    "2Dimensions",
    "public",
    "https://2Dimensions.com/a/{u}",
    200,
    404
  ],
  [
    "7Cups",
    "public",
    "https://www.7cups.com/@{u}",
    200,
    404
  ],
  [
    "9GAG",
    "public",
    "https://www.9gag.com/u/{u}",
    200,
    404
  ],
  [
    "Airbit",
    "public",
    "https://airbit.com/{u}",
    200,
    404
  ],
  [
    "Airliners",
    "public",
    "https://www.airliners.net/user/{u}/profile/photos",
    200,
    404
  ],
  [
    "Arduino Forum",
    "public",
    "https://forum.arduino.cc/u/{u}/summary",
    200,
    404
  ],
  [
    "Asciinema",
    "public",
    "https://asciinema.org/~{u}",
    200,
    404
  ],
  [
    "Ask Fedora",
    "public",
    "https://ask.fedoraproject.org/u/{u}",
    200,
    404
  ],
  [
    "Atcoder",
    "public",
    "https://atcoder.jp/users/{u}",
    200,
    404
  ],
  [
    "Vjudge",
    "public",
    "https://VJudge.net/user/{u}",
    200,
    404
  ],
  [
    "Autofrage",
    "public",
    "https://www.autofrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "Bandcamp",
    "public",
    "https://www.bandcamp.com/{u}",
    200,
    404
  ],
  [
    "Bezuzyteczna",
    "public",
    "https://bezuzyteczna.pl/uzytkownicy/{u}",
    200,
    404
  ],
  [
    "BiggerPockets",
    "public",
    "https://www.biggerpockets.com/users/{u}",
    200,
    404
  ],
  [
    "BioHacking",
    "public",
    "https://forum.dangerousthings.com/u/{u}",
    200,
    404
  ],
  [
    "Blipfoto",
    "public",
    "https://www.blipfoto.com/{u}",
    200,
    404
  ],
  [
    "BraveCommunity",
    "public",
    "https://community.brave.com/u/{u}/",
    200,
    404
  ],
  [
    "BuzzFeed",
    "public",
    "https://buzzfeed.com/{u}",
    200,
    404
  ],
  [
    "Cfx.re Forum",
    "public",
    "https://forum.cfx.re/u/{u}/summary",
    200,
    404
  ],
  [
    "CSSBattle",
    "public",
    "https://cssbattle.dev/player/{u}",
    200,
    404
  ],
  [
    "CTAN",
    "public",
    "https://ctan.org/author/{u}",
    200,
    404
  ],
  [
    "Caddy Community",
    "public",
    "https://caddy.community/u/{u}/summary",
    200,
    404
  ],
  [
    "Car Talk Community",
    "public",
    "https://community.cartalk.com/u/{u}/summary",
    200,
    404
  ],
  [
    "CashApp",
    "public",
    "https://cash.app/${u}",
    200,
    404
  ],
  [
    "Championat",
    "public",
    "https://www.championat.com/user/{u}",
    200,
    404
  ],
  [
    "Chaos",
    "public",
    "https://chaos.social/@{u}",
    200,
    404
  ],
  [
    "Choice Community",
    "public",
    "https://choice.community/u/{u}/summary",
    200,
    404
  ],
  [
    "Clapper",
    "public",
    "https://clapperapp.com/{u}",
    200,
    404
  ],
  [
    "CloudflareCommunity",
    "public",
    "https://community.cloudflare.com/u/{u}",
    200,
    404
  ],
  [
    "Clubhouse",
    "public",
    "https://www.clubhouse.com/@{u}",
    200,
    404
  ],
  [
    "Coderwall",
    "public",
    "https://coderwall.com/{u}",
    200,
    404
  ],
  [
    "Coinvote",
    "public",
    "https://coinvote.cc/profile/{u}",
    200,
    404
  ],
  [
    "ColourLovers",
    "public",
    "https://www.colourlovers.com/lover/{u}",
    200,
    404
  ],
  [
    "Cracked Forum",
    "public",
    "https://cracked.ax/{u}",
    200,
    404
  ],
  [
    "Credly",
    "public",
    "https://www.credly.com/users/{u}",
    200,
    404
  ],
  [
    "Cryptomator Forum",
    "public",
    "https://community.cryptomator.org/u/{u}",
    200,
    404
  ],
  [
    "dcinside",
    "public",
    "https://gallog.dcinside.com/{u}",
    200,
    404
  ],
  [
    "Discuss.Elastic.co",
    "public",
    "https://discuss.elastic.co/u/{u}",
    200,
    404
  ],
  [
    "Disqus",
    "public",
    "https://disqus.com/{u}",
    200,
    404
  ],
  [
    "Envato Forum",
    "public",
    "https://forums.envato.com/u/{u}",
    200,
    404
  ],
  [
    "exophase",
    "public",
    "https://www.exophase.com/user/{u}/",
    200,
    404
  ],
  [
    "F3.cool",
    "public",
    "https://f3.cool/{u}/",
    200,
    404
  ],
  [
    "Fameswap",
    "public",
    "https://fameswap.com/user/{u}",
    200,
    404
  ],
  [
    "Fandom",
    "public",
    "https://www.fandom.com/u/{u}",
    200,
    404
  ],
  [
    "Finanzfrage",
    "public",
    "https://www.finanzfrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "FortniteTracker",
    "public",
    "https://fortnitetracker.com/profile/all/{u}",
    200,
    404
  ],
  [
    "Gamespot",
    "public",
    "https://www.gamespot.com/profile/{u}/",
    200,
    404
  ],
  [
    "GameFAQs",
    "public",
    "https://gamefaqs.gamespot.com/community/{u}",
    200,
    404
  ],
  [
    "Gesundheitsfrage",
    "public",
    "https://www.gesundheitsfrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "GetMyUni",
    "public",
    "https://www.getmyuni.com/user/{u}",
    200,
    404
  ],
  [
    "Giant Bomb",
    "public",
    "https://www.giantbomb.com/profile/{u}/",
    200,
    404
  ],
  [
    "Gutefrage",
    "public",
    "https://www.gutefrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "HackTheBox",
    "public",
    "https://forum.hackthebox.com/u/{u}",
    200,
    404
  ],
  [
    "HackerEarth",
    "public",
    "https://hackerearth.com/@{u}",
    200,
    404
  ],
  [
    "HackerSploit",
    "public",
    "https://forum.hackersploit.org/u/{u}",
    200,
    404
  ],
  [
    "HackMD",
    "public",
    "https://hackmd.io/@{u}",
    200,
    404
  ],
  [
    "Harvard Scholar",
    "public",
    "https://scholar.harvard.edu/{u}",
    200,
    404
  ],
  [
    "Hashnode",
    "public",
    "https://hashnode.com/@{u}",
    200,
    404
  ],
  [
    "Houzz",
    "public",
    "https://houzz.com/user/{u}",
    200,
    404
  ],
  [
    "HubPages",
    "public",
    "https://hubpages.com/@{u}",
    200,
    404
  ],
  [
    "Ifunny",
    "public",
    "https://ifunny.co/user/{u}",
    200,
    404
  ],
  [
    "Icons8 Community",
    "public",
    "https://community.icons8.com/u/{u}/summary",
    200,
    404
  ],
  [
    "ImgUp.cz",
    "public",
    "https://imgup.cz/{u}",
    200,
    404
  ],
  [
    "imood",
    "public",
    "https://www.imood.com/users/{u}",
    200,
    404
  ],
  [
    "Ionic Forum",
    "public",
    "https://forum.ionicframework.com/u/{u}",
    200,
    404
  ],
  [
    "Issuu",
    "public",
    "https://issuu.com/{u}",
    200,
    404
  ],
  [
    "Joplin Forum",
    "public",
    "https://discourse.joplinapp.org/u/{u}",
    200,
    404
  ],
  [
    "Kaggle",
    "public",
    "https://www.kaggle.com/{u}",
    200,
    404
  ],
  [
    "LOR",
    "public",
    "https://www.linux.org.ru/people/{u}/profile",
    200,
    404
  ],
  [
    "LinuxFR.org",
    "public",
    "https://linuxfr.org/users/{u}",
    200,
    404
  ],
  [
    "LottieFiles",
    "public",
    "https://lottiefiles.com/{u}",
    200,
    404
  ],
  [
    "MMORPG Forum",
    "public",
    "https://forums.mmorpg.com/profile/{u}",
    200,
    404
  ],
  [
    "Motorradfrage",
    "public",
    "https://www.motorradfrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "MyMiniFactory",
    "public",
    "https://www.myminifactory.com/users/{u}",
    200,
    404
  ],
  [
    "Myspace",
    "public",
    "https://myspace.com/{u}",
    200,
    404
  ],
  [
    "namuwiki",
    "public",
    "https://namu.wiki/w/%EC%82%AC%EC%9A%A9%EC%9E%90:{u}",
    200,
    404
  ],
  [
    "Naver",
    "public",
    "https://blog.naver.com/{u}",
    200,
    404
  ],
  [
    "Needrom",
    "public",
    "https://www.needrom.com/author/{u}/",
    200,
    404
  ],
  [
    "NintendoLife",
    "public",
    "https://www.nintendolife.com/users/{u}",
    200,
    404
  ],
  [
    "Nothing Community",
    "public",
    "https://nothing.community/u/{u}",
    200,
    404
  ],
  [
    "Nyaa.si",
    "public",
    "https://nyaa.si/user/{u}",
    200,
    404
  ],
  [
    "OpenGameArt",
    "public",
    "https://opengameart.org/users/{u}",
    200,
    404
  ],
  [
    "Opensource",
    "public",
    "https://opensource.com/users/{u}",
    200,
    404
  ],
  [
    "Periscope",
    "public",
    "https://www.periscope.tv/{u}/",
    200,
    404
  ],
  [
    "pixelfed.social",
    "public",
    "https://pixelfed.social/{u}/",
    200,
    404
  ],
  [
    "Playstrategy",
    "public",
    "https://playstrategy.org/@/{u}",
    200,
    404
  ],
  [
    "Pokemon Showdown",
    "public",
    "https://pokemonshowdown.com/users/{u}",
    200,
    404
  ],
  [
    "Polygon",
    "public",
    "https://www.polygon.com/users/{u}",
    200,
    404
  ],
  [
    "Pronouns.page",
    "public",
    "https://pronouns.page/@{u}",
    200,
    404
  ],
  [
    "Rarible",
    "public",
    "https://rarible.com/marketplace/api/v4/urls/{u}",
    200,
    404
  ],
  [
    "Rclone Forum",
    "public",
    "https://forum.rclone.org/u/{u}",
    200,
    404
  ],
  [
    "Reisefrage",
    "public",
    "https://www.reisefrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "RoyalCams",
    "public",
    "https://royalcams.com/profile/{u}",
    200,
    404
  ],
  [
    "SWAPD",
    "public",
    "https://swapd.co/u/{u}",
    200,
    404
  ],
  [
    "Sbazar.cz",
    "public",
    "https://www.sbazar.cz/{u}",
    200,
    404
  ],
  [
    "Scratch",
    "public",
    "https://scratch.mit.edu/users/{u}",
    200,
    404
  ],
  [
    "SEOForum",
    "public",
    "https://seoforum.com/@{u}",
    200,
    404
  ],
  [
    "Shelf",
    "public",
    "https://www.shelf.im/{u}",
    200,
    404
  ],
  [
    "ShitpostBot5000",
    "public",
    "https://www.shitpostbot.com/user/{u}",
    200,
    404
  ],
  [
    "SpeakerDeck",
    "public",
    "https://speakerdeck.com/{u}",
    200,
    404
  ],
  [
    "Spells8",
    "public",
    "https://forum.spells8.com/u/{u}",
    200,
    404
  ],
  [
    "Splice",
    "public",
    "https://splice.com/{u}",
    200,
    404
  ],
  [
    "Sporcle",
    "public",
    "https://www.sporcle.com/user/{u}/people",
    200,
    404
  ],
  [
    "Sportlerfrage",
    "public",
    "https://www.sportlerfrage.net/nutzer/{u}",
    200,
    404
  ],
  [
    "SportsRU",
    "public",
    "https://www.sports.ru/profile/{u}/",
    200,
    404
  ],
  [
    "SublimeForum",
    "public",
    "https://forum.sublimetext.com/u/{u}",
    200,
    404
  ],
  [
    "TheMovieDB",
    "public",
    "https://www.themoviedb.org/u/{u}",
    200,
    404
  ],
  [
    "Topmate",
    "public",
    "https://topmate.io/{u}",
    200,
    404
  ],
  [
    "TRAKTRAIN",
    "public",
    "https://traktrain.com/{u}",
    200,
    404
  ],
  [
    "ThemeForest",
    "public",
    "https://themeforest.net/user/{u}",
    200,
    404
  ],
  [
    "Trawelling",
    "public",
    "https://traewelling.de/@{u}",
    200,
    404
  ],
  [
    "Tweakers",
    "public",
    "https://tweakers.net/gallery/{u}",
    200,
    404
  ],
  [
    "Ultimate-Guitar",
    "public",
    "https://ultimate-guitar.com/u/{u}",
    200,
    404
  ],
  [
    "Velog",
    "public",
    "https://velog.io/@{u}/posts",
    200,
    404
  ],
  [
    "VLR",
    "public",
    "https://www.vlr.gg/user/{u}",
    200,
    404
  ],
  [
    "Wakatime",
    "public",
    "https://wakatime.com/@{u}",
    200,
    404
  ],
  [
    "Warrior Forum",
    "public",
    "https://www.warriorforum.com/members/{u}.html",
    200,
    404
  ],
  [
    "Windy",
    "public",
    "https://community.windy.com/user/{u}",
    200,
    404
  ],
  [
    "WolframalphaForum",
    "public",
    "https://community.wolfram.com/web/{u}/home",
    200,
    404
  ],
  [
    "Wykop",
    "public",
    "https://www.wykop.pl/ludzie/{u}",
    200,
    404
  ],
  [
    "Xbox Gamertag",
    "public",
    "https://xboxgamertag.com/search/{u}",
    200,
    404
  ],
  [
    "YouPic",
    "public",
    "https://youpic.com/photographer/{u}/",
    200,
    404
  ],
  [
    "couchsurfing",
    "public",
    "https://www.couchsurfing.com/people/{u}",
    200,
    404
  ],
  [
    "d3RU",
    "public",
    "https://d3.ru/user/{u}/posts",
    200,
    404
  ],
  [
    "drive2",
    "public",
    "https://www.drive2.ru/users/{u}",
    200,
    404
  ],
  [
    "eGPU",
    "public",
    "https://egpu.io/forums/profile/{u}/",
    200,
    404
  ],
  [
    "fixya",
    "public",
    "https://www.fixya.com/users/{u}",
    200,
    404
  ],
  [
    "fl",
    "public",
    "https://www.fl.ru/users/{u}",
    200,
    404
  ],
  [
    "habr",
    "public",
    "https://habr.com/ru/users/{u}",
    200,
    404
  ],
  [
    "hackster",
    "public",
    "https://www.hackster.io/{u}",
    200,
    404
  ],
  [
    "irecommend",
    "public",
    "https://irecommend.ru/users/{u}",
    200,
    404
  ],
  [
    "jbzd.com.pl",
    "public",
    "https://jbzd.com.pl/uzytkownik/{u}",
    200,
    404
  ],
  [
    "kwork",
    "public",
    "https://kwork.ru/user/{u}",
    200,
    404
  ],
  [
    "last.fm",
    "public",
    "https://last.fm/user/{u}",
    200,
    404
  ],
  [
    "leasehackr",
    "public",
    "https://forum.leasehackr.com/u/{u}/summary/",
    200,
    404
  ],
  [
    "livelib",
    "public",
    "https://www.livelib.ru/reader/{u}",
    200,
    404
  ],
  [
    "mastodon.cloud",
    "public",
    "https://mastodon.cloud/@{u}",
    200,
    404
  ],
  [
    "mastodon.social",
    "public",
    "https://mastodon.social/@{u}",
    200,
    404
  ],
  [
    "mastodon.xyz",
    "public",
    "https://mastodon.xyz/@{u}",
    200,
    404
  ],
  [
    "mstdn.social",
    "public",
    "https://mstdn.social/@{u}",
    200,
    404
  ],
  [
    "mercadolivre",
    "public",
    "https://www.mercadolivre.com.br/perfil/{u}",
    200,
    404
  ],
  [
    "moikrug",
    "public",
    "https://moikrug.ru/{u}",
    200,
    404
  ],
  [
    "mstdn.io",
    "public",
    "https://mstdn.io/@{u}",
    200,
    404
  ],
  [
    "nairaland.com",
    "public",
    "https://www.nairaland.com/{u}",
    200,
    404
  ],
  [
    "n8n Community",
    "public",
    "https://community.n8n.io/u/{u}/summary",
    200,
    404
  ],
  [
    "note",
    "public",
    "https://note.com/{u}",
    200,
    404
  ],
  [
    "pikabu",
    "public",
    "https://pikabu.ru/@{u}",
    200,
    404
  ],
  [
    "satsisRU",
    "public",
    "https://satsis.info/user/{u}",
    200,
    404
  ],
  [
    "sessionize",
    "public",
    "https://sessionize.com/{u}",
    200,
    404
  ],
  [
    "social.tchncs.de",
    "public",
    "https://social.tchncs.de/@{u}",
    200,
    404
  ],
  [
    "spletnik",
    "public",
    "https://spletnik.ru/user/{u}",
    200,
    404
  ],
  [
    "svidbook",
    "public",
    "https://www.svidbook.ru/user/{u}",
    200,
    404
  ],
  [
    "toster",
    "public",
    "https://www.toster.ru/user/{u}/answers",
    200,
    404
  ],
  [
    "write.as",
    "public",
    "https://write.as/{u}",
    200,
    404
  ],
  [
    "znanylekarz.pl",
    "public",
    "https://www.znanylekarz.pl/{u}",
    200,
    404
  ],
  [
    "forums.opera.com",
    "Maigret · unverified",
    "https://forums.opera.com/user/{u}",
    200,
    0
  ],
  [
    "cyber.harvard.edu",
    "Maigret · unverified",
    "https://cyber.harvard.edu/people/{u}",
    200,
    0
  ],
  [
    "Bible.com",
    "Maigret · unverified",
    "https://www.bible.com/users/{u}",
    200,
    0
  ],
  [
    "VNOJ",
    "Maigret · unverified",
    "https://oj.vnoi.info/user/{u}",
    200,
    0
  ],
  [
    "TradingView",
    "Maigret · unverified",
    "https://www.tradingview.com/u/{u}",
    200,
    0
  ],
  [
    "Codecanyon",
    "Maigret · unverified",
    "https://codecanyon.net/user/{u}",
    200,
    0
  ],
  [
    "linuxfoundation",
    "Maigret · unverified",
    "https://forum.linuxfoundation.org/profile/{u}",
    200,
    0
  ],
  [
    "NICommunityForum",
    "Maigret · unverified",
    "https://community.native-instruments.com/profile/{u}",
    200,
    0
  ],
  [
    "NetworkInformatica",
    "Maigret · unverified",
    "https://network.informatica.com/people/{u}",
    200,
    0
  ],
  [
    "Otzovik",
    "Maigret · unverified",
    "https://otzovik.com/profile/{u}",
    200,
    0
  ],
  [
    "Goldderby",
    "Maigret · unverified",
    "https://www.goldderby.com/members/{u}/",
    200,
    0
  ],
  [
    "Akniga",
    "Maigret · unverified",
    "https://akniga.org/profile/{u}",
    200,
    0
  ],
  [
    "heroesworld.ru",
    "Maigret · unverified",
    "https://heroesworld.ru/user/{u}/",
    200,
    0
  ],
  [
    "Pling",
    "Maigret · unverified",
    "https://www.pling.com/u/{u}/",
    200,
    0
  ],
  [
    "Infourok",
    "Maigret · unverified",
    "https://infourok.ru/user/{u}",
    200,
    0
  ],
  [
    "Illustrators",
    "Maigret · unverified",
    "https://illustrators.ru/users/{u}",
    200,
    0
  ],
  [
    "ESET",
    "Maigret · unverified",
    "https://forum.esetnod32.ru/user/{u}/",
    200,
    0
  ],
  [
    "author.today",
    "Maigret · unverified",
    "https://author.today/u/{u}",
    200,
    0
  ],
  [
    "Rappad",
    "Maigret · unverified",
    "https://www.rappad.co/users/{u}",
    200,
    0
  ],
  [
    "collectors.com",
    "Maigret · unverified",
    "https://forums.collectors.com/profile/{u}",
    200,
    0
  ],
  [
    "Partyflock",
    "Maigret · unverified",
    "https://partyflock.nl/user/{u}",
    200,
    0
  ],
  [
    "Gingerbread",
    "Maigret · unverified",
    "https://www.gingerbread.org.uk/members/{u}/",
    200,
    0
  ],
  [
    "7dach",
    "Maigret · unverified",
    "https://7dach.ru/profile/{u}",
    200,
    0
  ],
  [
    "Modx_pro",
    "Maigret · unverified",
    "https://modx.pro/users/{u}",
    200,
    0
  ],
  [
    "4stor",
    "Maigret · unverified",
    "https://4stor.ru/user/{u}",
    200,
    0
  ],
  [
    "Addons.wago",
    "Maigret · unverified",
    "https://addons.wago.io/user/{u}",
    200,
    0
  ],
  [
    "Bikepost",
    "Maigret · unverified",
    "https://bikepost.ru/profile/{u}",
    200,
    0
  ],
  [
    "Shophelp",
    "Maigret · unverified",
    "https://shophelp.ru/profile/{u}",
    200,
    0
  ],
  [
    "2d-3d",
    "Maigret · unverified",
    "https://www.2d-3d.ru/user/{u}/",
    200,
    0
  ],
  [
    "Gpodder",
    "Maigret · unverified",
    "https://gpodder.net/user/{u}",
    200,
    0
  ],
  [
    "Queer",
    "Maigret · unverified",
    "https://queer.pl/user/{u}",
    200,
    0
  ],
  [
    "officiating",
    "Maigret · unverified",
    "https://forum.officiating.com/u/{u}",
    200,
    0
  ],
  [
    "Nixp",
    "Maigret · unverified",
    "https://www.nixp.ru/user/{u}",
    200,
    0
  ],
  [
    "Tabun",
    "Maigret · unverified",
    "https://tabun.everypony.ru/profile/{u}/",
    200,
    0
  ],
  [
    "Omoimot",
    "Maigret · unverified",
    "https://omoimot.ru/users/{u}",
    200,
    0
  ],
  [
    "Newreporter",
    "Maigret · unverified",
    "https://newreporter.org/author/{u}/",
    200,
    0
  ],
  [
    "Kashalot",
    "Maigret · unverified",
    "https://kashalot.com/users/{u}/",
    200,
    0
  ],
  [
    "Angara",
    "Maigret · unverified",
    "https://angara.net/user/{u}",
    200,
    0
  ],
  [
    "Nesiditsa",
    "Maigret · unverified",
    "https://nesiditsa.ru/members/{u}/",
    200,
    0
  ],
  [
    "Psyera",
    "Maigret · unverified",
    "https://psyera.ru/user/{u}",
    200,
    0
  ],
  [
    "Gentlemint",
    "Maigret · unverified",
    "https://gentlemint.com/users/{u}/",
    200,
    0
  ],
  [
    "Lenov",
    "Maigret · unverified",
    "https://lenov.ru/user/{u}/",
    200,
    0
  ],
  [
    "Writercenter",
    "Maigret · unverified",
    "https://writercenter.ru/profile/{u}/",
    200,
    0
  ],
  [
    "All-mods",
    "Maigret · unverified",
    "https://all-mods.ru/author/{u}/",
    200,
    0
  ],
  [
    "Antipunk",
    "Maigret · unverified",
    "https://antipunk.com/users/{u}",
    200,
    0
  ],
  [
    "Artistsnclients",
    "Maigret · unverified",
    "https://artistsnclients.com/people/{u}",
    200,
    0
  ],
  [
    "Barnacl",
    "Maigret · unverified",
    "https://barnacl.es/u/{u}",
    200,
    0
  ],
  [
    "Dojoverse",
    "Maigret · unverified",
    "https://dojoverse.com/members/{u}/",
    200,
    0
  ],
  [
    "Detstrana",
    "Maigret · unverified",
    "https://detstrana.ru/user/{u}/",
    200,
    0
  ],
  [
    "Devtribe",
    "Maigret · unverified",
    "https://devtribe.ru/user/{u}",
    200,
    0
  ],
  [
    "Engadget",
    "Maigret · unverified",
    "https://www.engadget.com/author/{u}/",
    200,
    0
  ],
  [
    "Faqusha",
    "Maigret · unverified",
    "https://faqusha.ru/profile/{u}/",
    200,
    0
  ],
  [
    "Fclmnews",
    "Maigret · unverified",
    "https://fclmnews.ru/user/{u}",
    200,
    0
  ],
  [
    "Free-lance.ua",
    "Maigret · unverified",
    "https://free-lance.ua/users/{u}/",
    200,
    0
  ],
  [
    "GGIZI",
    "Maigret · unverified",
    "https://gg-izi.ru/user/{u}",
    200,
    0
  ],
  [
    "GaragePunk",
    "Maigret · unverified",
    "https://www.garagepunk.com/profile/{u}",
    200,
    0
  ],
  [
    "LibReviews",
    "Maigret · unverified",
    "https://lib.reviews/user/{u}",
    200,
    0
  ],
  [
    "Lightstalking",
    "Maigret · unverified",
    "https://lightstalking.us/members/{u}",
    200,
    0
  ],
  [
    "Lovemakeup",
    "Maigret · unverified",
    "https://lovemakeup.ru/profile/{u}",
    200,
    0
  ],
  [
    "Manutd",
    "Maigret · unverified",
    "https://manutd.one/user/{u}",
    200,
    0
  ],
  [
    "Meendo",
    "Maigret · unverified",
    "https://www.meendo.net/profile/{u}",
    200,
    0
  ],
  [
    "Miped",
    "Maigret · unverified",
    "https://miped.ru/user/{u}",
    200,
    0
  ],
  [
    "My-question",
    "Maigret · unverified",
    "https://my-question.ru/user/{u}",
    200,
    0
  ],
  [
    "Partyvibe",
    "Maigret · unverified",
    "https://www.partyvibe.org/members/{u}/",
    200,
    0
  ],
  [
    "Schlock",
    "Maigret · unverified",
    "https://schlock.ru/author/{u}",
    200,
    0
  ],
  [
    "School-school",
    "Maigret · unverified",
    "https://school-school.ru/user/{u}",
    200,
    0
  ],
  [
    "SpiceWorks",
    "Maigret · unverified",
    "https://community.spiceworks.com/people/{u}",
    200,
    0
  ],
  [
    "Splits.io",
    "Maigret · unverified",
    "https://splits.io/users/{u}",
    200,
    0
  ],
  [
    "Torrent-soft",
    "Maigret · unverified",
    "https://torrent-soft.net/user/{u}/",
    200,
    0
  ],
  [
    "Vamber",
    "Maigret · unverified",
    "https://vamber.ru/author/{u}/",
    200,
    0
  ],
  [
    "kali.org.ru",
    "Maigret · unverified",
    "https://kali.org.ru/profile/{u}",
    200,
    0
  ],
  [
    "quik",
    "Maigret · unverified",
    "https://forum.quik.ru/user/{u}/",
    200,
    0
  ],
  [
    "alimero.ru",
    "Maigret · unverified",
    "https://alimero.ru/profile/{u}",
    200,
    0
  ],
  [
    "bookafly.com",
    "Maigret · unverified",
    "https://bookafly.com/users/{u}",
    200,
    0
  ],
  [
    "caddy.community",
    "Maigret · unverified",
    "https://caddy.community/u/{u}",
    200,
    0
  ],
  [
    "chiefdelphi.com",
    "Maigret · unverified",
    "https://chiefdelphi.com/u/{u}",
    200,
    0
  ],
  [
    "choice.community",
    "Maigret · unverified",
    "https://choice.community/u/{u}",
    200,
    0
  ],
  [
    "commons.commondreams.org",
    "Maigret · unverified",
    "https://commons.commondreams.org/u/{u}",
    200,
    0
  ],
  [
    "community.cartalk.com",
    "Maigret · unverified",
    "https://community.cartalk.com/u/{u}",
    200,
    0
  ],
  [
    "community.gamedev.tv",
    "Maigret · unverified",
    "https://community.gamedev.tv/u/{u}",
    200,
    0
  ],
  [
    "community.gemsofwar.com",
    "Maigret · unverified",
    "https://community.gemsofwar.com/u/{u}",
    200,
    0
  ],
  [
    "community.glowforge.com",
    "Maigret · unverified",
    "https://community.glowforge.com/u/{u}",
    200,
    0
  ],
  [
    "community.home-assistant.io",
    "Maigret · unverified",
    "https://community.home-assistant.io/u/{u}",
    200,
    0
  ],
  [
    "community.infiniteflight.com",
    "Maigret · unverified",
    "https://community.infiniteflight.com/u/{u}",
    200,
    0
  ],
  [
    "community.kodular.io",
    "Maigret · unverified",
    "https://community.kodular.io/u/{u}",
    200,
    0
  ],
  [
    "community.letsencrypt.org",
    "Maigret · unverified",
    "https://community.letsencrypt.org/u/{u}",
    200,
    0
  ],
  [
    "community.mycroft.ai",
    "Maigret · unverified",
    "https://community.mycroft.ai/u/{u}",
    200,
    0
  ],
  [
    "community.mydevices.com",
    "Maigret · unverified",
    "https://community.mydevices.com/u/{u}",
    200,
    0
  ],
  [
    "community.quickfile.co.uk",
    "Maigret · unverified",
    "https://community.quickfile.co.uk/u/{u}",
    200,
    0
  ],
  [
    "community.roonlabs.com",
    "Maigret · unverified",
    "https://community.roonlabs.com/u/{u}",
    200,
    0
  ],
  [
    "community.rstudio.com",
    "Maigret · unverified",
    "https://community.rstudio.com/u/{u}",
    200,
    0
  ],
  [
    "credly.com",
    "Maigret · unverified",
    "https://credly.com/users/{u}",
    200,
    0
  ],
  [
    "discourse.huel.com",
    "Maigret · unverified",
    "https://discourse.huel.com/u/{u}",
    200,
    0
  ],
  [
    "discourse.julialang.org",
    "Maigret · unverified",
    "https://discourse.julialang.org/u/{u}",
    200,
    0
  ],
  [
    "discourse.mc-stan.org",
    "Maigret · unverified",
    "https://discourse.mc-stan.org/u/{u}",
    200,
    0
  ],
  [
    "discourse.nodered.org",
    "Maigret · unverified",
    "https://discourse.nodered.org/u/{u}",
    200,
    0
  ],
  [
    "discourse.snowplowanalytics.com",
    "Maigret · unverified",
    "https://discourse.snowplowanalytics.com/u/{u}",
    200,
    0
  ],
  [
    "discuss.circleci.com",
    "Maigret · unverified",
    "https://discuss.circleci.com/u/{u}",
    200,
    0
  ]
];
  const MANUAL = [
    ["Instagram", "https://www.instagram.com/{u}/"],
    ["X / Twitter", "https://x.com/{u}"],
    ["TikTok", "https://www.tiktok.com/@{u}"],
    ["YouTube", "https://www.youtube.com/@{u}"],
    ["Twitch", "https://www.twitch.tv/{u}"],
    ["Facebook", "https://www.facebook.com/{u}"],
    ["LinkedIn", "https://www.linkedin.com/in/{u}"],
    ["Snapchat", "https://www.snapchat.com/add/{u}"],
    ["Threads", "https://www.threads.net/@{u}"],
    ["Telegram", "https://t.me/{u}"],
    ["WhatsApp channel", "https://wa.me/{u}"],
    ["Discord profile", "https://discord.com/users/{u}"],
    ["Pinterest", "https://www.pinterest.com/{u}/"],
    ["Quora", "https://www.quora.com/profile/{u}"],
    ["Mastodon (mastodon.social)", "https://mastodon.social/@{u}"],
    ["Bluesky", "https://bsky.app/profile/{u}.bsky.social"],
    ["Spotify", "https://open.spotify.com/user/{u}"],
    ["eBay", "https://www.ebay.com/usr/{u}"],
    ["VK", "https://vk.com/{u}"],
    ["OK.ru", "https://ok.ru/{u}"],
    ["Weibo", "https://weibo.com/{u}"],
    ["Zhihu", "https://www.zhihu.com/people/{u}"],
    ["bilibili", "https://space.bilibili.com/{u}"],
    ["Flickr (manual)", "https://www.flickr.com/photos/{u}/"],
    ["ResearchGate", "https://www.researchgate.net/profile/{u}"],
    ["ORCID", "https://orcid.org/{u}"],
    ["Google Scholar", "https://scholar.google.com/citations?user={u}"],
    ["Meetup", "https://www.meetup.com/members/{u}/"],
    ["Nextdoor", "https://nextdoor.com/profile/{u}"],
    ["Clubhouse", "https://www.clubhouse.com/@{u}"],
    ["Xbox Gamertag", "https://xboxgamertag.com/search/{u}"],
    ["PSNProfiles", "https://psnprofiles.com/{u}"],
    ["Xbox Live", "https://xboxgamertag.com/search/{u}"],
    ["Minecraft (NameMC)", "https://namemc.com/profile/{u}"],
    ["Roblox search", "https://www.roblox.com/search/users?keyword={u}"],
    ["GitHub Gists", "https://gist.github.com/{u}"],
    ["Pastebin", "https://pastebin.com/u/{u}"],
    ["SlideShare search", "https://www.slideshare.net/search?q={u}"],
    ["Scribd", "https://www.scribd.com/{u}"],
    ["Issuu", "https://issuu.com/{u}"],
    ["Duolingo (manual)", "https://www.duolingo.com/profile/{u}"],
    ["Steam (vanity)", "https://steamcommunity.com/id/{u}"],
    ["osu! (search)", "https://osu.ppy.sh/users?query={u}"],
    ["Chess.com (search)", "https://www.chess.com/member/search?name={u}"],
    ["CodinGame", "https://www.codingame.com/profile/{u}"],
    ["TryHackMe", "https://tryhackme.com/p/{u}"],
    ["HackTheBox", "https://app.hackthebox.com/users/{u}"],
    ["Root-Me", "https://www.root-me.org/{u}?lang=en"],
    ["TryHackMe (rank)", "https://tryhackme.com/rank/{u}"],
    ["Kaggle", "https://www.kaggle.com/{u}"],
    ["Zooniverse", "https://www.zooniverse.org/users/{u}"],
    ["Foldit", "https://fold.it/portal/user/{u}"],
    ["Galaxy Zoo", "https://www.zooniverse.org/users/{u}"],
    ["BOINC stats", "https://boincstats.com/en/stats/-1/user/detail/{u}"],
    ["Einstein@Home", "https://einsteinathome.org/show_user.php?userid={u}"],
    ["SETI@home", "https://setiathome.berkeley.edu/show_user.php?userid={u}"],
    [
      "World Community Grid",
      "https://www.worldcommunitygrid.org/ms/viewMyMemberProfile.do?userName={u}",
    ],
    ["Folding@home", "https://foldingathome.org/user/{u}"],
    ["Ankiweb", "https://ankiweb.net/shared/users/{u}"],
    ["Odysee", "https://odysee.com/@{u}"],
    ["Last.fm", "https://www.last.fm/user/{u}"],
    ["Bandcamp", "https://bandcamp.com/{u}"],
    ["Imgur", "https://imgur.com/user/{u}"],
    ["500px", "https://500px.com/p/{u}"],
    ["Unsplash", "https://unsplash.com/@{u}"],
    ["Archive of Our Own", "https://archiveofourown.org/users/{u}"],
    ["Khan Academy", "https://www.khanacademy.org/profile/{u}"],
    ["Tumblr", "https://{u}.tumblr.com"],
    ["Blogger", "https://{u}.blogspot.com"],
    ["WordPress.com", "https://{u}.wordpress.com"],
    ["Trello", "https://trello.com/{u}"],
    ["Wikipedia user", "https://en.wikipedia.org/wiki/User:{u}"],
    ["Hacker News", "https://news.ycombinator.com/user?id={u}"],

    ["Minds", "https://www.minds.com/{u}"],
    ["Gab", "https://gab.com/{u}"],
    ["Truth Social", "https://truthsocial.com/@{u}"],
    ["Plurk", "https://www.plurk.com/{u}"],
    ["Lemmy (lemmy.world)", "https://lemmy.world/u/{u}"],
    ["Audius", "https://audius.co/{u}"],
    ["BandLab", "https://www.bandlab.com/{u}"],
    ["Audiomack", "https://audiomack.com/{u}"],
    ["Jamendo", "https://www.jamendo.com/artist/{u}"],
    ["HearThisAt", "https://hearthis.at/{u}/"],
    ["Pixabay", "https://pixabay.com/users/{u}/"],
    ["Pexels", "https://www.pexels.com/@{u}"],
    ["Unsplash", "https://unsplash.com/@{u}"],
    ["VSCO", "https://vsco.co/{u}/gallery"],
    ["Scribophile", "https://www.scribophile.com/authors/{u}"],
    ["Inkitt", "https://www.inkitt.com/{u}"],
    ["Penana", "https://www.penana.com/user/{u}"],
    ["StoryGraph", "https://app.thestorygraph.com/profile/{u}"],
    ["BookWyrm", "https://bookwyrm.social/user/{u}"],
    ["Buy Me a Coffee", "https://buymeacoffee.com/{u}"],
    ["Depop", "https://www.depop.com/{u}/"],
    ["Poshmark", "https://poshmark.com/closet/{u}"],
    ["Vinted", "https://www.vinted.com/member/{u}"],
    ["Mercari", "https://www.mercari.com/u/{u}/"],
    ["Linktree", "https://linktr.ee/{u}"],
    ["Carrd", "https://{u}.carrd.co"],
    ["Beacons", "https://beacons.ai/{u}"],
    ["Solo.to", "https://solo.to/{u}"],
    ["Bio.link", "https://bio.link/{u}"],
    ["Lnk.Bio", "https://lnk.bio/{u}"],
    ["Taplink", "https://taplink.cc/{u}"],
    ["Faceit", "https://www.faceit.com/en/players/{u}"],
    ["Guilded", "https://www.guilded.gg/u/{u}"],
    ["BoardGameGeek", "https://boardgamegeek.com/user/{u}"],
    ["MobyGames", "https://www.mobygames.com/user/{u}/"],
    ["Garmin Connect", "https://connect.garmin.com/modern/profile/{u}"],
    ["MapMyRun", "https://www.mapmyrun.com/user/{u}"],
    ["Runkeeper", "https://runkeeper.com/user/{u}"],
    ["Wikiloc", "https://www.wikiloc.com/wikiloc/user.do?id={u}"],
    ["Geocaching", "https://www.geocaching.com/p/?u={u}"],
    ["Mapillary", "https://www.mapillary.com/app/user/{u}"],
    ["Internet Archive", "https://archive.org/details/@{u}"],
    ["Fur Affinity", "https://www.furaffinity.net/user/{u}/"],
    ["Inkbunny", "https://inkbunny.net/{u}"],
    ["Toyhouse", "https://toyhou.se/{u}"],
    ["Hugging Face", "https://huggingface.co/{u}"],
    ["Observable", "https://observablehq.com/@{u}"],
    ["CodeSandbox", "https://codesandbox.io/u/{u}"],
    ["StackBlitz", "https://stackblitz.com/@{u}"],
    ["SourceHut", "https://sr.ht/~{u}"],
    ["Devpost", "https://devpost.com/{u}"],
    ["Kaggle", "https://www.kaggle.com/{u}"],
  ];
  // Add requested stable public-profile routes from the shared adapter registry.
  // Existing catalog names win; unsupported/private services stay explicit in
  // the registry and are not turned into guessed URLs.
  const existingProfileNames = new Set(U.map((entry) => String(entry[0] || "").toLowerCase()));
  for (const site of window.LatticeProviderAdapters?.profileSites?.() || []) {
    if (site.usernameMode !== "page-content" || !site.usernameTemplate || existingProfileNames.has(site.name.toLowerCase())) continue;
    U.push([site.name, site.category, site.usernameTemplate, site.foundStatus, site.missingStatus]);
    existingProfileNames.add(site.name.toLowerCase());
  }

  window.OSINT_SITES = { username: U, manual: MANUAL };
})();

/* Shared site-category vocabulary. Catalogs use different labels
 * (WhatsMyName "cat", Maigret "tags", Holehe module folders, the URL-status
 * catalog's own words); this maps them onto one small set so Email and
 * Username results can be grouped the same way. Pure data and functions; no
 * network access. Unknown labels fall back to "other", never to a guess. */
(function () {
  "use strict";
  const LABELS = {
    social: "Social & messaging",
    dev: "Developer & tech",
    gaming: "Gaming",
    music: "Music & audio",
    video: "Video & streaming",
    art: "Art, design & photo",
    shopping: "Shopping & marketplaces",
    finance: "Finance & payments",
    crypto: "Crypto",
    adult: "Adult",
    dating: "Dating",
    forum: "Forums & communities",
    professional: "Work & business",
    writing: "Writing, blogs & reading",
    news: "News & media",
    education: "Learning & science",
    health: "Health & fitness",
    email: "Email & accounts",
    travel: "Travel, maps & housing",
    sports: "Sports",
    other: "Other",
  };
  const RAW = {
    "xx nsfw xx": "adult", nsfw: "adult", porn: "adult", adult: "adult", webcam: "adult",
    social: "social", social_media: "social", "social media": "social", networking: "social", mastodon: "social", lemmy: "social", geosocial: "social", messaging: "social", sharing: "social", public: "other",
    coding: "dev", dev: "dev", tech: "dev", programing: "dev", programming: "dev", hacking: "dev", software: "dev", apps: "dev", maker: "dev", "3d": "art", osint: "dev",
    gaming: "gaming", games: "gaming", game: "gaming",
    music: "music", audio: "music", podcast: "music",
    video: "video", streaming: "video", movies: "video", anime: "video", media: "news", medias: "news",
    art: "art", design: "art", photo: "art", images: "art", photography: "art",
    shopping: "shopping", products: "shopping", classified: "shopping", fashion: "shopping", marketplace: "shopping",
    finance: "finance", payment: "finance", crowfunding: "finance", crowdfunding: "finance", trading: "finance", gambling: "finance", business_finance: "finance",
    crypto: "crypto", cryptocurrency: "crypto",
    dating: "dating",
    forum: "forum", discussion: "forum", community: "forum",
    professional: "professional", jobs: "professional", freelance: "professional", business: "professional", crm: "professional", company: "professional", productivity: "professional", cms: "professional",
    blog: "writing", writing: "writing", reading: "writing", books: "writing", wiki: "writing",
    news: "news", political: "news", archive: "news", archived: "news",
    learning: "education", education: "education", science: "education", research: "education",
    health: "health", medical: "health", medicine: "health", fitness: "health",
    mails: "email", mail: "email", email: "email",
    travel: "travel", transport: "travel", real_estate: "travel", map: "travel", maps: "travel",
    sport: "sports", sports: "sports",
    hobby: "other", misc: "other", global: "other",
  };
  // Name overrides for well-known sites whose catalog label is generic.
  const NAMES = {
    pornhub: "adult", xvideos: "adult", xnxx: "adult", redtube: "adult", xhamster: "adult", onlyfans: "adult", chaturbate: "adult", fansly: "adult", stripchat: "adult", manyvids: "adult",
    twitter: "social", x: "social", instagram: "social", facebook: "social", tiktok: "social", snapchat: "social", reddit: "social", tumblr: "social", pinterest: "social", discord: "social", telegram: "social", bluesky: "social", threads: "social", vk: "social", odnoklassniki: "social", myspace: "social", imgur: "social",
    github: "dev", gitlab: "dev", bitbucket: "dev", codeberg: "dev", npm: "dev", docker: "dev", dockerhub: "dev", replit: "dev", codepen: "dev", stackoverflow: "dev", hackernews: "dev", huggingface: "dev", kaggle: "dev",
    steam: "gaming", roblox: "gaming", twitch: "video", youtube: "video", vimeo: "video", spotify: "music", soundcloud: "music", lastfm: "music",
    amazon: "shopping", ebay: "shopping", etsy: "shopping", venmo: "finance", paypal: "finance", cashapp: "finance", patreon: "finance", buymeacoffee: "finance",
    linkedin: "professional", xing: "professional", freelancer: "professional", fiverr: "professional", upwork: "professional",
    google: "email", yahoo: "email", protonmail: "email", mailru: "email", office365: "professional", gravatar: "social", wordpress: "writing", medium: "writing", wattpad: "writing", quora: "education", duolingo: "education",
    strava: "health", garmin: "health", chesscom: "gaming", lichess: "gaming", tinder: "dating", okcupid: "dating", badoo: "dating",
  };
  const COUNTRY = /^[a-z]{2}$/;
  function key(s) { return String(s || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/\.(com|org|net|io|me|co|ru|de)$/, "").replace(/[^a-z0-9]/g, ""); }
  function mapOne(raw) {
    const k = String(raw || "").trim().toLowerCase();
    if (!k || COUNTRY.test(k)) return null;
    return RAW[k] || RAW[k.replace(/[\s-]+/g, "_")] || null;
  }
  function normalize(raw, name) {
    const byName = NAMES[key(name)];
    const list = Array.isArray(raw) ? raw : [raw];
    let found = null;
    for (const x of list) { const m = mapOne(x); if (m && m !== "other") { found = m; break; } if (m && !found) found = m; }
    // An explicit adult label always wins; otherwise a known site name beats a
    // generic catalog label.
    const id = found === "adult" ? "adult" : byName || found || "other";
    return { id, label: LABELS[id] };
  }
  window.LatticeSiteCategories = Object.freeze({ LABELS: Object.freeze({ ...LABELS }), normalize, siteKey: key });
})();
