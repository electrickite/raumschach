/**
 * Two-dimensional piece artwork, drawn to match the 3D models. Pieces a variant
 * defines without a known icon are shown as their letter on a disc. Also holds the
 * icon for a player's ID.
 */
import { svg } from './dom.js';

const BASE = '<path d="M11 40h26v5H11z"/>';
const STEM = '<path d="M17 24h14l4 16H13z"/>';

const ICONS = {
  king: `<path class="cross" d="M24 14V4M20 7.5h8"/><path class="cross-fill" d="M24 14V4M20 7.5h8"/>${BASE}<path d="M15 21c-3-3-4-6-2-8 3-3 8-1 11 3 3-4 8-6 11-3 2 2 1 5-2 8l2 19H13z"/><path class="line" d="M16 30h16"/>`,
  queen: `${BASE}<path d="M13 40l-2-16-5-12 8 7 2-12 5 11 3-14 3 14 5-11 2 12 8-7-5 12-2 16z"/><path class="line" d="M13 31h22"/>`,
  rook: `${BASE}<path d="M15 21h18l2 19H13z"/><path d="M12 8h6v4h3V8h6v4h3V8h6v13H12z"/>`,
  bishop: `${BASE}${STEM}<path d="M24 8c6 4 9 8 9 12 0 5-4 8-9 8s-9-3-9-8c0-4 3-8 9-12z"/><circle cx="24" cy="6" r="3"/><path class="line" d="M28 13l-5 9"/>`,
  knight: `${BASE}<path d="M14 40c0-8 7-11 8-17-3 0-5 3-8 4-3 0-6-3-5-6l7-9c1-3 3-5 6-5l2-5 4 5c7 3 9 10 9 18 0 6-2 10-2 15z"/><circle class="dot" cx="20" cy="14.5" r="1.8"/>`,
  unicorn: `${BASE}<path d="M17 28h14l4 12H13z"/><path d="M29 2C17 3 11 11 14 20c2 7 11 11 21 4-9 1-14-3-14-10 0-5 3-9 8-12z"/>`,
  pawn: `${BASE}${STEM}<circle cx="24" cy="17" r="8.5"/>`,
};

export function pieceIcon(variant, piece) {
  const letter = piece.toUpperCase();
  const color = piece === letter ? 'white' : 'black';
  const markup = Object.hasOwn(ICONS, variant.pieces[letter].icon ?? '')
    ? ICONS[variant.pieces[letter].icon]
    : `<circle cx="24" cy="24" r="19"/><text x="24" y="33">${letter}</text>`;
  return svg(markup, '0 0 48 48', `piece ${color}`);
}

/** A person with a key. */
export const playerIdIcon = () => svg(
  '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a6 6 0 0 1 8.5-5.4"/><circle cx="15.5" cy="16.5" r="3"/><path d="M17.6 14.4 22 10M19.6 12.4l1.8 1.8"/>',
  '0 0 24 24', 'icon');
