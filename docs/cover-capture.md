# Cover capture job aid

## Camera
- [ ] **4:3** (not 16:9 or 1:1)
- [ ] 1x lens, flash off
- [ ] Location off for Camera
- [ ] Phone level, sleeve filling **80-85%** of the short side, background showing on all four sides

## Setup
- [ ] Plain matte background that contrasts with the sleeves (darker than the pale grey board)
- [ ] Soft light from the side, no glare on glossy sleeves or shrink wrap
- [ ] Top of the sleeve points away from the tripod
- [ ] Shoot a pale sleeve and a dark one first and run them through before doing the crate

## Before shooting
- [ ] Log the crate into its own Discogs folder (this replaces each record's current folder, e.g. its shelf)
- [ ] Download a **full** collection export (keep the filename)

## Shooting
- **Front, then back**, for every record. Any album order.
- Price tags stay on.
- Delete stray and duplicate shots before exporting. Delete or keep photos in pairs.

## Export from Photos
- [ ] File → Export → **Export Photos**: JPEG, maximum quality, full size, **location information off**
- [ ] New folder per session, e.g. `~/Pictures/covers-staging/crate-07/`
- [ ] Put the CSV export in the same folder
- [ ] Keep the originals in Photos

## Run (from the project folder)

```sh
cd ~/projects/record-collection
npm run covers -- ~/Pictures/covers-staging/crate-07 --review
```

The review page opens in the browser and saves every click. Ctrl-C in the terminal when done.

- Accept a suggestion or search the collection; leave out what you don't want
- Then "accept all unflagged", after glancing through them
- "fix crop": click the corners top left, top right, bottom right, bottom left
- "this one has no back" / "not a sleeve shot": later pairs are made again
- "publish confirmed", then test, build, commit `data/cover-overrides.json` and push

Records not logged in Discogs can't be named. Log them, put a new export in the session folder and restart
the page.
