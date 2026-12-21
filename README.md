<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/touchline-logo.svg">
    <img src="assets/brand/touchline-logo-on-light.svg" alt="Touchline" width="300">
  </picture>
</p>

<p align="center"><b>A running plan that adjusts to your real week.</b><br>Touchline builds a plan toward your race from the days you actually have, changes it after every run from how it felt, and rebuilds the week when life gets in the way. It works without any AI. With your own Claude or OpenAI key, a coach also writes a note after each run and answers your questions. You host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/touchline/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#how-the-plan-adjusts">How the plan adjusts</a> ·
  <a href="#safety">Safety</a>
</p>

![Touchline showing week 4 of a half marathon plan: two runs done, today a rest day, Saturday's long run eased after a hard run, and the coach's note about Thursday's windy run.](docs/example.png)

## What it does

The plan says five runs. Life allows three. You fall behind, feel guilty, and drop the plan. Touchline is built for the week you actually have.

1. **Set your goal and your days.** A 5K, 10K, half marathon or marathon and its date, or simply running regularly for 12 weeks. Tick the days you could run and choose your long run day.
2. **Run, then log how it felt.** The distance, the time, and how hard it felt from 1 to 10. Or fill them in from the GPX file your watch or running app exports.
3. **The next runs adjust.** Every change comes with one plain sentence: "That felt harder than planned, so Saturday is a little shorter."

Also:

- **Built backwards from race day.** A base, then building, a peak, and a taper so you start the race fresh. Every fourth week is lighter.
- **New runners welcome.** If you're not running yet, the plan starts with running and walking, a step up each week, until you can run 25 minutes without stopping.
- **The whole plan on one page,** week by week, with what you planned and what you did.
- **A coach, if you want one.** With your own AI key, a short note after each run about that run, and answers to questions like "how should I pace my long run?" The coach never changes the plan; the rules below do.
- **Miles or kilometres.** And a backup file you can restore on another Touchline.

[Try the demo](https://amancollective.github.io/touchline/app/). It runs in your browser with a made-up runner four weeks into a half marathon plan: log a run, miss one, change your days for the week, and see the plan move. Nothing is sent anywhere, so the coach can't write anything new in the demo.

**What it doesn't do.** Touchline doesn't connect to your watch or to Strava. You log each run yourself, or open the GPX file your watch app exports. It's for running only, and for one person, with one password.

## How the plan adjusts

Every change is made by plain rules in [src/plan.js](src/plan.js), so you can read exactly what happens, and the plan works the same with or without an AI key.

| What happens | What the plan does |
| --- | --- |
| A run felt about right | Nothing changes. |
| A run felt much harder than planned (2 or more above the target effort) | The next run is a little shorter, and easy if it was a hard session. |
| A run felt easy | Nothing changes. The plan already grows a little each week. |
| A niggle | The next run is shorter and easy. |
| Something hurt | The next two days are rest, and the run after that is short and easy. |
| You missed a run | Nothing piles up. A missed long run moves to a later free day that week, a little shorter. |
| Your week changed | Choose the days you still have. What's left is fitted in, keeping the long run if there's room, never adding distance. |
| A short or sore week | When the next week starts, the following weeks grow from what you actually ran, by a tenth a week, until they catch up with the plan. |

The plan itself: weekly distance grows by at most a tenth, every fourth week is about a fifth lighter, the long run grows by about a kilometre and a half a week at most, easy runs stay shorter than the long run, and the hard session sits as far from the long run as your days allow. If there isn't enough time before your race to build up safely, the plan says so instead of cramming.

## Safety

Touchline isn't medical advice, and it says so in the app.

- **Pain means rest.** Logging that something hurt always gives you rest days and a plain note to see a doctor or physio if it doesn't settle.
- **The coach never talks you through pain.** A question or a run note about pain, injury, dizziness or chest pain isn't sent to the AI at all. Touchline answers itself: stop running for now and see a doctor or physio.
- **No weight or diet advice.** The coach is told not to give it.
- If you have a heart condition, are pregnant, or are coming back from an injury, check with a doctor before starting any plan.

## Install it

**To try it on your own computer:** you need [Node.js](https://nodejs.org) 22 or newer. Touchline has no other dependencies.

```bash
git clone https://github.com/amancollective/touchline.git
cd touchline
npm start
```

Open [http://localhost:8080](http://localhost:8080) and set your goal. Without a password Touchline only answers on that computer.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. You can leave the AI key empty and add it in the app later. Your plan and runs are kept on a disk, which needs one of Render's paid plans. Sign in with the `TOUCHLINE_PASSWORD` that Render made for you, under **Environment**. Then add it to your phone's home screen, so logging a run after you finish takes a few taps.

**With Docker:**

```bash
docker build -t touchline .
docker run -d -p 8080:8080 -v touchline-data:/data \
  -e TOUCHLINE_PASSWORD='choose-a-long-password' \
  touchline
```

Put it behind your usual HTTPS proxy, and set `TOUCHLINE_TRUST_PROXY=1` if the proxy is on another machine.

## GPX files

Most watches and running apps can export a run as a GPX file. Open it in the log form and Touchline fills in the distance and moving time: it adds up the distance between the points, leaves out jumps where the signal was lost, and leaves out pauses longer than two minutes. Only those two numbers are kept. The route itself, which can show where you live, isn't saved anywhere.

## Your AI key

Everything above works without one. For the coach, add a key from [Anthropic](https://console.anthropic.com) (Claude) or [OpenAI](https://platform.openai.com) in **Settings**, or set it on the server. It uses `claude-opus-5-5` or `gpt-4.1` unless you name another model. The key stays on your server and never goes to the browser.

- **What's sent.** When the coach writes a note or answers a question: your goal and race date, your last few runs with their effort and your notes, and your next few planned runs. Nothing else.
- **What it costs.** You pay the AI service for what you use. Each note or answer is one small request.

## Settings

| Setting | What it does |
| --- | --- |
| `TOUCHLINE_PASSWORD` | Your password. Needed on any server. Without it, Touchline only answers on the computer it runs on. |
| `TOUCHLINE_AI_KEY` | Optional. Your Claude or OpenAI key, instead of entering it in the app. |
| `TOUCHLINE_AI_PROVIDER` | `anthropic` (the default) or `openai`. |
| `TOUCHLINE_AI_MODEL` | Optional. A different model. |
| `TOUCHLINE_SECRET` | Optional. Signs your sign-in cookie. Set a long random value so sign-ins survive restarts. |
| `TOUCHLINE_DATA_DIR` | Where everything is kept. Default `./data`. |
| `TOUCHLINE_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

Everything is kept in the data folder: `touchline.json` (your goal, plan, runs and questions) and `config.json` (settings and your key, readable only by the account running Touchline). Back up that folder, or use **Download a backup** in Settings. A restored backup makes the plan again from your goal, so an edited file can't make it unsafe.

## Making changes

```bash
npm test        # plans and their limits, adjustments, GPX files, the server (with a pretend AI service) and the browser copy
npm run build   # copy src/ into site/shared/engine.js after you change it; the demo uses that copy
```

See [CONTRIBUTING.md](CONTRIBUTING.md). If the plan does something that seems wrong for you, a bug report with your goal, your days and what it did is very useful.

## Want help?

Touchline is made by **Aman Dudeja**. If you'd like it set up for you or your running club, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Touchline is released under the [MIT Licence](LICENSE). You can use it, change it and share it, also in your own products, as long as you keep the copyright notice. We chose MIT so clubs, coaches and other apps can reuse the plan rules freely.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The demo's runner and race are made up. AI service names belong to their owners, and Touchline isn't connected with any of them. The Touchline name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
