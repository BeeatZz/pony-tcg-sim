import os
"""Turn the raw PonyRec download into game/data/cards.json.

Usage: python3 tools/build_cards.py
Reads data/raw/ponyrec_cards.json and data/raw/ponyrec_effects.json.
Writes one record per mechanically distinct card (alternate arts are listed under `printings`).
"""
import json, pathlib, re

# Pictures already copied into docs/cards/ by tools/mirror_images.mjs are served from the site itself
def local_img(u):
    if not u or not u.startswith('http'):
        return u
    from urllib.parse import urlparse
    import re as _re
    rel = 'cards/' + '/'.join(_re.sub(r'[^A-Za-z0-9._-]', '_', p) for p in urlparse(u).path.lstrip('/').split('/'))
    return rel if os.path.exists(os.path.join(os.path.dirname(__file__), '..', 'docs', rel)) else u

ROOT = pathlib.Path(__file__).resolve().parent.parent
raw = json.load(open(ROOT / 'data/raw/ponyrec_cards.json'))
try:
    fx = json.load(open(ROOT / 'data/raw/ponyrec_effects.json'))
except FileNotFoundError:
    fx = {}

TRIG = {'appear': 'appear', 'farewell': 'farewell', 'passive': 'passive', 'activated': 'activated',
        'preplan': 'preplan', 'triumph': 'triumph', 'leap': 'leap', 'replace': 'replace'}

by_key, order = {}, []
for c in raw['cards']:
    k = c['copy_key']
    if k not in by_key:
        by_key[k] = {'base': None, 'prints': []}
        order.append(k)
    by_key[k]['prints'].append(c)
    if c['card_number'] == k or by_key[k]['base'] is None:
        by_key[k]['base'] = c

out = []
for k in order:
    c = by_key[k]['base']
    e = fx.get(k, {})
    rec = {
        'id': k, 'name': c['name'], 'type': c['subtype'], 'rarity': c['rarity'],
        'set': c['set']['set_code'], 'status': c['release_status'],
    }
    if c['harmony_cost'] is not None: rec['cost'] = c['harmony_cost']
    if c['inspiration'] is not None: rec['insp'] = c['inspiration']
    kws = [x['name'] for x in (e.get('keywords') or c.get('keywords') or [])]
    if kws: rec['kw'] = kws
    if c['is_everyday']: rec['everyday'] = True
    if c['main_title']: rec['title'] = c['main_title']
    if c['subtitle']: rec['subtitle'] = c['subtitle']
    if c['story_stage']: rec['stage'] = c['story_stage']
    if c['story_effect']: rec['story'] = c['story_effect']
    if c['inspire_effect']: rec['boost'] = c['inspire_effect']
    abil = []
    for a in sorted(e.get('effects') or [], key=lambda a: a.get('sort_order') or 0):
        t = (a.get('type') or '').lower()
        if t == 'explore':
            rec['explore'] = a['effect_text']; continue
        if t in ('inspire', 'inspo', 'boost'):
            rec.setdefault('boost', a['effect_text']); continue
        abil.append({'trigger': TRIG.get(t, t or 'text'), 'cost': a.get('cost'), 'text': a.get('effect_text') or '', **({'mech': a['mechanic']} if a.get('mechanic') else {})})
    if c['subtype'] in ('event', 'item'):
        txt = c['effect_text'] or ' '.join(a['text'] for a in abil)
        if txt: rec['text'] = txt
        # Plans that come from events/items can still have Pre-plan abilities
        abil = [a for a in abil if a['trigger'] == 'preplan']
    # Scenes with an Explore effect list it inside the boost text
    if rec.get('boost') and '{Explore}' in rec['boost']:
        ex = rec['boost'].split('{Explore}')[-1].strip()
        rec['explore'] = re.sub(r'^\{[^}]+\}\s*', '', ex)
        del rec['boost']
    # Events/Items printed with a Pre-plan section
    if rec.get('text'):
        m = re.search(r'\s*Pre-?\s?plan:?\s+(.+)$', rec['text'])
        if m:
            rec['text'] = rec['text'][:m.start()].strip()
            if not any(a['trigger'] == 'preplan' for a in abil):
                abil.append({'trigger': 'preplan', 'cost': None, 'text': m.group(1)})
    if abil: rec['abilities'] = abil
    if c.get('errata_note'): rec['errata'] = c['errata_note']
    rec['img'] = local_img(c['image_url'])
    rec['thumb'] = c['thumb_url']
    alts = [{'num': p['card_number'], 'img': local_img(p['image_url']), 'thumb': local_img(p['thumb_url']), 'label': p['variant_label'] or p['variant_kind']}
            for p in by_key[k]['prints'] if p is not c]
    if alts: rec['printings'] = alts
    rec['fx'] = bool(e)
    out.append(rec)

dest = ROOT / 'docs/data/cards.json'
with open(dest, 'w') as f:
    f.write('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in out) + '\n]\n')
print(len(out), 'cards;', sum(1 for r in out if r['fx']), 'with ability details ->', dest)

# ---- pack pools: printings grouped by set and rarity (promo art is never in packs) ----
packs = {}
for c in raw['cards']:
    st = c['set']['set_code']
    if st not in ('SD01', 'BP01', 'BP02', 'BP03', 'BP04'): continue
    if c['release_status'] != 'released': continue
    if (c['variant_label'] or '').lower().find('promo') >= 0: continue
    if st == 'SD01' and not c['card_number'].lstrip('※').startswith('SD01-'): continue   # starter-deck-only cards aren't in boosters
    rar = c['rarity']
    if rar in ('C', 'U', 'SPR', 'SR', 'GR', 'CR', 'RR', 'ER') or rar.startswith('※'):
        packs.setdefault(st, {}).setdefault(rar, []).append({'num': c['card_number'], 'id': c['copy_key'], 'img': local_img(c['image_url'])})
with open(ROOT / 'docs/data/packs.json', 'w') as f:
    json.dump(packs, f, ensure_ascii=False, separators=(',', ':'))
print('pack pools:', {k: {r: len(v) for r, v in d.items()} for k, d in packs.items()})
