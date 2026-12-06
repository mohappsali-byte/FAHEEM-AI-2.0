#!/usr/bin/env python3
"""
FAHEEM AI 2.0 — Local Acoustic Signal Analyzer & Unbiased Arabic ASR Worker.
- Decodes original student audio via ffmpeg to 16 kHz mono float32 PCM.
- Extracts real acoustic features (RMS, SNR, VAD pauses, syllable nuclei, spectral cues).
- Runs faster-whisper (CPU INT8) with beam_size=1, temperature=0.0, no initial_prompt
  to minimize language-model autocorrection and preserve word-level timestamps & probabilities.
"""

import json
import math
import os
import subprocess
import sys
import traceback
from typing import Any, Dict, List, Optional

import numpy as np

SAMPLE_RATE = 16000
FRAME_LEN = 320  # 20 ms
HOP_LEN = 160    # 10 ms


def decode_audio_pcm(audio_path: str) -> np.ndarray:
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        audio_path,
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(SAMPLE_RATE),
        "-f",
        "s16le",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, capture_output=True, check=False, timeout=25)
    if proc.returncode != 0:
        err_msg = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"ffmpeg decode failed: {err_msg or proc.returncode}")
    raw = proc.stdout
    if not raw or len(raw) < 320:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def smooth_boolean_mask(mask: np.ndarray, max_gap_frames: int = 6) -> np.ndarray:
    """Fill tiny consonant-closure gaps (<60ms) inside active speech."""
    out = mask.copy()
    n = len(out)
    i = 0
    while i < n:
        if out[i]:
            i += 1
            continue
        j = i
        while j < n and not out[j]:
            j += 1
        if i > 0 and j < n and (j - i) <= max_gap_frames:
            out[i:j] = True
        i = j
    return out


def compute_frame_features(samples: np.ndarray) -> Dict[str, Any]:
    n = len(samples)
    if n < FRAME_LEN:
        return {
            "durationSec": round(n / SAMPLE_RATE, 3),
            "frameDb": np.zeros(0, dtype=np.float32),
            "frameRms": np.zeros(0, dtype=np.float32),
            "frameZcr": np.zeros(0, dtype=np.float32),
            "activeMask": np.zeros(0, dtype=bool),
            "rmsDbfs": -90.0,
            "peakDbfs": -90.0,
            "noiseFloorDbfs": -90.0,
            "snrDb": 0.0,
            "activeSpeechSec": 0.0,
            "silenceRatio": 1.0,
            "isSilentOrInaudible": True,
            "utteranceStartSec": 0.0,
            "utteranceEndSec": round(n / SAMPLE_RATE, 3),
            "pauses": [],
            "hesitationCount": 0,
            "longPauseCount": 0,
            "estimatedSyllables": 0,
        }

    duration_sec = n / SAMPLE_RATE
    num_frames = 1 + (n - FRAME_LEN) // HOP_LEN
    strides = (samples.strides[0] * HOP_LEN, samples.strides[0])
    frames = np.lib.stride_tricks.as_strided(
        samples, shape=(num_frames, FRAME_LEN), strides=strides
    )

    frame_rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    frame_db = 20.0 * np.log10(np.maximum(frame_rms, 1e-6))

    signs = frames >= 0
    zcr = np.mean(signs[:, 1:] != signs[:, :-1], axis=1)

    rms_total = float(np.sqrt(np.mean(samples * samples) + 1e-12))
    rms_dbfs = float(20.0 * math.log10(max(rms_total, 1e-6)))
    peak_amp = float(np.max(np.abs(samples)))
    peak_dbfs = float(20.0 * math.log10(max(peak_amp, 1e-6)))

    noise_floor_db = float(np.percentile(frame_db, 15))
    speech_p90_db = float(np.percentile(frame_db, 90))
    snr_db = max(0.0, speech_p90_db - noise_floor_db)

    # Adaptive speech threshold: at least 7.5 dB above noise floor and above -46 dBFS
    speech_thresh_db = max(min(noise_floor_db + 7.5, -24.0), -46.0)
    raw_active = (frame_db > speech_thresh_db) & (frame_rms > 0.0045)
    active_mask = smooth_boolean_mask(raw_active, max_gap_frames=6)

    # Remove isolated 1-frame impulse clicks
    for idx in range(1, num_frames - 1):
        if active_mask[idx] and not active_mask[idx - 1] and not active_mask[idx + 1]:
            active_mask[idx] = False

    active_indices = np.where(active_mask)[0]
    active_speech_sec = float(len(active_indices) * (HOP_LEN / SAMPLE_RATE))

    is_silent = (
        active_speech_sec < 0.35
        or rms_dbfs < -52.0
        or peak_dbfs < -36.0
        or (snr_db < 4.0 and active_speech_sec < 0.8)
    )

    pauses: List[Dict[str, Any]] = []
    hesitation_count = 0
    long_pause_count = 0
    utt_start_sec = 0.0
    utt_end_sec = duration_sec
    silence_ratio = 1.0

    if len(active_indices) > 0:
        first_idx = int(active_indices[0])
        last_idx = int(active_indices[-1])
        utt_start_sec = first_idx * (HOP_LEN / SAMPLE_RATE)
        utt_end_sec = min(duration_sec, (last_idx * HOP_LEN + FRAME_LEN) / SAMPLE_RATE)

        utt_frames = max(1, last_idx - first_idx + 1)
        active_in_utt = int(np.sum(active_mask[first_idx : last_idx + 1]))
        silence_ratio = max(0.0, min(1.0, 1.0 - (active_in_utt / utt_frames)))

        i = first_idx
        while i <= last_idx:
            if active_mask[i]:
                i += 1
                continue
            j = i
            while j <= last_idx and not active_mask[j]:
                j += 1
            gap_frames = j - i
            gap_sec = gap_frames * (HOP_LEN / SAMPLE_RATE)
            if gap_sec >= 0.32:
                kind = (
                    "long_pause"
                    if gap_sec >= 1.15
                    else ("hesitation" if gap_sec >= 0.45 else "short_pause")
                )
                if kind in ("hesitation", "long_pause"):
                    hesitation_count += 1
                if kind == "long_pause":
                    long_pause_count += 1
                pauses.append(
                    {
                        "startSec": round(i * (HOP_LEN / SAMPLE_RATE), 2),
                        "endSec": round(j * (HOP_LEN / SAMPLE_RATE), 2),
                        "durationSec": round(gap_sec, 2),
                        "kind": kind,
                    }
                )
            i = j

    # Estimate syllable nuclei from smoothed RMS peaks
    kernel = np.ones(7, dtype=np.float32) / 7.0
    smooth_rms = np.convolve(frame_rms, kernel, mode="same") if num_frames >= 7 else frame_rms
    smooth_db = 20.0 * np.log10(np.maximum(smooth_rms, 1e-6))
    syllable_count = 0
    last_peak = -999
    for idx in range(1, num_frames - 1):
        if not active_mask[idx]:
            continue
        if (
            smooth_db[idx] > speech_thresh_db + 1.5
            and smooth_db[idx] >= smooth_db[idx - 1]
            and smooth_db[idx] >= smooth_db[idx + 1]
            and (idx - last_peak) >= 11  # >= 110 ms between syllable nuclei
        ):
            syllable_count += 1
            last_peak = idx

    return {
        "durationSec": round(duration_sec, 2),
        "frameDb": frame_db,
        "frameRms": frame_rms,
        "frameZcr": zcr,
        "activeMask": active_mask,
        "rmsDbfs": round(rms_dbfs, 1),
        "peakDbfs": round(peak_dbfs, 1),
        "noiseFloorDbfs": round(noise_floor_db, 1),
        "snrDb": round(snr_db, 1),
        "activeSpeechSec": round(active_speech_sec, 2),
        "silenceRatio": round(silence_ratio, 3),
        "isSilentOrInaudible": bool(is_silent),
        "utteranceStartSec": round(utt_start_sec, 2),
        "utteranceEndSec": round(utt_end_sec, 2),
        "pauses": pauses,
        "hesitationCount": hesitation_count,
        "longPauseCount": long_pause_count,
        "estimatedSyllables": syllable_count,
    }


def extract_word_acoustics(
    samples: np.ndarray,
    frame_info: Dict[str, Any],
    start_sec: float,
    end_sec: float,
    prev_end_sec: Optional[float],
) -> Dict[str, Any]:
    s0 = max(0, int(start_sec * SAMPLE_RATE))
    s1 = min(len(samples), int(end_sec * SAMPLE_RATE))
    f0 = max(0, int(start_sec * 100))
    f1 = min(len(frame_info["frameDb"]), max(f0 + 1, int(end_sec * 100)))

    seg = samples[s0:s1]
    if len(seg) < 160:
        return {
            "wordRmsDbfs": -60.0,
            "voicedRatio": 0.0,
            "maxVoicedSegmentMs": 0,
            "spectralCentroidHz": 0,
            "highFreqRatio": 0.0,
            "precedingPauseSec": 0.0,
        }

    w_rms = float(np.sqrt(np.mean(seg * seg) + 1e-12))
    w_rms_db = float(20.0 * math.log10(max(w_rms, 1e-6)))

    sub_active = frame_info["activeMask"][f0:f1]
    sub_zcr = frame_info["frameZcr"][f0:f1]
    sub_db = frame_info["frameDb"][f0:f1]
    voiced_mask = sub_active & (sub_zcr < 0.20) & (sub_db > frame_info["noiseFloorDbfs"] + 6.0)
    voiced_ratio = float(np.mean(voiced_mask)) if len(voiced_mask) > 0 else 0.0

    # Longest continuous voiced run inside this word (proxy for vowel/madd sustain)
    max_run = 0
    cur = 0
    for v in voiced_mask:
        if v:
            cur += 1
            if cur > max_run:
                max_run = cur
        else:
            cur = 0
    max_voiced_ms = int(max_run * 10)

    # Spectral centroid & high-frequency ratio (sibilants/fricatives vs vowels)
    win = np.hanning(len(seg))
    spec = np.abs(np.fft.rfft(seg * win))
    freqs = np.fft.rfftfreq(len(seg), d=1.0 / SAMPLE_RATE)
    power = spec * spec
    band_mask = (freqs >= 200) & (freqs <= 7600)
    total_pow = float(np.sum(power[band_mask]) + 1e-12)
    centroid = float(np.sum(freqs[band_mask] * power[band_mask]) / total_pow)
    hf_pow = float(np.sum(power[(freqs >= 3400) & (freqs <= 7600)]))
    hf_ratio = float(hf_pow / total_pow)

    preceding_pause = 0.0
    if prev_end_sec is not None:
        gap = start_sec - prev_end_sec
        if gap > 0.05:
            # Check how much of the gap was actually silent
            gf0 = max(0, int(prev_end_sec * 100))
            gf1 = min(len(frame_info["activeMask"]), int(start_sec * 100))
            if gf1 > gf0:
                silent_frames = int(np.sum(~frame_info["activeMask"][gf0:gf1]))
                preceding_pause = round(silent_frames * 0.01, 2)

    return {
        "wordRmsDbfs": round(w_rms_db, 1),
        "voicedRatio": round(voiced_ratio, 2),
        "maxVoicedSegmentMs": max_voiced_ms,
        "spectralCentroidHz": round(centroid),
        "highFreqRatio": round(hf_ratio, 3),
        "precedingPauseSec": preceding_pause,
    }


def load_whisper_model():
    from faster_whisper import WhisperModel

    preferred = os.environ.get("FAHEEM_WHISPER_MODEL", "tiny")
    for model_name in [preferred, "tiny", "base", "small"]:
        try:
            model = WhisperModel(model_name, device="cpu", compute_type="int8")
            return model, model_name
        except Exception:
            continue
    raise RuntimeError("Failed to load any faster-whisper model")


def analyze_audio(audio_path: str, model, model_name: str) -> Dict[str, Any]:
    if not os.path.exists(audio_path):
        return {
            "ok": False,
            "status": "transcription_failed",
            "error": "Audio file not found on server",
        }

    samples = decode_audio_pcm(audio_path)
    if len(samples) < int(0.15 * SAMPLE_RATE):
        return {
            "ok": True,
            "status": "manual_review_required",
            "provider": f"local-faster-whisper-{model_name}",
            "transcript": "",
            "confidence": None,
            "words": [],
            "acoustic": {
                "durationSec": round(len(samples) / SAMPLE_RATE, 2),
                "rmsDbfs": -90.0,
                "peakDbfs": -90.0,
                "noiseFloorDbfs": -90.0,
                "snrDb": 0.0,
                "activeSpeechSec": 0.0,
                "silenceRatio": 1.0,
                "isSilentOrInaudible": True,
                "utteranceStartSec": 0.0,
                "utteranceEndSec": 0.0,
                "pauses": [],
                "hesitationCount": 0,
                "longPauseCount": 0,
                "estimatedSyllables": 0,
                "noSpeechProb": 1.0,
            },
        }

    frame_info = compute_frame_features(samples)
    acoustic_summary = {
        "durationSec": frame_info["durationSec"],
        "rmsDbfs": frame_info["rmsDbfs"],
        "peakDbfs": frame_info["peakDbfs"],
        "noiseFloorDbfs": frame_info["noiseFloorDbfs"],
        "snrDb": frame_info["snrDb"],
        "activeSpeechSec": frame_info["activeSpeechSec"],
        "silenceRatio": frame_info["silenceRatio"],
        "isSilentOrInaudible": frame_info["isSilentOrInaudible"],
        "utteranceStartSec": frame_info["utteranceStartSec"],
        "utteranceEndSec": frame_info["utteranceEndSec"],
        "pauses": frame_info["pauses"],
        "hesitationCount": frame_info["hesitationCount"],
        "longPauseCount": frame_info["longPauseCount"],
        "estimatedSyllables": frame_info["estimatedSyllables"],
        "noSpeechProb": 0.0,
    }

    if frame_info["isSilentOrInaudible"]:
        acoustic_summary["noSpeechProb"] = 1.0
        return {
            "ok": True,
            "status": "manual_review_required",
            "provider": f"local-faster-whisper-{model_name}",
            "transcript": "",
            "confidence": None,
            "words": [],
            "acoustic": acoustic_summary,
        }

    # Unbiased greedy acoustic transcription with VAD filtering enabled for high speed
    segments, _info = model.transcribe(
        samples,
        language="ar",
        beam_size=1,
        best_of=1,
        temperature=0.0,
        condition_on_previous_text=False,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=400),
        no_speech_threshold=0.6,
    )

    text_parts: List[str] = []
    words_out: List[Dict[str, Any]] = []
    logprobs: List[float] = []
    no_speech_probs: List[float] = []
    prev_end: Optional[float] = None

    for seg in segments:
        seg_text = str(getattr(seg, "text", "") or "").strip()
        if seg_text:
            text_parts.append(seg_text)
        if getattr(seg, "avg_logprob", None) is not None:
            logprobs.append(float(seg.avg_logprob))
        if getattr(seg, "no_speech_prob", None) is not None:
            no_speech_probs.append(float(seg.no_speech_prob))

        for w in getattr(seg, "words", None) or []:
            w_text = str(getattr(w, "word", "") or "").strip()
            if not w_text:
                continue
            start_sec = round(float(getattr(w, "start", 0.0) or 0.0), 2)
            end_sec = round(float(getattr(w, "end", start_sec) or start_sec), 2)
            prob = round(float(getattr(w, "probability", 0.0) or 0.0), 3)
            w_ac = extract_word_acoustics(samples, frame_info, start_sec, end_sec, prev_end)
            prev_end = end_sec
            words_out.append(
                {
                    "word": w_text,
                    "startSec": start_sec,
                    "endSec": end_sec,
                    "durationMs": max(0, int(round((end_sec - start_sec) * 1000))),
                    "probability": prob,
                    **w_ac,
                }
            )

    transcript = " ".join(text_parts).strip()
    avg_no_speech = round(sum(no_speech_probs) / len(no_speech_probs), 3) if no_speech_probs else 0.0
    acoustic_summary["noSpeechProb"] = avg_no_speech

    if words_out:
        avg_conf = round(sum(w["probability"] for w in words_out) / len(words_out), 3)
    elif logprobs:
        avg_conf = round(max(0.0, min(1.0, math.exp(sum(logprobs) / len(logprobs)))), 3)
    else:
        avg_conf = None

    # Guard: if Whisper reports high no-speech probability and empty transcript
    if not transcript or (avg_no_speech > 0.85 and len(words_out) == 0):
        return {
            "ok": True,
            "status": "manual_review_required",
            "provider": f"local-faster-whisper-{model_name}",
            "transcript": "",
            "confidence": avg_conf,
            "words": [],
            "acoustic": acoustic_summary,
        }

    return {
        "ok": True,
        "status": "completed",
        "provider": f"local-faster-whisper-{model_name}",
        "transcript": transcript,
        "confidence": avg_conf,
        "words": words_out,
        "acoustic": acoustic_summary,
    }


def main():
    model, model_name = load_whisper_model()

    # One-shot mode if path passed on CLI
    if len(sys.argv) > 1 and sys.argv[1] != "--worker":
        res = analyze_audio(sys.argv[1], model, model_name)
        print(json.dumps(res, ensure_ascii=False), flush=True)
        return

    # Persistent JSON-lines worker mode
    print(json.dumps({"ready": True, "model": model_name}), flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if req.get("cmd") == "ping":
                print(json.dumps({"id": req_id, "ok": True, "pong": True}), flush=True)
                continue
            audio_path = req.get("audioPath", "")
            res = analyze_audio(audio_path, model, model_name)
            res["id"] = req_id
            print(json.dumps(res, ensure_ascii=False), flush=True)
        except Exception as exc:
            print(
                json.dumps(
                    {
                        "id": req_id,
                        "ok": False,
                        "status": "manual_review_required",
                        "error": str(exc),
                        "trace": traceback.format_exc(limit=3),
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )


if __name__ == "__main__":
    main()
