import { selectGuideCard } from './cli-guide.mjs';
import { guideTurn } from './water-guide-policy.mjs';
export { assessMastery, guideTurn } from './water-guide-policy.mjs';

// The local owner may opt into CLI classification. Its choice can vary the phrasing
// of an open prompt. Only the server policy controls privileges, hints and grading.
export async function guideTurnWithProvider(input, select = selectGuideCard, mode = process.env.WATER_GUIDE) {
  const reply = guideTurn(input);
  if (mode !== 'cli' || !input.localInstructor || reply.action !== 'question') return { ...reply, provider: 'local' };
  const prompts = {
    evidence: reply.text,
    prediction: 'What do you predict would happen to the reading in your next trial?'
  };
  try {
    const choice = await select(input.message, Object.keys(prompts), {
      track: input.design?.instrument === 'temperature' ? 'controls' : 'instruments',
      strength: input.strength, phase: input.run ? 'evidence' : 'design'
    });
    if (!Object.hasOwn(prompts, choice.id)) throw new Error('Unavailable guide card');
    return { ...reply, text: prompts[choice.id], provider: 'codex-cli' };
  } catch {
    return { ...reply, provider: 'local-fallback' };
  }
}
