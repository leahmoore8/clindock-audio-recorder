# ClinDock Audio Recorder

Buildless, browser-based PCM recording and offline audio processing. HTML, CSS and JavaScript only; no production dependencies, backend, analytics or automatic uploads. Designed for touchscreens and GitHub Pages. **Amazon Fire / Silk and the reSpeaker Flex XVF3800 have not been physically validated.** Browser feature detection cannot prove USB driver or firmware compatibility.

## Quick start

1. Serve this directory over HTTPS, or locally with `python3 -m http.server 8765 --bind 127.0.0.1` and open `http://localhost:8765`. Do not double-click index.html: module and microphone security rules require a web server.
2. Connect the microphone. Tap **Enable microphone** and allow access. This temporarily opens the browser's default input to obtain permission/device labels, then immediately stops it without recording.
3. In Engineering mode select the named USB input. Default/communications aliases are deliberately excluded because they may follow changing system routing. No device is automatically selected. If the browser exposes only a default alias, this implementation refuses to guess which physical microphone it represents.
4. Select Mono (default) or Stereo. Stereo requires a reported input channel count of at least two. Tap **Start recording**. Inspect the selected name and diagnostics. Stop when finished.
5. The original PCM is kept in memory. A processed copy is rendered automatically on Stop. Play it in Standard mode; play the original in Engineering mode. Change filters and tap **Apply processing** to compare the same original. Applying always starts from the original, never the prior processed copy.
6. Download either WAV. Download files before Discard or closing/reloading the tab. Closing Engineering mode leaves the basic recording, playback and send controls visible.

## GitHub Pages deployment

1. Create a repository and put the **contents of this directory** at its root, including `.nojekyll` and `tests/`. Do not upload only a ZIP. Do not include project reference documents or recorded audio.
2. Commit to `main`. No npm install or build is needed. `package.json` only enables optional Node tests.
3. Open repository **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, branch **main**, folder **/(root)**, then Save.
4. Wait for GitHub's Pages deployment to succeed. Open the exact URL shown in Pages settings, normally `https://USERNAME.github.io/REPOSITORY/`. Enable **Enforce HTTPS** when available.
5. On the Fire tablet, open that HTTPS URL in Silk. Bookmark it. A LAN HTTP URL from your laptop is not equivalent to HTTPS or localhost on the tablet.
6. Run `tests/browser.html` on the tablet, then perform the physical checks below. Synthetic diagnostics do not access a physical microphone.

GitHub Free supports Pages from public repositories; private-repository Pages requires a qualifying plan. A private source repository does **not** by itself make its Pages website private. Review the code before enabling public hosting. See [GitHub publishing-source documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Fire tablet and reSpeaker connection

Use the microphone's USB audio connection and a data-capable cable with a tablet-compatible USB host/OTG adapter if needed. Charge-only cables will not work. The Fire model must support USB host mode, supply sufficient power and expose the USB audio input to Silk. A powered hub may be needed depending on your hardware; the webpage cannot fix missing OS USB audio support.

Check the exact **Flex model, microphone geometry and firmware** before changing anything. USB and I2S firmware are different. Sample rate and channel mapping depend on firmware. Do not flash another board's image. Consult the [Flex firmware directory](https://github.com/respeaker/reSpeaker_Flex/blob/main/xmos_firmwares/README.md) and the documentation for your exact board.

Grant both Silk's website microphone permission and Fire OS's app microphone permission where requested. Menu names depend on your Fire OS/Silk versions. If denied, use the browser site-permission controls and system app permissions, then reload and enable the microphone again.

### Verify the external microphone

- Select its named device; save the input name and reported settings from diagnostics.
- Record while speaking close to the array and farther from the tablet. Compare levels and listen to the downloaded WAV. A label alone is not proof of physical routing.
- Unplug USB during a test recording. Verify recording stops and the app does not continue from the internal microphone. Reconnect, refresh using Enable microphone, and select the USB input again.
- Inspect `deviceId`, `sampleRate`, `channelCount`, `echoCancellation`, `noiseSuppression`, and `autoGainControl`. Missing settings are unknown, not false. Constraints request browser processing off but the browser can ignore unsupported requests. Onboard reSpeaker DSP is independent and cannot be disabled by these browser constraints.
- The app requests 48 kHz input and a 48 kHz AudioContext. Diagnostics distinguish reported input rate from actual context/recording rate. The browser or OS may resample before exposing audio; even reported input settings do not establish the physical device's effective bandwidth.

## Signal path and filters

`Selected MediaStream → PCM capture → immutable original Float32 channels → OfflineAudioContext → notch → low-pass → gain → processed PCM → PCM16 WAV`

The real-time analyser is a branch from the source. Capture output is silent and connected through a zero-gain node to keep the graph running. No live microphone signal is sent to speakers. Playback happens only through explicit audio controls after stopping. Processing is post-recording, not live monitoring.

- **Notch:** native second-order BiquadFilterNode, 16,100 Hz, Q=1 by default. Frequency and Q adjustable. Q is the native linear notch Q.
- **Low-pass:** one native second-order stage, cutoff 11,500 Hz, conventional Q=0.707. Web Audio's low-pass `Q` parameter uses dB, so the implementation assigns `20*log10(0.707)`, approximately −3.012 dB. The cutoff response is approximately −3 dB. Nominal asymptotic slope is 12 dB/octave; the digital response is warped near Nyquist.
- **Gain:** disabled by default; multiplier initially 1.0, adjustable 0.1–5.0. Displayed dB is `20*log10(multiplier)`.
- **Modes:** none, notch, low-pass (initial mode), both (notch followed by low-pass). Gain is independent in every mode. Low-pass Q is fixed; notch Q is editable.

These filters do not claim exact Audacity equivalence. Audacity settings can use different algorithms, filter orders, slopes and resonance definitions. One 12 dB/octave stage does not reproduce a 48 dB/octave filter. Processing has zero initial filter state and retains the original duration; a possible filter tail beyond the final sample is not appended. No normalization, limiter, dithering, delay compensation or noise gate is applied.

Frequencies must be strictly below processing Nyquist; impossible selections fail with an error and preserve original export. If a selected frequency is beyond reported input Nyquist, a bandwidth warning is shown. A 16 kHz signal has at most an 8 kHz Nyquist bandwidth; resampling to 48 kHz does not restore 11.5 or 16.1 kHz content. The app cannot infer hidden firmware/OS filtering.

## Capture, analysis and files

AudioWorklet batches PCM frames and flushes the tail on Stop before teardown. A deprecated ScriptProcessor fallback supports browsers without usable worklets, but may drop frames under main-thread load. Capture errors, track ended/mute, a removed device, suspended audio context or hidden page stop recording. Stop acknowledgement has a 1.5-second timeout; an incomplete-tail warning is shown if necessary. No retry uses the default microphone. OS-level rerouting without a track/device event cannot be prevented by JavaScript; verify actual hardware behavior.

The duration is captured sample count divided by context sample rate, not wall time. Mono uses the Web Audio channel downmix; stereo captures the first two graph channels and is allowed only when input settings report support. Firmware channels may represent processed/raw feeds rather than a conventional left/right pair. Arbitrary multichannel selection is not implemented.

Recordings stop at **3 minutes** to bound tablet memory usage. At 48 kHz stereo, one float recording is about 66 MiB; chunks, merged originals, offline buffers, processed copies and WAVs increase peak memory substantially. This is not an unlimited recorder; low-memory devices may still need shorter sessions. No IndexedDB persistence or crash recovery is provided. Browser shutdown can lose unsaved audio.

Peak/RMS statistics include all recorded channels; input full-scale alerts indicate possible clipping. Processed float samples at or above full scale produce warnings. WAV encoding clamps to [-1,1] and quantizes to signed little-endian 16-bit PCM. Original/processed WAVs have equal frame count, channel count and sample rate. Exported processed audio is encoded from the rendered processed channels. Filenames include UTC date/time, filter parameters, gain, rate and channels.

Waveforms show min/max envelopes for channel 1. Spectrum uses a 2048-point Hann FFT, averaging up to 24 evenly distributed windows of channel 1, on a common linear-frequency/dBFS scale. It is a sampled overview, not an all-frame spectral measurement or calibrated sound-pressure estimate. Peak and RMS are measured before PCM16 clipping/quantization; playback of the WAV reflects quantization and clipping.

## Optional API integration

Enter an HTTPS URL in Engineering mode and press **Send processed audio**. Merely entering a URL never uploads. No endpoint or credentials are saved. Changed processing settings disable send/export until Apply succeeds. HTTP 2xx means the destination accepted the request, not that downstream processing completed.

`upload.js` exports:

```js
import { uploadWav } from './upload.js';
const result = await uploadWav(processedWavBlob, 'https://service.example/upload', 'processed.wav');
```

The request is POST with multipart/form-data field `file`. Let the browser set the Content-Type boundary. The request omits cookies and has a 30-second abort timeout. Do not embed private API keys in JavaScript or GitHub. Authentication and custom field names must be adapted once the real API specification is known.

The server must accept multipart uploads and return appropriate CORS headers, such as `Access-Control-Allow-Origin: https://USERNAME.github.io`. If the API requires preflight, handle OPTIONS and allow POST and required headers. CORS is configured on the destination server; `no-cors` is not a fix because it makes success unverifiable. HTTPS Pages cannot normally upload to plain HTTP services on a tablet or local network. The same-origin localhost exception is for development only; local-network access may require additional browser permissions. Do not start another upload after an ambiguous timeout without checking whether the destination already received it; the generic endpoint has no deduplication contract.

## Tests

- `node --test tests/unit.test.js` runs dependency-free encoder, metrics, FFT, validation and mocked upload tests.
- Serve the app and open `tests/browser.html`, then press Run tests. Real browser OfflineAudioContext tests check bypass, notch rejection, cutoff response, gain and stereo. DOM fixtures simulate permission errors and missing features. Synthetic MediaStream recordings exercise capture without touching your microphone. A browser may require a user click to unlock real-time AudioContexts in these tests.
- See [TESTING.md](TESTING.md) for executed results and the remaining physical validation checklist.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Recording unavailable | Use HTTPS, update Silk, inspect diagnostics. Missing MediaDevices or Web Audio is a browser limitation. |
| USB input absent | Check host/OTG mode, data cable, power, USB firmware, OS support. Reconnect, then Enable microphone. A webpage cannot install a USB driver. |
| Permission denied | Allow website and OS app microphone permissions; close/reopen the page. |
| Microphone busy | Close other recording apps and retry. |
| Stereo refused | Use mono; verify firmware and reported channel count. |
| Filters rejected | Set enabled frequencies below the displayed processing Nyquist. Check the input bandwidth warning as well. |
| Clipping/distortion | Reduce digital gain. Input clipping requires reducing source/device gain or acoustic level; later filtering cannot undo it. |
| Gaps/early stops | Keep the tab visible, screen awake and other apps quiet. Compatibility capture is less robust under load. |
| WAV download behaves differently | Check Silk's Downloads view and download permission; Blob download behavior needs tablet testing. |
| Upload fails | Check API format, HTTPS, server response, CORS and network access; download WAV as a fallback. |

## Files

- `index.html`, `style.css`: responsive UI.
- `script.js`: device lifecycle, UI, capture coordination, playback and export.
- `audio-processor.js`: AudioWorklet PCM batching and stop/flush acknowledgement.
- `dsp.js`: native offline filters, metrics, FFT and validation.
- `wav-encoder.js`: PCM16 RIFF/WAVE encoder.
- `upload.js`: optional multipart uploader.
- `tests/`: Node and browser synthetic diagnostics.
- `.nojekyll`: static GitHub Pages deployment.

Web API references: [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet), [BiquadFilterNode Q semantics](https://developer.mozilla.org/en-US/docs/Web/API/BiquadFilterNode/Q).
