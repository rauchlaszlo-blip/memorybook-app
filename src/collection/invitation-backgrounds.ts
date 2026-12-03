import type {CSSProperties} from 'react';
import type {InvitationDesign} from '../../shared/invitation-design';
import catalog from './invitation-backgrounds.json';

export type InvitationBackground = {id: string; name: string; bg: string; image?: string; svg?: string; size: string; group?: string; raster?: boolean};
export const INVITATION_BACKGROUNDS: readonly InvitationBackground[] = catalog;

/** Only this bundled catalog supplies CSS/SVG; saved documents contain safe IDs/colors. */
export function getInvitationBackgroundStyle(background: InvitationDesign['background']): CSSProperties {
  const entry = INVITATION_BACKGROUNDS.find(item => item.id === background.id);
  let image = entry?.image || 'none';
  const tint = /^#[\da-f]{6}$/i.test(background.patternColor || '') ? background.patternColor : null;
  if (entry?.svg) {
    const svg = tint ? entry.svg.replace(/#[\da-f]{6}/gi, tint) : entry.svg;
    image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  } else if (entry && !entry.raster && tint) {
    image = image.replace(/#[\da-f]{6}([\da-f]{2})?/gi, (_match, alpha) => tint + (alpha || ''));
  }
  return {backgroundColor: background.baseColor, backgroundImage: image, backgroundSize: entry?.size || 'auto', backgroundRepeat: entry?.raster || entry?.svg ? 'no-repeat' : 'repeat'};
}
