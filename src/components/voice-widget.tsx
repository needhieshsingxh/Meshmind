"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Mic, Repeat, Square, X } from "lucide-react";
import { voiceMaxBytes, voiceSeconds } from "@/domain/voice";

type VoicePhase = "idle" | "recording" | "processing" | "success" | "error";

export function VoiceWidget({
  voiceEnabled,
  mode,
  disabled,
  continuousAvailable = false,
  compact = false,
  onTranscript,
  onError,
  onStatus,
}: {
  voiceEnabled: boolean;
  mode: "translate" | "transcribe";
  disabled?: boolean;
  continuousAvailable?: boolean;
  compact?: boolean;
  onTranscript: (text: string) => void;
  onError: (msg: string) => void;
  onStatus?: (msg: string) => void;
}) {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [phaseText, setPhaseText] = useState("");
  const [continuous, setContinuous] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearBannerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const continuousRef = useRef(false);

  useEffect(() => { continuousRef.current = continuous; }, [continuous]);

  function teardownTracks() {
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    if (capRef.current) { clearTimeout(capRef.current); capRef.current = null; }
    if (audioCtxRef.current) { void audioCtxRef.current.close().catch(() => undefined); audioCtxRef.current = null; }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setLevel(0);
    setSeconds(0);
  }

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
      if (clearBannerRef.current) clearTimeout(clearBannerRef.current);
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      teardownTracks();
    };
  }, []);

  function fail(msg: string) {
    if (clearBannerRef.current) clearTimeout(clearBannerRef.current);
    setPhase("error");
    setPhaseText(msg);
    onError(msg);
  }

  async function start() {
    if (clearBannerRef.current) clearTimeout(clearBannerRef.current);
    if (!voiceEnabled) {
      fail("Add a Groq API key in Settings to enable Whisper voice recording.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      fail("Microphone recording requires HTTPS or localhost in a supported browser.");
      return;
    }
    cancelledRef.current = false;
    setPhaseText("");
    onError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);
        const sample = () => {
          analyser.getByteFrequencyData(bins);
          const avg = bins.reduce((a, b) => a + b, 0) / bins.length;
          setLevel(Math.min(1, avg / 110));
          rafRef.current = requestAnimationFrame(sample);
        };
        rafRef.current = requestAnimationFrame(sample);
      }

      const mime = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      let size = 0;
      let oversize = false;

      recorder.ondataavailable = ev => {
        size += ev.data.size;
        if (size > voiceMaxBytes) {
          oversize = true;
          if (recorder.state === "recording") recorder.stop();
        } else if (ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };
      recorder.onerror = () => {
        cancelledRef.current = true;
        teardownTracks();
        fail("Recording failed. Check microphone permissions.");
      };
      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        teardownTracks();
        if (wasCancelled) {
          setPhase("idle");
          setPhaseText("");
          return;
        }
        if (oversize || !size) {
          fail(oversize ? "Recording exceeded the 2 MB limit." : "No audio captured — speak closer to the mic and retry.");
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || "audio/webm" });
        const processingLabel = mode === "transcribe" ? "Transcribing…" : "Translating…";
        setPhase("processing");
        setPhaseText(processingLabel);
        onStatus?.(`${processingLabel.slice(0, -1)} with Groq Whisper…`);
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        try {
          const res = await fetch(`/api/voice?mode=${mode}`, {
            method: "POST",
            headers: { "Content-Type": blob.type },
            body: blob,
            signal: ctrl.signal,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(String(data.error ?? "voice_failed").replaceAll("_", " "));
          if (typeof data.text === "string" && data.text.trim()) {
            onTranscript(data.text.trim());
            setPhase("success");
            setPhaseText("Transcript ready");
            onStatus?.("Transcript ready — review and edit before running.");
            clearBannerRef.current = setTimeout(() => {
              setPhase(prev => (prev === "success" ? "idle" : prev));
              setPhaseText(prev => (prev === "Transcript ready" ? "" : prev));
            }, 4000);
          } else {
            fail("No speech detected. Try again or type your objective.");
          }
        } catch (err) {
          if (!cancelledRef.current && !(err instanceof DOMException && err.name === "AbortError")) {
            fail(err instanceof Error ? err.message : "Voice transcription failed.");
          }
        } finally {
          abortRef.current = null;
          if (!cancelledRef.current && continuousRef.current) {
            setTimeout(() => { if (continuousRef.current && !cancelledRef.current) void start(); }, 450);
          }
        }
      };

      recorder.start(250);
      setPhase("recording");
      setSeconds(0);
      onStatus?.("Listening… click Stop when finished or Cancel to discard.");
      tickRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
      capRef.current = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, voiceSeconds * 1000);
    } catch (err) {
      teardownTracks();
      const name = err instanceof Error ? err.name : "";
      fail(name === "NotAllowedError" ? "Microphone permission denied." : name === "NotFoundError" ? "No microphone detected." : "Could not access microphone.");
    }
  }

  function stop() {
    continuousRef.current = false;
    setContinuous(false);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function cancel() {
    cancelledRef.current = true;
    continuousRef.current = false;
    setContinuous(false);
    abortRef.current?.abort();
    abortRef.current = null;
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    } else {
      teardownTracks();
      setPhase("idle");
      setPhaseText("");
    }
    onStatus?.("Voice input cancelled.");
  }

  if (phase === "recording") {
    const bars = [0.55, 0.9, 1.0, 0.78, 0.45];
    return (
      <div className="recording-controls" role="status" aria-live="polite" aria-label="Recording in progress">
        <span className="rec-dot" aria-hidden="true" />
        <span className="audio-meter" aria-hidden="true">
          {bars.map((mult, idx) => (
            <i key={idx} style={{ height: `${Math.max(4, Math.round(4 + level * 18 * mult))}px` }} />
          ))}
        </span>
        <span className="rec-timer">Recording {seconds}s/{voiceSeconds}s</span>
        <button type="button" className="compact-button voice-stop-btn" aria-label="Stop and transcribe" onClick={stop}>
          <Square size={12} fill="currentColor" /> Stop
        </button>
        <button type="button" className="compact-button" aria-label="Cancel recording" onClick={cancel}>
          <X size={13} /> Cancel
        </button>
      </div>
    );
  }

  if (phase === "processing") {
    return (
      <div className="recording-controls voice-state-processing" role="status" aria-live="polite">
        <Loader2 size={14} className="voice-spin" aria-hidden="true" />
        <span className="rec-timer">{phaseText || "Transcribing…"}</span>
        <button type="button" className="compact-button" aria-label="Cancel transcription" onClick={cancel}>
          <X size={13} /> Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="voice-widget-row">
      {phase === "success" && (
        <span className="voice-pill voice-pill-ok" role="status" aria-live="polite">
          <CheckCircle2 size={13} aria-hidden="true" /> {phaseText}
        </span>
      )}
      {phase === "error" && !compact && (
        <span className="voice-pill voice-pill-err" role="alert" title={phaseText}>
          <AlertCircle size={13} aria-hidden="true" /> {phaseText.slice(0, 48)}
        </span>
      )}
      {continuousAvailable && !compact && (
        <button
          type="button"
          className={`icon-button ${continuous ? "voice-active" : ""}`}
          disabled={disabled}
          title="Toggle continuous conversational mode"
          aria-label="Toggle continuous mode"
          aria-pressed={continuous}
          onClick={() => setContinuous(v => !v)}
        >
          <Repeat size={15} />
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        disabled={disabled}
        title="Start voice recording (Groq Whisper)"
        aria-label="Start voice recording"
        onClick={() => void start()}
      >
        <Mic size={compact ? 16 : 18} />
      </button>
    </div>
  );
}
