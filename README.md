# Reactor Studio

Reactor Studio is an online teaching lab that runs locally in a browser. Students explore a Distek BIOne 1250 glass-vessel system and a Cytiva Xcellerex XDR-10 bag system through narrated introductions, simulated manufacturing runs and adaptive lessons. The design studio also supports camera level sensors, water thermostats and custom reactor designs.

## Run the lab

Install Node.js 22.13 or newer, then run these commands from the repository root.

```sh
cd reactor-studio
npm start
```

Open the address printed by the server. The manufacturing demos work before class enrollment. The README in the app directory explains how to set up a class, review a student's work and run the evaluations. [Classroom guide](reactor-studio/README.md)

With the server running, open the [Distek lessons](http://127.0.0.1:4176/reactors/distek/lessons) or the [Cytiva lessons](http://127.0.0.1:4176/reactors/cytiva/lessons). To build a distributable local classroom, run `npm run build:water` from `reactor-studio`. The output is in `dist/water`.

## Design and handoff

The specifications include the implementation brief, learning objectives, acceptance criteria and a workbench mockup. [Project handoff](specifications/REACTOR_STUDIO_HANDOFF.md) · [Coding agent brief](specifications/REACTOR_STUDIO_BUILD_PROMPT.md) · [Evaluation scenarios](specifications/reactor-studio-evals.json)
