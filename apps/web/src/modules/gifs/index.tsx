import { Gif, GifsAccessChangedFrame, GifsFavoritesChangedFrame } from '@harmony/shared';
import { useEffect, type ReactNode } from 'react';
import { defineFrame, defineWebModule } from '../types.js';
import { GifButton } from './GifButton.js';
import { GifCard } from './GifCard.js';
import { GifKeyPanel } from './GifKeyPanel.js';
import { useGifs, useReadyAccess } from './store.js';

function OnceThereIsAKey({ children }: { children: ReactNode }) {
  const loadAccess = useGifs((state) => state.loadAccess);
  useEffect(() => void loadAccess(), [loadAccess]);
  return useReadyAccess() ? children : null;
}

export const gifs = defineWebModule<Gif>({
  id: 'gifs',
  messageData: Gif,
  messageAccessory: GifCard,
  messageDataReplacesText: true,
  composerButton: GifButton,
  adminSettingsPanel: { label: 'GIFs', Panel: GifKeyPanel },
  guildSettingsGate: OnceThereIsAKey,
  frames: [
    defineFrame({
      type: 'gifs.access_changed',
      schema: GifsAccessChangedFrame,
      reduce: () => void useGifs.getState().loadAccess(),
    }),
    defineFrame({
      type: 'gifs.favorites_changed',
      schema: GifsFavoritesChangedFrame,
      reduce: () => {
        if (useGifs.getState().favorites) void useGifs.getState().loadFavorites();
      },
    }),
  ],
});
