# Training Log

A mobile-first, installable PWA for logging workouts and exploring calisthenics skill progressions. Supabase Auth provides email/password and Google sign-in; private workouts and training progress sync to the signed-in account. IndexedDB keeps an account-scoped offline copy and syncs it when connectivity returns.

The app focuses on calisthenics and running. The home page summarizes weekly training, recorded achievements, the last six weeks of training time, and the next steps in tracked skills. Use the bottom navigation to open the workout logger, recent training history, skill progressions, or exercise library.

Choose a planned home, park, mobility, or running session to see its targets. Calisthenics sessions let you record reps or seconds per exercise. On mobile, each set uses a native number picker starting at its target, with values from zero to 150% of the target in steps of one; desktop keeps a numeric input. The next session shows the previous result beside today's target. Marking an exercise done only moves it to the completed-exercises section; it does not fill sets or count as goal achievement. The estimated remaining time recalculates when exercises are marked done, using 3 seconds per rep (the upper end of a rep range), prescribed hold durations, doubled work time for unilateral exercises, and rest after every set (including the last): the midpoint of rest ranges, or 2 minutes when no rest is listed. Weighted dips, weighted pull-ups, and Bulgarian split squats have editable load fields; after meeting the target, the recap suggests a 1 kg increase for you to approve or decline, with pull-ups and split squats capped at the plan's 20 kg target. The starting loads are +15 kg for dips, +10 kg for pull-ups, and 10 kg per dumbbell for split squats. For non-weight progressions, two consecutive logged sessions meeting the goal unlock the next step in the workout. Plan-defined progression instructions are shown as written; skill-linked exercises without a plan progression use the next target from `calisthenics_skills.json`. Exercises without either source get no invented next step. Saved workout history shows targets, logged sets, and load.

The app shows a short loading screen only the first time it is opened in a browser; later page visits open directly. The dedicated workout logger records calisthenics and running sessions. The first time you open it, the app asks you to confirm or adjust the seeded starting levels for front lever, handstand, and L-sit, then review prerequisites for the selected first session. Progression-step confirmations, prerequisite answers, and workout records are stored in this browser. `skill-progression-seed.json` contains only skill IDs, starting step indexes, and confirmation flags. The supplied `progress_tracking.json` is also included as a public static seed and contains `birth_year` and `bodyweight_kg`; anyone who can access a deployed copy of the app can download that file. Ongoing changes are stored locally in the browser and do not sync across devices.

The **Skill Progressions** page is based on `skills-data.json`, a copy of the supplied skill guide. It includes all 37 skills, their prerequisites, muscles, and ordered progression steps, plus original vector movement illustrations. Search by exercise, muscle, or prerequisite, or filter by tier. The workout suggestions use the separate `calisthenics_skills.json` ladder data and do not replace the skill guide.

The **Exercise Library** uses the 334-entry `exercise_library.json` catalog plus `training_plan.json` and `progressions.json`. It includes target muscles, equipment, tendon stress and progression steps, with filters for difficulty, muscle group, location and equipment. The visual 1–10 scale runs from easier movements to the hardest ones. The first workout asks you to review mapped skill prerequisites. After saving a planned session, the recap shows estimated target muscle volume and progression suggestions. Suggested steps are applied only after explicit approval; choosing “stay here” leaves the current step in place. Workout and progression records are stored in this browser using `progress_tracking.json` as the initial data shape.

Workout plans can be customized locally: change exercise targets, reorder or remove movements, or add an exercise from the catalog. In-progress workout drafts recover after reopening the logger. Saved sessions can be edited in history, including their recorded sets. The home page plots weekly training minutes across the last six weeks. The first signed-in account on a device imports existing local workout and progress data; subsequent accounts use separate local caches.

The skill cards use the supplied photos where they show the skill or a related progression. The uploaded files are stored locally, optimized for the web, and precached for offline use; unmatched skills retain their original vector illustration.

Open any skill card for its profile: a front-and-back muscle map, estimated strength/flexibility focus, related prerequisite skills, the full progression path, and your own progress tracker. Check off prerequisites, mark skills you can perform, record when you achieved them, and keep a dated history of seconds or reps.

## Run locally

From this directory, start the live-reload server:

```sh
python3 dev_server.py --port 8002
```

Open `http://localhost:8002/?dev=1` for live preview. The page reloads when a project file changes, bypasses the service-worker cache, and keeps preview mode on in-app links. To preview normal installed-PWA behavior instead, start `python3 -m http.server 8000` and open `http://localhost:8000/`. A web server is required; opening `index.html` directly will not register the service worker.

## Install on a phone

Deploy these files to a static host over HTTPS, then open the site in the phone's browser and use its **Add to Home Screen** / **Install** action. The service worker caches the app shell for offline use after the first visit.

Signed-in workouts and skill progress are protected by Supabase Row Level Security. The static app files and bundled exercise catalogs remain publicly accessible; only account records are private. Clearing browser site data removes the offline copy, while synced records remain in Supabase.

## Publish with GitHub Pages

The `.github/workflows/deploy.yml` workflow deploys the site over HTTPS whenever you push to the `main` branch.

1. Create a **public** GitHub repository with the default branch named `main`.
2. In the repository, open **Settings → Pages** and choose **GitHub Actions** as the build and deployment source.
3. Push the contents of this folder to the repository root, including the `.github/workflows/deploy.yml` file.
4. When the workflow finishes successfully, GitHub shows the site URL in the workflow run and in **Settings → Pages**.
5. Open that HTTPS URL on your phone and choose **Add to Home Screen** / **Install**.

## Supabase setup

The public project URL and publishable key are configured in `supabase-config.js`; never put a `service_role` key in this static app. The app expects the existing `workouts` and `user_training_state` tables, with owner-only RLS policies. Run `supabase/migrations/20261211000000_training_log_uniqueness.sql` once in the Supabase SQL Editor to enable conflict-safe upserts on `(user_id, client_id)` and `user_id`. If the index creation reports duplicate rows, inspect and resolve those duplicates before rerunning it.

In Supabase Authentication settings, allow the production Pages URL and local URLs such as `http://localhost:8002/*` as redirect URLs. Configure Google as an enabled OAuth provider. Email verification and password recovery links return to the current app page.

The app and its bundled catalogs/images are public. Workout records and progress sync only through the signed-in Supabase account, subject to your table's RLS policies.
