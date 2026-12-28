"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Repeat } from "lucide-react";
import { voiceMaxBytes, voiceSeconds } from "@/domain/voice";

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
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const capRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const continuousRef = useRef(false);

  useEffect(() => { continuousRef.current = continuous; }, [continuous]);

  function teardown() {
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    if (capRef.current) { clearTimeout(capRef.current); capRef.current = null; }
    if (audioCtxRef.current) { void audioCtxRef.current.close().catch(() => undefined); audioCtxRef.current = null; }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
    setLevel(0);
    setSeconds(0);
  }

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      teardown();
    };
  }, []);

  async function start() {
    if (!voiceEnabled) {
      onError("Configure a Groq API key in Settings or server .env for Whisper voice recognition.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      onError("Microphone recording requires a supported browser over HTTPS or localhost.");
      return;
    }
    cancelledRef.current = false;
    onError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (cancelledRef.current) { stream.getTracks().forEach(t => t.stop()); return; }
      streamRef.current = stream;

      // Live audio-level visualizer using Web Audio AnalyserNode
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
        teardown();
        onError("Recording failed. Check browser microphone permissions.");
      };
      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        teardown();
        if (wasCancelled) return;
        if (oversize || !size) {
          onError("Recording was empty or exceeded the 2 MB cap.");
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || "audio/webm" });
        setBusy(true);
        onStatus?.(mode === "transcribe" ? "Transcribing with Groq Whisper…" : "Translating with Groq Whisper…");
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
            onStatus?.("Transcript ready — review and edit before running.");
          }
        } catch (err) {
          if (!cancelledRef.current) onError(err instanceof Error ? err.message : "Voice transcription failed.");
        } finally {
          if (!cancelledRef.current) {
            setBusy(false);
            if (continuousRef.current) {
              setTimeout(() => { if (continuousRef.current && !cancelledRef.current) void start(); }, 450);
            }
          }
        }
      };

      recorder.start(250);
      setRecording(true);
      setSeconds(0);
      tickRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
      capRef.current = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, voiceSeconds * 1000);
    } catch (err) {
      teardown();
      const name = err instanceof Error ? err.name : "";
      onError(name === "NotAllowedError" ? "Microphone permission denied." : name === "NotFoundError" ? "No microphone detected." : "Could not access microphone.");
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
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    else teardown();
    onStatus?.("Recording cancelled.");
  }

  if (!recording) {
    return (
      <div className="voice-widget-row">
        {continuousAvailable && !compact && (
          <button
            type="button"
            className={`icon-button ${continuous ? "voice-active" : ""}`}
            disabled={disabled || busy}
            title="Toggle continuous conversational mode"
            aria-label="Toggle continuous mode"
            onClick={() => setContinuous(v => !v)}
          >
            <Repeat size={15} />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          disabled={disabled || busy}
          title={busy ? "Processing audio…" : "Start voice recording (Groq Whisper)"}
          aria-label="Start voice recording"
          onClick={() => void start()}
        >
          <Mic size={compact ? 16 : 18} />
        </button>
      </div>
    );
  }

  const bars = [0.55, 0.9, 1.0, 0.78, 0.45];
  return (
    <div className="recording-controls" role="status" aria-label="Recording in progress">
      <span className="rec-dot" aria-hidden="true" />
      <span className="audio-meter" aria-hidden="true">
        {bars.map((mult, idx) => (
          <i key={idx} style={{ height: `${Math.max(4, Math.round(4 + level * 18 * mult))}px` }} />
        ))}
      </span>
      <span className="rec-timer">{seconds}s / {voiceSeconds}s</span>
      <button type="button" className="icon-button voice-active" aria-label="Stop and transcribe" onClick={stop}>
        <MicOff size={16} />
      </button>
      <button type="button" className="compact-button" onClick={cancel}>Cancel</button>
    </div>
  );
}
