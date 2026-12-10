# Training Log

A mobile-first, installable PWA for logging workouts and exploring calisthenics skill progressions. It stores workouts and skill progress locally in this browser; there is no account, server-side database, or cross-device sync.

The app focuses on calisthenics and running. The home page summarizes weekly training, recorded achievements, and the next steps in tracked skills. Use the bottom navigation to open the dedicated workout logger, recent training history, or skill library.

Choose a planned home, park, mobility, or running session to see its targets. Calisthenics sessions let you record reps or seconds per exercise. On mobile, each set uses a native number picker starting at its target, with values from zero to 150% of the target in steps of one; desktop keeps a numeric input. The next session shows the previous result beside today's target. Marking an exercise done only moves it to the completed-exercises section; it does not fill sets or count as goal achievement. The estimated remaining time recalculates when exercises are marked done, using 3 seconds per rep (the upper end of a rep range), prescribed hold durations, doubled work time for unilateral exercises, and rest after every set (including the last): the midpoint of rest ranges, or 2 minutes when no rest is listed. Weighted dips, weighted pull-ups, and Bulgarian split squats have editable load fields; a successful session increases their load by 1 kg, with pull-ups and split squats capped at the plan's 20 kg target. The starting loads are +15 kg for dips, +10 kg for pull-ups, and 10 kg per dumbbell for split squats. For non-weight progressions, two consecutive logged sessions meeting the goal unlock the next step in the workout. Plan-defined progression instructions are shown as written; skill-linked exercises without a plan progression use the next target from `calisthenics_skills.json`. Exercises without either source get no invented next step. Saved workout history shows targets, logged sets, and load.

The app shows a short loading screen only the first time it is opened in a browser; later page visits open directly. The dedicated workout logger records calisthenics and running sessions. The first time you open it, the app asks you to confirm or adjust the seeded starting levels for front lever, handstand, and L-sit. Progression-step confirmations and workout records are stored in this browser. The app-specific `skill-progression-seed.json` contains only skill IDs, starting step indexes, and confirmation flags; because the app is static, those initial values are publicly readable when deployed. It excludes profile and benchmark data.

The **Skill Progressions** page is based on `skills-data.json`, a copy of the supplied skill guide. It includes all 37 skills, their prerequisites, muscles, and ordered progression steps, plus original vector movement illustrations. Search by exercise, muscle, or prerequisite, or filter by tier. The workout suggestions use the separate `calisthenics_skills.json` ladder data and do not replace the skill guide.

The skill cards use the supplied photos where they show the skill or a related progression. The uploaded files are stored locally, optimized for the web, and precached for offline use; unmatched skills retain their original vector illustration.

Open any skill card for its profile: a front-and-back muscle map, estimated strength/flexibility focus, related prerequisite skills, the full progression path, and your own progress tracker. Check off prerequisites, mark skills you can perform, record when you achieved them, and keep a dated history of seconds or reps.

## Run locally

From this directory, start a local web server:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000` in a browser. A web server is required for offline support; opening `index.html` directly will not register the service worker.

## Install on a phone

Deploy these files to a static host over HTTPS, then open the site in the phone's browser and use its **Add to Home Screen** / **Install** action. The service worker caches the app shell for offline use after the first visit.

Workouts and skill progress are private to the browser profile and device where they were entered. Clearing browser site data removes them.

## Publish with GitHub Pages

The `.github/workflows/deploy.yml` workflow deploys the site over HTTPS whenever you push to the `main` branch.

1. Create a **public** GitHub repository with the default branch named `main`.
2. In the repository, open **Settings → Pages** and choose **GitHub Actions** as the build and deployment source.
3. Push the contents of this folder to the repository root, including the `.github/workflows/deploy.yml` file.
4. When the workflow finishes successfully, GitHub shows the site URL in the workflow run and in **Settings → Pages**.
5. Open that HTTPS URL on your phone and choose **Add to Home Screen** / **Install**.

The app and its bundled images will be publicly accessible. Workout entries and skill progress remain in each browser's local storage; hosting does not sync them between devices.
