"""Local Qwen worker. Run through the existing tts python launcher."""
import fcntl
import hashlib
import importlib.metadata
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

import mlx.core as mx
import numpy as np
import soundfile as sf

from audio_job import MODELS, STYLE, VOICES, audio_stats, load, model_repo, release, synthesize, write_wav
from speech_timeline import ALIGNER, MODEL, infer_chunk, load_aligner, sha_file, write_json
from timeline_text import document_view, model_view

RATE = 24000
LANGUAGES = {"zh": "Chinese", "ja": "Japanese"}
VARIANT = "CustomVoice"
BATCH_SIZE = 4
REFERENCES = {}
TTS_REPO = model_repo(VARIANT)
PROFILE = {
    "contract": 1, "tts": [TTS_REPO, MODELS[TTS_REPO]["revision"]],
    "aligner": [ALIGNER, MODEL["revision"]],
    "runtime": {name: importlib.metadata.version(name) for name in ("mlx", "mlx-audio", "nagisa", "scipy")},
    "rate": RATE, "temperature": 0.9, "top_p": 1.0, "top_k": 50, "repetition_penalty": 1.05,
    "bitrate": "96k",
}


def configure_fixed_reference(directory, languages):
    global VARIANT, BATCH_SIZE
    for language in LANGUAGES:
        wav = directory / (language + ".wav")
        transcript = directory / (language + ".txt")
        if not wav.is_file() or not transcript.is_file():
            if language in languages:
                raise ValueError(f"Missing same-language WAV and transcript for {language}: {directory}")
            continue
        words = transcript.read_text(encoding="utf-8").strip()
        info = sf.info(wav)
        if not words or info.format != "WAV" or info.channels != 1 or info.frames <= 0:
            raise ValueError(f"Expected a mono WAV and nonempty verbatim transcript for {language}: {directory}")
        REFERENCES[language] = (wav.resolve(), words)
    VARIANT = "Base"
    BATCH_SIZE = 3
    repo = model_repo(VARIANT)
    PROFILE.update(
        variant=VARIANT, batchSize=BATCH_SIZE, seedAlgorithm="sha256-32",
        references={language: {"wavSha256": sha_file(wav), "text": text}
                    for language, (wav, text) in REFERENCES.items()},
        tts=[repo, MODELS[repo]["revision"]], temperature=0.35, top_p=0.85, top_k=20,
        repetition_penalty=1.5, serialCacheCompatible=True,
    )


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def cache_id(language, text):
    if REFERENCES:
        return digest([PROFILE, language, text])
    name = LANGUAGES[language]
    return digest([PROFILE, language, VOICES[name], STYLE[name], text])


def cache_record(directory, key, aligned=False):
    try:
        row = read(directory / f"{key}.json")
        if row["wave"] != sha_file(directory / f"{key}.wav"):
            return None
        if not aligned or row.get("units"):
            return row
    except (OSError, ValueError, KeyError):
        pass
    return None


def report(event, **fields):
    print(json.dumps({"event": event, **fields}, ensure_ascii=False), flush=True)


def acoustic_stats(samples, rate, text, codec_tokens, limit):
    stats = audio_stats(samples, rate)
    count = sum(c.isalnum() for c in text)
    if (rate != RATE or stats["rms_dbfs"] < -49 or stats["clip_fraction"] > 0.002
            or stats["longest_quiet_s"] > 3 or stats["quiet_fraction"] > 0.62
            or not max(0.18, count / 15) <= stats["audio_s"] <= max(5, count / 1.25 + 4)
            or codec_tokens >= limit - 1):
        raise ValueError(f"acoustic quality gate: {stats}, {count} characters, {codec_tokens}/{limit} codec tokens")
    return stats


def generate(clips, cache, failures, attempts, seed_offset=0):
    pending = [key for key in clips if not cache_record(cache, key)]
    if not pending:
        return
    model, details = load(VARIANT)
    report("tts_model", **details)
    for language, name in LANGUAGES.items():
        reference, transcript = REFERENCES.get(language, (None, None))
        keys = [key for key in pending if clips[key][0] == language]
        # Similar lengths limit padding in native batches.
        keys.sort(key=lambda key: len(clips[key][1]))
        for start in range(0, len(keys), BATCH_SIZE):
            group = keys[start:start + BATCH_SIZE]
            for attempt in range(attempts):
                todo = [key for key in group if not cache_record(cache, key)]
                batches = [todo] if attempt == 0 else [[key] for key in todo]
                for batch in filter(None, batches):
                    inputs = [clips[key][1] for key in batch]
                    began = time.monotonic()
                    limit = min(1100, max(120, 35 + 5 * max(map(len, inputs))))
                    mx.random.seed((int(batch[0][:8], 16) + attempt + seed_offset) % (2**32))
                    try:
                        for idx, result in synthesize(
                            model, inputs, variant=VARIANT, language=name, voice=None if reference else VOICES[name],
                            instruct=None if reference else STYLE[name], ref_audio=str(reference) if reference else None,
                            ref_text=transcript, max_tokens=limit,
                            **{key: PROFILE[key] for key in ("temperature", "top_p", "top_k", "repetition_penalty")},
                        ):
                            key = batch[idx]
                            audio = np.asarray(result.audio, dtype=np.float32).reshape(-1)
                            try:
                                stats = acoustic_stats(audio, result.sample_rate, inputs[idx], int(result.token_count), limit)
                                wave = cache / f"{key}.wav"
                                write_wav(wave, audio, RATE)
                                write_json(cache / f"{key}.json", {"wave": sha_file(wave), "acoustic": stats,
                                           "tts_s": round(time.monotonic() - began, 3), "codec_tokens": int(result.token_count)})
                                failures.pop(key, None)
                            except ValueError as exc:
                                failures[key] = {"stage": "tts", "error": str(exc)}
                            del result, audio
                    except Exception as exc:
                        for key in batch:
                            if not cache_record(cache, key):
                                failures[key] = {"stage": "tts", "error": str(exc)}
                    report("tts_batch", count=len(batch), seconds=round(time.monotonic() - began, 3),
                           failed=sum(not cache_record(cache, key) for key in batch), peak_bytes=mx.get_peak_memory())
                if all(cache_record(cache, key) for key in group):
                    break
    del model
    release()


def align(clips, cache, failures):
    pending = {key: row for key in clips if (row := cache_record(cache, key)) and not row.get("units")}
    if not pending:
        return
    began = time.monotonic()
    model = load_aligner()
    report("aligner_model", seconds=round(time.monotonic() - began, 3))
    for key, row in pending.items():
        began = time.monotonic()
        language, text = clips[key]
        try:
            samples, rate = sf.read(cache / f"{key}.wav", dtype="float32", always_2d=True)
            units = infer_chunk(model, samples, rate, model_view(document_view(text, False), []), LANGUAGES[language])
            previous = 0
            zero = 0
            for unit in units:
                begin = max(previous, min(len(samples), round(unit["model_start_s"] * rate)))
                end = max(begin, min(len(samples), round(unit["model_end_s"] * rate)))
                unit.update(start_sample=begin, end_sample=end)
                previous = end
                zero += begin == end
            if (not units or previous - units[0]["start_sample"] < max(1, len(samples) * 0.32)
                    or zero > max(2, len(units) * 0.23)
                    or max(unit["end_sample"] - unit["start_sample"] for unit in units) > 3 * rate):
                raise ValueError(f"alignment quality gate: {zero}/{len(units)} collapsed units or implausible span")
            row.update(units=units, zeroUnits=zero, align_s=round(time.monotonic() - began, 3))
            write_json(cache / f"{key}.json", row)
            failures.pop(key, None)
        except Exception as exc:
            failures[key] = {"stage": "alignment", "error": str(exc)}
    del model
    report("alignment", count=len(pending), peak_bytes=mx.get_peak_memory())
    release()


def version_dir(root, item):
    voice = LANGUAGES[item["language"]]
    settings = [PROFILE, item["planHash"]]
    if not REFERENCES:
        settings.extend((VOICES[voice], STYLE[voice]))
    version = digest(settings)
    return root / "versions" / item["key"] / item["language"] / version


def cue_span(part, units):
    matching = [unit for unit in units if unit["end"] > part["start"] and unit["start"] < part["end"] and unit["to"] > unit["from"]]
    if not matching:
        raise ValueError(f"Missing sentence alignment: {part}")
    return {**part, "from": matching[0]["from"], "to": matching[-1]["to"]}


def edition(root, item, cache, records):
    target = version_dir(root, item)
    target.mkdir(parents=True, exist_ok=True)
    language = item["language"]
    units = []
    cues = []
    paragraphs = []
    cursor = 0
    with sf.SoundFile(target / "audio.tmp.wav", mode="w", samplerate=RATE, channels=1, subtype="PCM_16") as output:
        for index, (segment, key, row) in enumerate(records):
            mapped = []
            for unit in row["units"]:
                start, end = unit["char_start"], unit["char_end"]
                mapped.append({"block": segment["block"], "paragraph": segment["paragraph"], "token": unit["model_text"],
                               "start": segment["mapping"][start][0], "end": segment["mapping"][end - 1][1],
                               "from": cursor + unit["start_sample"], "to": cursor + unit["end_sample"]})
            units.extend(mapped)
            for sentence in segment["sentences"]:
                cue = cue_span(sentence, mapped)
                if cues and cues[-1]["block"] == segment["block"] and cue["from"] < cues[-1]["to"]:
                    # Japanese tokenizer can straddle punctuation. Use one playable cue for that joint span.
                    cues[-1].update(end=cue["end"], to=cue["to"])
                else:
                    cues.append({**cue, "block": segment["block"], "paragraph": segment["paragraph"]})
            current = {"block": segment["block"], "paragraph": segment["paragraph"],
                       "start": segment["start"], "end": segment["end"], "from": mapped[0]["from"], "to": mapped[-1]["to"]}
            if paragraphs and (paragraphs[-1]["block"], paragraphs[-1]["paragraph"]) == (current["block"], current["paragraph"]):
                paragraphs[-1].update(end=current["end"], to=current["to"])
            else:
                paragraphs.append(current)
            with sf.SoundFile(cache / f"{key}.wav") as wav:
                for samples in wav.blocks(blocksize=16384, dtype="int16"):
                    output.write(samples)
                    cursor += len(samples)
            if index + 1 < len(records):
                gap = round(segment["gap"] * RATE)
                output.write(np.zeros(gap, dtype=np.int16))
                cursor += gap
    master = target / "audio.wav"
    (target / "audio.tmp.wav").replace(master)
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(master), "-c:a", "libmp3lame",
                    "-b:a", PROFILE["bitrate"], str(target / "audio.tmp.mp3")], check=True)
    (target / "audio.tmp.mp3").replace(target / "audio.mp3")
    write_json(target / "timeline.json", {"schema": 1, "key": item["key"], "language": language, "version": target.name,
               "contentHash": item["contentHash"], "blocks": item["blocks"], "audio": "audio.mp3",
               "sha256": sha_file(target / "audio.mp3"), "rate": RATE, "samples": cursor,
               "units": units, "cues": cues, "paragraphs": paragraphs})


def verify(root, item):
    target = version_dir(root, item)
    data = read(target / "timeline.json")
    if data["version"] != target.name or data["contentHash"] != item["contentHash"] or data["blocks"] != item["blocks"]:
        raise ValueError("Edition does not match the active body.")
    if data["sha256"] != sha_file(target / "audio.mp3"):
        raise ValueError("MP3 checksum differs from the timeline.")
    limits = {row["id"]: row["length"] for row in item["blocks"]}
    for field in ("cues", "units", "paragraphs"):
        prior = 0
        if not data[field]:
            raise ValueError(f"Missing {field}")
        for row in data[field]:
            if not (0 <= row["start"] < row["end"] <= limits[row["block"]]
                    and prior <= row["from"] <= row["to"] <= data["samples"]):
                raise ValueError(f"Invalid {field} range: {row}")
            prior = row["to"]
    if sf.info(target / "audio.wav").frames != data["samples"]:
        raise ValueError("Master length differs from the timeline.")
    decode = ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(target / "audio.mp3"),
              "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"]
    with subprocess.Popen(decode, stdout=subprocess.PIPE) as process:
        decoded_bytes = sum(len(chunk) for chunk in iter(lambda: process.stdout.read(1024 * 1024), b""))
        if process.wait() != 0:
            raise ValueError("FFmpeg could not decode the MP3.")
    if abs(decoded_bytes // 2 - data["samples"]) > RATE * 0.04:
        raise ValueError("Decoded MP3 length differs from the master by more than 40 ms.")
    return target, data


def run(command, plan, root):
    items = read(plan)["items"]
    cache = root / "cache"
    cache.mkdir(exist_ok=True)
    clips = {cache_id(item["language"], segment["spoken"]): (item["language"], segment["spoken"])
             for item in items for segment in item["segments"]}
    started = time.monotonic()
    run_id = str(time.time_ns())
    initial = {key for key in clips if cache_record(cache, key, aligned=True)}
    tts_hits = sum(cache_record(cache, key) is not None for key in clips)
    failures = {}
    if command in {"generate", "retry", "update"}:
        seed_offset = time.time_ns() % (2**32) if command == "retry" else 0
        report("start", command=command, clips=len(clips), reused=len(initial), ttsCacheHits=tts_hits, seedOffset=seed_offset)
        generate(clips, cache, failures, 3, seed_offset=seed_offset)
        align(clips, cache, failures)
        # A failed alignment gets a new inference. Keep valid cache entries intact.
        bad_alignment = [key for key, failure in failures.items() if failure["stage"] == "alignment"]
        for key in bad_alignment:
            (cache / f"{key}.json").unlink(missing_ok=True)
        if bad_alignment:
            subset = {key: clips[key] for key in bad_alignment}
            generate(subset, cache, failures, 2, seed_offset=seed_offset + 10007)
            align(subset, cache, failures)

    statuses = []
    for item in items:
        records = [(segment, cache_id(item["language"], segment["spoken"])) for segment in item["segments"]]
        quality = [(segment, key, cache_record(cache, key, aligned=True)) for segment, key in records]
        missing = [{"clip": key, "block": segment["block"], "start": segment["start"], **failures.get(key, {})}
                   for segment, key, row in quality if not row]
        reused = sum(key in initial for _, key in records)
        status = {"key": item["key"], "language": item["language"], "planHash": item["planHash"],
                  "contentHash": item["contentHash"], "version": version_dir(root, item).name,
                  "segments": len(records), "reused": reused, "missing": missing}
        try:
            if command in {"generate", "retry", "update"}:
                if missing:
                    raise ValueError("Unfinished segments. Use retry with the same selectors and output path.")
                try:
                    verify(root, item)
                except (OSError, ValueError, subprocess.CalledProcessError):
                    edition(root, item, cache, quality)
            target, data = verify(root, item)
            if command == "prepare":
                publication = root / "release"
                # Publish immutable bytes. A cache rebuild may produce different samples for the same plan.
                release_id = digest(data)
                editions = publication / "editions"
                editions.mkdir(parents=True, exist_ok=True)
                edition_path = editions / release_id
                player_data = {key: value for key, value in data.items() if key not in {"units", "paragraphs"}}
                player_data["version"] = release_id
                if not edition_path.exists():
                    stage = Path(tempfile.mkdtemp(prefix=".edition-", dir=editions))
                    try:
                        shutil.copyfile(target / "audio.mp3", stage / "audio.mp3")
                        write_json(stage / "timeline.json", {**data, "version": release_id})
                        write_json(stage / "player.json", player_data)
                        stage.rename(edition_path)
                    finally:
                        if stage.exists():
                            shutil.rmtree(stage)
                if (sha_file(edition_path / "audio.mp3") != data["sha256"]
                        or read(edition_path / "timeline.json") != {**data, "version": release_id}
                        or read(edition_path / "player.json") != player_data):
                    raise ValueError("Immutable release assets have changed on disk.")
                index = publication / "catalog" / item["key"] / (item["language"] + ".json")
                index.parent.mkdir(parents=True, exist_ok=True)
                write_json(index, {"schema": 1, "edition": release_id})
                status["releaseId"] = release_id
            status.update(status="checked", duration=data["samples"] / RATE, mp3Bytes=(target / "audio.mp3").stat().st_size,
                          cues=len(data["cues"]), units=len(data["units"]),
                          zeroUnits=sum(unit["from"] == unit["to"] for unit in data["units"]))
        except (OSError, ValueError, subprocess.CalledProcessError) as exc:
            status.update(status="failed", error=str(exc))
        statuses.append(status)
        state = root / "state" / item["key"] / (item["language"] + ".json")
        state.parent.mkdir(parents=True, exist_ok=True)
        write_json(state, status)
        report("item", **status)
    receipt = {"schema": 1, "id": run_id, "command": command, "profile": PROFILE, "plan": plan.name,
               "seconds": round(time.monotonic() - started, 3), "uniqueClips": len(clips),
               "cacheHits": len(initial), "ttsCacheHits": tts_hits, "items": statuses}
    runs = root / "runs"
    runs.mkdir(exist_ok=True)
    write_json(runs / (run_id + ".json"), receipt)
    write_json(root / "last-run.json", receipt)
    return int(any(row["status"] != "checked" for row in statuses))


if __name__ == "__main__":
    command, plan, root, *reference = sys.argv[1:]
    if command not in {"generate", "retry", "update", "check", "prepare"}:
        raise SystemExit("Unknown worker command")
    if reference:
        plan_languages = {item["language"] for item in read(Path(plan))["items"]}
        configure_fixed_reference(Path(reference[0]), plan_languages)
    with (Path(root) / ".production.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        raise SystemExit(run(command, Path(plan), Path(root)))
