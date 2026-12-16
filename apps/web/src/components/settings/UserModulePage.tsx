import { Navigate, useParams } from 'react-router';
import { useApp } from '../../store/store.js';
import { webModules } from '../../modules/index.js';
import { SettingsPage } from './SettingsLayout.js';

/** Hosts the page a module added to User settings. */
export function UserModulePage() {
  const { moduleId = '' } = useParams();
  const isAdmin = useApp((state) => state.me?.isAdmin ?? false);
  const module = webModules.find((candidate) => candidate.id === moduleId);
  const panel = module?.userSettingsPanel ?? (isAdmin ? module?.adminSettingsPanel : undefined);
  if (!panel) return <Navigate replace to="/settings/user" />;
  return (
    <SettingsPage title={panel.label} back="/settings/user">
      <panel.Panel />
    </SettingsPage>
  );
}
