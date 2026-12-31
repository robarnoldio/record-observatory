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
npm run covers -- ~/Pictures/covers-staging/crate-07 --folder "Crate 07"
open ~/Pictures/covers-staging/crate-07/work/review.html
npm run covers -- ~/Pictures/covers-staging/crate-07 --confirm all
```

Give the photo folder as a full or `~/` path. `--folder` must match Discogs exactly, is remembered, and can be
left out (the whole collection is searched). `--folder ""` clears it.

## Fixing things (add after the photo folder)

| Problem | Option |
|---|---|
| Accept a flagged pair | `--confirm 7` |
| Wrong album | `--set 7=<release_id>` |
| Leave it out | `--skip 7` |
| Front and back reversed | `--swap 7` |
| Image turned wrong | `--rotate IMG_0001=180` |
| Reshot a photo (export into the same folder) | `--retake IMG_0001=IMG_0031` |

## Publish

```sh
npm run covers -- ~/Pictures/covers-staging/crate-07 --publish
npm test && npm run build
```

Then commit `data/cover-overrides.json` and push.
