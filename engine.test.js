import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuiz, audit, auditItem, reportToMarkdown } from './engine.js';

const QUIZ = `1. Which process do plants use?
A) Respiration
B) Photosynthesis*
C) Digestion
D) Transpiration

2. The organelle that produces most ATP is the
A) nucleus
B) ribosome
C) mitochondrion*
D) vesicle

3. Which statement about enzymes is correct?
A) Enzymes are always consumed.
B) Enzymes lower the activation energy of a reaction.*
C) Enzymes are only found in animal cells.
D) Enzymes work only at a single fixed temperature.

4. Which of the following is a greenhouse gas?
A) Nitrogen
B) Oxygen
C) Carbon dioxide*
D) Argon
`;

test('parses four items with labelled options and keys', () => {
  const items = parseQuiz(QUIZ);
  assert.equal(items.length, 4);
  assert.equal(items[0].options.length, 4);
  assert.equal(items[0].options.find((o) => o.isKey).label, 'B');
  assert.equal(items[3].options.find((o) => o.isKey).label, 'C');
});

test('a trailing Answer: line sets the key', () => {
  const items = parseQuiz('1. Two plus two is\nA) 3\nB) 4\nC) 5\nAnswer: B\n');
  assert.equal(items[0].options.find((o) => o.isKey).label, 'B');
});

test('(correct) marker is stripped from the option text', () => {
  const items = parseQuiz('1. Sky colour?\nA) green\nB) blue (correct)\n');
  const key = items[0].options.find((o) => o.isKey);
  assert.equal(key.text, 'blue');
});

test('flags absolute words in distractors when the key is hedged', () => {
  const items = parseQuiz(QUIZ);
  const r = auditItem(items[2], 2);
  assert.ok(r.flags.some((f) => f.id === 'absolutes-in-distractors'));
});

test('flags a negatively worded stem', () => {
  const items = parseQuiz('6. Which of the following is NOT a function of the liver?\nA) Storing glycogen\nB) Producing bile\nC) Producing insulin*\n');
  const r = auditItem(items[0], 0);
  assert.ok(r.flags.some((f) => f.id === 'negation-stem'));
});

test('flags the longest-option key', () => {
  const items = parseQuiz('5. Which best describes osmosis?\nA) Movement of salt\nB) Diffusion of gas\nC) The movement of water across a partially permeable membrane from higher to lower water potential.*\nD) Active pumping\n');
  const r = auditItem(items[0], 0);
  assert.ok(r.flags.some((f) => f.id === 'longest-key'));
});

test('flags an article cue in the stem', () => {
  const items = parseQuiz('2. A protein that speeds up a reaction is an\nA) enzyme*\nB) membrane\nC) tissue\nD) vacuole\n');
  const r = auditItem(items[0], 0);
  assert.ok(r.flags.some((f) => f.id === 'article-cue'));
});

test('flags all of the above', () => {
  const items = parseQuiz('1. Which are mammals?\nA) Dogs\nB) Cats\nC) All of the above*\n');
  const r = auditItem(items[0], 0);
  assert.ok(r.flags.some((f) => f.id === 'all-none-above'));
});

test('flags convergent options', () => {
  const items = parseQuiz('8. Which describes the active site?\nA) A region that binds the substrate and lowers activation energy\nB) A region that binds the substrate and lowers activation energy*\nC) A lipid bilayer\n');
  const r = auditItem(items[0], 0);
  assert.ok(r.flags.some((f) => f.id === 'convergent-options'));
});

test('an item with no key is reported, not guessed at', () => {
  const items = parseQuiz('1. Which is a gas?\nA) Iron\nB) Oxygen\n');
  const r = auditItem(items[0], 0);
  assert.equal(r.unaudited, true);
  assert.ok(r.flags.some((f) => f.id === 'no-key'));
});

test('summary counts and markdown report render', () => {
  const result = audit(QUIZ);
  assert.equal(result.summary.itemCount, 4);
  assert.equal(result.summary.auditedCount, 4);
  assert.ok(result.summary.meanRisk > 0);
  assert.ok(result.items[2].flags.some((f) => f.id === 'absolutes-in-distractors'));
  const md = reportToMarkdown(result);
  assert.match(md, /Items audited: 4 of 4/);
  assert.match(md, /### Q1/);
});

test('key-position clustering is reported on a longer quiz', () => {
  const items = Array.from({ length: 6 }, (_, i) => `${i + 1}. Question ${i + 1}?\nA) one\nB) two*\nC) three\nD) four`).join('\n\n');
  const result = audit(items);
  assert.ok(result.classFlags.some((f) => f.id === 'key-position'));
});

test('empty input produces an empty, non-throwing result', () => {
  const result = audit('');
  assert.equal(result.summary.itemCount, 0);
  assert.equal(result.summary.cuedShare, 0);
});
