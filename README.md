# Pony Sim

A fan-made simulator for Kayou's My Little Pony Card Game, playable in the browser on desktop and phone.
Not affiliated with Kayou or Hasbro. Card names, text and images belong to their owners.

## Status
Play it at https://beeatzz.github.io/pony-tcg-sim/

- Rules engine for both rule sets: **v1.3.0** (current) and **v2.0.0 beta** (Replace, Leap, Triumph, Enlightenment, Main Character harmony, new Pre-plan rule, Active Player's abilities first). Pick one when you start a game.
- Duel the computer with the six Friendships Begin starter decks or decks you build, at four levels: Easy, Normal, Hard, and Expert (plays each option forward on copies of the game with the cards it can't see shuffled, so it never peeks). `node tools/ai_match.mjs expert hard 24` pits two levels against each other.
- Deck builder: browse and filter all cards, build legal decks (50 main, 15 scenes, Main Character, 4-card Story), cost curve, saved in your browser, shareable as deck codes.
- Every card effect is automated (all 1016 cards, including the upcoming SD02 and BP05 sets and the promos). Effects are compiled from the printed text; a few promo texts written loosely in the source data are rewritten in `docs/js/engine/overrides.js`.
- Treat and Present tokens, abilities that react to events, Plans created by effects, and the official trigger order (the non-active player's abilities resolve first).
- Pack opening for SD01 and BP01–BP04 with Kayou's published pull rates (BP03/BP04 use BP01's), rarity reveals, and a collection saved in your browser (filter the deck builder to cards you own).
- Find a match: pairs you with another player who is looking, using a tiny Firestore queue; the game itself then connects browser to browser.
- Online play with a friend: one player opens a room, the other joins with a 5-letter code. Browsers connect directly (WebRTC via PeerJS's free broker), both run the same engine with a seed agreed by commit-reveal, every move carries a state fingerprint to catch desyncs, and a dropped player can rejoin with the same code. A "same device, two tabs" mode is there for testing.
- Accounts (optional): play as a guest with everything saved in the browser, or sign in with Google, email and password, or a guest account to sync your collection and decks across devices (Firebase, free Spark plan). Backup codes export and restore everything without an account.
- Real-card tracker: record the physical cards you own (or add a whole deck you own at once), see set progress, and filter the deck builder to your real cards; the builder lists which cards you need more real copies of.
- Daily challenge on the main menu, the same for everyone each day: a featured card (play 4), a featured keyword (12 or more), one set only, beat Expert, a speed run (Stage IV by turn 10), no events, or a featured story. Each completed challenge gives 3 packs. Add new kinds in `docs/js/challenge.js`.
- Journey (optional, switch on the main menu or in Settings): decks may only use unlocked cards, meaning the starter decks' cards plus your pulls, and each pack costs a pack ticket. You start with 5 and earn 3 per daily challenge.
- Look: a stained-glass battlefield (Canterlot at moonrise), real card art on the board, card shadows, clash and shatter effects, banners and synthesized sound effects (mute with the Sound button).
- Not yet: hiding the deck order from a determined cheater (both browsers hold the full game state).

## Run it
It's plain JavaScript modules with no build step. Serve the `docs` folder with any static server, for example:

    cd docs && python3 -m http.server 8000

then open http://localhost:8000. Add `#autoplay` to the address to watch the computer play both sides.

## Put it online (GitHub Pages)
The game lives in the `docs` folder, which GitHub Pages can serve directly.
1. In the repository, open Settings > Pages, choose "Deploy from a branch", then branch `main` and folder `/docs`.
2. After a minute the game is at `https://<your-user>.github.io/<repo>/`. Online play and real card images work there.

## Publishing changes
Run `node tools/stamp.mjs` before pushing. It adds a version stamp to every script import, so players' browsers load the new code right away instead of a cached copy.

## Loading screen ponies
The loading screen shows a pony walking on a little planet with its cutie mark, picked at random each load. The pictures live in `docs/assets/loading/`; to add a pony, put its walking animation (facing right, transparent background) and a square cutie mark there and add a line to `docs/assets/loading/ponies.js`.

## Card pictures
Card data and pictures come from PonyRec. The battlefield draws cards on the GPU, which only accepts images sent with CORS headers; PonyRec's image host doesn't send them, so board pictures are fetched through wsrv.nl, a free image cache that adds the headers and shrinks the files. Set `boardImageUrl` in `docs/js/config.js` to change this.

## Accounts (Firebase)
The game is already connected to the Firebase project `pony-tcg-sim` (settings in `docs/js/config.js`; those values are public by design). The database rules are in `firebase/firestore.rules`: each player can only read and write their own save, and the matchmaking queue holds only a name, the rules and a room code per waiting player.
When you host the game, add its address to Firebase so sign-in is allowed there: Firebase console > Authentication > Settings > Authorized domains > Add domain (for GitHub Pages that's `<your-user>.github.io`).
To turn accounts off, set `firebase: null` in `docs/js/config.js`; everything then stays in the browser.

## Project layout
- `docs/js/engine/` rules engine (no graphics): `engine.js` state and turn flow, `compile.js` card text to effects, `rules.js` rule sets, `ai.js` computer opponent, `rng.js` seeded shuffles (same seed and actions give the same game, which online play will rely on).
- `docs/js/ui/` the PixiJS board and card drawing. Visuals are placeholders.
- `docs/data/` `cards.json` (built from PonyRec) and `starter-decks.json`.
- `docs/js/store.js` everything saved between visits, merging and backup codes; `docs/js/account.js` sign-in and sync; `docs/js/ui/collection.js` the collection screen (real cards, opened packs, account and backup).
- `docs/js/net.js` online play (rooms, handshake, lockstep sync); `docs/js/packs.js` pack contents, pull rates and collection; `docs/js/ui/packopen.js` the pack-opening screen.
- `docs/js/decks.js` saved decks, deck checks and deck codes; `docs/js/ui/deckbuilder.js` the deck builder screen.
- `tools/` `build_cards.py` rebuilds the card file from a PonyRec download, `coverage.mjs` reports which effects are scripted, `simulate.mjs` plays computer-vs-computer games to catch rule bugs (`node tools/simulate.mjs 100 v1.3 BP03` uses random decks from one set).

## Credits
Card data and images: [PonyRec](https://ponyrec.net). Rules reference: Kayou My Little Pony Card Game Wiki.
