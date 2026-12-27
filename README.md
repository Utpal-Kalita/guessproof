# GuessProof

A cue auditor for multiple-choice questions.

Paste a quiz, and GuessProof reports the surface cues that let a student pick the correct option without knowing the material: the key being the longest option, the article in the stem agreeing with only one option, absolute words in the distractors, "all of the above", convergent options, stem-to-key echoing, negative wording, and key-position clustering. Every flag quotes the text that triggered it and suggests a fix.

Live: https://utpal-kalita.github.io/guessproof/

## Why

Assessment-writing guidance says to keep options similar in length, avoid absolutes in distractors, keep grammar consistent with the stem, and distribute the key across positions. These are easy rules to state and easy to break without noticing. GuessProof checks a whole quiz in one pass and shows where the answer is being given away.

## How it works

- `engine.js` parses a plain-text quiz (numbered questions, lettered options, key marked with `*` or `(correct)`, or an `Answer: B` line) and runs nine deterministic rules over each item.
- Each rule returns a severity, the evidence that fired it, and a fix.
- The page renders a per-item risk score, a class-level cue-answerable share, and a Markdown report you can download.
- No model, no network, no dependencies. The audit runs in the browser.

## Tests

```
node --test
```

Thirteen tests cover parsing, each rule, the class-level flag and the empty-input case.

## What it does not do

It flags surface cues, not content quality. A flagged item can still be a good question, and a clean item can still be a bad one. It does not judge whether a distractor is plausible to a student who has not studied, and it says nothing about item difficulty.

## License

MIT
