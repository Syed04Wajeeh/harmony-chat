import { PLAIN_LOOK, type Profile, type UpdateProfileBody } from '@harmony/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { attempt } from '../../store/actions.js';

/** Picks come in bursts while someone tries things on; they are saved once the burst is over. */
const SAVE_AFTER_MS = 400;

const combine = (earlier: UpdateProfileBody, later: UpdateProfileBody): UpdateProfileBody => ({
  ...earlier,
  ...later,
  ...((earlier.look ?? later.look) && { look: { ...earlier.look, ...later.look } }),
});

/** The profile as it will be once `draft` is saved. */
export function withDraft(profile: Profile, draft: UpdateProfileBody): Profile {
  const look = draft.look ? { ...(profile.look ?? PLAIN_LOOK), ...draft.look } : profile.look;
  return {
    ...profile,
    ...(draft.accentColor !== undefined && { accentColor: draft.accentColor }),
    ...(draft.bannerColor !== undefined && { bannerColor: draft.bannerColor }),
    ...(draft.bannerColorEnd !== undefined && { bannerColorEnd: draft.bannerColorEnd }),
    ...(draft.bannerAttachmentId === null && { bannerUrl: null }),
    look: look && Object.values(look).some((part) => part !== null) ? look : null,
  };
}

/** Shows a change at once and saves it a moment later; after a failed save the stored one returns. */
export function useProfileDraft() {
  const [draft, setDraft] = useState<UpdateProfileBody>({});
  const unsaved = useRef<UpdateProfileBody>({});
  const saving = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Drops the draft, unless something in it has still to be saved. */
  const settle = useCallback(() => {
    if (saving.current === 0 && Object.keys(unsaved.current).length === 0) setDraft({});
  }, []);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const patch = unsaved.current;
    if (Object.keys(patch).length === 0) return;
    unsaved.current = {};
    saving.current += 1;
    const saved = await attempt(
      api.updateProfile(patch).then(() => true),
      'Could not save your profile',
    );
    saving.current -= 1;
    if (!saved) settle();
  }, [settle]);

  const change = useCallback(
    (patch: UpdateProfileBody) => {
      unsaved.current = combine(unsaved.current, patch);
      setDraft((current) => combine(current, patch));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    },
    [flush],
  );

  useEffect(() => () => void flush(), [flush]);
  return { draft, change, settle };
}
