/** Versioned, data-only invitation document. No arbitrary CSS, HTML or URLs. */
export const INVITATION_WIDTH = 560 as const;
export const INVITATION_HEIGHT = 780 as const;
export const INVITATION_FONT_IDS = ['georgia', 'arial', 'cursive'] as const;
export const INVITATION_FIELD_IDS = ['coupleNames', 'invitationText', 'eventDate', 'eventLocation', 'guestName'] as const;
export const INVITATION_BACKGROUND_IDS: readonly string[] = [
  ...Array.from({length: 20}, (_, i) => `pattern-${i + 1}`),
  ...Array.from({length: 10}, (_, i) => `flower-${i + 1}`),
  ...Array.from({length: 10}, (_, i) => `arch-${i + 1}`),
  'original-tropical-light', 'original-tropical-night', 'original-romantic-hearts',
  'original-botanical-sage', 'original-celebration',
  ...Array.from({length: 10}, (_, i) => `watercolor-${i + 1}`),
];
export type InvitationFontId = typeof INVITATION_FONT_IDS[number];
export type InvitationFieldId = typeof INVITATION_FIELD_IDS[number];
export type InvitationTextObject = {
  id: string;
  type: 'text';
  x: number;
  y: number;
  width: number;
  rotation: number;
  content: {kind: 'literal'; text: string} | {kind: 'field'; field: InvitationFieldId; prefix?: string; suffix?: string};
  fontId: InvitationFontId;
  fontSize: number;
  fontWeight: 400 | 700;
  fontStyle: 'normal' | 'italic';
  align: 'left' | 'center' | 'right';
  color: string;
  lineHeight: number;
  letterSpacing: number;
};
export type InvitationDesign = {
  version: 1;
  catalogVersion: 1;
  width: typeof INVITATION_WIDTH;
  height: typeof INVITATION_HEIGHT;
  background: {id: string | null; baseColor: string; patternColor: string | null};
  pages: {front: InvitationTextObject[]; details: InvitationTextObject[]};
};
export type InvitationPageId = keyof InvitationDesign['pages'];
