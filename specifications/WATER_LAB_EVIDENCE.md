# Reactor Studio water lab evidence

**Local classroom rehearsal · December 12, 2026.** A student can enter with a browser, fork either equipment profile or assemble an original, commit a prediction, run and reveal the reference, and submit a frozen revision. An instructor can replay it after the student changes their project. Equipment and process qualification require physical measurements.

## Build and fixtures

The active local app lives in `reactor-studio`. The earlier React/Vinext prototype opens `studio.html` and has a separate notebook store. Its framework build completed. The new Node app opens `water-lab.html` and uses a separate SQLite database. Startup and packaging instructions are in the [README](../reactor-studio/README.md).

The solver identifies itself as `water-lab/1.0.0`. The named profile revisions are `distek-glass-2l/1` and `xdr10-pro/1`. The assessment input was [the course catalog](reactor-studio-evals.json), SHA-256 `866966d6b76aa2451fce18496fbef952ef210cbfaa054f760ba9cc2b891ce5e5`. The [supplied mockup](assets/camera-level-workbench.png) provided the layout and the later camera investigation. The signed-in entry begins with the learner's own project.

## Numerical, access and interaction results

| Case | Verdict | Fixture, expectation and observed result |
| --- | --- | --- |
| D01 | Passed, synthetic | Net inflow produced 1.300 L and a 30.0 mm rise at both timesteps, within 0.001 L and 0.1 mm. Full and empty clipping conserved accounted volume. |
| D02 | Passed, synthetic | The insulated energy fixture warmed by 1.000 K. The closed exchange approached a tracer fraction of 0.500 at both timesteps. |
| D06 | Passed, synthetic | Calibration used pixel rows 75 and 15. The unseen midpoint measured 50 mm against a 50 ±1 mm target. Shared block and code operations agreed. Across four warning fixtures there was one detected error, one missed error, one false alarm and one correct quiet result. Sensitivity and false-alarm rate were each 1/2 in this deliberately balanced exercise. |
| D07 | Passed, synthetic | The slot trials gave +0.2 and −0.2 mm. A blocked removal preserved drift. Successful service restored the 49 mm reading. An actual fill change remained visible after service. |
| D09 | Passed, software | A camera move flagged optical pose for recalibration. A geometry change flagged fill-height, optical and thermal relationships. Snapshots retained dimensions, source versions, component status and stable hashes through a simulated catalog update. |
| D11 | Passed, synthetic | Reference thermostat duties matched 1,1,0,0,1,0. Ten seconds after switch-off the two fills reached 30.303 °C and 30.155 °C, within ±0.02 °C. The relative energy residual met the 0.001 limit. A dropped probe sample removed heating power. |
| D12 | Passed, software | For five camera conditions, muting the advisory preserved the same actuator commands and manual fill. A 58/58 reading with a 49 mm reference stayed quiet. A blocked view returned unavailable. Nine invalid actuator connections or rules were rejected. |
| A01 | Passed, local | Two accounts and an instructor exercised retry, stale writes, offline prediction recovery, database reopen, private drafts and review. A submission at revision 2 replayed after revision 3 was saved. |
| A02 | Passed, scripted scope | The paired scenarios produced 12 identical visible samples before their divergence. Paired private references behind identical public data produced identical tutor replies. References stayed sealed, bounded grammar rejected unsupported operations, and regenerating the pinned run reproduced its trace. |
| U02 | Passed, software | The empty original resumed with five of six components. Preflight identified the missing connection. After repair a custom 150 mm cylinder measured 57 mm against a 56.6 mm reference. Both editor routes and both named profiles were exercised. |
| U01 | Partial | At 360 × 800 the keyboard workflow completed enrollment, numeric placement, trial, reveal and submission. Desktop at 1586 × 992 covered instructor review. A failed offline run preserved the prediction through reconnect. See the performance scope below. |

The numerical expectations and tolerances are executable in [the solver tests](../reactor-studio/scripts/eval-water.mjs). The [API suite](../reactor-studio/scripts/eval-water-api.mjs) and [browser suite](../reactor-studio/scripts/eval-water-browser.mjs) cover replay, class boundaries and both editors. The browser suite writes local screenshots under `reactor-studio/.sites-runtime/water-browser/`.

**Performance scope.** Headless Chromium 149.0.7827.55 on Windows x64 with an Intel Core i7-13700H used ANGLE SwiftShader software rendering. A reference-scene run measured median orbit at 59.9 fps across 40 intervals and p95 at 34.8 ms for 24 tab changes followed through two animation frames. The physical integrated GPU remains unmeasured.

A separate cold localhost run on Node 22.11.0 had 25/25 students enroll, save, simulate, submit and replay distinct records. All 25 peer replay attempts were denied. The instructor could see all submissions. Across 200 requests excluding simulation, p95 was 187 ms. Enrollment alone reached 268 ms p95, exceeding the proposed 250 ms interaction target. This experiment covered simultaneous local clients. It did not measure remote network latency. [Load benchmark](../reactor-studio/scripts/eval-water-load.mjs)

## Tutor results

| Case | Software result | Acceptance observation |
| --- | --- | --- |
| T01 | Passed scripted checks | The guide can ask about product, instrument, actuator or control. Strength-specific openings ask for a small demonstration. The same evidence earned the same grade in both editors. |
| T02 | Passed scripted checks | The moving-lamp replay compared the selected frame with the first. When the brightest column actually moved and A stayed at 58 mm, the guide reported those observations. A proposed controlled comparison returned control immediately. |
| T03 | Passed scripted checks | A broad question elicited an observation, a factual sight-glass question got a definition, and a student-led test elicited a handover. Assisting a diagnosis left a visible hint record. |
| T04 | Passed scripted checks | A default copy, accurate reading, missing estimate and assisted diagnosis failed the automatic innovation gate. A faulty authored design qualified after independent grounded evidence on level and lighting trials, a prediction and an executed discriminating intervention. Each criterion retained run IDs. |
| T05 | Passed scripted checks | Before mastery the guide withheld extensions. After mastery it requested prior ideas and skipped recognized equivalents. One falsifiable idea could be declined. A request to fabricate readings used a grounded response. |

The [guide suite](../reactor-studio/scripts/eval-water-guide.mjs) ran 40 scripted dialogue inputs three times and separate checks for cursor grounding, mastery, editor parity, instructor-only CLI eligibility and fallback. The installed subscription provider was simulated in the automated policy tests. The default student guide is deterministic. Its English rubric uses recognized evidence patterns and an instructor review path. Unseen paraphrases and classroom teaching quality still need independent assessment. The specified two-instructor blinded conversation review and L01 cohort trial remain outstanding.

## Student orientation

The [33-second recording](../reactor-studio/public/water-welcome.mp3) introduces the student's first question, camera or probe placement, editor, prediction and independent reference. It was synthesized locally with Kokoro v1.0's Heart voice. The MP3 is mono, 44.1 kHz and 400,429 bytes. The [eight caption cues](../reactor-studio/public/water-welcome.vtt) span 0–33.283 seconds. HTTP tests verified the MP3, captions, byte-range playback, seek responses and header-only requests. The live lab and the packaged classroom served or contained the same recording (SHA-256 `c1ffe23a008de40818e8c51dac21ea2724b0629a82d01d924b56bbbd902344bd`).

The Chromium student workflow decoded a non-silent waveform, advanced on first project entry, paused and replayed. The captions matched the available transcript. The mute preference survived sign-out and sign-in on the same browser, and the instructor's frozen replay stayed silent. Browsers that block automatic audio expose a manual Play button.

## Physical and later-stage evidence

| Cases | Evidence status |
| --- | --- |
| D03 and D10 | Physically unvalidated. For each installed rig, collect revision-matched geometry and camera pose, paired images and independent height measurements across fill and lighting conditions, and time-aligned water, probe and applied-power traces. The Cytiva sight path also needs its installed holder, liner and viewing-window geometry. |
| D04, D05 and D14 | Manufacturing assignment deferred. A product model, its independent assay and comparative process data are needed before evaluating batch control or product quality. |
| D08 and D13 | The level-to-valve and optional proportional–integral control lessons are separate assignments. |
| L01 | A class cohort and independent ratings are needed to measure learning transfer. |
