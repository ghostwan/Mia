#!/usr/bin/env python3
"""Transcription locale pour Mia : un modèle de reconnaissance vocale chargé une fois,
puis une demande par ligne JSON sur l'entrée standard.

  entrée : {"id": "...", "wav": "<WAV 16 kHz mono en base64>", "language": "fr", "voice": true}
  sortie : {"id": "...", "text": "...", "emb": [...]}  ou  {"id": "...", "error": "..."}

Avec "voice", la réponse porte aussi l'empreinte vocale du morceau (256 nombres, modèle WeSpeaker
ResNet34) : elle sert à reconnaître qui parle et ne quitte pas la machine.

Le modèle par défaut est Parakeet TDT 0.6b v3 de NVIDIA (25 langues européennes, détection
automatique), exécuté sur le processeur par onnx-asr. L'audio n'est jamais écrit sur le disque.
"""
import base64
import io
import json
import os
import sys
import wave

MODEL = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else "nemo-parakeet-tdt-0.6b-v3"
ONLINE = os.environ.get("MIA_ASR_ONLINE") == "1"
# Premier essai sans réseau : une fois le modèle téléchargé, rien ne sort de la machine.
os.environ["HF_HUB_OFFLINE"] = "0" if ONLINE else "1"


def out(message):
    sys.stdout.write(json.dumps(message, ensure_ascii=False) + "\n")
    sys.stdout.flush()


try:
    import numpy as np
    import onnx_asr
except ImportError:
    out({"fatal": "Transcription locale non installée : lancez « sh native/install.sh <identifiant> --transcription »."})
    sys.exit(1)


def load():
    try:
        return onnx_asr.load_model(MODEL, quantization="int8")
    except Exception:
        # Certains modèles n'existent pas en version quantifiée.
        return onnx_asr.load_model(MODEL)


try:
    out({"status": f"Téléchargement du modèle {MODEL} (une seule fois, plusieurs centaines de Mo)…" if ONLINE else f"Chargement du modèle {MODEL}…"})
    model = load()
except Exception as error:  # modèle absent du cache : on relance avec le réseau
    if not ONLINE:
        os.execve(sys.executable, [sys.executable, os.path.abspath(__file__), MODEL], {**os.environ, "MIA_ASR_ONLINE": "1"})
    out({"fatal": f"Impossible de charger le modèle {MODEL} : {error}"})
    sys.exit(1)

# ---------- Empreinte vocale (facultative : son absence n'empêche pas de transcrire) ----------

VOICE_REPO, VOICE_FILE = "Wespeaker/wespeaker-voxceleb-resnet34-LM", "voxceleb_resnet34_LM.onnx"


def load_voice():
    import onnxruntime
    from huggingface_hub import hf_hub_download
    session = onnxruntime.InferenceSession(hf_hub_download(VOICE_REPO, VOICE_FILE), providers=["CPUExecutionProvider"])
    return session, session.get_inputs()[0].name


try:
    voice_model = load_voice()
except Exception:
    voice_model = None

# Banc de 80 filtres mel et fenêtre « povey », comme à l'entraînement du modèle (trames de 25 ms toutes les 10 ms).
_mel = lambda f: 1127.0 * np.log(1.0 + f / 700.0)
_edges = np.linspace(_mel(20.0), _mel(8000.0), 82)
_freqs = _mel(np.arange(257) * 16000 / 512)
MEL = np.stack([np.maximum(0, np.minimum((_freqs - _edges[m]) / (_edges[m + 1] - _edges[m]), (_edges[m + 2] - _freqs) / (_edges[m + 2] - _edges[m + 1]))) for m in range(80)]).astype(np.float32)
WINDOW = np.power(0.5 - 0.5 * np.cos(2 * np.pi * np.arange(400) / 399), 0.85).astype(np.float32)


def voice_print(audio, rate):
    """Empreinte normalisée d'un morceau de parole, ou None s'il est trop court ou si le modèle manque."""
    if voice_model is None or rate != 16000 or len(audio) < 16000:
        return None
    x = audio * 32768.0
    frames = x[np.arange(400)[None, :] + 160 * np.arange(1 + (len(x) - 400) // 160)[:, None]]
    frames = frames - frames.mean(axis=1, keepdims=True)
    frames = np.concatenate([frames[:, :1] * 0.03, frames[:, 1:] - 0.97 * frames[:, :-1]], axis=1) * WINDOW
    feats = np.log(np.maximum((np.abs(np.fft.rfft(frames, 512, axis=1)) ** 2) @ MEL.T, 1.1920929e-07))
    feats = (feats - feats.mean(axis=0, keepdims=True)).astype(np.float32)
    session, name = voice_model
    emb = session.run(None, {name: feats[None]})[0][0]
    return [round(float(v), 4) for v in emb / (np.linalg.norm(emb) or 1.0)]


if "--download-only" in sys.argv:
    out({"ready": True, "model": MODEL, "voice": voice_model is not None})
    sys.exit(0)

out({"ready": True, "model": MODEL, "voice": voice_model is not None})


def samples(wav_b64):
    with wave.open(io.BytesIO(base64.b64decode(wav_b64)), "rb") as wav:
        if wav.getsampwidth() != 2:
            raise ValueError("WAV 16 bits attendu")
        data = np.frombuffer(wav.readframes(wav.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        if wav.getnchannels() > 1:
            data = data.reshape(-1, wav.getnchannels()).mean(axis=1)
        return data, wav.getframerate()


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    request = {}
    try:
        request = json.loads(line)
        audio, rate = samples(request["wav"])
        options = {}
        # Parakeet détecte la langue lui-même, prise de parole par prise de parole (et se trompe parfois
        # sur une phrase courte) ; Whisper et Canary acceptent une langue imposée.
        if request.get("language") and ("whisper" in MODEL.lower() or "canary" in MODEL.lower()):
            options["language"] = request["language"]
        text = model.recognize(audio, sample_rate=rate, **options)
        reply = {"id": request.get("id"), "text": str(text).strip()}
        if request.get("voice"):
            reply["emb"] = voice_print(audio, rate)
        out(reply)
    except Exception as error:
        out({"id": request.get("id"), "error": str(error)})
