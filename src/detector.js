'use strict';
// Heuristic "is this a question directed at me?" detector. Runs in <1ms so it
// never adds latency; the hotkey (answerNow) covers anything it misses.

const QUESTION_START = /^(so,?\s+|and\s+|okay,?\s+|ok,?\s+|alright,?\s+|now,?\s+)?(what|why|how|when|where|who|whom|which|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|had|may|might|shall)\b/i;

const PROMPT_PHRASES = new RegExp('\\b(' + [
  'tell me', 'walk me through', 'take me through', 'explain', 'describe', 'talk (me )?(about|through)',
  'give (me )?an example', 'share (an?|your|some)', 'how would you', 'what would you', "what's your",
  'what is your', 'why did you', 'have you ever', 'can you', 'could you', 'would you', 'design an?',
  'implement', 'write (a|an|me|some)', 'difference between', 'compare', 'pros and cons',
  'your (thoughts|take|opinion)', 'i(\'d| would) like (you|to hear)', 'help me understand'
].join('|') + ')\\b', 'i');

const FILLER = /^(yeah|yes|no|okay|ok|right|sure|cool|great|nice|got it|uh+|um+|hmm+|mhm|thanks?( you)?)[.!?]*$/i;

function lastSentence(text) {
  const parts = text.trim().split(/(?<=[.!?])\s+/);
  return parts[parts.length - 1] || '';
}

function isQuestion(text) {
  const t = (text || '').trim();
  if (!t || FILLER.test(t)) return false;
  if (t.split(/\s+/).length < 3) return false;
  if (/\?["')\]]*\s*$/.test(t)) return true;          // ends with "?"
  const last = lastSentence(t);
  if (QUESTION_START.test(last)) return true;          // "what is a closure"
  if (PROMPT_PHRASES.test(last)) return true;          // "tell me about yourself."
  return /\?/.test(t) && PROMPT_PHRASES.test(t);       // question earlier in the utterance
}

module.exports = { isQuestion };
