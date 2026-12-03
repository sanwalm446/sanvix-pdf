import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canCommitSpeechTurn,
  classifyMicrophoneError,
  computeRmsLevel,
  createInitialVadState,
  DEFAULT_VAD_CONFIG,
  evaluateVadFrame,
  formatAssistantErrorMessage,
  mergeSpeechSegments,
  shouldIgnoreEchoTranscript,
  stripMarkdownForSpeech,
} from './voiceConversation';

test('mergeSpeechSegments joins finalized and interim hypotheses cleanly', () => {
  assert.equal(mergeSpeechSegments('Create a post', 'for my school'), 'Create a post for my school');
  assert.equal(mergeSpeechSegments('', '  hello world  '), 'hello world');
  assert.equal(mergeSpeechSegments('Mujhe aik post chahiye', ''), 'Mujhe aik post chahiye');
});

test('canCommitSpeechTurn prevents duplicate submissions and honors processing lock', () => {
  assert.equal(
    canCommitSpeechTurn({
      transcript: 'Make it more professional',
      isProcessing: false,
      lastCommittedText: '',
      lastCommittedAtMs: 0,
      nowMs: 5000,
    }),
    true
  );

  // Blocked while processing
  assert.equal(
    canCommitSpeechTurn({
      transcript: 'Make it more professional',
      isProcessing: true,
      lastCommittedText: '',
      lastCommittedAtMs: 0,
      nowMs: 5000,
    }),
    false
  );

  // Blocked within duplicate repeat window
  assert.equal(
    canCommitSpeechTurn({
      transcript: 'Make it more professional',
      isProcessing: false,
      lastCommittedText: 'make it more professional',
      lastCommittedAtMs: 4200,
      nowMs: 5000,
    }),
    false
  );

  // Allowed after repeat window elapses
  assert.equal(
    canCommitSpeechTurn({
      transcript: 'Make it more professional',
      isProcessing: false,
      lastCommittedText: 'make it more professional',
      lastCommittedAtMs: 1000,
      nowMs: 5000,
    }),
    true
  );
});

test('shouldIgnoreEchoTranscript ignores assistant self-bleed within 900ms while permitting user interrupts', () => {
  const spoken = 'Here is a professional marketing post for your school admissions campaign.';
  assert.equal(shouldIgnoreEchoTranscript('professional marketing post for your school', spoken, 300), true);
  assert.equal(shouldIgnoreEchoTranscript('stop wait', spoken, 200), false);
  assert.equal(shouldIgnoreEchoTranscript('Make it shorter in Urdu', spoken, 300), false);
  assert.equal(shouldIgnoreEchoTranscript('professional marketing post', spoken, 1500), false);
});

test('evaluateVadFrame tolerates brief speech pauses and commits after sustained trailing silence', () => {
  let state = createInitialVadState();
  const segStart = 1000;

  // Speech starts
  let res = evaluateVadFrame(state, 0.08, 1200, segStart, DEFAULT_VAD_CONFIG);
  assert.equal(res.action, 'listening');
  state = res.nextState;

  // Continued speech past minSpeechMs (260ms)
  res = evaluateVadFrame(state, 0.07, 1600, segStart, DEFAULT_VAD_CONFIG);
  assert.equal(res.action, 'listening');
  state = res.nextState;

  // Brief 700ms pause mid-sentence — must keep listening, not commit prematurely
  res = evaluateVadFrame(state, 0.004, 2300, segStart, DEFAULT_VAD_CONFIG);
  assert.equal(res.action, 'listening');
  state = res.nextState;

  // User resumes speaking
  res = evaluateVadFrame(state, 0.09, 2500, segStart, DEFAULT_VAD_CONFIG);
  assert.equal(res.action, 'listening');
  state = res.nextState;

  // Silence exceeds silenceCommitMs (1450ms) -> commit
  res = evaluateVadFrame(state, 0.003, 4050, segStart, DEFAULT_VAD_CONFIG);
  assert.equal(res.action, 'commit');
});

test('evaluateVadFrame discards empty noise spikes without firing transcription', () => {
  let state = createInitialVadState();
  const res1 = evaluateVadFrame(state, 0.05, 1100, 1000, DEFAULT_VAD_CONFIG);
  state = res1.nextState;
  const res2 = evaluateVadFrame(state, 0.002, 2700, 1000, DEFAULT_VAD_CONFIG);
  assert.equal(res2.action, 'discard_empty');
});

test('computeRmsLevel calculates normalized RMS energy cleanly', () => {
  assert.equal(computeRmsLevel([]), 0);
  assert.ok(Math.abs(computeRmsLevel([0.5, -0.5, 0.5, -0.5]) - 0.5) < 0.001);
});

test('stripMarkdownForSpeech formats markdown cleanly for TTS', () => {
  const md = '### Admissions Open!\n- **Qualified Teachers**\n- *Modern Labs*\nVisit [our site](https://example.com).';
  const clean = stripMarkdownForSpeech(md);
  assert.ok(!clean.includes('#'));
  assert.ok(!clean.includes('**'));
  assert.ok(clean.includes('Admissions Open!'));
  assert.ok(clean.includes('our site'));
});

test('classifyMicrophoneError maps permission denial and missing hardware gracefully', () => {
  assert.equal(classifyMicrophoneError('NotAllowedError').code, 'permission-denied');
  assert.equal(classifyMicrophoneError('audio-capture').code, 'no-device');
  assert.match(classifyMicrophoneError('NotAllowedError').userMessage, /text chat/i);
});

test('formatAssistantErrorMessage condenses verbose 429 quota payloads cleanly', () => {
  const rawQuota =
    'You exceeded your current quota, please check your plan... Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20';
  const friendly = formatAssistantErrorMessage(new Error(rawQuota));
  assert.doesNotMatch(friendly, /https?:\/\//);
  assert.match(friendly, /limit reached/i);
  assert.equal(formatAssistantErrorMessage(new Error('Simple failure')), 'Simple failure');
});
