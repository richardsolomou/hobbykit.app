# Dial counters

- **Category:** Toys & Games › Board Games (or Tabletop Miniatures › Miniature Gaming Accessories)
- **Licence:** Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0)
- **Tags:** dial counter, life counter, magnetic counter, wound counter, score counter, battle tracker, counter, mtg, commander, wargaming, warhammer, tabletop, board game, parametric, openscad, no supports

## Summary

Dial counters you roll from number to number, held together by magnets and clicking at every count: 00 to 99, or two life totals from 20 down to 1.

## Description

Two ten-sided drums stand on the table either side of a thin pointer, and the count is the row of numbers on top. Roll a drum onto its next flat to count. A magnet in each drum and one in each side of the pointer pull the drums onto it, and a ring of small cone pips on each drum seats in matching dimples in the pointer at every number, so a drum clicks into place and stays where you leave it. Nothing sticks out of the ends.

There are two ready-made counters here: 00 to 99, and two drums counting down from 20 to 1. The numbers and the pointer's arrows are inlaid in a second colour, as separate files. To print them in two colours, load each part with its colour file as one object with multiple parts, which most slicers offer when you load several files at once, and give the colour part your second filament.

For anything else, open `counter.scad` in OpenSCAD and use the Customizer panel (Window › Customizer). It needs a recent development snapshot of OpenSCAD (2024 or later), because the 2021.01 release is too old.

What you can change in the .scad:

- Numbers on each drum, an even number from 6 to 20, and the number they start from
- Count down, so rolling a drum forwards takes one off
- Size, while the fits and magnets stay the same
- Digits: inlaid, on press-in tiles, engraved for paint, or raised, and how deep
- The pointer's mark: arrows, a bar or none
- The magnets' size, and how firmly the drums click
- Export: everything, or one part, its body or its second colour

This is part of HobbyKit, a free generator I made. hobbykit.app does all of this in a browser, and can also print the pointer in a third colour and give you a 3MF with the colours already set.

## Print settings

- Each drum stands on its outer end, with its pips up, and the pointer on its side, as the STLs load
- No supports
- 0.2mm layers
- For two colours, give each colour file a second filament

## Assembly

1. Glue a 5×2mm magnet flush into the middle of each drum's pipped end and into each side of the pointer, all facing the same way, so each drum pulls on the pointer. Stacking the magnets on each other shows which way round they go. Check each one against the pointer before the glue sets.
2. Set a drum either side of the pointer with its pips in the pointer's dimples.

## Files

00 to 99 on two drums:

- `counter-34.95mm-pointer.stl`: the pointer, between the drums
- `counter-34.95mm-pointer-colour.stl`: its arrows, in a second colour
- `counter-34.95mm-drum-1.stl`, `counter-34.95mm-drum-2.stl`: the tens and units drums
- `counter-34.95mm-drum-1-colour.stl`, `counter-34.95mm-drum-2-colour.stl`: their numbers, in a second colour

20 down to 1 on two drums:

- `counter-2x20-1-34.95mm-pointer.stl`: the pointer, between the drums
- `counter-2x20-1-34.95mm-pointer-colour.stl`: its arrows, in a second colour
- `counter-2x20-1-34.95mm-drum-1.stl`, `counter-2x20-1-34.95mm-drum-2.stl`: the two drums
- `counter-2x20-1-34.95mm-drum-1-colour.stl`, `counter-2x20-1-34.95mm-drum-2-colour.stl`: their numbers, in a second colour

- `counter.scad`: the OpenSCAD source for other counts, sizes, digits and magnets
