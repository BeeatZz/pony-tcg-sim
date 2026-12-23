// The two rule sets a game can be created with.
// v1.3.0 is the current official English rules; v2.0.0 is the beta made for SD02 and BP05.
export const RULESETS = {
  'v1.3': {
    id: 'v1.3',
    name: 'Rules v1.3.0',
    blurb: 'Current official rules.',
    clampInspirationAtZero: true,   // totals below 0 count as 0
    replace: false,                 // play a Character over one of your own
    leap: false,                    // Rival may play Leap Characters at the start of Contact
    triumph: false,                 // ability that triggers on winning a Contact
    enlightenment: false,
    mainCharacterHarmony: false,    // second player may tap their Main Character for 1 harmony early on
    preplanMustResolve: true,       // revealed Pre-plan always resolves, then retires
    activeFirst: false,             // when both players' abilities trigger together, Rival's resolve first
  },
  'v2.0': {
    id: 'v2.0',
    name: 'Rules v2.0.0 (beta)',
    blurb: 'Beta rules for SD02 and BP05: Replace, Leap, Triumph and more.',
    clampInspirationAtZero: false,
    replace: true,
    leap: true,
    triumph: true,
    enlightenment: true,
    mainCharacterHarmony: true,
    preplanMustResolve: false,      // goes to hand instead if no part of it can be done
    activeFirst: true,              // v2.0: the Active Player's abilities resolve first
  },
};

export const CONSTANTS = {
  lanes: 3,
  startingHand: 5,
  handLimit: 10,
  noContactTurns: 2,     // Contact Phase is skipped on the first two turns
  mcHarmonyRounds: 2,    // v2: second player's Main Character can make harmony in their first 2 turns
};
