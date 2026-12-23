# Pony TCG simulator

A fan-made simulator for Kayou's My Little Pony Card Game, playable in the browser on desktop and phone.
Not affiliated with Kayou or Hasbro. Card names, text and images belong to their owners.

## Status
- Rules engine for both rule sets: **v1.3.0** (current) and **v2.0.0 beta** (Replace, Leap, Triumph, Main Character harmony, new Pre-plan rule). Pick one when you start a game.
- Duel the computer with the six Friendships Begin starter decks or decks you build.
- Deck builder: browse and filter all cards, build legal decks (50 main, 15 scenes, Main Character, 4-card Story), cost curve, saved in your browser, shareable as deck codes.
- Card effects are compiled from the printed text: SD01 100%, BP01 99%, BP02 98%, BP03 91%, BP04 90% (86% of all cards including upcoming sets). Effects that aren't scripted yet are announced and skipped, and marked with ! in the deck builder.
- Treat and Present tokens, abilities that react to events, Plans created by effects, and the official trigger order (the non-active player's abilities resolve first).
- Pack opening for SD01 and BP01–BP04 with Kayou's published pull rates (BP03/BP04 use BP01's), rarity reveals, and a collection saved in your browser (filter the deck builder to cards you own).
- Online play with a friend: one player opens a room, the other joins with a 5-letter code. Browsers connect directly (WebRTC via PeerJS's free broker), both run the same engine with a seed agreed by commit-reveal, every move carries a state fingerprint to catch desyncs, and a dropped player can rejoin with the same code. A "same device, two tabs" mode is there for testing.
- Accounts (optional): play as a guest with everything saved in the browser, or sign in with Google, email and password, or a guest account to sync your collection and decks across devices (Firebase, free Spark plan). Backup codes export and restore everything without an account.
- Real-card tracker: record the physical cards you own (or add a whole deck you own at once), see set progress, and filter the deck builder to your real cards; the builder lists which cards you need more real copies of.
- Not yet: Enlightenment (v2.0), matchmaking with strangers, hiding the deck order from a determined cheater (both browsers hold the full game state).

## Run it
It's plain JavaScript modules with no build step. Serve the `game` folder with any static server, for example:

    cd game && python3 -m http.server 8000

then open http://localhost:8000. Add `#autoplay` to the address to watch the computer play both sides.

## Put it online (GitHub Pages)
The game lives in the `docs` folder, which GitHub Pages can serve directly.
1. In the repository, open Settings > Pages, choose "Deploy from a branch", then branch `main` and folder `/docs`.
2. After a minute the game is at `https://<your-user>.github.io/<repo>/`. Online play and real card images work there.

## Accounts (Firebase)
The game is already connected to the Firebase project `pony-tcg-sim` (settings in `docs/js/config.js`; those values are public by design). The database rules are in `firebase/firestore.rules`: each player can only read and write their own document.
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
