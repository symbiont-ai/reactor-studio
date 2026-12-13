# Reactor Studio

Reactor Studio is a browser lab. Students can first explore what two bioreactors manufacture, then design and test a camera level sensor or a water thermostat. They can modify a Distek BIOne 1250 glass-vessel profile, modify a Cytiva Xcellerex XDR-10 bag profile, or assemble an original device. Both instrument paths use the same simulated vessel and clock.

## Run the classroom

Use Node.js 22.13 or newer with SQLite support. From this directory run

```sh
npm start
```

Open [the water lab](http://127.0.0.1:4176). Choose **Join class**, create a student username and password, and use the student code printed by the server. The default student code is `LAB`. For instructor review, create a second account in another browser profile with the separate instructor code printed at startup. Existing accounts can sign in after a restart.

`npm run dev` starts the same local lab. The browser runtime and local server use native modules and Node built-ins. They run without a dependency install or external services. The local server binds to loopback.

## Online classroom

Students can use the Distek and Cytiva demonstrations and lessons as guests. The lesson notebook saves their progress in the browser they use for class. Students who want to save an instrument design or submit a water-lab trial can join the hosted classroom with the student enrollment code `LAB`. [Open Reactor Studio](https://reactor-studio.ilknur-icke.workers.dev/)

The online classroom serves the lesson assets through Cloudflare Workers and stores accounts, design revisions and submissions in a SQLite-backed Durable Object. To deploy from this directory, install the locked dependencies, sign in to the intended Cloudflare account with Wrangler, then run `npm run deploy:classroom`. Wrangler builds the classroom assets and applies the Durable Object migration in `wrangler.classroom.jsonc`. Configure instructor enrollment through the Worker secret `WATER_LAB_INSTRUCTOR_CODE`.

## Start with manufacturing

Open either demonstration before joining the class. Play or scrub the run, sample the liquid, and decide when to collect the batch or stop collection. Restart to compare your decision with the full run.

| Demonstration | What to watch |
| --- | --- |
| [Distek BIOne 1250, 2 L glass](http://127.0.0.1:4176/reactors/distek) | In this fed-batch example, cells release a reference protein into the medium. Sample the reactor and watch its inventory transfer to the receiver at harvest. |
| [Cytiva Xcellerex XDR-10, 10 L bag](http://127.0.0.1:4176/reactors/cytiva) | In this perfusion example, a filter retains producer cells. Sample the pooled antibody harvest and compare what has been collected with what remains in the bag. |

Both cases use synthetic trajectories, normalized run progress and arbitrary product units. The source notes inside each demo identify the published application and the assumptions made for the teaching example.

Each demonstration opens with an optional narrated film for first-time students. [Making a reference protein](public/media/intros/distek-intro.mp4) follows a protein from the producer cell to a harvested batch and explains why a lab needs a known sample. [Collecting a monoclonal antibody](public/media/intros/cytiva-intro.mp4) follows a cell and an antibody through the external filter and explains what a sample from the collection bag represents. Both films have English captions and a readable transcript in the app.

Choose **Start guided run** in either demo to hear the water lab’s Heart voice. Distek pauses when feeding begins for a vessel sample. Cytiva pauses when the first liquid reaches the harvest bag and invites a sample of the pooled liquid. Both guides pause later for a collection decision. **Sample history** keeps each concentration with the volume at the time it was measured. Students can continue, stop early, replay a passage, or read the transcript. **Play run** starts the independent version.

After each film, the guide asks two optional questions about that device. Students who read the transcript can open **Answer the guide’s questions** directly. The first lesson offers an independent investigation when both ideas are understood, a prompt about the missed idea when one needs practice, or two prompts to work through when both need practice. Students can skip the questions for the standard lesson, retry them, or change the amount of help during the investigation. The lesson still requires observations from the workbench to earn credit.

Each guide has five recorded passages. To regenerate a guide with the local voice installation described below, run `powershell -File scripts/record-water-welcome.ps1 -Guide cytiva` or `python scripts/record-water-welcome.py --guide cytiva`, substituting `distek` for the glass vessel. [Cytiva transcript](public/water-cytiva-cues.js) · [Distek transcript](public/water-distek-cues.js)

To update an introduction, edit the device's transcript in `public/media/intros`. Record the scene narration with `powershell -File scripts/record-water-welcome.ps1 -Guide distek-intro`, then render the film, captions, chapter times and poster with `python scripts/render-process-intros.py distek` using Pillow and FFmpeg. Substitute `cytiva-intro` and `cytiva` for the antibody film. The finished videos play locally without the recording tools.

## Follow a device’s lessons

Each device has six lessons, with two each for novice, intermediate and advanced students. Choose a lesson at your level, perform its investigation in the demo, capture observations and check your answer. The Distek path follows the sampling and transfer of a single batch. The Cytiva path follows the cell-return loop, pooled harvest and antibody still in the reactor. [Distek lessons](http://127.0.0.1:4176/reactors/distek/lessons) · [Cytiva lessons](http://127.0.0.1:4176/reactors/cytiva/lessons)

During each lesson, an unsuccessful check brings up a question about the workbench evidence. A different unsuccessful attempt or **Ask for another hint** offers more specific help. **Let me try** pauses coaching on that lesson. When the student explains a result with qualifying observations, the guide steps back and lets them choose a next question. For a calculation, students can earn lesson credit and then explain the number by citing their saved observation and interpreting it. Open-ended extensions appear once the explanation is supported. The next lesson on that device starts with the most recent guidance the student’s work supports.

For the Distek final investigation, record your question and predict whether the later transfer will collect more, fewer or the same number of protein units. Sample each batch and capture the receiver after each transfer. Cite the two displayed amounts, calculate their difference and decide whether they support your original prediction. A prediction the evidence overturns can earn full credit. Students returning to an older Distek capstone can review their saved work and earn credit under the revised rubric with two fresh runs.

For the Cytiva final investigation, set a collection target and predict which stops will reach it. Use the readings from two runs to choose a stop and judge your prediction. The browser saves lesson work separately for each reactor. Signed-in classroom accounts and guest work have separate local progress. Return with the same browser profile and account to resume.

## Design an algae sensor and control the lights

[Watch the narrated design walkthrough](https://reactor-studio.ilknur-icke.workers.dev/reactors/algae#walkthrough) or start the lab on your own. The optional video runs for 2 minutes 12 seconds and includes English captions and 13 chapters. You can return to any chapter without changing your notebook.

Open the [algae photobioreactor](http://127.0.0.1:4176/reactors/algae) as a guest or signed-in student. Use Blocks or Code to set the panel depth and detector height. Record a baseline, then predict the effect of dimming the LEDs and changing the algae sample separately. Check the sensor against each independent dry-mass measurement. Explain the discrepancy to unlock a second detector, then repeat the tests to verify the new design.

Lighting control uses the verified sensor’s previous estimate to set the next hour of light. Compare two rules under a 60 Wh budget, including at least one run in which the sensor actually switches the lamp. Replay any recorded run to inspect individual decisions. Choose a rule that provides light for all 12 hours and compare final biomass with your alternative. A prediction that the data overturn can earn full credit. Progress is stored in this browser separately for each account, guest session identity, panel depth and detector position.

The model uses simulated light attenuation and a simplified light-dependent growth response. All calibration and growth values are synthetic.

## Try the camera investigation

1. Start a Distek camera project. Choose Blocks or Code and pick a feature and a horizontal position for your first region.
2. Open **Experiment**, enter a prediction and run a trial. Inspect a frame with the marks on and off, then reveal the independent sight-glass reading.
3. Revise the design to compare two regions. A practice run with a moving light lets you test a case where the two estimates agree and the warning stays quiet. Scrub the replay and ask the guide about the frame you are viewing.
4. Use **Assembly** to vary the camera position, mount or calibration. Run another test and use the notebook to compare the results. Submit an explanation with the run.
5. Sign in as the class instructor to replay the submitted design, readings and notebook evidence. Students can keep revising their own projects.

The temperature path exposes probe samples, heater duty and applied power. The reference camera is advisory. Both tracks support removable-mount fit checks, service trials and manual changes to the fill.

On the first student project, a recorded orientation introduces the workbench, editors, prediction and replay. Students can play it manually if their browser requires a click. The lab serves the finished recording and caption track locally. Playback, mute, replay and the full transcript are available in the workbench. [Listen to the welcome](public/water-welcome.mp3)

The recording uses Kokoro v1.0 with its US English Heart voice (`af_heart`). To revise it, edit the transcript in `public/water-lab.html`. Each source line in the transcript paragraph supplies one spoken passage and its caption. The recording script derives the caption timings from the generated audio.

To rerecord on Windows, place `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin` from the upstream release in `.sites-runtime/welcome-voice/`. Install `kokoro-onnx==0.6.1` into a Python 3.11 virtual environment under that directory named `venv`, and put FFmpeg on the command path. Run `powershell -File scripts/record-water-welcome.ps1` from the project directory. The equivalent cross-platform command from that environment is `python scripts/record-water-welcome.py`. [Model files](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) · [Recording script](scripts/record-water-welcome.py)

## Technology and operation

| Part | Implementation |
| --- | --- |
| Workbench | Native WebGL with parametric meshes, orbit and numeric placement. A Canvas 2D schematic is available when WebGL is unavailable. |
| Browser UI | HTML, CSS and JavaScript modules. Canvas presents the optical frame, feature overlay and temperature trace. |
| Simulation | Deterministic JavaScript solver on Node.js. Volume and heat balances, separate wall and water temperatures, probe lag, inert-water camera pixels and a bounded thermostat. The default solver step is 0.25 s with 1 s samples. |
| Editors | Visual parameter blocks and a restricted instrument language compile to the same measurement or heater rule. |
| Classroom | Cookie sessions and SQLite. The local Node server keeps classroom records on the host computer. The online Worker keeps its own classroom records in durable storage. |
| Guide | Evidence-based rules choose prompts, facts, hints or independent work. Instructor review supports natural-language answers the automatic rubric misses. An optional local Codex CLI can select between reviewed open prompts during instructor rehearsal. |

The equipment profiles use reference dimensions and synthetic optical and thermal parameters. Independent physical calibration and validation against manufacturing process measurements are later milestones.

The source checkout stores the SQLite file under `.sites-runtime/water-lab.sqlite`. Set `WATER_LAB_DB` to choose another location. Set `WATER_LAB_PORT` to change the port. The server reads `WATER_LAB_CLASS_CODE` and `WATER_LAB_INSTRUCTOR_CODE` for custom enrollment codes. The default instructor enrollment code rotates each time the server starts.

For a personal instructor rehearsal, set `WATER_GUIDE=cli` in the server environment and start it with a locally signed-in Codex CLI. Eligible requests send topic labels for a reviewed prompt choice. If the CLI is unavailable, the lab uses its local guide. Student accounts always use the local guide. Switching the guide provider cannot release references or grant mastery.

## Verification and packaging

```sh
npm run eval:water
npm run eval:load
npm run eval:browser
npm run eval:manufacturing
npm run eval:algae
npm run eval:algae:browser
npm run eval:manufacturing:browser
npm run eval:lessons
npm run eval:lessons:browser
npm run build:water
```

The numerical, guide and API checks use local fixtures and isolated test databases. The load script runs 25 simulated students. For the browser suite install Playwright and Chromium or point `PLAYWRIGHT_MODULE` at an existing Playwright entry module. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` when using a separately installed Chromium. Browser screenshots are written to `.sites-runtime/water-browser/`.

`npm run build:water` creates a self-contained local Node app in `dist/water`. Run `npm start` there to open the packaged classroom. Its default database is `.reactor-studio/water-lab.sqlite` under the current user's home directory, outside the build output. Point `WATER_LAB_DB` at the source checkout database to open the same classroom.

The earlier Sites prototype remains in the React, TypeScript and Vinext app. `npm run install:ci` installs its dependencies. `npm run dev:prototype` starts it in development. `npm run build` builds both the prototype Worker and the local lab. `npm run start:prototype` runs the built Worker and its original notebook.
