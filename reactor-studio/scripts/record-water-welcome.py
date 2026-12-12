"""Record the lab welcome, device guides, or introductory film narration using local Kokoro."""
import argparse
import json
import re
import subprocess
import wave
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from kokoro_onnx import Kokoro


PROJECT = Path(__file__).resolve().parents[1]
PUBLIC = PROJECT / "public"


class WelcomeTranscript(HTMLParser):
    """Read the visible transcript, with one line per caption cue."""

    def __init__(self):
        super().__init__()
        self.in_transcript = False
        self.in_paragraph = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag == "details" and dict(attrs).get("id") == "orientation-transcript":
            self.in_transcript = True
        if tag == "p" and self.in_transcript:
            self.in_paragraph = True

    def handle_endtag(self, tag):
        if tag == "p":
            self.in_paragraph = False
        if tag == "details":
            self.in_transcript = False

    def handle_data(self, data):
        if self.in_paragraph:
            self.text.append(data)


def cue_time(samples, rate):
    minutes, ms = divmod(round(samples * 1000 / rate), 60000)
    hours, minutes = divmod(minutes, 60)
    seconds, ms = divmod(ms, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02}.{ms:03}"


def welcome_lines():
    transcript = WelcomeTranscript()
    transcript.feed((PUBLIC / "water-lab.html").read_text(encoding="utf-8"))
    cues = [line.strip() for line in "".join(transcript.text).splitlines() if line.strip()]
    if not cues:
        raise ValueError("Missing student orientation transcript")
    return cues


def spoken_sentence(model, voice, text):
    audio, rate = model.create(text, voice=voice, lang="en-us", speed=0.90)
    if not audio.size or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.001:
        raise ValueError(f"Missing speech for {text!r}")
    return audio, rate


def synthesize(model, voice, cues):
    parts = []
    captions = ["WEBVTT", ""]
    position = 0
    sample_rate = None
    for index, cue in enumerate(cues):
        audio, rate = spoken_sentence(model, voice, cue)
        if sample_rate is not None and rate != sample_rate:
            raise ValueError("The voice changed sample rate between cues")
        sample_rate = rate
        start = position
        parts.append(audio)
        position += audio.size
        if index < len(cues) - 1:
            # Give the learner a little longer to consider the reflective question.
            pause = round(rate * (0.55 if cue.endswith("?") else 0.30))
            parts.append(np.zeros(pause, dtype=np.float32))
            position += pause
        captions.extend([f"{cue_time(start, rate)} --> {cue_time(position, rate)}", cue, ""])

    return np.concatenate(parts).astype("<f4"), sample_rate, captions


def encode_mp3(path, audio, sample_rate, voice, title):
    subprocess.run([
        "ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(sample_rate),
        "-ac", "1", "-i", "pipe:0", "-af", "loudnorm=I=-17:TP=-1.5:LRA=7",
        "-ar", "44100", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "96k",
        "-metadata", f"title={title}", "-metadata", f"comment=Kokoro v1.0, voice {voice}", str(path)
    ], input=audio.tobytes(), check=True)


def write_narration_wav(path, audio, rate):
    # A constant gain preserves both natural dynamics and exact cue timing.
    meter = subprocess.run([
        "ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(rate), "-ac", "1",
        "-i", "pipe:0", "-af", "loudnorm=I=-17:TP=-1.5:LRA=7:print_format=json",
        "-f", "null", "-",
    ], input=audio.tobytes(), capture_output=True, check=True)
    start, end = meter.stderr.rindex(b"{"), meter.stderr.rindex(b"}")
    stats = json.loads(meter.stderr[start:end + 1])
    gain_db = min(-17 - float(stats["input_i"]), -1.5 - float(stats["input_tp"]))
    samples = np.rint(np.clip(audio * 10 ** (gain_db / 20), -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(samples.tobytes())


def record_intro_scenes(model, voice, device):
    script = PUBLIC / "media" / "intros" / f"{device}-intro.json"
    folder = PROJECT / ".sites-runtime" / "process-intros" / device
    folder.mkdir(exist_ok=True, parents=True)
    scenes = json.loads(script.read_text(encoding="utf-8"))["scenes"]
    with TemporaryDirectory(dir=folder) as temp:
        for index, scene in enumerate(scenes, start=1):
            parts, captions = [], []
            cursor = 0
            sample_rate = None
            for sentence in re.split(r"(?<=[.!?])\s+", scene["narration"].strip()):
                spoken = sentence.replace("BIOne", "Bio One").replace("Cytiva", "Sigh Tee Vuh")
                audio, rate = spoken_sentence(model, voice, spoken)
                if sample_rate is not None and sample_rate != rate:
                    raise ValueError("The voice changed sample rate between cues")
                sample_rate = rate
                lead = round(rate * (0.30 if parts else 0.24))
                parts.extend([np.zeros(lead, dtype=np.float32), audio])
                cursor += lead
                start = cursor
                cursor += len(audio)
                captions.append({"start": round(start / rate, 5), "end": round(cursor / rate, 5), "text": sentence})
            parts.append(np.zeros(round(rate * 0.38), dtype=np.float32))
            audio = np.concatenate(parts).astype("<f4")
            stem = Path(temp) / f"{index:02d}"
            write_narration_wav(stem.with_suffix(".wav"), audio, rate)
            timing = {"duration": len(audio) / rate, "captions": captions}
            stem.with_suffix(".json").write_text(json.dumps(timing, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"{device} scene {index}: {timing['duration']:.2f} s with {voice}", flush=True)
        for file in Path(temp).iterdir():
            file.replace(folder / file.name)


def record(model_dir, voice, guide):
    model = Kokoro(str(model_dir / "kokoro-v1.0.int8.onnx"), str(model_dir / "voices-v1.0.bin"))
    if guide.endswith("-intro"):
        record_intro_scenes(model, voice, guide.removesuffix("-intro"))
        return
    with TemporaryDirectory(dir=PUBLIC, prefix="voice-render-") as temp:
        directory = Path(temp)
        if guide.endswith("-questions"):
            device = guide.removesuffix("-questions")
            source = subprocess.check_output([
                "node", "--input-type=module", "-e",
                "import {introChecks} from './public/water-intro-check.js';"
                "console.log(JSON.stringify(introChecks[process.argv[1]].questions.map(q => q.prompt)));", device
            ], cwd=PROJECT, encoding="utf-8")
            audio, rate, _ = synthesize(model, voice, json.loads(source))
            mp3 = directory / f"{guide}.mp3"
            encode_mp3(mp3, audio, rate, voice, "Questions after the introduction")
            mp3.replace(PUBLIC / "media" / "intros" / mp3.name)
            print(f"{guide}: {len(audio) / rate:.2f} s with {voice}", flush=True)
            return
        if guide in ("distek", "cytiva"):
            # Read the same ES module as the interactive guide and its transcript.
            source = subprocess.check_output([
                "node", "--input-type=module", "-e",
                "const device = process.argv[1];"
                "const guide = await import('./public/water-' + device + '-cues.js');"
                "process.stdout.write(JSON.stringify(guide[device + 'Cues']));", guide
            ], cwd=PROJECT, encoding="utf-8")
            for key, cue in json.loads(source).items():
                sentences = re.split(r"(?<=[.!?])\s+", cue["text"])
                audio, rate, _ = synthesize(model, voice, sentences)
                mp3 = directory / f"water-{guide}-{key}.mp3"
                encode_mp3(mp3, audio, rate, voice, cue["title"])
                print(f"{key}: {len(audio) / rate:.2f} s with {voice}", flush=True)
            for mp3 in directory.glob(f"water-{guide}-*.mp3"):
                mp3.replace(PUBLIC / mp3.name)
            return

        audio, rate, captions = synthesize(model, voice, welcome_lines())
        mp3 = directory / "water-welcome.mp3"
        vtt = directory / "water-welcome.vtt"
        encode_mp3(mp3, audio, rate, voice, "Welcome to Reactor Studio")
        vtt.write_text("\n".join(captions) + "\n", encoding="utf-8")
        mp3.replace(PUBLIC / mp3.name)
        vtt.replace(PUBLIC / vtt.name)
    print(f"Rendered {len(audio) / rate:.2f} s with {voice}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, default=PROJECT / ".sites-runtime" / "welcome-voice")
    parser.add_argument("--voice", default="af_heart")
    parser.add_argument("--guide", choices=("welcome", "distek", "cytiva", "distek-intro", "cytiva-intro", "distek-questions", "cytiva-questions"), default="welcome")
    args = parser.parse_args()
    record(args.model_dir, args.voice, args.guide)
