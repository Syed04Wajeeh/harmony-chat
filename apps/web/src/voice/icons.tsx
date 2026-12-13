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
