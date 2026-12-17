# Monster Razz ! Liquid Chrome

**[Watch the interactive film ↗](https://gxmrr.github.io/MonsterRazz/)**

A scroll-controlled product film for Monster Energy Ultra Red White & Blue Razz. Turn the can through 360°, follow the tab as it lifts, then watch the drink pour into the glass. Scroll back to replay any moment.

[![Monster Razz can against red and blue liquid chrome](media/wide/1.webp)](https://gxmrr.github.io/MonsterRazz/)

## Controls

| Action | Control |
| --- | --- |
| Move through the film | Scroll, swipe or drag the timeline |
| Play or pause | **Play film** or the space bar |
| Step one frame | ← / → |
| Jump to the beginning or end | Home / End |

With reduced motion enabled, scrolling moves between nine key shots. You can still play the full film on demand.

## How it works

The can, opening mechanism and camera moves were built in Blender. A Python and OpenGL pipeline rendered two 420-frame sequences with separate framing for landscape and portrait screens.

The browser draws WebP frames on a canvas. [The player](player.js) loads frames in batches, prioritizes the direction of travel and keeps a small cache of decoded images. At key shots, it loads a sharper still when you pause.

## Run locally

With Git and Python 3 installed, run the following commands.

```sh
git clone https://github.com/Gxmrr/MonsterRazz.git
cd MonsterRazz
python -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://localhost:8000/). Use a local server because the player fetches binary frame packs over HTTP. No build step or Blender installation is required to view the site.

---

Independent concept project. Monster Energy trademarks and packaging artwork belong to their respective owners.
