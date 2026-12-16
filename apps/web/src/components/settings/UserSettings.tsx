import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { useVoice } from '../../store/voice.js';
import { useApp } from '../../store/store.js';
import { webModules } from '../../modules/index.js';
import { isDesktopApp, releasesUrl } from '../../lib/desktopBridge.js';
import { SettingsLayout, type SettingsNavItem } from './SettingsLayout.js';

export function UserSettingsLayout() {
  const isAdmin = useApp((state) => state.me?.isAdmin ?? false);
  const voiceOn = useVoice((state) => state.enabled);
  const cameraOn = useVoice((state) => state.camera);
  const [voiceInstalled, setVoiceInstalled] = useState(false);
  useEffect(() => {
    if (!isAdmin) return;
    api.voiceAdmin().then(
      (info) => setVoiceInstalled(info.installed),
      () => undefined,
    );
  }, [isAdmin]);
  const items: SettingsNavItem[] = [
    { to: '/settings/user/profile', label: 'Profile', group: 'You' },
    { to: '/settings/user/appearance', label: 'Text and layout', group: 'How it looks' },
    { to: '/settings/user/themes', label: 'Themes', group: 'How it looks' },
    { to: '/settings/user/behavior', label: 'Chat and status', group: 'How it works' },
    ...(voiceOn
      ? [
          {
            to: '/settings/user/voice',
            label: cameraOn ? 'Voice and camera' : 'Voice',
            group: 'How it works',
          },
        ]
      : []),
    ...(releasesUrl() && !isDesktopApp()
      ? [{ to: '/settings/user/desktop', label: 'Desktop app', group: 'How it works' }]
      : []),
    ...webModules.flatMap((module) =>
      module.userSettingsPanel
        ? [
            {
              to: `/settings/user/m/${module.id}`,
              label: module.userSettingsPanel.label,
              group: 'How it works',
            },
          ]
        : [],
    ),
    { to: '/settings/user/bots', label: 'My bots', group: 'For builders' },
    { to: '/settings/user/advanced', label: 'Custom CSS', group: 'For builders' },
    ...(isAdmin
      ? [
          { to: '/settings/user/perks', label: 'Perks', group: 'Admin' },
          { to: '/settings/user/lobby', label: 'Lobby server', group: 'Admin' },
          ...webModules.flatMap(({ id, adminSettingsPanel }) =>
            adminSettingsPanel
              ? [
                  {
                    to: `/settings/user/m/${id}`,
                    label: adminSettingsPanel.label,
                    group: 'Admin',
                  },
                ]
              : [],
          ),
          ...(voiceInstalled || voiceOn
            ? [
                {
                  to: '/settings/user/voice-channels',
                  label: 'Voice channels',
                  group: 'Admin',
                },
              ]
            : []),
        ]
      : []),
  ];
  return <SettingsLayout title="User settings" base="/settings/user" items={items} />;
}
