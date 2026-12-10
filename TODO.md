# TODO

## Voice input

Dictation uses the browser's speech recognition. That has three problems:

- Accuracy in Chrome is poor, especially on drug names, and the app can only set the language.
- Chrome typically sends the audio to Google, which conflicts with the no-retention goal.
- It fails in Chromium browsers that can't reach a speech service (seen in Ardia).

**Plan:** record audio in the app, transcribe it through the AI Worker with a zero-retention
model, and put the transcript in the text box for the doctor to check. Text would appear after
the doctor stops talking, not live.

**First test (Dec 2026):** 6 generated Indian-English clips through OpenRouter, not real voices,
and not compared with Chrome on the same clips.

| Model | Safety retention flag | Clips with no name or dose errors | Time per clip | Cost per 12 s |
|---|---|---|---|---|
| Voxtral Small (`mistral/zdr`) | No | 3 of 6 | ~2 s | $0.0012 |
| Gemini 3.1 Flash Lite (Vertex) | Yes | 4 of 6 | ~2 s | $0.00025 |
| Gemini 3.8 Flash (Vertex) | Yes | 5 of 5 (1 rate-limited) | 6-9 s | ~$0.002 |

Voxtral is the best option without the retention flag. Gemini 3.8 Flash was the most accurate,
so it's only worth using if that flag is judged acceptable.

**Next steps:**

- [ ] Record 5-10 real dictations with made-up patients, including drug names Chrome gets wrong.
      Keep them out of this repo, since it's public.
- [ ] Compare the models and Chrome on those clips, then pick one.
- [ ] Build recording and a Worker transcription route, covered by the same daily limits. Don't
      store the audio.
- [ ] Add voice to the eval.

**Keep in mind:**

- OpenRouter refuses audio requests when the key has under $0.50 of balance.
- A wrong but plausible drug name that has a dose gets past both the parser's questions and the
  dose block, so the doctor must be able to read and correct the transcript before sending.

**Related decision:** combination tablets like Montek LC and Glycomet GP 2 can come back with no
dose, so the dose block stops them until the doctor adds one (e.g. "1 tablet"). Decide whether
"tab" should count as one tablet when no other dose is given. That would fill in a dose the
doctor didn't say.
