import { z } from 'zod';
import { Id } from '../chat.js';

/** Where KLIPY serves GIF files. Nothing else may be stored as a GIF or loaded as one. */
export const GIF_MEDIA_HOSTS: readonly string[] = [
  'static.klipy.com',
  'static1.klipy.com',
  'static2.klipy.com',
];
export const GIF_FAVORITES_MAX = 200;
export const GIF_MAX_TITLE_LENGTH = 120;

const MAX_URL_LENGTH = 500;
const MAX_SIDE_PX = 4096;

/** True for an https address of a file with one of `extensions` on a KLIPY media host. */
export function isGifMediaUrl(value: string, extensions: readonly string[]): boolean {
  if (value.length > MAX_URL_LENGTH || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    GIF_MEDIA_HOSTS.includes(url.hostname) &&
    extensions.some((extension) => url.pathname.toLowerCase().endsWith(`.${extension}`))
  );
}

const media = (...extensions: string[]) =>
  z
    .string()
    .refine((value) => isGifMediaUrl(value, extensions), {
      message: `Must be a .${extensions.join(' or .')} file on a KLIPY media host`,
    })
    .nullable();

/**
 * One GIF as Harmony keeps it: KLIPY's own addresses, unchanged, and the size to reserve. A clip is
 * far smaller than the same GIF as an image, so clients prefer `mp4` and `webm`.
 */
export const Gif = z
  .object({
    /** KLIPY's id for the item. */
    slug: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[^\s/?#<>]+$/),
    title: z.string().max(GIF_MAX_TITLE_LENGTH),
    width: z.number().int().min(1).max(MAX_SIDE_PX),
    height: z.number().int().min(1).max(MAX_SIDE_PX),
    mp4: media('mp4'),
    webm: media('webm'),
    /** The animation as an image, for browsers and items without a clip. */
    image: media('webp', 'gif'),
    /** The first frame. */
    still: media('jpg', 'jpeg'),
    /** Small versions for grids. */
    thumb: media('webp', 'gif'),
    thumbStill: media('jpg', 'jpeg'),
  })
  .refine((gif) => gif.mp4 !== null || gif.webm !== null || gif.image !== null, {
    message: 'A GIF needs a clip or an image',
  });
export type Gif = z.infer<typeof Gif>;

/** The text of a GIF message: what replies, search, bots and notifications show. */
export function gifMessageText(gif: Pick<Gif, 'title'>): string {
  // In message text <@1> mentions someone, and nobody would see why they were pinged.
  const title = gif.title.replace(/[<>@]/g, '').replace(/\s+/g, ' ').trim();
  return title ? `GIF: ${title}` : 'GIF';
}

export const SendGifBody = z.object({ gif: Gif, replyToId: Id.optional() });
export type SendGifBody = z.input<typeof SendGifBody>;

/** KLIPY puts the key in the address of every request, so it may hold nothing that changes one. */
export const GifAppKey = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,200}$/, 'That does not look like a KLIPY key');

/**
 * What a signed-in browser needs to ask KLIPY itself. Both are null while no key is set, which is
 * how clients know to show nothing about GIFs.
 */
export const GifAccess = z.object({
  appKey: z.string().nullable(),
  /** Random-looking and different for everyone; KLIPY never gets a login or a user id. */
  customerId: z.string().nullable(),
});
export type GifAccess = z.infer<typeof GifAccess>;

export const SetGifKeyBody = z.object({ appKey: GifAppKey.nullable() });
export type SetGifKeyBody = z.input<typeof SetGifKeyBody>;

export const GifFavoritesResponse = z.object({ favorites: z.array(Gif) });
export type GifFavoritesResponse = z.infer<typeof GifFavoritesResponse>;

export const AddGifFavoriteBody = z.object({ gif: Gif });
export const RemoveGifFavoriteBody = z.object({ slug: z.string().min(1).max(200) });

/** An admin added, changed or removed the key: fetch `GET /api/gifs` again. */
export const GifsAccessChangedFrame = z.object({ type: z.literal('gifs.access_changed') });
/** This user's favorites changed on another device. */
export const GifsFavoritesChangedFrame = z.object({ type: z.literal('gifs.favorites_changed') });
