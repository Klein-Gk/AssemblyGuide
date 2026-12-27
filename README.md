# Assembly Guide

A Mac and Windows app that turns 3D prints into step-by-step PDF instructions and assembly videos. Everything stays on your computer.

1. **Put together**: open 3MF, STL or STEP files and arrange the parts as they sit when finished. *Join faces* snaps two flat faces together.
2. **Steps**: each move you save becomes a step, with its arrow. Edit the text, tips, hardware and view of each step.
   Each part has a start spot and an end spot, joined by an arrow. The end spot shows as a blue ghost on screen only.
   *New move*: click a part, set its start and end spots, *Save move*. It becomes the next step. A part can move several times.
   Each step lists every object with a checkbox: check the ones that move in it. Check several in a new move and they move together.
   Shift-click parts in *Put together* to group them; a group moves as one. *Other parts shown* hides parts in one step.
   The timeline shows every move. Drag a block to another step to reorder.
3. **Words & pictures**: type straight onto the finished pages to change the title and instructions. Add text, pictures and blank pages, and drag things where you want them.
4. **Pages**: pick 1, 2 or 4 steps per page, paper, style and cover, then *Export PDF*.
5. **Animation**: the same steps as a film. Every part moves from its start spot to its end spot, one move after another, section by section. Set the speed, the order of the moves, the view of each step, the shape and the background, then *Export video* (MP4, 1080p). Moves saved together play together.

For big projects, *New section* in *Steps* (or dropping files there) adds another group of parts with its own steps, timeline and title page in the PDF. *The sections made so far* starts a section that puts finished ones together; each moves as one piece.

*Isometric*, in the corner of the viewer, sets that view to isometric. *Make all isometric* in *Pages* does it for every picture.

Drag the dividers between panels to resize them; double-click one to reset it.

A finished *Sample box* project is in the list from the start.

*Home* lists every project with the date it last changed, in folders if you like; the three dots on a project move, archive or delete it. Projects save themselves; *Save* writes a separate project file (`.asmguide`) to keep or share.

## Build

    ./build.sh
    open "Assembly Guide.app"
    scripts/make-dmg.sh "Assembly Guide.app" Assembly-Guide.dmg    # disk image with the drag-to-Applications picture

## Windows version

Same screens in an Electron shell (`windows/`). Can be built from a Mac:

    npm install
    cd windows && npm install && npm run build

The app lands in `windows/out/`. Zip that folder to share it.

## Where things are

- `src/files.js`: reads STL, 3MF (including Bambu Studio names, colours and Assembly view positions) and STEP
- `src/model.js`: the guide's data, step order, directions, joining faces
- `src/scene.js`: the drawings
- `src/pages.js`: the PDF pages
- `src/film.js`: the animation and the video file
- `src/main.js`, `ui/`: the screens (`ui/app.js` and `ui/occt-*` are generated)
- `Sources/AssemblyGuide/main.swift`: window, menus, saving, PDF
- Your projects: `~/Library/Application Support/Assembly Guide/projects/`

## Test

Uses Playwright from `../fidget-generator`, and never touches your data. Put `BROWSER=chromium` in front to test with the engine the Windows version uses.

    node tests/ui.cjs /tmp/out [model files...]
    node tests/mouse.cjs /tmp/out
    node tests/spots.cjs /tmp/out
    node tests/addmove.cjs /tmp/out
    node tests/own.cjs /tmp/out
    node tests/home.cjs /tmp/out
    node tests/width.cjs /tmp/out
    node tests/iso.cjs /tmp/out
    node tests/sections.cjs /tmp/out
    node tests/film.cjs /tmp/out
    node tests/groups.cjs /tmp/out
    node tests/panels.cjs /tmp/out
    node tests/fill.cjs /tmp/out [model files...]
