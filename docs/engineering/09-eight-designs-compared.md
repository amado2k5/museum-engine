# The eight designs, side by side

26 December 2026. This document compares the eight museums' designs value by value. It is made from each museum's
`site/design.json` by a script, so it shows what the files say and not what was intended. The charter
(`07-eight-designs.md`) says what each museum must own; this is the proof, and the list of what is still shared.

## 1. The idea and the words

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Name | Turkey in Layers | The Catchline | Two Stones | Tanah Air | Naqsh | The Terraces | The Confluence | The Share |
| Header | Dig, Levels, Finds, People, Scripts, Stories | Read, Cities, Seats, Peoples, Things, Writing, Where am I? | The wall, Places, Alphabets, Crafts, People | Islands, Voyages, Things, People, Aksara | Places, Ages, People, Things, Tongues (later Verse) | Heights, Eras, Peoples, Inscriptions, Builders, Trade | Rings, Directions, People, Things, Languages | Lands, Periods, Peoples, Things, Holders |
| Move words | Down, Up, Across | Read on, Turn over | Tell, Show | Sail on, Go ashore | Open the note | Climb, Go down | Outward, Inward, Round | Follow the channel |
| Field in the header | "Find a place" | "Find a name" | "Name a place" | "Find an island or a town" | "Type a name" | "Find a town or a village" | "Look for a name" | "Find in the museum" |
| Own structures | `/level/<slug>/` `/across/<level>/<region>/` `/script/<slug>/` | `/series/<slug>/` `/seat/<slug>/` `/script/<slug>/` | `/course/<slug>/` `/door/<slug>/` `/script/<slug>/` | `/voyage/<slug>/` `/island/<slug>/` `/script/<slug>/` | `/age/<slug>/` `/tongue/<slug>/` | `/height/<slug>/` `/era/<slug>/` | `/ring/<slug>/` `/toward/<slug>/` `/language/<slug>/` | `/share/<facet>/` `/land/<slug>/` `/land/<slug>/<period>/` |
| Lists by name | `/list/` | `/index/` | `/az/` | `/pile/` | `/names/` | `/register/` | `/by-name/` | `/ledger/` |
| Two records tied | `/ties/` | `/path/` | `/pair/` | `/passage/` | `/between/` | `/stair/` | `/meeting/` | `/channel/` |

## 2. Type

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Reading face | Spectral | Libertinus Serif | Cardo | Literata | Merriweather | Alegreya | Charis SIL | EB Garamond |
| Interface face | Commissioner | Libertinus Serif | Work Sans | Plus Jakarta Sans | Merriweather | Alegreya Sans | Andika | Inter |
| Arabic script | Vazirmatn | Scheherazade New, Noto Kufi Arabic | IBM Plex Sans Arabic, Aref Ruqaa | Noto Sans Arabic | Noto Nastaliq Urdu, Lateef | Markazi Text | Harmattan | Mada |
| Base size, scale | 18 px, 1.2 | 19 px, 1.25 | 18 px, 1.2 | 18 px, 1.2 | 17 px, 1.2 | 19 px, 1.25 | 19 px, 1.2 | 20 px, 1.25 |
| Base size from 1600, 1920, 2560 and 3840 px | 19, 20.5, 28, 40 | 20, 21.5, 30, 43 | 19.5, 21, 29, 41 | 18.5, 20, 27, 39 | 18, 19, 26, 37 | 20.5, 22, 31, 44 | 20, 21, 28.5, 42 | 21, 22.5, 32, 46 |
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
| Focus ring on the accent, light and dark | `#EDF0F1` `#11171C` | `#E6D6BA` `#221A12` | `#E9E4D8` `#212325` | `#2433A0` `#10173A` | `#E9E1C2` `#121110` | `#F8EDE4` `#F1E9DC` | `#F0AFCF` `#EBA9CB` | `#FDFCFA` `#1D2019` |

## 4. Shape and motion

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Layout | bands | tablet | courses | strips | text and margin | terraces | band and panels | comb |
| Corners: control, panel, figure | 6, 0, 0 | 3, 14, 2 | 4, 0, 0 | 10, 18, 6 | 0, 0, 0 | 6px 6px 0 0, 0, a half circle on top | 999, 20, 12 | 2, 2, 0 |
| Texture | four hatchings of section drawings (stone, mud brick, ash, fill) as CSS line patterns in a 12 px band edge | ruled lines 1 px between entries; a 2 px inner line along the edge of the tablet | the joint of the masonry between two courses: one line 2 px high in the colour of mortar (`rule`) | one binding dot at the left end of a strip | a double rule around the text block: 1 px, a 3 px gap, 1 px | one plain line 2 px high closes a terrace, on the home page and wherever no craft is named below; on the pages of the highlands and their towns only: a zigzag rule 6 px high closes a terrace, as the brick bands of a tower house, and the marks of coloured glass stand beside records; on the pages of Hadramawt only: a band 24 px high of three courses of mud brick, as lines of 1 px in `rule`, closes a terrace; on the pages of the Tihama only: the carved brick and plaster of Zabid closes a terrace, as a band 16 px high of squares in `accent` on `ground`; on the pages of Mahra and of the islands: the plain line and no craft | the coil of a tabaq as rings, drawn as SVG by the build | a band 3 px high under every link and at the head of a part; a hairline of 1 px between two blocks |
| Movements | across: 260 ms; down: 0 ms | readOn: 320 ms; turnOver: 120 ms | fold: 240 ms | sailOn: 300 ms | openNote: 180 ms | climb: 280 ms | round: 360 ms | follow: 280 ms |

## 5. Footers and captions

| | Turkey | Iraq | Syria | Indonesia | Pakistan | Yemen | Sudan | Algeria |
|---|---|---|---|---|---|---|---|---|
| Own words in the footer | "About this dig", "Sources and licences", "Open data" | "Colophon of the museum", "The code and the records", "Sister museums" | "How this museum knows", "Sources and licences", "Open data" | "About Tanah Air", "Sources and licences", "Open data" | "About Naqsh", "Sources and licences", "Open data" | "About The Terraces", "Sources and licences", "Open data" | "About The Confluence", "Sources and licences", "Open data" | "How the shares are counted", "Sources and licences", "Open data" |
| Where a thing is kept | "Now in &lt;holder&gt;, &lt;city&gt;" | "Held by &lt;holder&gt;, &lt;city&gt;" | "Shown at &lt;holder&gt;, &lt;city&gt;", "Stored at &lt;holder&gt;, &lt;city&gt;", "At &lt;holder&gt;, &lt;city&gt;" | "In the collection of &lt;holder&gt;, &lt;city&gt;" | "Kept at &lt;holder&gt;, &lt;city&gt;" | "In &lt;holder&gt;, &lt;city&gt;" | "In the care of &lt;holder&gt;, &lt;city&gt;" | "Holder: &lt;holder&gt;, &lt;city&gt;" |

Every caption is worded in one museum only, and none has "From here." before it. "Sources and licences" and "Open data"
stand in seven footers. They are plain names of pages and stay.

## 6. What two museums still share

The script compares every pair. It reports a word, an address, a face, a number or a timing that two museums have in
common, a ground closer than 4 units of colour distance, and a link colour closer than 12. It found 32 shared or near
values. Before the review of section 8 it found 35.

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
- header word: "Peoples" in iraq and yemen
- header word: "Things" in iraq and sudan
- header word: "Peoples" in iraq and algeria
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
- header word: "People" in pakistan and sudan
- header word: "Things" in pakistan and sudan
- header word: "Things" in pakistan and algeria
- header word: "Peoples" in yemen and algeria
- header word: "Things" in sudan and algeria
- near light link: iraq #2A211A and algeria #1F1B16 (distance 4.6)
- near dark link: iraq #E9DDC8 and algeria #F3EEE2 (distance 7.9)

## 7. Ruling on what is shared

- **Plain nouns for a class may repeat:** People, Peoples, Things, Places. They are the English names of what stands
  behind the door. A museum's move words, the words of its field, its list address and its graph address are its own,
  and none repeats.
- **"Peoples" stands in three headers** (Iraq, Yemen, Algeria). The review asked for this door in Iraq and in Yemen,
  so that the communities and faiths of the land are found from every page.
- **`/script/` repeats** because it is the plain word for a writing system.
- **No word for time repeats.** Level, seat, course, voyage and ring are the words of five ideas. Pakistan has "Ages",
  Yemen has "Eras" and Algeria has "Periods", each at its own address.
- **A script with one fitting face has that face in every museum.** Noto Serif Hebrew and Noto Sans Cuneiform are
  examples. The faces of the Latin and the Arabic script are what sets the museums apart.
- **Iraq and Algeria both set a link in the colour of the text.** They differ in what lies under the word: a line of
  1 px in Iraq, a band of 3 px in ochre or indigo in Algeria. This stays.
- **Dark grounds** are all close to black, as they must be for contrast. Each has its own cast: obsidian blue
  (Turkey), bitumen brown (Iraq), basalt grey (Syria), indigo (Indonesia), lamp black (Pakistan), violet basalt
  (Yemen), river blue (Sudan), olive night (Algeria). No two are closer than 4 units.
- The engine's check `fingerprint` (work order E-07) runs this comparison in CI against the other seven museums'
  published `site/design.json`, and fails for a new shared value that this section does not allow. Since then it measures
  colours by CIEDE2000 and compares with Egypt and Morocco too (`07-eight-designs.md`, section 7); the distances in this document
  are CIE76.

## 8. What two fresh reviewers objected to, and what changed

Two readers with no stake read the eight designs on 26 December 2026. The lead ruled on each finding. These are the
findings on likeness, where the readers disagreed with this document or with a design. The rulings do not say which
reader raised which point, so neither does this list.

| What the readers objected to | What changed |
|---|---|
| Turkey sized its bands by what the museum holds, as Algeria sizes its channels | A band is as thick as the length of time of its level; the count is a number in the band |
| Syria's wall of time was a stack of bands, as Turkey's section is | Oldest course first, every course of the same height, divided into five stones |
| Iraq's "Read on" slid the next page in, as Indonesia's "Sail on" does | The catchline stays and the text under it is replaced |
| A fine double line stood in Pakistan, Syria and Algeria | It is Pakistan's. Syria has one line of mortar, Algeria a band and a hairline. Iraq's double ruled line was found in this repair and is now one line |
| Pakistan, Yemen and Algeria all had "Ages" at `/age/` | Pakistan keeps it; Yemen has "Eras", Algeria "Periods" |
| The caption "Kept in" with a holder and a city was almost the same everywhere | Each museum has its own wording (section 5) |
| The sizes for large screens were nearly the same in several museums | Each museum has its own steps, from its own numbers |
| Peoples and faiths had no door in Iraq and in Yemen | Both headers have "Peoples" |
| The craft of the highland towns framed the whole of Yemen | Each land has its own craft on its own pages, and the home page has none |

Two objections changed nothing. "People", "Things" and "Places" stay in several headers, and `/script/` stays in
several addresses, because each is the plain name of what stands there.

## 9. What a comparison of files cannot show

The files hold numbers and words. Whether eight home pages feel like eight museums is seen only on the built pages.
Each thin slice ends with screenshots of its home page, one record page and its quiet page at 390 by 844 and at
1440 by 900, in both themes, set side by side in this folder for a fresh reviewer and for the founder.
