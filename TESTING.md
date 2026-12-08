# Validation record

Executed December 8, 2026 on macOS. These results are software validation, not a claim of Fire tablet or reSpeaker hardware compatibility.

## Automated checks performed

- Node built-in test runner: **10 passed, 0 failed**. PCM16 WAV structure, byte rates, block alignment and interleaving at 16/44.1/48/96 kHz; sample clamping; malformed channel rejection; Nyquist/input bandwidth validation; peak/RMS/clipping; Hann FFT tone location/amplitude; multipart upload success, HTTP 500 and network failure.
- Chromium 158 browser diagnostics: **17 passed, 0 failed** after a user click unlocked real-time audio. OfflineAudioContext tests verify bit-close bypass, >60 dB rejection at the notch center, approximately −3.012 dB at the low-pass cutoff, speech-band preservation, high-frequency attenuation, independent gain/clipping and separate stereo channels. UI fixtures cover denied permission, missing/busy input, constraint failure, missing AudioContext and 390 px overflow. Both AudioWorklet and ScriptProcessor capture paths each complete two synthetic recording sessions, reprocess gain, block stale export, handle a simulated track-ended event, discard and restart.
- The initial automatic browser run passed the offline/UI tests but timed out on real-time capture before an activation click. Clicking Run tests resolved this autoplay restriction. This is a test-harness/browser activation requirement; the app's actual Start button provides a user gesture.
- Visual inspection of the responsive app in the in-app browser confirmed readable controls and layout. Programmatic 390 px no-overflow check passed. Additional tablet dimensions and orientation checks are listed below until executed.

No actual microphone audio was captured during these tests. Synthetic fixtures use an oscillator-backed MediaStream with controlled settings, not a real USB driver. HTTP upload tests mock fetch; no third-party destination received audio. Worklet stop is exercised through the browser but long-duration scheduling and OS interruption timing are not established.

## Required physical acceptance checks

Record Fire model, Fire OS version, Silk version, exact Flex model/geometry, firmware, cable/adapter, power arrangement and reported settings alongside results.

1. Confirm the USB input appears by name, select it explicitly and verify physical routing by speaking near the array versus near the tablet. Check actual recorded channels and rate in diagnostics and an independent WAV reader.
2. Deny and then grant microphone permission through the real Silk/Fire prompts. Test browser permission and OS permission separately.
3. Unplug the USB microphone while recording. Confirm Stop behavior and no internal-mic substitution. Also test USB removal during connection and silent firmware/OS rerouting; an app cannot detect changes the OS does not expose.
4. Record ten short sessions, downloading, discarding and restarting. Confirm audio remains distinct between sessions. Test both mono and stereo when genuinely supported.
5. Compare all four filter modes on the same original. Verify Nyquist errors and bandwidth warnings using supported device rates, especially a 16 kHz firmware path. Compare with Audacity using explicitly matched algorithms/slopes; do not assume equivalence.
6. Test digital gain clipping and physical input overload. Confirm clipping warnings correspond to full-scale samples. Listen on playback only; confirm no live acoustic monitoring.
7. Record up to the three-minute limit. Check memory, stop latency, tail integrity and file length. Test heavy browser load, sleep, screen lock, tab switches and OS audio interruptions. Check five-second no-frame watchdog behavior.
8. Test portrait and landscape on the actual Fire screen, touchscreen controls, download availability and WAV opening in another app. Inspect the original and processed RIFF headers independently.
9. Configure the real destination only after receiving its API specification. Test successful multipart delivery, CORS rejection, wrong path/field name, HTTP errors, offline network and timeout/duplicate handling. Server acceptance is not confirmation of downstream software completion.
10. Test a browser with unavailable AudioWorklet (compatibility capture), unavailable OfflineAudioContext (original export must remain available), and unknown input settings. Browser profiles in the synthetic tests cannot replace testing those real browser implementations.

## Remaining limitations

Three-minute in-memory limit; no crash recovery or background recording; no arbitrary hardware channel mapping; ScriptProcessor may drop audio under load; no measured end-to-end Stop latency guarantee; OS/firmware resampling and onboard DSP remain outside webpage control. Spectrum samples up to 24 windows of channel 1. Device labels and getSettings values are browser reports rather than hardware measurements. Upload authentication, deduplication and downstream completion depend on the eventual API contract.
