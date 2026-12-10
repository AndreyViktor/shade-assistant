export type SpeakerAssignment = 'person-1' | 'person-2' | 'overlap';

export function isSpeakerAssignment(
  value: unknown,
): value is SpeakerAssignment {
  return value === 'person-1' || value === 'person-2' || value === 'overlap';
}
