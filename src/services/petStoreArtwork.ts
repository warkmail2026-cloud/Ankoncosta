// Client-only static artwork imports for Unique Pet Store companions.
// Never import this module from Node/Express server files.
import astralKitsuneArt from '../assets/images/pet_astral_kitsune_1798138486610.jpg';
import obsidianWyrmArt from '../assets/images/pet_obsidian_wyrm_1798138487020.jpg';
import sakuraBunnyArt from '../assets/images/pet_sakura_bunny_1798138486997.jpg';
import nebulaLynxArt from '../assets/images/pet_nebula_lynx_1798138485497.jpg';
import crownPhoenixArt from '../assets/images/pet_crown_phoenix_1798138487906.jpg';

export const PET_STORE_ARTWORK_BY_ID: Record<string, string> = {
  unique_astral_kitsune: astralKitsuneArt,
  unique_obsidian_wyrm: obsidianWyrmArt,
  unique_sakura_bunny: sakuraBunnyArt,
  unique_nebula_lynx: nebulaLynxArt,
  unique_crown_phoenix: crownPhoenixArt,
};

export function resolvePetArtworkUrl(catalogId?: string, explicitUrl?: string): string | undefined {
  if (explicitUrl && explicitUrl.trim()) return explicitUrl;
  if (catalogId && PET_STORE_ARTWORK_BY_ID[catalogId]) {
    return PET_STORE_ARTWORK_BY_ID[catalogId];
  }
  return undefined;
}
