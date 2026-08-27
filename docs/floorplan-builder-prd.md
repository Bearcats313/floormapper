# Floorplan Builder — PRD v2

**Author:** Brian Brenner
**Date:** August 26, 2026
**Status:** Draft for scoping
**Changed from v1:** The capture model. v1 assumed a walked traverse of chained segments, which is a tape-measure workflow. A distance-only laser measures length but not direction, so the model is now stations and perpendicular shots against an assumed-orthogonal grid. Wall thickness, misclosure, and the entire P0 section changed as a result. Curved geometry moved from a general arc feature to a narrow one, because a $150 laser is the wrong tool for it.

---

## Problem Statement

Getting an accurate floorplan of an existing house requires either a LiDAR scan that drifts in cluttered or dark rooms, or a draw-then-dimension CAD tool where you drag a wall roughly into place and then fight the snapping to type the real number. Both invert the workflow. What you have standing in the house is a set of distances, and what you want is for the plan to be the output of those distances rather than something you draw and then annotate. The cost of not solving it is that the floorplan never gets made, which blocks the Home Assistant floorplan dashboard, remodel planning, and anything else that needs real room dimensions.

## The Capture Model

This is the part worth getting right, so it comes before the requirements.

A **station** is a spot you stand. Station 1 defines the origin and the orientation of the project axes. A **shot** is one laser reading taken perpendicular to a wall face, tagged with which of the four project directions you faced.

A shot facing east, 41'2", from a station at (x, y) fixes a north-south wall line at x + 41'2". Four shots from one station, one per direction, fix a bounding rectangle for whatever open space you are standing in and place the station inside it. On an open-concept floor that is most of the floor in four readings.

Adding a wall in between is the same action with a different target. Face east again, aim at the partition instead of the exterior wall, read 18'4", and a new wall line lands at x + 18'4". The region splits into two rooms. That is the interaction you described and it falls straight out of the model.

Moving stations works by shooting back at known geometry. From a new spot, take one shot at any already-fixed north-south wall and one at any already-fixed east-west wall. Those two distances fix the new station's coordinates, and you keep shooting.

Two consequences worth naming:

**A perpendicular shot lands on the interior wall face.** That resolves the wall-thickness question from v1 without a setting. Measurements are interior-face by definition, and the app derives exterior faces and centerlines from a declared thickness. Shooting both faces of the same partition from opposite sides gives you the true thickness for free.

**A shot fixes a wall's position but not its extent.** Reading 18'4" east tells you a wall exists at that offset. It does not tell you how far north and south it runs. Most partitions terminate at other walls and can be trimmed automatically, but a peninsula wall or a half-wall cannot. This is the model's real weakness and it is handled below.

### Aiming error

Off-perpendicular aim reads long by a factor of 1/cos θ. At 40 feet, 3° off adds 0.66 inches and 5° off adds 1.8 inches. That is larger than the instrument's own error by more than an order of magnitude, so aim is the accuracy budget.

The fix already exists in the hardware. Both the Bosch GLM 50 C and the Leica Disto D2 have a minimum-distance tracking mode: hold the trigger, sweep the beam across the wall, and the device reports the shortest reading, which is the perpendicular. Every P0 shot should be taken this way, and the app should say so in the entry flow rather than assuming the user knows.

The other systematic error is the device reference point, which can be set to the front edge, back edge, or tripod thread. Getting it wrong is a constant 4-5 inch offset on every reading. The app declares it once per session and warns when readings suggest it changed.

## Goals

1. Capture the main floor of the house in under 30 laser readings and under 20 minutes.
2. Wall positions accurate to ±1 inch, verified by redundant shots rather than assumed.
3. Export a Home Assistant-ready SVG with per-room path IDs, requiring zero manual SVG editing to bind entities.
4. Automatic room detection produces the correct set of rooms on the main floor with at most two manual corrections.
5. Work with a distance-only laser under $200. No angle sensor, no tripod, no LiDAR.

## Non-Goals

Nothing here is 3D. No wall heights, no ceiling geometry, no perspective views. It roughly quadruples the data model for no gain against the stated uses.

No furniture, fixtures, or symbol library. Sweet Home 3D already does this and can import a plan.

No LiDAR or AR capture. It is the thing that made the existing tools unreliable.

No multi-user editing or cloud accounts. Local-first with file sync is enough for a personal tool that might get shared.

No DXF or IFC export in v1. Real CAD interop is a large surface and no current use depends on it.

No general curved-wall support. The one curved thing in the house is the foyer staircase, and it gets a narrow feature rather than a general arc system.

## User Stories

**Capture (phone, standing in the house)**

- As someone standing in the middle of an open floor, I want to take one shot per direction and have the app draw the enclosing rectangle so that most of the floor is captured before I move.
- As someone who has just captured the outer shell, I want to shoot at an interior wall in a direction I have already covered and have the app split the region so that partitions cost one reading each.
- As someone moving to a new spot, I want to fix my new position by shooting at two walls I already captured so that I never have to measure my own path across the house.
- As someone entering a reading, I want the app to tell me to use the laser's minimum-tracking sweep so that my aim error does not become my measurement error.
- As someone who has shot the same span from two different stations, I want to see the discrepancy between the two results so that I know whether to trust the number.
- As someone facing a wall that is not square to the grid, I want to fix it by giving two distances to it from two known stations so that one odd wall does not break the whole floor.
- As someone standing in the foyer, I want to fix the curved stair footprint by taking a swept minimum reading at it from three different stations so that the app can solve its center and radius.
- As someone who mistyped a reading, I want to edit any prior shot and have the geometry re-solve so that one bad number does not mean re-shooting the house.

**Cleanup (desktop)**

- As someone reviewing a captured floor, I want the shot list and the plan side by side so that I can tell which reading produced a wrong-looking wall.
- As someone whose partition wall was auto-trimmed incorrectly, I want to drag its endpoints so that half-walls and peninsulas come out right.
- As someone assembling a house, I want to stack floors on a shared reference point so that the second floor lines up over the first.
- As someone naming things for Home Assistant, I want to assign a room name and an HA area ID to each detected region so that the export uses IDs my dashboard already references.

**Export**

- As a Home Assistant user, I want an SVG where each room is a path with a stable ID so that I can drop it into a floorplan card without editing the file.
- As someone planning a remodel, I want a dimensioned PNG or PDF for a contractor.
- As someone who wants the raw numbers, I want a JSON of every station, shot, wall, opening, and computed room area.

## Requirements

### Must-Have (P0)

**Station and shot entry.** Create a station, then log shots against it. Each shot carries a distance and one of four project directions. Length input accepts `41' 2"`, `41.17`, `494in`, and metric, with a unit setting per project. The plan redraws live after each shot.

- Given station 1 with no shots, when I log a shot facing east of 41'2", then a north-south wall line is drawn and the station is placed 41'2" west of it.
- Given a station with shots in all four directions, when the fourth is logged, then a closed rectangle is drawn and its area displayed.
- Given a shot facing east of 18'4" at a station that already has an east shot of 41'2", then the app asks whether the shorter reading is an interior wall or a correction to the existing one, and defaults to interior wall.

**Station transfer.** A new station is positioned by two shots at already-fixed walls on perpendicular axes.

- Given at least one north-south and one east-west wall are fixed, when I create station 2 and log one shot at each, then station 2's coordinates are computed and displayed.
- Given I log shots at two walls on the same axis, when I try to place the station, then the app rejects it and says which axis is missing.

**Orthogonal grid with an escape hatch.** Walls default to the project axes. Any wall can be redefined as free-angle by supplying two distances to it from two known stations, or by entering its two endpoint coordinates directly.

**Redundancy checking.** When two or more independent observations constrain the same distance, compute the residual and display it. Flag anything over 1 inch.

- Given I shoot the full house width from station 1 and again from station 3, when the two results differ by 2 inches, then the app shows both values and asks which to keep or whether to average.

**Wall extent resolution.** A new wall line extends until it meets a perpendicular wall on both ends. Where it meets nothing, it extends to the enclosing region boundary and is marked provisional. Provisional endpoints render differently and are listed for desktop review.

**Room detection.** Enclosed regions of the wall arrangement are detected automatically, named, and given a computed area. Regions can be merged or split manually.

**Curved stair footprint.** The stair is captured as a circle solved from three swept-minimum readings taken from three known stations. Each reading gives the distance from that station to the nearest point of the curve, which is one equation in the circle's center and radius. Three readings solve all three unknowns. The app then asks for an inner radius and the angular span, entered by hand, and renders an annular sector.

- Given three station-to-curve readings from non-collinear stations, when I confirm, then the app reports the solved center and radius and draws the circle.
- Given three readings that admit no consistent circle, when I confirm, then the app says so and shows the residuals rather than fitting a nonsense result.

**Openings.** Doors and windows placed as distance-along-wall from one wall endpoint, plus width and type. Distance-along-wall is itself measurable with the laser from a station in line with the wall.

**Wall thickness.** One declared default per project, applied outward from the measured interior face. Per-wall override. Where both faces of a wall have been shot, use the measured value.

**Multi-floor.** A project holds N floors, each with its own stations and shots, sharing an alignment reference point.

**Edit any prior shot.** Editing a reading re-solves everything downstream. Undo and redo across the full shot history.

**Export set.** SVG with rooms as `<path id="...">`, walls on a separate layer, openings on a third. PNG at selectable DPI. JSON with every station, shot, wall, opening, room name, HA area ID, computed area, and every redundancy residual.

- Given a floor with rooms named `kitchen` and `foyer`, when I export SVG, then the file contains `<path id="kitchen">` and `<path id="foyer">` and opens in a browser without errors.

**Local-first persistence.** One human-readable project file on disk. Phone-to-desktop handoff over existing file sync. No account.

### Nice-to-Have (P1)

Bluetooth laser input, so a reading pushes straight into the active shot field. The Bosch GLM 50 C and Leica Disto D2 both expose BLE. This is the highest-value P1 by a wide margin, because it removes the hold-the-laser-and-type step that is the actual friction.

A shot-planning hint that tells you which direction from your current station is still unconstrained.

Photo attachment per station, so you remember where you were standing.

Dimensioned PDF export with a title block.

Diagonal verification: shoot a corner-to-corner diagonal and have the app confirm it matches the derived geometry. This is the cheapest way to catch a wall that is not actually square.

### Future Considerations (P2)

Design the model so these stay possible:

- Full trilateration as a general solver, with least-squares adjustment over all observations rather than sequential fixing. Store shots as observations against a solver rather than as direct assignments.
- General curved walls beyond a single circular footprint. Keep curve geometry polymorphic.
- DXF export. Keep arcs as arcs and units unambiguous.
- A laser with an angle sensor, such as the Leica Disto S910, feeding true point coordinates. Keep the shot record general enough to carry an optional bearing.
- Ceiling heights and 3D extrusion. Reserve a per-floor height field.

## Success Metrics

Personal tool first, so these are measured on your own house.

Checkable in the first session: total readings to capture the main floor, wall time from first shot to complete plan, worst redundancy residual across the floor, and whether the exported SVG dropped into the HA dashboard without hand-editing. Targets are under 30 readings, under 20 minutes, residuals under 1 inch, and zero SVG edits.

Checkable after a month: whether the floorplan is actually driving the security dashboard rather than sitting in a folder, and whether you reach for this tool the next time you need a room dimension instead of re-measuring.

If it gets shared: the share of people who finish a floor after starting one. That single number tells you whether the station-and-shot model holds up for someone who did not design it.

## Open Questions

**Blocking**

*Wall extent for provisional walls (you and design).* The model fixes wall position cleanly and wall extent poorly. Options are to auto-trim at intersections and accept desktop cleanup for the rest, to add an explicit "shoot along the wall" action that measures its length directly, or to let the user tap the plan to set endpoints during capture. Recommendation is auto-trim plus the shoot-along action, since it keeps the phone flow to laser readings only.

*Which Home Assistant floorplan target (you).* `custom:floorplan-card` wants an SVG with element IDs. The built-in `picture-elements` card wants a raster background with percentage-positioned overlays. Recommendation is to build for the SVG path, since the PNG falls out of it for free.

**Non-blocking**

How the app knows which of four directions a shot faced, given that an indoor magnetic compass is unreliable near wiring and steel. Most likely answer is a manual four-way tap, which is fast and unambiguous. Worth confirming that tapping does not feel worse than it sounds.

Whether the redundancy residual should feed a proper least-squares adjustment in v1 or just be reported for manual resolution. Reporting is simpler and probably enough at this scale.

How floors align. Shared corner, shared exterior wall, or manual drag over a ghosted underlay of the floor below.

## Timeline Considerations

No hard deadline. Phasing:

**Phase 1 — stations, orthogonal shots, room detection, SVG export.** The entire value proposition minus the stair and the odd walls. If Phase 1 does not feel good standing in the foyer, nothing after it matters.

**Phase 2 — redundancy checks, free-angle walls, openings, wall extent editing.** The accuracy and correctness layer.

**Phase 3 — desktop editor and multi-floor.** Shot list beside plan, floor stacking, correction workflow.

**Phase 4 — curved stair and BLE laser input.** The stair is last on purpose. Its footprint is cosmetic on a Home Assistant dashboard, it is the hardest thing to measure with this instrument, and drawing it by hand on the desktop from a tape measurement of the outer radius is a perfectly good fallback if the three-station circle fit turns out to be fussy in practice.

Dependencies are all internal. The only external one is the BLE profile of whichever laser you buy, and that can wait until Phase 4.
