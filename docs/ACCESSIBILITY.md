# Meshmind accessibility & interaction extensions

Status: requested additions, proposed implementation. Keep mandatory hackathon features and tests first; these are gated enhancements, not currently implemented. User liked the first design; preserve the original carbon-and-orange dark direction and adapt the ivory Network Atlas visual language to light mode. Both modes share the same original component structure. The final choice of default can follow user preference/system theme.

## 1. Push-to-talk mission assignment
Provide a text task composer and explicit microphone action in the Network workspace. Browser permission only on user interaction and HTTPS/localhost; use getUserMedia + MediaRecorder only when supported. Visible recording state and cancel, stop media tracks on finish/unmount, limit one recording to ~15 seconds and max 2MB, validate file/type/size server-side and handle error/denied mic. No continuous recording or background listening, no storage of raw audio or audio logs, no real student information or other people recorded. Disclose that the clip is sent to Groq for transcription, user consent before recording. Do not promise provider retention behavior; check applicable settings/docs.
- POST server-only /api/transcribe: authenticated demo session, same CSRF/Origin and rate limits, global audio budget, small multipart upload with no arbitrary URL. Verify configured free-account model availability/limits; use Groq Whisper large v3 turbo or v3 only after smoke test, never incur additional charges. The Groq key remains server-only. If unavailable/out of quota, text entry remains normal, no fake transcript.
- Review/edit transcript before Submit; no auto-run, no accepting policy override or arbitrary action. Send transcript through same bounded typed task-intent parser and validation as normal text; only supported synthetic attendance workflow; reject unsupported tasks with clear instruction. Task approval/permissions/score rule remain deterministic, transcript is untrusted.
- Scope is push-to-talk input, not live conversational full-duplex voice or TTS. No new external provider, new paid service or speech costs incurred without approval.
- Smoke-test English, Hindi and representative Hinglish; acknowledge possible code-switching errors. Never claim unsupported accuracy; use editable transcript.

## 2. Dark/light/system theme
Keep graph, inspector, agent directory, attack lab, timeline and data semantics identical. Use CSS variables and theme preference (dark/light/system) in local preference or non-sensitive cookie, with initial rendering avoiding flashes. Default dark carbon/orange as original; light warm ivory #F5F3ED, ink #212622, ultramarine #2849D8 for active edges, forest green for verified, burgundy red for rejected (check contrast and icons/text). Preserve brand mark and type hierarchy. No duplication of components merely for theme. Ensure graph grid, edges, text, focus, warnings and charts on both themes pass contrast and responsive review.

## 3. Languages: English and Hindi
Use typed text dictionaries keyed by stable locale-neutral labels/reason codes (en, hi), locale switcher, store preference, set HTML lang and format dates/numbers with Intl. Render translated button text, status labels, forms, empty/error/cancel messages, evidence descriptions and accessible labels. Use a Devanagari-capable font fallback. Stable IDs, cryptographic envelopes, capabilities, action IDs, signature payload, score policy and raw structured data remain locale-independent. Translate presentation text only, never evidence bytes or identity. Support Hinglish task input if transcribed/parsed correctly; explicitly do not claim a separate fully localized Hinglish UI. Model-generated summaries optionally rendered in selected language but deterministic checks remain authoritative.
- Test switch while active: no mission reset or identity/state changes, no missing translation keys, verify layout/long Hindi strings on mobile. Ensure user can switch back to English.
- Keep audit receipt and raw structured output canonical; translated views clearly marked. Never hide policy errors caused by unsupported commands.

## Release priority
1. Mandatory collaboration/security/reputation/cancellation and reproducible setup/tests.
2. Theme and core English/Hindi dictionaries (shared components, not duplicated), text task composer and review.
3. Optional mic transcription with quota/permission safeguards and live smoke test.
4. Proof Receipt bonus and any recovery feature only if remaining time allows; prioritize one verified differentiator over extra controls. No unused visible controls. Demo actual verified features only.

Sources verified 27 Dec 2026:
- https://console.groq.com/docs/speech-to-text
- https://console.groq.com/docs/api-reference
- https://console.groq.com/docs/rate-limits (exact user organization limits still unverified)


## 28 December: voice update (current)
Push-to-talk now uses MediaRecorder and Groq Whisper translation (automatic detection for supported spoken languages, English command output), with explicit consent, 18 seconds/2 MB limit, editable transcript, and no auto-run. Groq key + GROQ_VOICE_ENABLED, browser permission and HTTPS/localhost required. No stored audio. English/Hindi browser speech fallback when provider absent. Primary UI remains English/Hindi rather than full translation. Next client routing requires same-origin microphone permission from initial page; fixed and tested with Chromium fake audio input and mock translation provider.
