import {
  MAX_THEME_NAME_LENGTH,
  ThemeInput,
  exportTheme,
  findPreset,
  type CustomTheme,
  type ThemeBase,
  type ThemeTokens,
} from '@harmony/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../../api/client.js';
import { completeTokens } from '../../lib/appearance.js';
import { checkContrast } from '../../lib/themeEditor.js';
import {
  makeTheme,
  readRecipe,
  readThemeHash,
  themeLink,
  withLook,
  type Recipe,
} from '../../lib/themeMaker.js';
import { useIsDesktop } from '../../hooks/useMediaQuery.js';
import { attempt } from '../../store/actions.js';
import { useSettings } from '../../store/settings.js';
import { useUi } from '../../store/ui.js';
import { ConfirmDialog } from '../Overlay.js';
import { AdvancedThemeControls } from './appearance/AdvancedThemeControls.js';
import { SimpleThemeControls } from './appearance/SimpleThemeControls.js';
import { ChatPreview } from './appearance/ThemePreview.js';
import { SettingsCard, SettingsPage } from './SettingsLayout.js';

interface Draft {
  name: string;
  base: ThemeBase;
  tokens: ThemeTokens;
  recipe: Recipe;
  /** The colors came from `recipe`, so changing a choice loses nothing. */
  made: boolean;
}

const UNDO_LIMIT = 50;
/** Dragging a slider or typing is one step for Undo. */
const SAME_STEP_MS = 800;

const firstRecipe = withLook(
  { look: 'night', color: '#5fb89a', brightness: 0, strength: 0, corners: 0 },
  'night',
);

function draftOf(name: string, theme: { base: ThemeBase; tokens: ThemeTokens }): Draft {
  const tokens = completeTokens(theme);
  const { recipe, exact } = readRecipe({ base: theme.base, tokens });
  return { name, base: theme.base, tokens, recipe, made: exact };
}

function MissingTheme({ title, children }: { title: string; children: string }) {
  return (
    <SettingsPage title={title} back="/settings/user/themes">
      <p className="settings-lead">
        {children} <Link to="/settings/user/themes">Back to themes</Link>
      </p>
    </SettingsPage>
  );
}

export function ThemeEditorPage() {
  const { ref = 'new' } = useParams();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const themes = useSettings((state) => state.themes);

  if (ref !== 'new') {
    const existing = themes.find((theme) => theme.id === ref);
    if (!existing) {
      return (
        <MissingTheme title="Theme not found">That theme does not exist any more.</MissingTheme>
      );
    }
    return (
      <Editor key={ref} existing={existing} initial={() => draftOf(existing.name, existing)} />
    );
  }

  const shared = readThemeHash(hash);
  if (shared && !shared.ok) {
    return (
      <MissingTheme title="Theme link">
        This link does not hold a theme. Ask for it again, and copy all of it.
      </MissingTheme>
    );
  }
  const preset = findPreset(params.get('from') ?? '');
  // Remount for a different starting point so the draft starts from it.
  return (
    <Editor
      key={`new ${preset?.id ?? ''} ${hash}`}
      shared={shared !== null}
      initial={() =>
        shared
          ? draftOf(shared.theme.name, shared.theme)
          : preset
            ? draftOf(`My ${preset.name}`.slice(0, MAX_THEME_NAME_LENGTH), preset)
            : { name: 'My theme', ...makeTheme(firstRecipe), recipe: firstRecipe, made: true }
      }
    />
  );
}

function Editor({
  existing,
  shared = false,
  initial,
}: {
  existing?: CustomTheme;
  shared?: boolean;
  initial: () => Draft;
}) {
  const navigate = useNavigate();
  const update = useSettings((state) => state.update);
  const setThemes = useSettings((state) => state.setThemes);
  const setPreview = useSettings((state) => state.setPreview);
  const [start, setStart] = useState(initial);
  const [draft, setDraft] = useState(start);
  const [undo, setUndo] = useState<Draft[]>([]);
  const lastStep = useRef({ control: '', at: 0 });
  // A theme someone tuned by hand opens where those colors can be seen and changed.
  const [advanced, setAdvanced] = useState(!start.made && (existing !== undefined || shared));
  // On a phone it would cover the choices, and the page itself already shows the theme.
  const isDesktop = useIsDesktop();
  const [previewOpen, setPreviewOpen] = useState(isDesktop || advanced);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  /** `control` names a slider or text field, whose changes in quick succession undo together. */
  function change(next: Draft, control = '') {
    const now = Date.now();
    const same =
      control !== '' &&
      control === lastStep.current.control &&
      now - lastStep.current.at < SAME_STEP_MS;
    lastStep.current = { control, at: now };
    if (!same) setUndo((steps) => [...steps, draft].slice(-UNDO_LIMIT));
    setDraft(next);
  }

  function undoStep() {
    const previous = undo.at(-1);
    if (!previous) return;
    lastStep.current = { control: '', at: 0 };
    setUndo(undo.slice(0, -1));
    setDraft(previous);
  }

  // The whole app wears the draft, unless colors set by hand would make it hard to get out.
  const { base, tokens } = draft;
  const readable = useMemo(
    () => checkContrast(tokens).every((result) => result.level !== 'fail'),
    [tokens],
  );
  useEffect(() => {
    setPreview(readable ? { base, tokens } : null);
  }, [base, tokens, readable, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const input = ThemeInput.safeParse({ name: draft.name, base, tokens });
  const dirty =
    draft.name !== start.name ||
    base !== start.base ||
    JSON.stringify(tokens) !== JSON.stringify(start.tokens);

  async function save(mode: 'update' | 'new', use: boolean) {
    if (!input.success) return;
    setBusy(true);
    const saved = await attempt(
      existing && mode === 'update'
        ? api.updateTheme(existing.id, input.data)
        : api.createTheme(input.data),
      'Could not save the theme',
    );
    setBusy(false);
    if (!saved) return;
    const others = useSettings.getState().themes.filter((theme) => theme.id !== saved.id);
    setThemes([...others, saved].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    if (use) update({ appearance: { themeId: saved.id } });
    setStart(draft);
    useUi.getState().pushToast(use ? 'Saved. You are using it now.' : 'Theme saved', 'info');
    if (!existing || mode === 'new')
      void navigate(`/settings/user/themes/${saved.id}`, { replace: true });
  }

  async function remove() {
    if (!existing) return;
    const deleted = await attempt(
      api.deleteTheme(existing.id).then(() => true),
      'Could not delete',
    );
    if (!deleted) return;
    setThemes(useSettings.getState().themes.filter((theme) => theme.id !== existing.id));
    void navigate('/settings/user/themes', { replace: true });
  }

  const title = existing ? 'Edit theme' : shared ? 'Shared theme' : 'Make a theme';
  return (
    <SettingsPage title={title} back="/settings/user/themes">
      <div className="theme-editor">
        <details
          className="editor-preview"
          open={previewOpen}
          onToggle={(event) => setPreviewOpen(event.currentTarget.open)}
        >
          <summary>Preview</summary>
          <ChatPreview theme={draft} />
        </details>

        <div className="editor-controls">
          {advanced ? (
            <>
              <div className="editor-switch">
                <p>Every color, set by hand.</p>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    const { recipe, exact } = readRecipe(draft);
                    setDraft({ ...draft, recipe, made: exact });
                    setAdvanced(false);
                  }}
                >
                  Back to simple
                </button>
              </div>
              <AdvancedThemeControls
                theme={draft}
                onChange={(theme, control) =>
                  change({ ...draft, base: theme.base, tokens: theme.tokens, made: false }, control)
                }
              />
            </>
          ) : (
            <SimpleThemeControls
              recipe={draft.recipe}
              note={
                !draft.made &&
                existing && (
                  <p className="settings-lead" role="note">
                    This theme has colors set by hand. Changing something here replaces them; Undo
                    brings them back.
                  </p>
                )
              }
              onChange={(recipe, control) =>
                change({ ...draft, ...makeTheme(recipe), recipe, made: true }, control)
              }
            />
          )}

          <SettingsCard title={advanced ? 'Name and share' : '4. Name it'}>
            <label className="field">
              <span>Name</span>
              <input
                value={draft.name}
                maxLength={MAX_THEME_NAME_LENGTH}
                onChange={(event) => change({ ...draft, name: event.target.value }, 'name')}
              />
            </label>
            <ShareTheme theme={{ name: draft.name.trim() || 'Theme', base, tokens }} />
          </SettingsCard>

          {!advanced && (
            <button
              type="button"
              className="button button-ghost editor-advanced"
              onClick={() => setAdvanced(true)}
            >
              Advanced: change every color
            </button>
          )}

          <div className="save-bar">
            {existing && (
              <button
                type="button"
                className="button button-danger-outline"
                onClick={() => setConfirmDelete(true)}
              >
                Delete
              </button>
            )}
            <button
              type="button"
              className="button button-ghost"
              disabled={undo.length === 0}
              onClick={undoStep}
            >
              Undo
            </button>
            {advanced && existing && (
              <button
                type="button"
                className="button"
                disabled={busy || !input.success}
                onClick={() => void save('new', false)}
              >
                Save as new
              </button>
            )}
            {advanced && (
              <button
                type="button"
                className="button"
                disabled={busy || !input.success || (!!existing && !dirty)}
                onClick={() => void save('update', false)}
              >
                Save
              </button>
            )}
            <button
              type="button"
              className="button button-primary"
              disabled={busy || !input.success}
              onClick={() => void save('update', true)}
            >
              Save and use
            </button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${existing?.name ?? 'theme'}?`}
        description="If you are using it, Harmony goes back to its default theme."
        confirmLabel="Delete theme"
        danger
        onConfirm={() => void remove()}
      />
    </SettingsPage>
  );
}

function ShareTheme({ theme }: { theme: ThemeInput }) {
  /** Shown to copy by hand when the browser refuses clipboard access. */
  const [manual, setManual] = useState<string | null>(null);
  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setManual(null);
      useUi.getState().pushToast(done, 'info');
    } catch {
      setManual(text);
    }
  }
  return (
    <>
      <div className="share-actions">
        <button
          type="button"
          className="button"
          onClick={() => void copy(themeLink(theme, window.location.origin), 'Link copied')}
        >
          Copy link to share
        </button>
        <button
          type="button"
          className="button button-ghost"
          onClick={() => void copy(exportTheme(theme), 'Code copied')}
        >
          Copy as code
        </button>
      </div>
      <small className="field-hint">
        The link works for people on this Harmony. The code works on any Harmony.
      </small>
      {manual !== null && (
        <textarea
          className="code-input"
          readOnly
          autoFocus
          rows={4}
          aria-label="Copy this"
          value={manual}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </>
  );
}
