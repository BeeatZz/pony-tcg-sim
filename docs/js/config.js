// One place for settings that may change: where card data and images come from.
export const CONFIG = {
  cardsUrl: 'data/cards.json',
  decksUrl: 'data/starter-decks.json',
  packsUrl: 'data/packs.json',
  // Card images: hosted with the site once tools/mirror_images.mjs has been run, otherwise from the URLs in cards.json.
  // Set to false to always use drawn faces.
  useCardImages: true,
  imageUrl: d => d.img,
  // The battlefield draws cards on the GPU, which needs images served with CORS headers.
  // PonyRec's host doesn't send them, so board pictures go through wsrv.nl, a free image cache
  // that adds them (and shrinks the files, which also spares PonyRec's server).
  // Pictures hosted with the site (cards/…, see tools/mirror_images.mjs) are same-origin and used as they are.
  boardImageUrl: d => (/^(data|blob):/.test(d.img) || !/^https?:/.test(d.img) ? d.img : `https://wsrv.nl/?url=${encodeURIComponent(d.img)}&w=420&output=webp`),   // uploaded art is used as is
  // Firebase (accounts and collection sync). These values are public by design; the database rules protect the data.
  firebase: {
    apiKey: 'AIzaSyCTmTIUf9iXZmj1IZuGNVhomCKH5DL7kmk',
    authDomain: 'pony-tcg-sim.firebaseapp.com',
    projectId: 'pony-tcg-sim',
    storageBucket: 'pony-tcg-sim.firebasestorage.app',
    messagingSenderId: '877045437202',
    appId: '1:877045437202:web:d5c6470d0ab9910d4dd9cb',
  },
  firebaseVersion: '13.5.1',
  credit: 'Card data: PonyRec (ponyrec.net), a fan-made database. Card art © Kayou and Hasbro. Rules: Kayou My Little Pony Card Game Wiki. Music: fan instrumentals (YouTube playlist). Not affiliated with Kayou or Hasbro. This was made with the help of AI.',
  // the same credits with links, for the menu and Settings
  creditHtml: 'Card data: <a href="https://ponyrec.net" target="_blank" rel="noopener">PonyRec</a>, a fan-made database. Card art © Kayou and Hasbro. Rules: <a href="https://kayoumylittleponycardgame.miraheze.org" target="_blank" rel="noopener">Kayou My Little Pony Card Game Wiki</a>. Music: <a href="https://www.youtube.com/playlist?list=PLMVRtx5W-wVUfrhsgJ7ZmDviAn77qmhGa" target="_blank" rel="noopener">fan instrumentals on YouTube</a>. Official game: <a href="https://kayouofficial.com" target="_blank" rel="noopener">Kayou</a>. Not affiliated with Kayou or Hasbro.<span class="aidisc">This was made with the help of AI.</span>',
};
