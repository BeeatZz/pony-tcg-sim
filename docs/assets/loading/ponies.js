// Ponies for the loading screen. One is picked at random each time the game loads.
// To add one: put a walking animation (GIF or animated WebP, facing right, transparent background)
// and a square cutie mark picture in this folder, then add a line below.
//   name:  shown to screen readers
//   walk:  the walking animation
//   mark:  the cutie mark, drawn on the little planet
//   feet:  how far up from the bottom of the walk picture the hooves touch the ground (0 to 1)
window.LOADING_PONIES = [
  { name: 'Twilight Sparkle', walk: 'twilight-walk.webp', mark: 'twilight-mark.webp', feet: 0.08 },
];
