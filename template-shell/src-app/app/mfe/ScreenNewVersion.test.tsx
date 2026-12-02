import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { ScreenNewVersion } from './ScreenNewVersion';

// The words come from the shell namespace through `useTranslation`, which
// needs the provider this test does not mount. The stub echoes the key,
// which is the state the component treats as "translations not loaded yet"
// and answers with its plain-English fallback, so the assertions below stay
// on those words.
vi.mock('@gears-frontx/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gears-frontx/react')>()),
  useTranslation: () => ({
    t: (key: string) => key,
    language: 'en',
    setLanguage: () => {},
    isRTL: false,
  }),
}));

describe('ScreenNewVersion', () => {
  it('announces the new version as an alert with a level-two title, keeping the header the page one h1', () => {
    render(<ScreenNewVersion onReload={() => {}} />);

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('A new version is available');
    expect(within(alert).queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('calls onReload from its Reload button', () => {
    const onReload = vi.fn();
    render(<ScreenNewVersion onReload={onReload} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    expect(onReload).toHaveBeenCalledTimes(1);
  });
});
