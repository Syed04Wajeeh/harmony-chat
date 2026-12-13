import { DEFAULT_APPEARANCE, type Gif } from '@harmony/shared';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '../../store/settings.js';
import { GifCard } from './GifCard.js';
import { useGifs } from './store.js';

const gif: Gif = {
  slug: 'hello',
  title: 'Hello',
  width: 400,
  height: 200,
  mp4: 'https://static.klipy.com/a.mp4',
  webm: null,
  image: 'https://static.klipy.com/a.webp',
  still: 'https://static.klipy.com/a.jpg',
  thumb: null,
  thumbStill: null,
};

/** Two observers per card: what is on screen (no margin) and what is near it. */
const observers: { margin: string; notify: (on: boolean) => void }[] = [];
const scrollTo = (place: 'on screen' | 'near' | 'far') =>
  act(() => {
    for (const observer of observers) {
      observer.notify(place === 'on screen' || (place === 'near' && observer.margin !== '0px 0px'));
    }
  });

const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();

function reduceMotion(reducedMotion: 'on' | 'off') {
  useSettings.setState((state) => ({
    settings: { ...state.settings, appearance: { ...DEFAULT_APPEARANCE, reducedMotion } },
  }));
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void, options: object) {
        observers.push({
          margin: (options as { rootMargin: string }).rootMargin,
          notify: (isIntersecting) => callback([{ isIntersecting }]),
        });
      }
      observe() {}
      disconnect() {}
    },
  );
  HTMLMediaElement.prototype.play = play;
  HTMLMediaElement.prototype.pause = pause;
  play.mockClear();
  pause.mockClear();
  reduceMotion('off');
  useGifs.setState({ access: null, favorites: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe('GifCard', () => {
  it('keeps its place before anything loads, and loads only near the screen', () => {
    const { container } = render(<GifCard data={gif} />);
    const box = container.querySelector<HTMLElement>('.gif');
    expect(box?.style.getPropertyValue('--w')).toBe('400');
    expect(box?.style.getPropertyValue('--h')).toBe('200');
    expect(container.querySelector('video, img')).toBeNull();
    scrollTo('near');
    expect(container.querySelector('video')).not.toBeNull();
    expect(play).not.toHaveBeenCalled();
  });

  it('plays on screen and pauses when it leaves', () => {
    render(<GifCard data={gif} />);
    scrollTo('on screen');
    expect(play).toHaveBeenCalledTimes(1);
    pause.mockClear();
    scrollTo('near');
    expect(pause).toHaveBeenCalled();
  });

  it('is still under Reduce motion until someone presses play', () => {
    reduceMotion('on');
    const { container } = render(<GifCard data={gif} />);
    scrollTo('on screen');
    expect(play).not.toHaveBeenCalled();
    expect(container.querySelector('video')).toHaveAttribute('poster', gif.still);
    expect(container.querySelector('video')).toHaveAttribute('preload', 'none');
    fireEvent.click(screen.getByRole('button', { name: 'Play GIF: Hello' }));
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Pause GIF: Hello' })).toBeVisible();
  });

  it('offers the play button when the phone refuses to start it', async () => {
    play.mockRejectedValueOnce(new DOMException('low power', 'NotAllowedError'));
    render(<GifCard data={gif} />);
    scrollTo('on screen');
    expect(await screen.findByRole('button', { name: 'Play GIF: Hello' })).toBeVisible();
  });

  it('falls back to the image, then to a sentence', () => {
    const { container } = render(<GifCard data={gif} />);
    scrollTo('on screen');
    fireEvent.error(container.querySelector('source') as Element);
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('img')).toHaveAttribute('src', gif.image);
    scrollTo('near');
    expect(container.querySelector('img')).toHaveAttribute('src', gif.still);
    fireEvent.error(container.querySelector('img') as Element);
    expect(screen.getByText('This GIF is not available any more.')).toBeVisible();
  });

  it('has a star only while GIFs are on', () => {
    render(<GifCard data={gif} />);
    expect(screen.queryByRole('button', { name: 'Add to favorites' })).toBeNull();
    act(() => useGifs.setState({ access: { appKey: 'test-key', customerId: 'c1' } }));
    expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeVisible();
    act(() => useGifs.setState({ favorites: [gif] }));
    expect(screen.getByRole('button', { name: 'Remove from favorites' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
