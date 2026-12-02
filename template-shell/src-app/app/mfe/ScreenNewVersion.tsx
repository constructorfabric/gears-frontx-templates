/**
 * The card the release recovery offers when the site was released and the tab
 * is not reloading itself (`releaseRecovery.ts`), built from the UI Kit like
 * `ScreenLoadFailed`: announced as an alert, a title and the control that
 * fetches the new release at the requested screen's address. The page's one
 * level-one heading is the header's, so the title is a level-two heading.
 */

import { Button, Empty, EmptyContent, EmptyHeader, EmptyTitle } from '@gears-frontx/ui-kit';
import { useNewVersionText } from './loadFailedText';

export function ScreenNewVersion({ onReload }: { onReload: () => void }) {
  const text = useNewVersionText();
  return (
    <Empty role="alert">
      <EmptyHeader>
        <EmptyTitle role="heading" aria-level={2}>
          {text.title}
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={onReload}>{text.reload}</Button>
      </EmptyContent>
    </Empty>
  );
}
