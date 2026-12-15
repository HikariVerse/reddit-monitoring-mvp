import { createContext } from 'react';

// The active result owns its actions, the workbench owns where its navigation lives.
export const ExploreGuideContext = createContext<HTMLElement | null>(null);
