"""Remove traits that the card data source adds from a card's own text.

PonyRec lists every keyword a card *mentions* as one of its traits, so Winona
(whose ability names [Applejack]) came out as an Applejack. The printed trait
line is only species, groups and the character's own name. REMOVE was checked
against the community wiki's keyword lists (which match the printed cards);
cards not on the wiki get the same rule applied by heuristic.
Run: python3 tools/fix_traits.py docs/data/cards.json
"""
import json, re, sys

REMOVE = {x.split(':')[0]: x.split(':')[1].split('|') for x in json.loads(r'''
["BP01-C14:Twilight Sparkle","BP01-CR02:Pet","BP01-CR08:Pet","BP01-GR01:Spike","BP01-GR02:Pet","BP01-GR07:Spike","BP01-GR08:Angel","BP01-SR01:Spike","BP01-SR02:Pet|Angel","BP01-SR06:Opal","BP01-SR07:Twilight Sparkle","BP01-SR08:Fluttershy","BP01-SR10:Applejack","BP01-SR11:Rainbow Dash","BP01-SR12:Rarity","BP01-U03:Pet","BP01-U07:Apple Bloom","BP01-U11:Opal","BP01-U15:Sweetie Belle|Scootaloo","BP01-U16:Apple Bloom|Scootaloo","BP01-U17:Apple Bloom|Sweetie Belle","BP02-C03:Pet","BP02-C15:Sweetie Belle|Scootaloo","BP02-C16:Apple Bloom|Scootaloo","BP02-C17:Apple Bloom|Sweetie Belle","BP02-CR02:Pet","BP02-CR08:Pet","BP02-GR02:Pet","BP02-GR08:Pet","BP02-SR02:Pet","BP02-U03:Pet","BP02-U14:Sweetie Belle|Scootaloo","BP02-U15:Apple Bloom|Scootaloo","BP02-U16:Apple Bloom|Sweetie Belle","BP03-C04:Pet","BP03-C24:Fluttershy","BP03-CR08:Pet","BP03-GR08:Star Swirl the Bearded","BP03-GR11:Princess Cadance","BP03-GR12:Shining Armor","BP03-SR02:Pet","BP03-U17:Flim","BP03-U18:Flam","BP05-SR02:Alicorn","BP05-SR03:Pet","SD01-C07:Sweetie Belle|Scootaloo","SD01-CR04:Winona","SD01-CR05:Mane Six","SD01-CR06:Opal","SD01-GR05:Scootaloo","SD01-SR02:Pet","SD01-U02:Pet","SD01A-SR01:Owlowiscious","SD01A-SR02:Twilight Sparkle","SD01B-C02:Pet","SD01B-SR01:Angel","SD01B-SR02:Fluttershy","SD01B-U04:Fluttershy","SD01C-C01:Gummy","SD01D-SR01:Apple Bloom","SD01D-SR02:Applejack","SD01D-U03:Winona","SD01E-SR01:Tank","SD01E-SR02:Rainbow Dash","SD01E-U04:Rainbow Dash","SD01F-SR02:Rarity","SD01F-U04:Rarity"]
''')}
ON_WIKI_PREFIX = ('BP01', 'BP02', 'BP03', 'BP04', 'SD01')
SPECIES = {'Earth Pony', 'Unicorn', 'Pegasus', 'Alicorn', 'Dragon', 'Draconequis', 'Griffon', 'Changeling', 'Zebra', 'Yak', 'Hippogriff',
           'Dog', 'Cat', 'Owl', 'Rabbit', 'Turtle', 'Alligator', 'Bird', 'Phoenix', 'Pig', 'Bear', 'Cow', 'Kirin', 'Buffalo', 'Donkey', 'Mule'}

path = sys.argv[1]
cards = json.load(open(path))
log = []
for c in cards:
    kw = c.get('kw') or []
    if not kw or c['type'] != 'character':
        continue
    rm = set(REMOVE.get(c['id'], []))
    if c['id'] not in REMOVE and not c['id'].startswith(ON_WIKI_PREFIX):
        text = ' '.join([a.get('text') or '' for a in c.get('abilities', [])] + [a.get('cost') or '' for a in c.get('abilities', [])])
        refs = set(re.findall(r'\[([^\]]+)\]', text))
        species = [k for k in kw if k in SPECIES]
        for k in kw:
            if k not in refs or k == c['name']:
                continue
            if k == 'Villain':
                continue        # villains reference their own kind
            if k in SPECIES and len(species) == 1:
                continue        # its only species: genuinely what it is
            if k == 'Pet' and any(s in SPECIES and s not in ('Earth Pony', 'Unicorn', 'Pegasus', 'Alicorn') for s in species):
                continue        # an animal companion really is a Pet
            rm.add(k)
    if rm:
        c['kw'] = [k for k in kw if k not in rm]
        log.append(f"{c['id']} {c['name']}: -{'/'.join(sorted(rm))}")
open(path, 'w').write('[\n' + ',\n'.join(json.dumps(c, ensure_ascii=False, separators=(',', ':')) for c in cards) + '\n]\n')
print(len(log)); print('\n'.join(l for l in log if not l.split()[0] in REMOVE))
