// Card texts that the source data has garbled or written very loosely (mostly promo cards).
// Each entry replaces the printed wording with the same effect written the regular way,
// so the normal text reader can script it. Key: card id, then the ability trigger or "text".
export const TEXT_FIX = {
  'BP02-SPR03': {
    text: "Until the end of turn, when Rival's Plan is Removed, add it to Rival's Hand instead of triggering its Pre-plan effect.",
    preplan: null,                       // the "effect." fragment is a leftover of the line above
  },
  'PR07': { farewell: 'If there is any Event in your Retirement Area, draw 1 card.' },
  'PR08': { appear: 'Choose 1 [Pet] with Cost of Force of Harmony 1 or less in your Retirement Area, move it to Adventure Area.' },
  'PR09': { appear: "If there is any Character adorned with an Item in your Adventure Area, choose 1 Character in Rival's Adventure Area, it gets -2 Inspiration until the end of turn." },
  'PR10': { passive: 'While there is any untapped Scene in your Scene Area, this Character gets +2 Inspiration.' },
  'PR11': { passive: "When this Character intervenes the Plan, choose 1 Character with Inspiration 2 or less in Rival's Adventure Area, retire it." },
  'PR12': { appear: 'Reveal the top card of your Deck, if it is a [Rarity] Character, this Character gets +1 Inspiration until the end of turn.' },
  'PR13': { passive: 'All [Unicorn] in your Adventure Area get +1 Inspiration.' },
  'PR14': { farewell: 'Choose 1 [Earth Pony] in your Retirement Area, add it to Hand.' },
  'PR15': { appear: 'Choose 1 other [Pegasus] in your Adventure Area, it gets +2 Inspiration until the end of turn.' },
};

// Abilities the source data files under the wrong trigger (checked against the printed cards).
// Key: card id, then { from trigger: to trigger }.
export const TRIGGER_FIX = {
  'BP01-CR10': { passive: 'appear' },   // Applejack: {Appear} Choose 2 Scenes in your Scene Area, untap them.
  'BP01-SR06': { passive: 'appear' },
  'BP03-GR08': { preplan: 'passive' }, // Twilight Sparkle: {Adventure} When you trigger Pre-plan effect, … (a watcher, not her own Pre-plan)   // Rarity: {Appear} If there is any [Opal] in your Adventure Area, draw 1 card.
};

// Apply the fixes to a card definition once (safe to call many times)
export function fixCard(d) {
  if (!d || d._fixed) return d;
  d._fixed = true;
  const tf = TRIGGER_FIX[d.id];
  if (tf && d.abilities) d.abilities = d.abilities.map(a => (tf[a.trigger] ? { ...a, trigger: tf[a.trigger] } : a));
  const fx = TEXT_FIX[d.id];
  if (!fx) return d;
  if ('text' in fx) d.text = fx.text;
  if (d.abilities) {
    d.abilities = d.abilities
      .filter(a => !(a.trigger in fx && fx[a.trigger] === null))
      .map(a => (fx[a.trigger] ? { ...a, text: fx[a.trigger] } : a));
  }
  return d;
}
