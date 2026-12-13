import { isAppearance, normalizeAppearance, type Appearance } from './appearance';
const key = 'virelo.appearance.v1';
export function readAppearance(): Appearance {
  try { return normalizeAppearance(JSON.parse(localStorage.getItem(key) || 'null')); }
  catch { return normalizeAppearance(null); }
}
export function writeAppearance(value: Appearance): Appearance {
  if (!isAppearance(value)) throw new Error('Choose a controller style and a six-digit hex color.');
  const appearance = normalizeAppearance(value);
  try { localStorage.setItem(key, JSON.stringify(appearance)); }
  catch { throw new Error('Could not save appearance. Allow browser storage and try again.'); }
  return appearance;
}

let remote:import('../hosting/collections').CollectionRequest | undefined;
export function bindAppearance(request:typeof remote) {
  remote=request;
}

export const appearanceStorageApi = {
  appearance: async () => remote ? normalizeAppearance((await remote({op:'appearance'})).appearance) : readAppearance(),
  saveAppearance: async (value:Appearance) => {
    if (remote) return normalizeAppearance((await remote({op:'appearance',value})).appearance);
    const saved=writeAppearance(value);
    if (typeof window!=='undefined') window.dispatchEvent(new CustomEvent('virelo-collection',{detail:{owner:'admin',appearance:true}}));
    return saved;
  }
};
