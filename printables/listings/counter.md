# Dial counters

- **Category:** Toys & Games › Board Games (or Tabletop Miniatures › Miniature Gaming Accessories)
- **Licence:** Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0)
- **Tags:** dial counter, life counter, magnetic counter, wound counter, score counter, battle tracker, counter, mtg, commander, wargaming, warhammer, tabletop, board game, parametric, openscad, no supports

## Summary

Magnetic dial counters you twist from the outside, clicking from number to number: 00 to 99 on two dials, or 1 to 16 on one.

## Description

Each dial and the stand between them hold together by magnets, two 5×2mm magnets a piece. A cone on one end of each piece seats in the next piece's socket, and a ring of bumps clicks into the next piece's dimples at every number, so a dial stays where you leave it. Grip a dial by its rim, or an end dial by its outer end, and twist. The count is the top row, under the stand's mark.

There are two ready-made counters here: 00 to 99 on two dials, and 1 to 16 on one. The digits and the top-row mark are inlaid in a second colour, as separate files. To print them in two colours, load each part with its colour file as one object with multiple parts, which most slicers offer when you load several files at once, and give the colour part your second filament.

For anything else, open `counter.scad` in OpenSCAD and use the Customizer panel (Window › Customizer). It needs a recent development snapshot of OpenSCAD (2024 or later), because the 2021.01 release is too old.

What you can change in the .scad:

- Dials: one to four, with the stand in the middle
- Numbers on each dial, from 6 to 20, and the number they start from
- Count down, so rolling a dial forwards takes one off
- Size, which scales the whole counter while the fits and magnets stay the same
- Digits: inlaid, engraved for paint, or raised, and how deep
- The mark over the top row: a bar, a pointer or none
- The magnets' size, and how firmly the dials click
- Export: everything, or one part, its body or its second colour

This is part of HobbyKit, a free generator I made. hobbykit.app does all of this in a browser, and can also print the stand in a third colour and give you a 3MF with the colours already set.

## Print settings

- Every piece stands on its socket end, with its bumps and cone up, as the STLs load
- No supports
- 0.2mm layers
- For two colours, give each colour file a second filament

## Assembly

1. Glue a 5×2mm magnet flush into each cone and into the floor of each socket, all the same way round, so every piece pulls on the next. Check each one against the piece before the glue sets.
2. Stack the pieces with each cone in the next piece's socket, the stand in the middle.

## Files

00 to 99 on two dials:

- `counter-34.95mm-stand.stl`: the stand, between the dials
- `counter-34.95mm-stand-colour.stl`: its top-row mark, in a second colour
- `counter-34.95mm-dial-1.stl`, `counter-34.95mm-dial-2.stl`: the tens and units dials
- `counter-34.95mm-dial-1-colour.stl`, `counter-34.95mm-dial-2-colour.stl`: their digits, in a second colour

1 to 16 on one dial:

- `counter-1-16-34.95mm-stand.stl`: the stand
- `counter-1-16-34.95mm-stand-colour.stl`: its mark, in a second colour
- `counter-1-16-34.95mm-dial.stl`: the dial
- `counter-1-16-34.95mm-dial-colour.stl`: its numbers, in a second colour

- `counter.scad`: the OpenSCAD source for other counts, sizes, digits and magnets

## Images

In upload order, from `makerworld/images`:

1. `counter-cover-4x3.png` (cover, matching MakerWorld)
2. Real photos, once taken
3. `counter-options.png`
4. `counter-render.png`
