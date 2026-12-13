import { MAX_BIO_LENGTH, MAX_PRONOUNS_LENGTH, type UserProfileResponse } from '@harmony/shared';
import { useEffect, useRef, useState } from 'react';
import { api, uploadFile } from '../../api/client.js';
import { nameProps } from '../../looks/names.js';
import { attempt } from '../../store/actions.js';
import { useProfiles } from '../../store/profiles.js';
import { useApp } from '../../store/store.js';
import { Avatar } from '../Avatar.js';
import { EmojiValue } from '../Emoji.js';
import { Markdown } from '../Markdown.js';
import { ProfileFace } from '../ProfileFace.js';
import { CropDialog } from './CropDialog.js';
import { LookEditor, MemberSample } from './LookEditor.js';
import { SettingsCard, SettingsPage } from './SettingsLayout.js';
import { useProfileDraft, withDraft } from './useProfileDraft.js';

type Shape = 'avatar' | 'banner';

// A canvas keeps one frame, so a picture that may move is uploaded as it is.
const isAnimatedType = (file: File) => file.type === 'image/gif' || file.type === 'image/webp';

const textOf = ({ profile }: UserProfileResponse) => ({
  bio: profile.bio ?? '',
  pronouns: profile.pronouns ?? '',
});

export function ProfilePage() {
  const me = useApp((state) => state.me);
  const perks = useProfiles((state) => state.perks);
  const version = useProfiles((state) => state.versions[me?.id ?? ''] ?? 0);
  const [data, setData] = useState<UserProfileResponse | null>(null);
  const [bio, setBio] = useState('');
  const [pronouns, setPronouns] = useState('');
  const [cropping, setCropping] = useState<{ shape: Shape; file: File } | null>(null);
  const [effectRun, setEffectRun] = useState(0);
  const { draft, change, settle } = useProfileDraft();
  const loadedText = useRef<ReturnType<typeof textOf> | null>(null);

  useEffect(() => {
    if (!me) return;
    let stale = false;
    void api.profile(me.id).then((loaded) => {
      if (stale) return;
      setData(loaded);
      settle();
      const next = textOf(loaded);
      const previous = loadedText.current;
      loadedText.current = next;
      // Saving a field announces the change to this very page, which refetches. Replace only the
      // fields the person has not edited since the last load, or the refetch eats what they are
      // typing.
      const reseed = (current: string, was: string | undefined, now: string) =>
        previous === null || current === was ? now : current;
      setBio((current) => reseed(current, previous?.bio, next.bio));
      setPronouns((current) => reseed(current, previous?.pronouns, next.pronouns));
    });
    return () => {
      stale = true;
    };
  }, [me, version, settle]);
  if (!me || !data)
    return (
      <SettingsPage title="Profile" back="/settings/user">
        {null}
      </SettingsPage>
    );

  const profile = withDraft(data.profile, draft);
  const { look } = profile;
  const person = { ...me, avatarUrl: profile.avatarUrl };

  async function upload(shape: Shape, blob: Blob, name: string) {
    const attachment = await attempt(
      uploadFile(new File([blob], name, { type: blob.type })),
      'Could not upload the picture',
    );
    if (!attachment) return;
    change(
      shape === 'avatar'
        ? { avatarAttachmentId: attachment.id }
        : { bannerAttachmentId: attachment.id },
    );
  }

  const choose = (shape: Shape) => (file: File) => {
    if (isAnimatedType(file)) void upload(shape, file, file.name);
    else setCropping({ shape, file });
  };

  return (
    <SettingsPage title="Profile" back="/settings/user">
      <p className="settings-lead">How other people see you. Every change is saved.</p>
      <div className="profile-editor">
        <div className="profile-editor-forms">
          <SettingsCard title="Your look">
            <LookEditor
              me={me}
              profile={profile}
              perks={perks}
              onChange={change}
              onAvatarFile={choose('avatar')}
              onBannerFile={choose('banner')}
            />
          </SettingsCard>
          <SettingsCard title="About you">
            <label className="field">
              <span>Pronouns</span>
              <input
                maxLength={MAX_PRONOUNS_LENGTH}
                value={pronouns}
                onChange={(event) => setPronouns(event.target.value)}
                onBlur={() => change({ pronouns: pronouns.trim() || null })}
              />
            </label>
            <label className="field">
              <span>
                Bio{' '}
                <small>
                  {bio.length}/{MAX_BIO_LENGTH}
                </small>
              </span>
              <textarea
                rows={4}
                maxLength={MAX_BIO_LENGTH}
                value={bio}
                onChange={(event) => setBio(event.target.value)}
                onBlur={() => change({ bio: bio.trim() || null })}
              />
            </label>
          </SettingsCard>
        </div>
        <aside className="profile-editor-preview" aria-label="Preview">
          <h2 className="profile-preview-title">Preview</h2>
          <ProfileFace
            user={person}
            profile={profile}
            look={look}
            status="online"
            effectRun={effectRun}
          >
            <div className="profile-name">
              <span {...nameProps(look)}>{me.displayName}</span>
            </div>
            {pronouns && <div className="profile-sub">{pronouns}</div>}
            {(profile.statusEmoji || profile.statusText) && (
              <div className="profile-custom-status">
                {profile.statusEmoji && <EmojiValue value={profile.statusEmoji} />}
                <span>{profile.statusText}</span>
              </div>
            )}
            {bio && (
              <section className="profile-section">
                <h3>About me</h3>
                <div className="profile-bio">
                  <Markdown content={bio} nameOf={() => undefined} meId={me.id} />
                </div>
              </section>
            )}
          </ProfileFace>
          <div className="look-previews">
            {look?.effect && (
              <button
                type="button"
                className="button button-ghost"
                onClick={() => setEffectRun((run) => run + 1)}
              >
                Play the effect again
              </button>
            )}
            <div className="look-chat">
              <Avatar user={person} size={40} look={look} />
              <div className="message-body">
                <div className="look-chat-name" {...nameProps(look)}>
                  {me.displayName}
                </div>
                <p>This is you in chat.</p>
              </div>
            </div>
            <MemberSample user={person} look={look} name={me.displayName} />
          </div>
        </aside>
      </div>
      <CropDialog
        shape={cropping?.shape ?? 'avatar'}
        file={cropping?.file ?? null}
        onCancel={() => setCropping(null)}
        onCropped={(blob) => {
          const shape = cropping?.shape ?? 'avatar';
          setCropping(null);
          void upload(shape, blob, `${shape}.${blob.type === 'image/webp' ? 'webp' : 'png'}`);
        }}
      />
    </SettingsPage>
  );
}
