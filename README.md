# crossword club

`crossword club` is a lowercase, editorial-feeling crossword room built for quiet solo solves and live collaboration with friends.

## what’s included

- solo play with a saved timer and local progress
- live rooms with shareable invite links
- peer-to-peer multiplayer via PeerJS, so GitHub Pages can host the frontend without a custom websocket server
- shared answers, cursors, player names, presence colors, and room status
- daily 15×15 puzzle snapshot during the production build, with a playable fallback when the source is unavailable
- keyboard navigation, clue jumping, check, reveal, reset, completion state, and responsive mobile panels
- a scheduled GitHub Pages deploy so the daily puzzle can refresh every day

## local development

```bash
npm install
npm run dev
```

The GitHub Pages workflow fetches the current Washington Post puzzle from its first-party game source as an Across Lite `.puz` file, converts it to the app’s JSON model during the build, and writes it to `public/puzzle.json` only for the build artifact. If that fetch is unavailable, the workflow falls back to the public daily JSON adapter configured by `CROSSWORD_API_URL`. The browser also tries the direct endpoint and a CORS fallback during local development, then falls back to the bundled warmup grid.

```bash
npm run lint
npm run build
```

## deployment

The repository includes `.github/workflows/deploy.yml`. It deploys on pushes to `main`, manual runs, and a daily schedule to the repository’s GitHub Pages site. GitHub Pages serves a static app; room collaboration is peer-to-peer and works while the room host remains connected.

The app is intentionally lowercase in its product copy. Crossword letters remain uppercase inside the grid for legibility.
