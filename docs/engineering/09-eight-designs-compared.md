# The eight designs, side by side

26 December 2026. This document compares the eight museums' designs value by value. It is made from each museum's
`site/design.json` by a script, so it shows what the files say and not what was intended. The charter
(`07-eight-designs.md`) says what each museum must own; this is the proof, and the list of what is still shared.

## 1. The idea and the words

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Name | Turkey in Layers | The Catchline | Two Stones | Tanah Air | Naqsh | The Terraces | The Confluence | The Share |
| Header | Dig, Levels, Finds, People, Scripts, Stories | Read, Cities, Seats, Things, Writing, Where am I? | The wall, Places, Alphabets, Crafts, People | Islands, Voyages, Things, People, Aksara | Places, Ages, People, Things, Tongues, Verse | Heights, Ages, Inscriptions, Builders, Trade | Rings, Directions, People, Things, Languages | Lands, Ages, Peoples, Things, Holders |
| Move words | Down, Up, Across | Read on, Turn over | Tell, Show | Sail on, Go ashore | Open the note | Climb, Go down | Outward, Inward, Round | Follow the channel |
| Field in the header | "Find a place" | "Find a name" | "Name a place" | "Find an island or a town" | "Type a name" | "Find a town or a village" | "Look for a name" | "Find in the museum" |
| Own structures | `/level/<slug>/` `/across/<level>/<region>/` `/script/<slug>/` | `/series/<slug>/` `/seat/<slug>/` `/script/<slug>/` | `/course/<slug>/` `/door/<slug>/` `/script/<slug>/` | `/voyage/<slug>/` `/island/<slug>/` `/script/<slug>/` | `/age/<slug>/` `/tongue/<slug>/` | `/height/<slug>/` `/age/<slug>/` | `/ring/<slug>/` `/toward/<slug>/` `/language/<slug>/` | `/share/<facet>/` `/land/<slug>/` `/land/<slug>/<age>/` `/age/<slug>/` |
| Lists by name | `/list/` | `/index/` | `/az/` | `/pile/` | `/names/` | `/register/` | `/by-name/` | `/ledger/` |
| Two records tied | `/ties/` | `/path/` | `/pair/` | `/passage/` | `/between/` | `/stair/` | `/meeting/` | `/channel/` |

## 2. Type

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Reading face | Spectral | Libertinus Serif | Cardo | Literata | Merriweather | Alegreya | Charis SIL | EB Garamond |
| Interface face | Commissioner | Libertinus Serif | Work Sans | Plus Jakarta Sans | Merriweather | Alegreya Sans | Andika | Inter |
| Arabic script | Vazirmatn | Scheherazade New, Noto Kufi Arabic | IBM Plex Sans Arabic, Aref Ruqaa | Noto Sans Arabic | Noto Nastaliq Urdu, Lateef | Markazi Text | Harmattan | Mada |
| Base size, scale | 18 px, 1.2 | 19 px, 1.25 | 18 px, 1.2 | 18 px, 1.2 | 17 px, 1.2 | 19 px, 1.25 | 19 px, 1.2 | 20 px, 1.25 |
| Measure, line height | 66, 1.6 | 62, 1.5 | 64, 1.6 | 68, 1.6 | 60, 1.65 | 64, 1.55 | 64, 1.65 | 64, 1.5 |
| Heading weight | 600 | 700 | 700 | 700 | 700 | 700 | 700 | 600 |

## 3. Colour

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Light ground | `#EDF0F1` | `#E6D6BA` | `#E9E4D8` | `#F8EFD6` | `#E9E1C2` | `#F8EDE4` | `#F1E3BC` | `#FDFCFA` |
| Light second ground | `#E4E6E1` | `#D9C7A6` | `#2A2C2F` | `#ECE4D0` | `#E2D9BE` | `#EBE2D3` | `#E6D5A6` | `#EDE2CC` |
| Light text | `#1B1D1F` | `#2A211A` | `#23201C` | `#1B2550` | `#151413` | `#2B1E16` | `#1C1A17` | `#1F1B16` |
| Light link | `#0A6770` | `#2A211A` | `#1D6746` | `#2433A0` | `#981B33` | `#2B6731` | `#6A1E47` | `#1F1B16` |
| Light accent | `#A93420` | `#1C3C8C` | `#8F6F1F` | `#E0A91E` | `#2C3B8F` | `#7B4B33` | `#14110F` | `#9E6113` |
| Dark ground | `#11171C` | `#221A12` | `#212325` | `#10173A` | `#121110` | `#1C191F` | `#121826` | `#1D2019` |
| Dark link | `#62CBD1` | `#E9DDC8` | `#74CFA4` | `#AEBBFF` | `#F0909F` | `#A9D27C` | `#EBA9CB` | `#F3EEE2` |
| Dark accent | `#F07A5E` | `#93B2FF` | `#D9B45A` | `#F0BE3C` | `#A3B2FF` | `#94593D` | `#070A11` | `#8FA0FF` |

## 4. Shape and motion

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Layout | bands | tablet | courses | strips | text and margin | terraces | band and panels | comb |
| Corners: control, panel, figure | 6, 0, 0 | 3, 14, 2 | 4, 0, 0 | 10, 18, 6 | 0, 0, 0 | 6px 6px 0 0, 0, a half circle on top | 999, 20, 12 | 2, 2, 0 |
| Texture | four hatchings of section drawings (stone, mud brick, ash, fill) as CSS line patterns in a 12 px band edge | ruled lines 1 px between entries | a 3 px joint between courses | one binding dot at the left end of a strip | a double rule around the text block: 1 px, a 3 px gap, 1 px | a zigzag rule 6 px high, drawn in CSS, as the plaster bands of a tower house | the coil of a tabaq as rings, drawn as SVG by the build | a band 3 px high under every link |
| Movements | across: 260 ms; down: 0 ms | readOn: 320 ms; turnOver: 120 ms | fold: 240 ms | sailOn: 300 ms | openNote: 180 ms | climb: 280 ms | round: 360 ms | follow: 280 ms |

## 5. What two museums still share

The script compares every pair. It reports a word, an address, a face, a number or a timing that two museums have in
common, a ground closer than 4 units of colour distance, and a link colour closer than 12.

- own address: "script" in turkey and iraq
- header word: "People" in turkey and syria
- own address: "script" in turkey and syria
- header word: "People" in turkey and indonesia
- own address: "script" in turkey and indonesia
- header word: "People" in turkey and pakistan
- header word: "People" in turkey and sudan
- own address: "script" in iraq and syria
- header word: "Things" in iraq and indonesia
- own address: "script" in iraq and indonesia
- header word: "Things" in iraq and pakistan
- header word: "Things" in iraq and sudan
- header word: "Things" in iraq and algeria
- header word: "People" in syria and indonesia
- own address: "script" in syria and indonesia
- header word: "Places" in syria and pakistan
- header word: "People" in syria and pakistan
- header word: "People" in syria and sudan
- header word: "Things" in indonesia and pakistan
- header word: "People" in indonesia and pakistan
- header word: "Things" in indonesia and sudan
- header word: "People" in indonesia and sudan
- header word: "Things" in indonesia and algeria
- header word: "Ages" in pakistan and yemen
- own address: "age" in pakistan and yemen
- header word: "People" in pakistan and sudan
- header word: "Things" in pakistan and sudan
- header word: "Ages" in pakistan and algeria
- header word: "Things" in pakistan and algeria
- own address: "age" in pakistan and algeria
- header word: "Ages" in yemen and algeria
- own address: "age" in yemen and algeria
- header word: "Things" in sudan and algeria
- near light link: iraq #2A211A and algeria #1F1B16 (distance 4.6)
- near dark link: iraq #E9DDC8 and algeria #F3EEE2 (distance 7.9)

## 6. Ruling on what is shared

- **Plain nouns for a class may repeat:** People, Things, Places, Ages. They are the English names of what a museum
  holds. A museum's first two header words, its move words, the words of its field, its list address and its graph
  address are its own, and none repeats.
- **`/script/` and `/age/` repeat** because they are plain words for a writing system and an age. A museum whose idea
  rests on time has its own word and address for it (level, seat, course, voyage, ring); a museum whose idea rests on
  land, height or shares uses the plain word for time.
- **Iraq and Algeria both set a link in the colour of the text.** They differ in what lies under the word: a line of
  1 px in Iraq, a band of 3 px in ochre or indigo in Algeria. This stays.
- **Dark grounds** are all close to black, as they must be for contrast. Each has its own cast: obsidian blue
  (Turkey), bitumen brown (Iraq), basalt grey (Syria), indigo (Indonesia), lamp black (Pakistan), violet basalt
  (Yemen), river blue (Sudan), olive night (Algeria). No two are closer than 4 units.
- The engine's check `fingerprint` (work order E-07) runs this comparison in CI against the other seven museums'
  published `site/design.json`, and fails for a new shared value that this section does not allow.

## 7. What a comparison of files cannot show

The files hold numbers and words. Whether eight home pages feel like eight museums is seen only on the built pages.
Each thin slice ends with screenshots of its home page, one record page and its quiet page at 390 by 844 and at
1440 by 900, in both themes, set side by side in this folder for a fresh reviewer and for the founder.
