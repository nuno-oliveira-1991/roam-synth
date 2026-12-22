# Roam Synth

An analog-style synth with eight loop slots. Pick a sound for a loop, shape it with four macro knobs and a knob for every setting, play it from the computer keyboard, the dot keyboard or a midi keyboard, and draw or record it into the loop.

```
npm install
npm run dev        # opens the synth
npm run build      # type-checks, then builds to dist/
npm test           # type-checks, then plays it in headless Chrome
```

No framework and no audio library: plain Web Audio, strict TypeScript and Vite. Every control explains itself when you hover over it.

## Playing

| | |
|---|---|
| `a w s e d f t g y h u j k o l p ;` | notes, from the low c shown on the keyboard (shift is louder) |
| `z` `x` | keyboard an octave down / up |
| space | play / stop the loop |
| `r` | record into the loop (starts it when stopped) |
| `1`–`8` | pick a loop |
| `b` `v` `c` | draw, lasso, erase |
| ⌘a ⌘c ⌘x ⌘v | select all notes, copy, cut, paste (into any loop) |
| ⌫ | delete the selected notes |
| `↑` `↓` | with notes selected: move them a step earlier / later (shift: a beat) |
| `←` `→` | with notes selected: a semitone down / up (shift: an octave); otherwise the previous / next sound |
| ⌘z | undo a change to the notes |
| esc | drop the selection; otherwise stop and silence everything |
| mouse or touch on the dots | play; drag to glide across notes; lower on a dot is louder |

**hold** keeps notes ringing, like the sustain pedal.

**Midi**: every input is used as it is plugged in. Notes with velocity, sustain pedal (cc 64), pitch bend (±2 semitones), and the knobs on the usual controllers: cc 74 tone, cc 91 space, cc 1 (mod wheel) motion, cc 71 color.

## Loops

The list on the left holds eight loops, each with its own notes, length (1, 2 or 4 bars) and sound. Click a loop to edit it and hear it; while playing, the loop you pick starts when the playing one comes round (its number blinks until then). The panel always shows the sound of the current loop, and picking a sound below gives it to that loop. × on a loop removes its notes (undo brings them back). **chain** plays every loop with notes in turn, each with its sound. **dup** copies the current loop, notes and sound, into the next empty one.

The **roll** shows the current loop over the keyboard: each column sits above its dot, and time runs down in sixteenth notes. The line under it says which note and which bar, beat and step the pointer is on.

- **draw** (`b`): click to add a note (dotted where it will go), drag down to make it longer. The next note takes the last length you drew. Click a note to remove it, drag it to move it, drag its lower edge to change its length. Shift-drag lassoes.
- **lasso** (`v`): drag round notes to select them (shift adds). Drag one to move them all, drag a lower edge to lengthen them all, use the arrows to nudge, ⌫ or **delete** to remove, ⌘c ⌘v to copy them into another loop. A note pasted, dragged or nudged onto another note of the same pitch and step replaces it.
- **erase** (`c`): click or drag over notes. A right-drag erases with any tool.

**rec** records what you play into the loop that is sounding, on the nearest step, while it keeps going round (overdub). **undo** takes back the last change to the notes, a whole recorded take at once. **click** sounds a metronome; **bpm** sets the tempo.

## The knobs

Drag up and down (shift for fine), scroll, or use the arrow keys. Hover to see the value. A double-click returns a knob to the sound's preset. Notes already sounding follow the knobs too, except b oct, glide, attack and the filter envelope, which shape a note as it starts.

The four big knobs are the macros:

- **tone**: dark to bright. Moves every voice's filter two octaves either way, and tilts the mix with a low and a high shelf.
- **space**: dry to far. Sends to the reverb and the ping-pong echo, and lowers the dry level a little.
- **motion**: still to moving. Tape wow and flutter (a modulated delay on the whole mix), chorus depth and width, and a slow drift of the filters.
- **color**: clean to worn. Saturation, wider detune between the oscillators, more of oscillator b, and tape hiss while notes are held.

The small knobs are every setting under them:

- **osc**: the waves of a and b, b's level and octave, detune, sub, noise, drift, and **fm** (b modulates a's frequency, for bells and metal).
- **amp**: attack, decay, sustain, release.
- **filter**: **type** (low, band or high pass), cutoff, reso, the filter envelope's depth and decay, and key tracking.
- **mod**: **glide** from the last note, **vibrato** depth and rate.
- **fx**: room length, echo time and repeats.

Each loop's voices play with its own patch. The macros, the room and the echo are shared, and follow the loop that is sounding.

## Sounds

22 factory presets in three kinds: keys, pads and textures. Search by name, filter by kind, star the ones you like (★), and **save as** to keep the current loop's sound as your own (under *mine*, with × to delete). A sound that differs from its preset, in a setting or a macro, shows * after its name until you save it or turn it back.

Everything is kept in the browser (`localStorage`, key `roam:v1`; what was kept under `loam:v1`, the synth's old name, is read once): the loops with their sounds, stars, your presets, tempo, volume, octave and the view.

## How it is built

```
src/
  main.ts           wires the engine, the sequencer, the panel, keys, midi and storage
  store.ts          what is kept between visits, read back defensively
  sequencer.ts      the loops and their sounds, the transport (scheduled ahead on the audio clock) and the recorder
  midi.ts           web midi in
  audio/
    patch.ts        the patch, the macros and each knob's range
    presets.ts      the factory presets
    voice.ts        one note: two oscillators (with fm), sub, noise, filter, envelopes and glide
    engine.ts       voices → saturation → tilt → tape wow → chorus → echo + reverb → compressor
  ui/
    knob.ts         the drawn knobs
    deck.ts         a knob for every setting of the patch
    roll.ts         the loop editor, lined up with the keyboard: draw, lasso, erase
    keyboard.ts     the dot keyboard
    browser.ts      the preset list
    contour.ts      the contour map (marching squares over moving noise)
    noise.ts        3d gradient noise
tests/smoke.test.mjs   plays it end to end in headless Chrome
```

The **map** is a height field: a hill whose width follows space, moving noise whose speed follows motion and the level, whose roughness follows color, and a raised bump under every sounding note. Tone sets how many contour lines are drawn. It moves only while it is shown.

The test uses Playwright's Chromium when it is installed (`npx playwright-core install chromium`), and otherwise `$CHROME` or an installed Chrome. `SHOTS=<dir> npm test` keeps screenshots; `FAKE_AUDIO=1` renders sound without an output device.
