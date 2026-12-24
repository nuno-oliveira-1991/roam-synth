# Roam Synth

An analog-style synth project to explore and try sound design tools and have fun playing. It has eight loop slots, pick a sound for a loop, shape it with four macro knobs and a knob for every setting, play it from the computer keyboard, the dot keyboard or a midi keyboard, and draw or record it into the loop.

The eight loops play together, each with its own instrument and its own room. Keep them as a *place* (a desert, a jungle, a temple, an orbit), walk among them on a map, and string places into a trip. For soundtracks, games, playing live, or an evening at home.

Start here: pick a place on the left, press space, press `m` for the map, and drag yourself around it.

```
npm install
npm run dev        # opens the synth
npm run build      # type-checks, then builds to dist/
npm test           # type-checks, then plays it in headless Chrome, in parts side by side
```

No framework and no audio library: plain Web Audio, strict TypeScript and Vite. Every control explains itself when you hover over it.

## Playing

| | |
|---|---|
| `a w s e d f t g y h u j k o l p ;` | notes, from the low c shown on the keyboard (shift is louder) |
| `z` `x` | keyboard an octave down / up |
| space | play / stop the loops that are on |
| `r` | record into the current loop (starts it when stopped) |
| `1`–`8` | pick a loop to edit and play |
| shift `1`–`8` | turn a loop on or off, at the next bar |
| ⌥ `1`–`8` | only that loop, at the next bar |
| `,` `.` | travel to the place before / after |
| `m` | roll / map |
| `i` | world, to draw a trip / back to the roll |
| `n` | roam on / off |
| `b` `v` `c` | on the roll: draw, lasso, erase · on the map: walk (`b`), draw path (`v`) |
| ⌘a ⌘c ⌘x ⌘v | select all notes, copy, cut, paste (into any loop) |
| ⌫ | delete the selected notes |
| `↑` `↓` `←` `→` | on the map: walk |
| `↑` `↓` | on the roll, with notes selected: move them a step earlier / later (shift: a beat) |
| `←` `→` | on the roll, with notes selected: a semitone down / up (shift: an octave); otherwise the previous / next sound |
| ⌘z | undo a change to the notes or the path |
| esc | drop the selection; otherwise stop, end the trip and silence everything; while typing a tempo or a name, cancel it |
| mouse or touch on the dots | play; drag to glide across notes; lower on a dot is louder |

**scale**: next to the keyboard, a home note and a scale. What you play or draw moves to the nearest note of the scale; dots outside it are small. *all notes* moves nothing. Each place has its own.

**hold** keeps notes ringing, like the sustain pedal.

**Midi**: every input is used as it is plugged in. Notes with velocity, sustain pedal (cc 64), pitch bend (±2 semitones), and the knobs on the usual controllers: cc 74 tone, cc 91 space, cc 1 (mod wheel) motion, cc 71 color.

## Loops

The list on the left holds eight loops, each with its own notes, length (1, 2, 3, 4, 8, 16 or 32 bars), sound and loudness. All the loops that are on play together, on one clock. Loops of different lengths drift against each other: a 3 bar loop over a 4 bar one takes 12 bars to come round.

- **The number** turns a loop on or off at the next bar; it blinks until then. ⌥click leaves only that one on.
- **The name** picks the loop to edit. The panel, the roll and the keyboard follow it; what is playing does not change. The keyboard moves to the loop's octave when none of its notes are in view.
- **The slider** is its loudness. × removes its notes (undo brings them back).

**chain** plays the loops one at a time, in turn, instead of together. **dup** copies the current loop into the next empty one and plays the copy in its place, to make a variation of it.

Four small knobs belong to the loop: **level**, **pan**, **chance** (how likely each note is to play) and **wander** (how often a note strays to a neighbour in the scale, or an octave away). A little of the last two and a loop is never quite the same twice.

The **roll** shows the current loop over the keyboard: each column sits above its dot, and time runs down in sixteenth notes. Loops of 16 and 32 bars show 8 at a time: scroll over the roll for the rest (the line at the right edge says where you are); while they play it turns the page by itself, unless the pointer is on it. The line under it says which note and which bar, beat and step the pointer is on.

- **draw** (`b`): click to add a note (dotted where it will go), drag down to make it longer. The next note takes the last length you drew. Click a note to remove it, drag it to move it, drag its lower edge to change its length. Shift-drag lassoes.
- **lasso** (`v`): drag round notes to select them (shift adds). Drag one to move them all, drag a lower edge to lengthen them all, use the arrows to nudge, ⌫ or **delete** to remove, ⌘c ⌘v to copy them into another loop. A note pasted, dragged or nudged onto another note of the same pitch and step replaces it.
- **erase** (`c`): click or drag over notes. A right-drag erases with any tool.

**rec** records what you play into the current loop, on the nearest step, while it keeps going round (overdub). It goes by what you hear, so a take is in time on bluetooth headphones too, as far as the browser knows how late they are. **undo** takes back the last change to the notes, a whole recorded take at once. **click** sounds a metronome; **bpm** sets the tempo.

## Places

A place is a whole song: eight loops with their sounds, the tempo, the scale and the map. Twelve come with the synth: desert, jungle, ancient, space and water. Clicking one travels there: at the next bar when playing, while the old place fades into it (see **blend**, below).

**Changes are never lost.** In a place of your own, everything you do is kept as you do it. A factory place stays as it was: change one and leave, and your version is kept beside it (*canopy 2*). An empty place you changed is kept too, even with only its sounds shaped (*untitled 1*). A * after the name says it has changed. Turning loops on and off and walking are playing, not changes.

**In two tabs** a change made in one reaches the other, and each keeps playing its own loops. A place changed in both at the same moment is kept twice.

**new** goes to an empty place, **save as** keeps this one under a new name, **rename** and × are for your own. **export** and **import** keep a place as a file, to back up or share.

**A trip** is an itinerary: + on a place adds it, the bars say how long to stay (click for longer, ⌥click for shorter: 4 to 128), × takes a stop out, dragging changes the order. Hover over the bars for the time: 32 bars are 1:20 at 96 bpm. The time beside *trip* is one whole round, and **travel** sets out, from place to place and round again. Click a stop to travel on from there. Change a factory place on a trip, and the trip comes round to your version of it.

**Draw it** in the **world** (`i`): every place is there, each in its own land. Drag a line through places and they join the end of the trip in that order, 8 bars each; the numbers are the stops. Shift-click a stop to stay longer, ⌥click for shorter.

To **change the order**, drag the dotted line between two stops onto a place: a new place becomes a stop there, and one already on the trip moves there. Or drag the stops up and down in the list. Then **travel** plays it, and the dot shows how far you are.

**Live**, click any place while playing: you leave at the next bar. **blend** is how the change sounds: the old place plays on, in its own tempo, and fades into the new one over 1, 2, 4 or 8 bars; at 0 the new one starts at once. **fade** says how much of the blend the fading takes: *long* is all of it, *half* has the new place rise over the first half and the old one fall over the second, *short* a quarter each with both at full level between, and *abrupt* no fading: the old place stops dead at the end of the blend. **clear trip** empties the trip.

## The map

Every loop has a spot on the map; the ring is you. With **roam** on you hear each loop by how near you are: close is full and clear, further off is quieter, darker and more of the room than the sound, and it moves left and right as you pass. What you play by hand is always near.

- **walk** (`b`): drag, or use the arrow keys. Drag a loop to move it, click it to edit it, shift-click to turn it on or off.
- **draw path** (`v`): drag to draw the way you walk, in any shape. Drag the path itself to pull that part of it into another shape. While the loops play you walk it in the bars you choose and come back to its start; take over with the arrows or the mouse at any time. **clear path** removes it, and **undo** takes back the last change.

**land** says what the country looks like: *desert* (dunes and cactus), *jungle* (broken hills, a river, trees), *ancient* (stepped mounds and standing stones), *space* (craters and stars), *water* (islands and waves) or *plain* (only the hills of the loops). The factory places have the land of their kind; pick one for your own. It is kept with the place.

The hills are the loops, higher as they sound, with a bump for each note. The land spreads with space, moves with motion and the level, and roughens with color; tone sets how many lines are drawn. It moves only while it is shown, and takes a new shape thirty times a second.

## Colours

**colours**, at the top right, sets the colours. *by place* follows the land of the place you are at, so they change as you travel; a new place is plain, black and white. *black and white*, or any one of the lands, stays the same everywhere. The colours are yours, not the place's: they are not in an exported file.

## Making files

- **tape** (at the top) records everything you hear, live playing too, to a 24 bit wav. Click again to stop and keep it.
- **wav** renders one whole round of the loops that are on (with roam on, the route too; 64 bars at most). Its end runs into its start, so it loops in a game or a film without a seam.
- **export trip** (in the world view) makes one zip for the whole trip: a wav for each place, numbered in order, each one whole round that loops without a seam, and `trip.json`, which lists the stops in order with their file, tempo, how long to stay and how long the loop is (bars and seconds), and the blend: `blendBars`, counted in the tempo of the place you leave, and `fadeShare` (0 abrupt to 1 long). A place visited twice has one file. The files do not have the blends in them: the game crossfades from one to the next.
- **stems** does the same with a file for each loop, all the same length, to fade in and out in a game engine or mix in a daw.

## The knobs

Drag up and down (shift for fine), scroll, or use the arrow keys. Hover to see the value. A double-click returns a knob to the sound's preset. Notes already sounding follow the knobs too, except b oct, turning wide up from 0, glide, attack and the filter envelope, which shape a note as it starts.

The four big knobs are the macros:

- **tone**: dark to bright. Moves every voice's filter two octaves either way, and tilts the mix with a low and a high shelf.
- **space**: dry to far. Sends to the reverb and the ping-pong echo, and lowers the dry level a little.
- **motion**: still to moving. Tape wow and flutter (a modulated delay on the whole mix), chorus depth and width, and a slow drift of the filters.
- **color**: clean to worn. Saturation, wider detune between the oscillators, more of oscillator b, and tape hiss while notes are held.

The small knobs are every setting under them:

- **osc**: the waves of a and b (sine, triangle, saw, square, and six richer ones: reed, string, choir, glass, organ, pulse), b's level, octave and tuning, **body** (the level of the oscillators: at 0 only noise is left, for wind and water), detune, **wide** (doubles a, one to the left and one to the right), sub, noise, drift, and **fm** (b modulates a's frequency, for bells and metal).
- **amp**: gain, attack, decay, sustain, release.
- **filter**: **type** (low, band or high pass), cutoff, reso, the filter envelope's depth and decay, and key tracking.
- **mod**: **glide** from the last note, **vibrato** depth and rate, **drop** (each note falls to its pitch, for drums, or rises to it, for drips and birds) and **tremolo** depth and rate (slow for breathing, fast for insects).
- **fx**: room length, echo time and repeats.

Every loop has all of this to itself, macros, echo and room included.

## Sounds

78 factory presets in five kinds: keys, pads, textures, hits (drums, bells, shakers) and nature (wind, water, birds, insects). They are set to about the same loudness within a kind. Search by name, kind or land (*jungle* finds the frogs, the log drum and the vine harp), filter by kind, star the ones you like (★), and **save as** to keep the current loop's sound as your own (under *mine*, with × to delete). A sound that differs from its preset, in a setting or a macro, shows * after its name until you save it or turn it back.

Everything is kept in the browser (`localStorage`, key `roam:v1`; what was kept under `loam:v1`, the synth's old name, is read once): where you are, your places, the trip, stars, your presets, tempo, volume, octave and the view. When the browser cannot keep a change (its storage is full, or turned off), **not saved** shows at the top right, and closing the tab asks first: **export** the place, or delete places or sounds to make room.

## How it is built

```
src/
  main.ts           wires the engine, the sequencer, the places, the panel, keys, midi and storage
  store.ts          what is kept between visits, read back defensively, and what another tab has kept since
  sequencer.ts      the song: loops, their sounds and mix, the transport (scheduled ahead on the audio clock) and the recorder
  atlas.ts          where you are: travelling, keeping changes, the trip, bringing two tabs together
  places.ts         the factory places, written as short scores
  scales.ts         the scales, moving a note into one, wandering in one
  lands.ts          the lands and the colour themes
  world.ts          where each place is in the world
  walk.ts           the map's geometry: what is heard from where, and walking, drawing and pulling a path
  midi.ts           web midi in
  zip.ts            packs files into a zip
  audio/
    patch.ts        the patch, the macros and each knob's range
    presets.ts      the factory presets
    waves.ts        the richer waves, from their harmonics
    voice.ts        one note: two oscillators (with fm, and a twin when wide), sub, noise, filter, envelopes, glide and drop
    envelope.ts     a level that rises, settles and fades, the same in every browser
    strip.ts        one loop's chain: tremolo → distance → saturation → tilt → tape wow → chorus → level and pan → echo and room
    engine.ts       voices → strips → shared rooms → compressor → limiter → soft ceiling
    doze.ts         puts the audio to sleep when nothing sounds, and wakes it
    bounce.ts       renders a round of the loops offline, without a seam
    tape.ts         records the output (tape.worklet.ts runs on the audio thread)
    wav.ts          writes wav files
  ui/
    loops.ts        the loop list: on, pick, loudness
    places.ts       the list of places and the trip
    map.ts          the map: spots, you, the route
    world.ts        the world: every place, and drawing a trip
    contour.ts      the land under it (marching squares over moving noise)
    terrain.ts      what each land adds: its relief and the marks drawn on it
    ink.ts          the theme's colours, for the canvases
    knob.ts         the drawn knobs
    deck.ts         a knob for every setting of the patch
    roll.ts         the loop editor, lined up with the keyboard: draw, lasso, erase
    keyboard.ts     the dot keyboard
    browser.ts      the preset list
    noise.ts        3d gradient noise
    dom.ts          small helpers for elements
tests/smoke.test.mjs   starts the synth and plays the parts, several at a time
tests/parts/           keys, loops, long, layers, places, kept, tabs, trips, roam, lands, world, export, levels, sleep, screens
```

There are four reverb rooms (0.8, 3, 6 and 10 seconds), shared by all loops and opened only when a sound needs them; **room** blends the two nearest. Travelling gives the new place fresh strips, and the old ones close once they have rung out.

After a minute with nothing playing and nothing ringing the audio sleeps, so a tab left open costs next to nothing. A key, a click, a midi note, moving the pointer or coming back to the window wakes it.

`npm test` runs every part; `node tests/smoke.test.mjs roam places` runs some.

The test uses Playwright's Chromium when it is installed (`npx playwright-core install chromium`), and otherwise `$CHROME` or an installed Chrome. `SHOTS=<dir> npm test` keeps screenshots; `FAKE_AUDIO=1` renders sound without an output device.
