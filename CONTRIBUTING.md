# Contributing to Touchline

Thanks for helping. Touchline is for everyday runners with busy weeks. Changes that keep plans safe (gradual increases, rest when something hurts) and keep the app quick to use after a run are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Touchline uses only what comes with Node.

```bash
npm run dev     # the app at http://localhost:8080
npm test        # run the tests (plans, adjustments, GPX files and the server, with a pretend AI service)
npm run build   # after changing src/, copy it into the demo's engine
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes: the app, its API, GPX uploads and the AI. |
| `src/plan.js` | Builds the plan from your goal and days, and adjusts it after each run. |
| `src/gpx.js` | Reads the distance and time of a run from a GPX file. |
| `src/coach.js` | The feedback Touchline writes itself, and what it asks the AI for. |
| `src/ai.js` | Asks Claude or OpenAI, with your key. |
| `src/store.js` | Your goal, plan, runs and settings, kept in the data folder. |
| `src/api.js` | The app's JSON API, shared by the server and the demo. |
| `site/app/` | The app. Also the demo. |
| `test/` | Tests using Node's built-in test runner and a pretend AI service. |

## Guidelines

- **Safe by default.** Weekly distance grows slowly, every few weeks is lighter, and pain always means rest.
- **Quick after a run.** Logging a run takes a few taps.
- **No guilt.** A missed run rebuilds the week; it never piles up.
- **No dependencies.** The server uses only Node; the pages use only the browser.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
