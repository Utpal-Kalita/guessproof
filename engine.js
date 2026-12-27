// GuessProof — a cue auditor for multiple-choice questions.
// Deterministic, dependency-free. Given a quiz it reports the cues that let a
// student pick the key without knowing the material, with the text that
// triggered each flag and a concrete fix.

const STOPWORDS = new Set(('a an the and or but if then than that this these those of in on at to for from with without into over under about as is are was were be been being it its their there here which what who whom whose how why when where not no nor so such can could may might must shall should will would do does did done have has had more most less least other another same own only very just also both each few many some any all none').split(/\s+/));

export function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function trimPunct(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// Parse a plain-text quiz into items. Options may mark the key with a trailing
// asterisk or "(correct)"; otherwise a line such as "Answer: B" sets it.
export function parseQuiz(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const items = [];
  let cur = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) continue; // markdown headings are not questions

    const ansMatch = line.match(/^(?:answer|ans|key|correct)\s*[:\-]?\s*\(?([A-Ha-h])\)?\s*$/i);
    if (ansMatch && cur) {
      cur.answerLetter = ansMatch[1].toUpperCase();
      continue;
    }

    const optMatch = line.match(/^\(?([A-Ha-h])[).:]\s+(.*)$/);
    if (optMatch && cur) {
      let text = optMatch[2].trim();
      let isKey = false;
      if (/\*+\s*$/.test(text)) {
        isKey = true;
        text = text.replace(/\s*\*+\s*$/, '').trim();
      }
      if (/\((?:correct|answer|key)\)\s*$/i.test(text)) {
        isKey = true;
        text = text.replace(/\s*\((?:correct|answer|key)\)\s*$/i, '').trim();
      }
      cur.options.push({ label: optMatch[1].toUpperCase(), text, isKey });
      continue;
    }

    const qMatch = line.match(/^(?:Q\s*)?(\d{1,3})[).:]\s*(.*)$/);
    if (qMatch) {
      if (cur) items.push(cur);
      cur = { number: Number(qMatch[1]), stem: qMatch[2].trim(), options: [], answerLetter: null };
      continue;
    }

    if (cur) {
      if (cur.options.length === 0) cur.stem = `${cur.stem} ${line}`.trim();
      else {
        const last = cur.options[cur.options.length - 1];
        last.text = `${last.text} ${line}`.trim();
      }
    }
  }
  if (cur) items.push(cur);

  for (const it of items) {
    it.stem = trimPunct(it.stem);
    it.options.forEach((o) => { o.text = trimPunct(o.text); });
    if (it.answerLetter) {
      it.options.forEach((o) => { if (o.label === it.answerLetter) o.isKey = true; });
    }
  }
  return items;
}

const SEVERITY_WEIGHT = { strong: 35, moderate: 18, weak: 8 };

function flag(id, label, severity, evidence, fix) {
  return { id, label, severity, evidence, fix };
}

const ABSOLUTES = /\b(always|never|only|all|none|every|must|cannot|entirely|completely|solely)\b/i;

export function auditItem(item, index) {
  const flags = [];
  const options = item.options || [];
  const key = options.find((o) => o.isKey);
  const distractors = options.filter((o) => !o.isKey);

  if (!key) {
    flags.push(flag(
      'no-key',
      'No answer key found',
      'moderate',
      'This item has no option marked with * or (correct) and no "Answer: B" line.',
      'Mark the correct option so the auditor can tell the key from the distractors.',
    ));
    return { index, number: item.number, stem: item.stem, keyLabel: null, keyText: null, flags, risk: 0, unaudited: true };
  }

  const keyLen = key.text.length;
  const distLens = distractors.map((o) => o.text.length);
  const meanDist = distLens.length ? distLens.reduce((a, b) => a + b, 0) / distLens.length : 0;
  const longestDist = distLens.length ? Math.max(...distLens) : 0;

  // 1. The key is the longest option, and noticeably so.
  if (distractors.length && keyLen > longestDist && keyLen >= meanDist * 1.25 && keyLen - meanDist >= 12) {
    flags.push(flag(
      'longest-key',
      'The correct answer is the longest option',
      'strong',
      `Key is ${keyLen} characters; distractors average ${Math.round(meanDist)}.`,
      'Bring option lengths into a similar band. If the key needs a qualifier to be true, add a comparable qualifier to at least one distractor.',
    ));
  }

  // 2. The key is the most specific option (numbers, proper nouns) while distractors are generic.
  const specificity = (t) => {
    const digits = (t.match(/\d/g) || []).length;
    const proper = (t.match(/(?<!^)\b[A-Z][a-z]{2,}\b/g) || []).length;
    return digits * 2 + proper;
  };
  const keySpec = specificity(key.text);
  const maxDistSpec = distractors.length ? Math.max(...distractors.map((o) => specificity(o.text))) : 0;
  if (keySpec >= 2 && keySpec > maxDistSpec) {
    flags.push(flag(
      'specific-key',
      'The correct answer is the most detailed option',
      'moderate',
      `Key carries ${keySpec} specificity points (digits and proper nouns); distractors peak at ${maxDistSpec}.`,
      'Give at least one distractor the same kind of detail, so detail is not a proxy for correctness.',
    ));
  }

  // 3. Absolute language in distractors while the key is hedged.
  const absDist = distractors.filter((o) => ABSOLUTES.test(o.text));
  if (absDist.length && !ABSOLUTES.test(key.text)) {
    flags.push(flag(
      'absolutes-in-distractors',
      'Distractors use absolute words the key avoids',
      'moderate',
      `Distractor${absDist.length > 1 ? 's' : ''}: ${absDist.map((o) => `${o.label}) ${o.text}`).join(' | ')}`,
      'Remove or hedge absolute words in distractors ("always", "never", "only"), or use them in the key too where the statement truly is absolute.',
    ));
  }

  // 4. All/none of the above.
  const allNone = options.filter((o) => /^(all|none) of the above\b/i.test(o.text));
  if (allNone.length) {
    flags.push(flag(
      'all-none-above',
      '"All/None of the above" present',
      'strong',
      `Option${allNone.length > 1 ? 's' : ''} ${allNone.map((o) => o.label).join(', ')} rely on the other options being read and compared.`,
      'Replace with a substantive option, or keep it only if you are deliberately testing option comparison.',
    ));
  }

  // 5. Article cue: stem ends with "a"/"an".
  const article = item.stem.match(/\b(a|an)\s*[:\-]?\s*$/i);
  if (article) {
    const wantsVowel = article[1].toLowerCase() === 'an';
    const startsVowel = (t) => /^[aeiou]/i.test(t.trim());
    const keyMatches = startsVowel(key.text) === wantsVowel;
    const anyDistMismatch = distractors.some((o) => startsVowel(o.text) !== wantsVowel);
    if (keyMatches && anyDistMismatch) {
      flags.push(flag(
        'article-cue',
        'The article in the stem gives the key away',
        'strong',
        `Stem ends with "${article[1]}", and the key starts with "${key.text.trim()[0]}".`,
        'Rewrite the stem to avoid the article ("Which of these ...?"), or make every option grammatically fit.',
      ));
    }
  }

  // 6. Stem-to-key word overlap the distractors do not share.
  const stemWords = words(item.stem);
  const keyOverlap = words(key.text).filter((w) => stemWords.includes(w)).length;
  const distOverlap = distractors.length
    ? Math.max(...distractors.map((o) => words(o.text).filter((w) => stemWords.includes(w)).length))
    : 0;
  if (keyOverlap >= 2 && keyOverlap > distOverlap) {
    flags.push(flag(
      'stem-echo',
      'The key echoes the stem more than the distractors do',
      'moderate',
      `Key repeats ${keyOverlap} content words from the stem; the closest distractor repeats ${distOverlap}.`,
      'Paraphrase the key, or repeat the same stem vocabulary in a distractor.',
    ));
  }

  // 7. Convergent options: two options that say nearly the same thing.
  for (let i = 0; i < options.length; i += 1) {
    for (let j = i + 1; j < options.length; j += 1) {
      const a = options[i];
      const b = options[j];
      const sim = jaccard(words(a.text), words(b.text));
      if (sim >= 0.6 && !(a.isKey && b.isKey)) {
        flags.push(flag(
          'convergent-options',
          'Two options overlap so much they cannot both be wrong',
          'moderate',
          `${a.label}) and ${b.label}) share ${Math.round(sim * 100)}% of their wording.`,
          'Make the two options distinct claims, so choosing between them requires knowing the material.',
        ));
        i = options.length;
        break;
      }
    }
  }

  // 8. Negatively worded stem.
  if (/\b(not|except|least)\b/i.test(item.stem)) {
    flags.push(flag(
      'negation-stem',
      'Stem is negatively worded',
      'moderate',
      `Stem: "${item.stem.slice(0, 120)}${item.stem.length > 120 ? '...' : ''}"`,
      'Ask the question positively where possible; negation adds errors that have nothing to do with the concept.',
    ));
  }

  // 9. Too few options.
  if (options.length && options.length < 3) {
    flags.push(flag(
      'few-options',
      'Fewer than three options',
      'weak',
      `${options.length} option${options.length === 1 ? '' : 's'}.`,
      'Use three or four plausible options so guessing carries less weight.',
    ));
  }

  const risk = Math.min(100, flags.reduce((sum, f) => sum + (SEVERITY_WEIGHT[f.severity] || 0), 0));
  return { index, number: item.number, stem: item.stem, keyLabel: key.label, keyText: key.text, flags, risk, unaudited: false };
}

export function audit(raw) {
  const items = parseQuiz(raw);
  const results = items.map((it, i) => auditItem(it, i));

  const audited = results.filter((r) => !r.unaudited);
  const cued = audited.filter((r) => r.flags.some((f) => f.severity === 'strong'));

  const keyPositions = {};
  for (const it of items) {
    const k = it.options.find((o) => o.isKey);
    if (k) keyPositions[k.label] = (keyPositions[k.label] || 0) + 1;
  }
  const classFlags = [];
  const withKey = audited.length;
  if (withKey >= 5) {
    for (const [label, count] of Object.entries(keyPositions)) {
      const share = count / withKey;
      if (share > 0.4) {
        classFlags.push(flag(
          'key-position',
          `Answer key clusters on ${label}`,
          'moderate',
          `${count} of ${withKey} keyed items answer ${label} (${Math.round(share * 100)}%).`,
          'Shuffle the key positions so a letter pattern cannot be learned.',
        ));
      }
    }
  }

  return {
    items: results,
    summary: {
      itemCount: results.length,
      auditedCount: audited.length,
      cuedCount: cued.length,
      cuedShare: audited.length ? cued.length / audited.length : 0,
      meanRisk: audited.length ? audited.reduce((s, r) => s + r.risk, 0) / audited.length : 0,
      keyPositions,
    },
    classFlags,
  };
}

export function reportToMarkdown(result) {
  const { summary } = result;
  const pct = Math.round(summary.cuedShare * 100);
  const lines = [];
  lines.push('# GuessProof cue audit');
  lines.push('');
  lines.push(`Items audited: ${summary.auditedCount} of ${summary.itemCount}`);
  lines.push(`Items answerable from cues alone: ${summary.cuedCount} (${pct}%)`);
  lines.push(`Mean cue risk: ${Math.round(summary.meanRisk)} / 100`);
  lines.push('');
  if (result.classFlags.length) {
    lines.push('## Whole-quiz flags');
    for (const f of result.classFlags) lines.push(`- **${f.label}** — ${f.evidence} Fix: ${f.fix}`);
    lines.push('');
  }
  lines.push('## Per item');
  for (const it of result.items) {
    lines.push('');
    lines.push(`### Q${it.number} — risk ${it.risk}`);
    lines.push(`> ${it.stem}`);
    if (it.keyLabel) lines.push(`Key: ${it.keyLabel}) ${it.keyText}`);
    if (!it.flags.length) lines.push('No cues found.');
    for (const f of it.flags) {
      lines.push(`- **${f.label}** (${f.severity}) — ${f.evidence} Fix: ${f.fix}`);
    }
  }
  return lines.join('\n');
}
