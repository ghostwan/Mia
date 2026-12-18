#!/usr/bin/env python3
"""Synthèse vocale locale de Mia (Piper ou Kokoro), lancée par l'hôte natif dans l'environnement Python de la
transcription. Tout tourne sur l'ordinateur : seuls les fichiers de voix sont téléchargés, une fois, à la demande.

Protocole : une requête JSON par ligne sur l'entrée standard, une réponse JSON par ligne sur la sortie.
  {"op": "speak", "id", "engine": "piper"|"kokoro", "voice", "lang", "text", "speed"} -> {"id", "wav": base64}
  {"op": "download", "id", "engine", "voice"}  -> {"status": "…"}… puis {"id", "ok": true}
  {"op": "installed", "id"}                    -> {"id", "voices": {"piper": [...], "kokoro": bool}}
  Erreur : {"id", "error": "message"}.
Paquets Python (piper-tts, kokoro-onnx) : installés à la première utilisation, par uv s'il est là, sinon pip.
"""
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import wave
from pathlib import Path

ROOT = Path(os.environ.get("MIA_VOICES_DIR") or (Path(os.environ.get("LOCALAPPDATA", "")) / "Mia" / "voix" if os.name == "nt" else Path.home() / ".cache" / "mia" / "voix"))
PIPER_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
KOKORO_BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
KOKORO_FILES = ("kokoro-v1.0.onnx", "voices-v1.0.bin")
PACKAGES = {"piper": ("piper", "piper-tts"), "kokoro": ("kokoro_onnx", "kokoro-onnx")}


def out(message):
    sys.stdout.write(json.dumps(message, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def status(text):
    out({"status": text})


def ensure_package(engine):
    module, package = PACKAGES[engine]
    try:
        __import__(module)
        return
    except ImportError:
        pass
    status(f"Installation du moteur de voix {engine} (une seule fois)…")
    uv = shutil.which("uv") or next((str(p) for p in [Path.home() / ".local" / "bin" / "uv", Path(sys.executable).parent / "uv"] if p.exists()), None)
    cmd = [uv, "pip", "install", "--quiet", "--python", sys.executable, package] if uv else [sys.executable, "-m", "pip", "install", "--quiet", package]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"installation de {package} impossible : {(result.stderr or result.stdout).strip()[-300:]}")
    __import__(module)


def fetch(url, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url, timeout=60) as response, open(part, "wb") as f:
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        last = -1
        while chunk := response.read(1 << 20):
            f.write(chunk)
            done += len(chunk)
            pct = int(done * 100 / total) if total else -1
            if pct >= 0 and pct // 10 != last:
                last = pct // 10
                status(f"Téléchargement de la voix : {pct} %")
    part.replace(dest)


def piper_path(voice):
    """« fr_FR-siwis-medium » -> fichiers du dépôt rhasspy/piper-voices (fr/fr_FR/siwis/medium/…)."""
    lang, name, quality = voice.split("-", 2)
    rel = f"{lang.split('_')[0]}/{lang}/{name}/{quality}/{voice}.onnx"
    return ROOT / "piper" / f"{voice}.onnx", f"{PIPER_BASE}/{rel}"


def download(engine, voice):
    ensure_package(engine)
    if engine == "piper":
        model, url = piper_path(voice)
        for path, link in ((model, url), (model.with_suffix(".onnx.json"), url + ".json")):
            if not path.exists():
                fetch(link, path)
    else:
        for name in KOKORO_FILES:
            path = ROOT / "kokoro" / name
            if not path.exists():
                fetch(f"{KOKORO_BASE}/{name}", path)


def installed():
    piper = sorted(p.stem for p in (ROOT / "piper").glob("*.onnx")) if (ROOT / "piper").exists() else []
    return {"piper": piper, "kokoro": all((ROOT / "kokoro" / n).exists() for n in KOKORO_FILES)}


_loaded = {}


def wav_bytes(samples, rate):
    import numpy as np
    pcm = (np.clip(np.asarray(samples, dtype=np.float32), -1, 1) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def speak(engine, voice, lang, text, speed):
    if engine == "piper":
        model, _ = piper_path(voice)
        if not model.exists():
            download("piper", voice)
        key = ("piper", voice)
        if key not in _loaded:
            ensure_package("piper")
            from piper import PiperVoice
            _loaded[key] = PiperVoice.load(str(model))
        piper_voice = _loaded[key]
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            try:
                from piper import SynthesisConfig
                piper_voice.synthesize_wav(text, w, syn_config=SynthesisConfig(length_scale=1 / max(0.5, speed)))
            except ImportError:
                piper_voice.synthesize_wav(text, w)
        return buf.getvalue()
    if not installed()["kokoro"]:
        download("kokoro", voice)
    if "kokoro" not in _loaded:
        ensure_package("kokoro")
        from kokoro_onnx import Kokoro
        _loaded["kokoro"] = Kokoro(str(ROOT / "kokoro" / KOKORO_FILES[0]), str(ROOT / "kokoro" / KOKORO_FILES[1]))
    samples, rate = _loaded["kokoro"].create(text, voice=voice, speed=speed, lang=lang)
    return wav_bytes(samples, rate)


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    request = {}
    try:
        request = json.loads(line)
        op = request.get("op")
        if op == "speak":
            data = speak(request["engine"], request["voice"], request.get("lang") or "fr-fr", request["text"], float(request.get("speed") or 1))
            out({"id": request.get("id"), "wav": base64.b64encode(data).decode("ascii")})
        elif op == "download":
            download(request["engine"], request["voice"])
            out({"id": request.get("id"), "ok": True})
        elif op == "installed":
            out({"id": request.get("id"), "voices": installed()})
        else:
            out({"id": request.get("id"), "error": f"opération inconnue : {op}"})
    except Exception as error:  # une requête ratée n'arrête pas le moteur
        out({"id": request.get("id"), "error": str(error)})
