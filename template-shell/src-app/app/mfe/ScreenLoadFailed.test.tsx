import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { ScreenLoadFailed } from './ScreenLoadFailed';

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

describe('ScreenLoadFailed', () => {
  it('announces the failure as an alert with a level-two title, keeping the header the page one h1', () => {
    render(<ScreenLoadFailed onRetry={() => {}} />);

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be loaded');
    expect(within(alert).queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('says the styles could not be loaded when the style gate shows it', () => {
    render(<ScreenLoadFailed onRetry={() => {}} reason="styles" />);

    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { level: 2 }).textContent).toBe('This screen could not be shown');
    expect(within(alert).getByText('Its styles could not be loaded.')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('calls onRetry from its Retry button', () => {
    const onRetry = vi.fn();
    render(<ScreenLoadFailed onRetry={onRetry} />);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
