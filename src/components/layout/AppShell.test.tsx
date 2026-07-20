import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

/**
 * Smoke test for the three-pane shell.
 *
 * AppShell is given plain children rather than the real panes so this stays a
 * layout test — it should not start failing because the editor's copy changed.
 */
describe('AppShell', () => {
  function renderShell() {
    return render(
      <AppShell
        sidebar={<p>sidebar content</p>}
        editor={<p>editor content</p>}
        graph={<p>graph content</p>}
      />,
    );
  }

  it('renders all three panes', () => {
    renderShell();

    expect(screen.getByText('sidebar content')).toBeInTheDocument();
    expect(screen.getByText('editor content')).toBeInTheDocument();
    expect(screen.getByText('graph content')).toBeInTheDocument();
  });

  it('labels each pane region for assistive tech', () => {
    renderShell();

    expect(screen.getByRole('complementary', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.getByRole('main', { name: 'Note editor' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'World graph' })).toBeInTheDocument();
  });

  it('exposes both dividers as keyboard-operable separators', () => {
    renderShell();

    const separators = screen.getAllByRole('separator');
    expect(separators).toHaveLength(2);

    for (const separator of separators) {
      // A drag-only divider is unusable without a pointer, so each one must be
      // focusable and expose its current size.
      expect(separator).toHaveAttribute('tabindex', '0');
      expect(separator).toHaveAttribute('aria-orientation', 'vertical');
      expect(separator).toHaveAttribute('aria-valuenow');
    }
  });
});
