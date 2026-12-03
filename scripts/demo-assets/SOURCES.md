# Sample media sources

Every file in this folder was made for the Echoes demo by `scripts/make-demo-assets.ts`. None of it shows a real person, and none of it comes from a third party. The people, places and events in the sample archive (`src/server/services/demo-content.ts`) are fictional.

| File | Memory | How it was made |
|---|---|---|
| `class-photo.jpg` | Class photo, St. Mary's School | SVG illustration drawn in the script, rendered to JPEG with sharp |
| `kolam.jpg` | Amma's kolam for Pongal | SVG illustration drawn in the script, rendered to JPEG with sharp |
| `bicycle.jpg` | Thatha's black bicycle | SVG illustration drawn in the script, rendered to JPEG with sharp |
| `sarah-letter.jpg` | Letter from Sarah after graduation | SVG of lined paper with the letter text in the Windows "Ink Free" font, rendered to JPEG with sharp |
| `appointment-letter.pdf` | My first appointment letter | Built with pdfkit and the OFL-licensed Fraunces font; marked as a sample document |
| `kites-voice.wav` | Flying kites with Thatha on Marina Beach | Spoken by the Windows built-in speech synthesizer (System.Speech), 16 kHz mono; a synthetic voice, not a person |
| `amma-answering-machine.wav` | Answering machine message from Amma | Spoken by the Windows built-in speech synthesizer, 16 kHz mono |
| `diwali-lamps.webm` | Home movie: Diwali lamps | A silent canvas animation recorded with MediaRecorder in headless Chromium (Playwright) |

The sample transcripts are typed sample text and are labeled "Sample content". They are never presented as the output of transcription or AI (Req 48.5). To see real transcription, configure a provider, turn transcription on in Settings, then record or upload a recording of your own: Echoes transcribes it automatically. Sample recordings already have a transcript, so they don't offer transcription.
