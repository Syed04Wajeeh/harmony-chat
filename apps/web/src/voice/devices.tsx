import { useEffect, useState } from 'react';

/** The names stay hidden by the browser until the microphone or the camera was allowed once. */
export function useDevices(refreshKey: unknown): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media) return;
    let gone = false;
    const load = () => {
      media.enumerateDevices().then(
        (found) => !gone && setDevices(found),
        () => undefined,
      );
    };
    load();
    media.addEventListener('devicechange', load);
    return () => {
      gone = true;
      media.removeEventListener('devicechange', load);
    };
  }, [refreshKey]);
  return devices;
}

export function DevicePicker({
  label,
  kind,
  devices,
  value,
  onChange,
}: {
  label: string;
  kind: MediaDeviceKind;
  devices: readonly MediaDeviceInfo[];
  value: string;
  onChange: (deviceId: string) => void;
}) {
  const named = devices.filter(
    (device) => device.kind === kind && device.label && device.deviceId !== 'default',
  );
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Same as the system</option>
        {value && !named.some((device) => device.deviceId === value) && (
          <option value={value}>The one you picked (not connected)</option>
        )}
        {named.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label}
          </option>
        ))}
      </select>
    </label>
  );
}
