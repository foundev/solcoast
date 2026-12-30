import type { InteriorId } from './interiors';
import type { WallFinish } from './wallMaterials';

/** How an enterable venue looks from the street. Colours tint the scanned finish. */
export interface VenueExterior {
  finish: WallFinish;
  wall: number;
  /** Cornice, belt courses and pilasters */
  trim: number;
  /** Base course along the pavement */
  plinth: number;
}

export const VENUE_EXTERIORS: Record<InteriorId, VenueExterior> = {
  'hotel-solaire': { finish: 'stucco', wall: 0xf2d3c1, trim: 0xf7f0e4, plinth: 0xb39a86 },
  'club-neon': { finish: 'brick_painted', wall: 0x8d7d8c, trim: 0x37323a, plinth: 0x4d464f },
  'cafe-habana': { finish: 'stucco_rough', wall: 0xeabb6e, trim: 0xf4ead6, plinth: 0xa2543c },
  'wynwood-gallery': { finish: 'brick_painted', wall: 0xf1ede4, trim: 0x3d4145, plinth: 0x6c6d6a },
  'sol-customs': { finish: 'brick', wall: 0xffffff, trim: 0x4a4d50, plinth: 0x5d5a56 },
  'biscayne-vault': { finish: 'stone', wall: 0xf1e6cf, trim: 0xd9caaa, plinth: 0x85796a },
  'marina-charter': { finish: 'siding', wall: 0xf3f4f0, trim: 0x3d6f8e, plinth: 0x6d8796 },
  'neon-arcade': { finish: 'brick_painted', wall: 0x5fa3a4, trim: 0xf0e2c4, plinth: 0x3c6466 },
  'keysol-safehouse': { finish: 'stucco', wall: 0xf5ede0, trim: 0xdccfb9, plinth: 0xb8a994 },
  'bayview-penthouse': { finish: 'stone', wall: 0xdcd3c4, trim: 0x8f7a56, plinth: 0x7c7467 },
  'emerald-casino': { finish: 'stone', wall: 0xeadfc6, trim: 0x3f7d67, plinth: 0x3f5f54 },
  'sol-precinct': { finish: 'concrete', wall: 0xdedbd0, trim: 0x55748f, plinth: 0x7c8084 },
  'biscayne-med': { finish: 'stucco', wall: 0xf5f5f1, trim: 0x6ba9b6, plinth: 0xb3c0c3 },
  'ocean-gym': { finish: 'stucco_rough', wall: 0xf0b698, trim: 0xf9f0e2, plinth: 0x5d8c92 },
  'starlight-studio': { finish: 'brick', wall: 0xf3e4da, trim: 0x4b4246, plinth: 0x5b5253 },
  'port-hangar': { finish: 'siding', wall: 0xe6e8e4, trim: 0x3f6f98, plinth: 0x8b9296 },
  'airport-terminal': { finish: 'concrete', wall: 0xf1f1ec, trim: 0x3f6f98, plinth: 0x969b9d },
  'port-exchange': { finish: 'brick_painted', wall: 0xe2dccb, trim: 0x4b8a83, plinth: 0x77787a },
  'sunset-observatory': { finish: 'stone', wall: 0xf3ebdb, trim: 0xb08f56, plinth: 0x857a69 },
  'grove-conservatory': { finish: 'brick_painted', wall: 0xf2ede2, trim: 0x4c7a65, plinth: 0x6f8d7c },
  'highlands-motorsport': { finish: 'concrete', wall: 0xd6d3cc, trim: 0xa5443b, plinth: 0x5a5b5e },
  'pelican-lighthouse': { finish: 'stucco', wall: 0xf8f5ef, trim: 0xb8493e, plinth: 0x9a9c9a },
};

/** Flat roofs are a pale, slightly dirty membrane whatever colour the walls are. */
export const VENUE_ROOF = { finish: 'concrete' as WallFinish, color: 0xcfc9bd };
