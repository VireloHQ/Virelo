import { createContext, useContext } from 'react';
import { DEFAULT_APPEARANCE, type Appearance } from '../../../../server/src/appearance';

export const AppearanceContext = createContext<{ value: Appearance }>({ value: DEFAULT_APPEARANCE });
export const useAppearance = () => useContext(AppearanceContext);
