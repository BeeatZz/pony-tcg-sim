// Ponies for the loading screen. One is picked at random each time the game loads.
// To add one: put a walking animation (GIF or animated WebP, facing right, transparent background)
// and a square cutie mark picture in this folder, then add a line below.
//   name:  shown to screen readers
//   walk:  the walking animation
//   mark:  the cutie mark, drawn on the little planet
//   sink:  how far the hooves sit into the planet, as a share of the pony's width (0.03 is a good start)
// Crop the walk picture so the hooves touch its bottom edge, with no ground shadow.
window.LOADING_PONIES = [
  { name: 'Twilight Sparkle', walk: 'twilight-walk.webp', mark: 'twilight-mark.webp', sink: 0.03 },
];
