import { Icon, type IconProps } from '../components/Icons.js';

const MIC = (
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
  </>
);
const HEADPHONES = (
  <>
    <path d="M4 15v-2a8 8 0 0 1 16 0v2" />
    <rect x="4" y="14" width="3.5" height="6" rx="1.5" />
    <rect x="16.5" y="14" width="3.5" height="6" rx="1.5" />
  </>
);

const CAMERA = (
  <>
    <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
    <path d="m15.5 10.5 5-2.8v8.6l-5-2.8" />
  </>
);
const SCREEN = (
  <>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M8.5 20h7" />
  </>
);

export const MicIcon = (p: IconProps) => <Icon {...p}>{MIC}</Icon>;
export const MicOffIcon = (p: IconProps) => (
  <Icon {...p}>
    {MIC}
    <path d="M4 4l16 16" />
  </Icon>
);
export const HeadphonesIcon = (p: IconProps) => <Icon {...p}>{HEADPHONES}</Icon>;
export const HeadphonesOffIcon = (p: IconProps) => (
  <Icon {...p}>
    {HEADPHONES}
    <path d="M4 4l16 16" />
  </Icon>
);
export const HangUpIcon = (p: IconProps) => (
  <Icon {...p} fill="currentColor">
    <path d="M3 15v-1c0-1.6.8-2.7 2.2-3.4a15 15 0 0 1 13.6 0c1.4.7 2.2 1.8 2.2 3.4v1a1.5 1.5 0 0 1-1.8 1.5l-2.5-.5a1.5 1.5 0 0 1-1.2-1.5v-1.7a11 11 0 0 0-7 0v1.7a1.5 1.5 0 0 1-1.2 1.5l-2.5.5A1.5 1.5 0 0 1 3 15z" />
  </Icon>
);
export const CameraIcon = (p: IconProps) => <Icon {...p}>{CAMERA}</Icon>;
export const CameraOffIcon = (p: IconProps) => (
  <Icon {...p}>
    {CAMERA}
    <path d="M4 4l16 16" />
  </Icon>
);
export const ScreenIcon = (p: IconProps) => (
  <Icon {...p}>
    {SCREEN}
    <path d="M12 13.5v-6M9.5 9.8 12 7.3l2.5 2.5" />
  </Icon>
);
export const ScreenOffIcon = (p: IconProps) => (
  <Icon {...p}>
    {SCREEN}
    <path d="m9.8 8.3 4.4 4.4M14.2 8.3l-4.4 4.4" />
  </Icon>
);
/** A phone turning its camera around. */
export const FlipIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3L19.5 9M19.5 4.5V9H15M19.5 12a7.5 7.5 0 0 1-12.8 5.3L4.5 15M4.5 19.5V15H9" />
  </Icon>
);
export const FullScreenIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5V9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
  </Icon>
);
export const ExitFullScreenIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M15 4v3.5A1.5 1.5 0 0 0 16.5 9H20M20 15h-3.5a1.5 1.5 0 0 0-1.5 1.5V20M9 20v-3.5A1.5 1.5 0 0 0 7.5 15H4" />
  </Icon>
);
export const PopOutIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20 11V6.5A1.5 1.5 0 0 0 18.5 5h-13A1.5 1.5 0 0 0 4 6.5v10A1.5 1.5 0 0 0 5.5 18H9" />
    <rect x="12" y="13.5" width="9" height="6.5" rx="1.3" />
  </Icon>
);
export const SoundIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
  </Icon>
);
export const SoundOffIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9.5l5 5M21 9.5l-5 5" />
  </Icon>
);
