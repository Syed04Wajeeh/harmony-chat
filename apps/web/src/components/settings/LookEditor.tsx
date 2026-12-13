import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  PLAIN_LOOK,
  type Me,
  type Perk,
  type Profile,
  type ProfileLook,
  type UpdateProfileBody,
} from '@harmony/shared';
import { bannerColors, profileStyle } from '../../lib/profileColor.js';
import { CardBorder } from '../../looks/CardBorder.js';
import { CardEffect } from '../../looks/CardEffect.js';
import { nameProps } from '../../looks/names.js';
import { Nameplate } from '../../looks/Nameplate.js';
import {
  ACCENT_COLORS,
  BANNER_COLORS,
  BORDER_NAMES,
  DECORATION_NAMES,
  EFFECT_NAMES,
  FONT_NAMES,
  NAMEPLATE_NAMES,
  NAME_COLORS,
  idsOf,
  surpriseLook,
} from '../../looks/catalog.js';
import { Avatar } from '../Avatar.js';
import { PerkBadge } from '../PerkBadge.js';
import { ColorChoice } from './ColorChoice.js';

const TABS = [
  { id: 'picture', label: 'Picture' },
  { id: 'banner', label: 'Banner' },
  { id: 'name', label: 'Name' },
  { id: 'nameplate', label: 'Nameplate' },
  { id: 'card', label: 'Card' },
] as const;
type Tab = (typeof TABS)[number]['id'];

interface Props {
  me: Me;
  profile: Profile;
  perks: ReadonlySet<Perk>;
  onChange: (patch: UpdateProfileBody) => void;
  onAvatarFile: (file: File) => void;
  onBannerFile: (file: File) => void;
}

/** Everything about a profile that is picked by looking at it. */
export function LookEditor({ me, profile, perks, onChange, onAvatarFile, onBannerFile }: Props) {
  const [tab, setTab] = useState<Tab>('picture');
  const look = profile.look ?? PLAIN_LOOK;
  const locked = !perks.has('profile_styles');
  const wear = (patch: Partial<ProfileLook>) => onChange({ look: patch });
  const person = { ...me, avatarUrl: profile.avatarUrl };

  function moveTab(event: KeyboardEvent) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const index = TABS.findIndex((item) => item.id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length];
    if (!next) return;
    setTab(next.id);
    document.getElementById(`look-tab-${next.id}`)?.focus();
  }

  return (
    <>
      <div
        className="look-tabs"
        role="tablist"
        aria-label="Parts of your profile"
        onKeyDown={moveTab}
      >
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            id={`look-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="look-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className="look-panel"
        id="look-panel"
        role="tabpanel"
        aria-labelledby={`look-tab-${tab}`}
      >
        {tab === 'picture' && (
          <>
            <Group title="Your picture">
              <div className="profile-picture-row">
                <Avatar user={person} size={64} look={look} />
                <div className="profile-picture-actions">
                  <FileButton label="Upload a picture" onFile={onAvatarFile} />
                  {profile.avatarOverridden && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => onChange({ avatarAttachmentId: null })}
                    >
                      Reset to Tailscale picture
                    </button>
                  )}
                  {!perks.has('animated_avatar') && (
                    <p className="field-hint">
                      Animated GIF or WebP avatars <PerkBadge perk="animated_avatar" />
                    </p>
                  )}
                </div>
              </div>
            </Group>
            <Gallery
              title="Decoration"
              names={DECORATION_NAMES}
              value={look.decoration}
              locked={locked}
              onPick={(decoration) => wear({ decoration })}
              render={(decoration) => (
                <Avatar user={person} size={52} look={{ ...PLAIN_LOOK, decoration }} />
              )}
            />
          </>
        )}
        {tab === 'banner' && (
          <>
            <Group title="Color">
              <ColorChoice
                label="Banner color"
                presets={BANNER_COLORS}
                value={profile.bannerUrl ? null : bannerColors(profile)}
                blends
                noneLabel="Use the accent color"
                onChange={(colors) =>
                  onChange({
                    bannerColor: colors?.[0] ?? null,
                    bannerColorEnd: colors?.[1] ?? null,
                    // A picture covers the color, so picking a color takes the picture off.
                    ...(profile.bannerUrl && { bannerAttachmentId: null }),
                  })
                }
              />
            </Group>
            <Group title="Or a picture">
              <div className="profile-picture-actions">
                <FileButton
                  label={profile.bannerUrl ? 'Change the picture' : 'Upload a banner picture'}
                  disabled={!perks.has('profile_banner_image')}
                  onFile={onBannerFile}
                />
                {!perks.has('profile_banner_image') && <PerkBadge perk="profile_banner_image" />}
                {profile.bannerUrl && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => onChange({ bannerAttachmentId: null })}
                  >
                    Remove the picture
                  </button>
                )}
              </div>
            </Group>
          </>
        )}
        {tab === 'name' && (
          <>
            <Group title="Color" locked={locked}>
              <ColorChoice
                label="Name color"
                presets={NAME_COLORS}
                value={look.nameColors}
                blends
                noneLabel="No color"
                onChange={(nameColors) => wear({ nameColors })}
              />
              <p className="field-hint">
                Made lighter or darker where needed, so your name can be read on every theme. People
                see it instead of the color of your role.
              </p>
            </Group>
            <Gallery
              title="Lettering"
              names={FONT_NAMES}
              value={look.nameFont}
              locked={locked}
              layout="names"
              onPick={(nameFont) => wear({ nameFont })}
              render={(nameFont) => (
                <span
                  className="look-tile-name"
                  {...nameProps({ ...PLAIN_LOOK, nameFont, nameColors: look.nameColors })}
                >
                  {me.displayName}
                </span>
              )}
            />
          </>
        )}
        {tab === 'nameplate' && (
          <Gallery
            title="Behind your name in the member list"
            names={NAMEPLATE_NAMES}
            value={look.nameplate}
            locked={locked}
            layout="wide"
            onPick={(nameplate) => wear({ nameplate })}
            render={(nameplate) => (
              <MemberSample user={person} look={{ ...look, nameplate }} name={me.displayName} />
            )}
          />
        )}
        {tab === 'card' && (
          <>
            <Group title="Accent color">
              <ColorChoice
                label="Accent color"
                presets={ACCENT_COLORS}
                value={profile.accentColor === null ? null : [profile.accentColor]}
                noneLabel="No accent color"
                onChange={(colors) => onChange({ accentColor: colors?.[0] ?? null })}
              />
            </Group>
            <Gallery
              title="Border"
              names={BORDER_NAMES}
              value={look.border}
              locked={locked}
              layout="cards"
              onPick={(border) => wear({ border })}
              render={(border) => (
                <span className="look-card" style={profileStyle(profile)}>
                  {border && <CardBorder id={border} />}
                </span>
              )}
            />
            <Gallery
              title="Effect when someone opens it"
              names={EFFECT_NAMES}
              value={look.effect}
              locked={locked}
              layout="cards"
              onPick={(effect) => wear({ effect })}
              render={(effect) => (
                <span className="look-card" style={profileStyle(profile)}>
                  {effect && <CardEffect id={effect} still />}
                </span>
              )}
            />
          </>
        )}
      </div>
      {!locked && (
        <div className="look-actions">
          <button type="button" className="button" onClick={() => wear(surpriseLook())}>
            Surprise me
          </button>
          {profile.look && (
            <button type="button" className="button button-ghost" onClick={() => wear(PLAIN_LOOK)}>
              Take it all off
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A row of the member list as other people see it. */
export function MemberSample({
  user,
  look,
  name,
}: {
  user: Parameters<typeof Avatar>[0]['user'];
  look: ProfileLook | null;
  name: string;
}) {
  return (
    <span className="look-row">
      {look?.nameplate && <Nameplate id={look.nameplate} />}
      <Avatar user={user} size={36} status="online" look={look} />
      <span className="member-name" {...nameProps(look)}>
        {name}
      </span>
    </span>
  );
}

function Group({
  title,
  locked = false,
  children,
}: {
  title: string;
  locked?: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset className="look-group" disabled={locked}>
      <legend>
        {title} {locked && <PerkBadge perk="profile_styles" />}
      </legend>
      {children}
    </fieldset>
  );
}

function Gallery<T extends string>({
  title,
  names,
  value,
  locked,
  layout = 'small',
  onPick,
  render,
}: {
  title: string;
  names: Record<T, string>;
  value: T | null;
  locked: boolean;
  layout?: 'small' | 'names' | 'wide' | 'cards';
  onPick: (id: T | null) => void;
  render: (id: T | null) => ReactNode;
}) {
  return (
    <Group title={title} locked={locked}>
      <div className="look-tiles" data-layout={layout}>
        {[null, ...idsOf(names)].map((id) => (
          <button
            key={id ?? 'none'}
            type="button"
            className="look-tile"
            aria-label={id === null ? 'None' : names[id]}
            aria-pressed={value === id}
            onClick={() => onPick(id)}
          >
            <span className="look-tile-art">{render(id)}</span>
            <span>{id === null ? 'None' : names[id]}</span>
          </button>
        ))}
      </div>
    </Group>
  );
}

function FileButton({
  label,
  disabled = false,
  onFile,
}: {
  label: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/gif,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}
