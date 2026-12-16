# Ecosystem API Quick Reference (template-mfe)

Signatures a screen actually needs, so a run does not re-derive them from
`node_modules/@gears-frontx/*/dist/*.d.ts`. Each signature is copied from the package
that declares it. A snippet is either quoted from a shipped file, which is then named,
or it is a `BillingApiService`-shaped illustration of the pattern `demo-mfe`
ships - a name that appears in no template is an illustration. Read the
skeleton for anything not listed here. An MFE imports the ecosystem from
`@gears-frontx/react`, which re-exports the framework and SDK surfaces, and from its
subpath `@gears-frontx/react/mfe` for the MFE surface (`ThemeAwareReactLifecycle`,
`ChildMfeBridge`, the MFE hooks and components, the MFE runtime types and classes, and
the MFE host plugin `microfrontends()` a nested host adds). Both are type-system
agnostic. The shell's GTS vocabulary - the shared-property, domain and entry type IDs
(`FRONTX_SHARED_PROPERTY_*`, `FRONTX_SCREEN_DOMAIN`, `FRONTX_MFE_ENTRY_MF`, ...), the
base domains such as `screenDomain` and the GTS schemas - is not importable: an MFE
declares the ids it uses itself, in its own `src/shellContract.ts`, like an independent
repository, and never imports shell code. The GTS type system itself (`gtsPlugin`, the
`FRONTX_ACTION_*` constants, `JSONSchema`) comes from `@gears-frontx/gts-plugin`, which only a
package that declares custom action schemas or builds a registry needs. Name another
package only inside a `declare module` block.

Four names below spell a shape without being importable from `@gears-frontx/react`:
`FrontXSliceResult` (declared in `@gears-frontx/state`), `EffectInitializer`
(`@gears-frontx/framework`), `MutationMethod` (`@gears-frontx/api`) and
`QueryCacheKey` (internal to `react`'s own `QueryCache` module). They are written out
so the signatures read; do not import them.

## Module augmentation targets

| Interface | Augment on | Why |
| --- | --- | --- |
| `RootState` | `@gears-frontx/react` | What template-mfe ships (`_blank-mfe/src/slices/homeSlice.ts`). The interface itself is declared once in `@gears-frontx/state` and re-exported through `framework` and `react`; augmenting the declaring package works too, and both reach the `RootState` that `useAppSelector` is typed on. Follow the template unless a package has a reason to differ, and state the reason where it does. |
| `EventPayloadMap` | `@gears-frontx/react` | `react` re-declares the interface (`export interface EventPayloadMap extends FrameworkEventPayloadMap {}`) and types its own `eventBus` with it. |

The base `RootState` carries an index signature (`[key: string]: unknown`), so an
un-augmented selector compiles and hands back `unknown`: the augmentation buys the
state key's type, not the ability to read it.

Every file carrying a `declare module` block needs a top-level `import` or `export`, or
TypeScript reads it as a script and the block REPLACES the module instead of augmenting
it (TS2305 on every ecosystem import in the package).

## State: createSlice, registerSlice, useAppSelector

```ts
function createSlice<TState, TReducers extends SliceCaseReducers<TState>, TName extends string = string>(
  options: CreateSliceOptions<TState, TReducers, TName>): FrontXSliceResult<TState, TReducers, TName>;
function registerSlice<TState>(slice: SliceObject<TState>, initEffects?: EffectInitializer): void;
const useAppSelector: TypedUseSelectorHook<RootState>;
```

`createSlice` returns `{ slice, ...reducerFunctions }`; register the `slice` member, not
the whole result. The slice `name` is the state key, and with `RootState` augmented
`useAppSelector((state) => state['billing/home']?.status)` is typed without a cast.

```ts
// src/slices/homeSlice.ts - where `setStatus` is declared and exported from
import { createSlice, type ReducerPayload } from '@gears-frontx/react';

const { slice, setStatus } = createSlice({
  name: 'billing/home',
  initialState: { status: 'idle' as 'idle' | 'saved' },
  reducers: { setStatus: (state, payload: ReducerPayload<'idle' | 'saved'>) => { state.status = payload.payload; } },
});
export const homeSlice = slice;
export { setStatus };

declare module '@gears-frontx/react' {
  interface RootState { 'billing/home': { status: 'idle' | 'saved' } }
}
```

## Events: eventBus

```ts
emit<K extends keyof TEvents>(event: K, ...args: TEvents[K] extends void ? [] : [TEvents[K]]): void;
on<K extends keyof TEvents>(event: K, handler: EventHandler<TEvents[K]>): Subscription;  // { unsubscribe(): void }
once(...): Subscription;  clear(event: string): void;  clearAll(): void;
// emit runs every handler and never awaits one; a handler that throws or returns a rejected promise is logged, not rethrown
```

Actions emit, effects subscribe and dispatch, components call actions. **No shipped file
demonstrates this cycle**: `_blank-mfe`'s `actions/`, `events/` and `effects/` files are
comment-only stubs (`initHomeEffects` subscribes to nothing), and its slice registers with
an empty state. The block below is the convention to write into them, not a copy of
something already there.

```ts
// src/events/homeEvents.ts - `export {}` keeps the file a module (see the augmentation note above)
export {};
declare module '@gears-frontx/react' {
  interface EventPayloadMap { 'mfe/home/save-requested': { name: string } }
}

// src/actions/homeActions.ts
import { eventBus } from '@gears-frontx/react';
import '../events/homeEvents';
export function requestSave(name: string): void { eventBus.emit('mfe/home/save-requested', { name }); }

// src/effects/homeEffects.ts - the only place that dispatches
import { eventBus, type AppDispatch } from '@gears-frontx/react';
import { setStatus } from '../slices/homeSlice';
import '../events/homeEvents';
export function initHomeEffects(dispatch: AppDispatch): void {
  eventBus.on('mfe/home/save-requested', () => { dispatch(setStatus('saved')); });
}
```

The dispatched action creator comes from the slice above, and the effects file
imports it: `setStatus` is declared by that `createSlice` call and by nothing in
the ecosystem, so a file dispatching it without that import does not compile.
`_blank-mfe` ships `src/slices/homeSlice.ts` beside `src/effects/homeEffects.ts`,
which is where the relative path comes from; the shipped slice declares no
reducers yet, so `setStatus` is a name this block adds rather than one to import
from the template as it stands.

## API service and endpoint descriptors

```ts
query<TData>(path: string, options?: EndpointOptions): EndpointDescriptor<TData>;
queryWith<TData, TParams>(pathFn: (params: TParams) => string, options?: EndpointOptions): ParameterizedEndpointDescriptor<TData, TParams>;
mutation<TData, TVariables>(method: MutationMethod, path: string): MutationDescriptor<TData, TVariables>;
```

Cache keys are built by the protocol, never by a screen: `query()` keys on
`[baseURL, 'GET', path]` and `mutation()` on `[baseURL, method, path]`, while
`queryWith()` appends the resolved parameters as a fourth element,
`[baseURL, 'GET', resolvedPath, { ...params }]` (`RestEndpointProtocol.ts`). Pass the
descriptor and let it produce the key; never write a key factory.

```ts
// constructor(config: ApiServiceConfig, ...protocols: ApiProtocol[]) - variadic:
// every protocol the service speaks is passed positionally after the config.
export class BillingApiService extends BaseApiService {
  constructor() {
    const restProtocol = new RestProtocol({ timeout: 30000 });
    super({ baseURL: '/api/billing' }, restProtocol, new RestEndpointProtocol(restProtocol));
    this.registerPlugin(restProtocol, new RestMockPlugin({ mockMap: billingMockMap, delay: 100 }));
  }
  readonly getStatus = this.protocol(RestEndpointProtocol).query<GetStatusResponse>('/status');
  readonly saveName = this.protocol(RestEndpointProtocol).mutation<GetStatusResponse, { name: string }>('PUT', '/name');
}
```

## Mocks and bootstrap order

`type MockMap = Record<string, MockResponseFactory<JsonValue, JsonCompatible>>`, keyed
`'<METHOD> <full path including baseURL>'`; in mock mode a request no key matches passes
through to the network with one console warning per method and URL. `mock()` in the plugin chain activates the
registered plugins; mock mode is on by default only on local hosts (`localhost`, `127.0.0.1`, `*.local`) - on another host the mock plugin does not turn mock mode on by itself, but a plugin whose init ran earlier can turn it on in the store: then the registered mocks are active and no warning prints. Otherwise mock mode stays off, and when mock plugins are registered and `enabledByDefault` is not set, it prints one console warning at start; so a demo build served from a real domain turns it on with `mock({ enabledByDefault: true })`, e.g. `use(mock({ enabledByDefault: true }))`;
`apiRegistry.register` must run BEFORE `.build()`, because the mock
plugin syncs during build, and `registerSlice` AFTER it, because it needs the store.

```ts
export const billingMockMap: MockMap = { 'GET /api/billing/status': (): GetStatusResponse => ({ status: 'ok' }) };

apiRegistry.register(BillingApiService);   // register<T extends BaseApiService>(serviceClass: new () => T): void
apiRegistry.initialize();
const mfeApp = createFrontX().use(effects()).use(queryCacheShared()).use(mock()).build();
// The host's queryCache() clears the shared cache on a mock mode change and on login, logout or a session change the auth provider reports; an MFE never clears it itself
registerSlice(homeSlice, initHomeEffects);
```

## Data hooks

```ts
useApiQuery<TData = unknown, TError = Error>(descriptor: EndpointDescriptor<TData>, overrides?: ApiQueryOverrides): ApiQueryResult<TData, TError>;
// overrides: { staleTime?, gcTime?, enabled? }; enabled: false keeps the query idle until it turns true
// ApiQueryResult: { data, error, isLoading, isFetching, isError, refetch }
useApiMutation<TData = unknown, TError = Error, TVariables = void, TContext = unknown>(options): ApiMutationResult<TData, TError, TVariables>;
// options: { endpoint, cancelOnSupersede?, abortOnUnmount?, onMutate?, onSuccess?, onError?, onSettled? }
// ApiMutationResult: { mutate, mutateAsync, isPending, error, data, reset }
```

Every mutation callback receives `MutationCallbackContext` (`{ queryCache }`) as its LAST
argument. Every `QueryCache` method accepts `EndpointDescriptor<unknown> | QueryCacheKey`;
pass the descriptor, because the key it resolves to is the protocol's to decide:

```ts
get<T>(k: EndpointDescriptor<unknown> | QueryCacheKey): T | undefined;
set<T>(k, dataOrUpdater: T | ((old: T | undefined) => T | undefined)): void;
cancel(k): Promise<void>;  invalidate(k): Promise<void>;  invalidateMany(filters?): Promise<void>;  remove(k): void;
```

```ts
const service = apiRegistry.getService(BillingApiService);
const { data, isLoading, isError, error } = useApiQuery(service.getStatus);
const { mutateAsync, isPending } = useApiMutation({
  endpoint: service.saveName,
  onMutate: async (vars, { queryCache }) => {
    await queryCache.cancel(service.getStatus);
    return { snapshot: queryCache.get<GetStatusResponse>(service.getStatus) };
  },
  onError: (_e, _v, ctx, { queryCache }) => { if (ctx?.snapshot) queryCache.set(service.getStatus, ctx.snapshot); },
  onSettled: async (_d, _e, _v, _c, { queryCache }) => { await queryCache.invalidate(service.getStatus); },
});
```

## Recurring type pitfalls

Three errors show up in almost every run, each from this repo's configuration.

**1. Mock payloads are `JsonValue`, not your response type.** `MockMap` is
`Record<string, MockResponseFactory<JsonValue, JsonCompatible>>` with
`MockResponseFactory<TRequest, TResponse> = (requestData?: TRequest) => TResponse`, so a
factory read out of the map returns `JsonCompatible` and its `requestData` arrives
`JsonValue | undefined` - property access raises TS2339, TS18047 on the optional
parameter. Annotate each factory's RETURN, narrow the request body once inside it, and
assert the response type at the test's call site:

```ts
// demo-mfe/src/api/mocks.ts - one entry, a query, no request body to narrow:
export const accountsMockMap: MockMap = {
  'GET /api/accounts/user/current': (): GetCurrentUserResponse => ({ user: readCurrentAccountsMockUser() }),
};
const response = accountsMockMap['GET /api/accounts/user/current']() as GetCurrentUserResponse;  // mocks.test.ts

// AccountsApiService.test.ts - one per service, beside the map test: it sends the
// request the service really builds, so a key that misses that URL fails here,
// while the map test above still passes. demo-mfe drives its service test through
// the shared describeAccountsApiServiceContract helper (@frontx-test-utils).

// demo-mfe/src/api/mocks.ts is where a mutation mock ships, and it narrows the body
// once, at the top of the factory:
'PUT /api/accounts/user/profile': (requestData): GetCurrentUserResponse => {
  const patch = (requestData ?? {}) as Partial<UpdateProfileRequest>;
  // ...merge patch onto the stored mock user, return the shape the server would
},
```

Which template ships which: both the query-only shape and the mutation path shown
through this document - a `PUT` descriptor, its mock, the optimistic-update
callbacks - ship in `demo-mfe` (`accountsMockMap` over `/api/accounts/user/current`
and `/api/accounts/user/profile`, the mutation as `updateProfile`); `BillingApiService`
here is that shape with the names changed. The `_blank-mfe` scaffold ships no API
service at all: a real screen's service is written against the `RestMockPlugin` copy
in its own `src/api/`.

Screens never hit this: `useApiQuery(service.getCurrentUser)` takes `TData` from the
descriptor, so `data` is `GetCurrentUserResponse | undefined` - narrow with
`isLoading`/`isError`.

**2. `Array.prototype.at` is not in the lib target - TS2550.** An MFE's `tsconfig.json`
sets `"lib": ["ES2020", "DOM", "DOM.Iterable"]` and `at` arrived in ES2022. Index instead
of raising `lib` for one call, the way the shell does (`Popup.tsx`, `Header.tsx`):
`const last = items[items.length - 1];`

**3. jest-dom matchers raise TS2339 - jest-dom is not installed.** The shared setup file
(`template-shell/vitest.setup.ts`, wired in through `SHARED_VITEST_SETUP_FILES` by
`template-shell/src-app/vitest.mfe.base.ts` - both live in the shell, not here)
registers React Testing Library cleanup and global teardown and nothing else, and
`@testing-library/jest-dom` is in no `package.json` here - there is no import or
`/// <reference>` that turns those matchers on, and adding the dependency is a repo-wide
decision, not a test file's. Use plain Vitest matchers, as the shipped tests do:

```ts
// _blank-mfe/src/screens/home/HomeScreen.test.tsx
expect(await screen.findByTestId('screen-empty-state')).toBeTruthy();   // not toBeInTheDocument()
expect(screen.getByText((content) => content.includes('no content yet'))).toBeTruthy();
// demo-mfe/src/screens/profile/ProfileScreen.test.tsx drives a field by its label:
fireEvent.change(screen.getByLabelText('first_name_label'), { target: { value: 'Grace' } });
```

## Screen translations: nothing calls `t()` during the load window

**Two different hooks carry this name, and a screen wants the package-local one.**
template-mfe ships its own in each MFE package and imports it by relative path
(`import { useScreenTranslations } from '../../shared/useScreenTranslations';` in
`_blank-mfe/src/screens/home/HomeScreen.tsx`); it takes the glob of language modules and
the bridge. `@gears-frontx/react` exports a different hook of the same name -
`useScreenTranslations(screensetId, screenId, translations)`, returning
`{ isLoaded, error }` - which is the shell's registry-backed one. Importing the ecosystem
name where the local one is meant type-errors on the first argument, and the rules below
are about the local hook.

`useScreenTranslations(languageModules, bridge)` returns `{ t, loading }`. It starts
`loading: true` with an EMPTY translation map, loads the locale module asynchronously, and
only then flips `loading` to `false`; a language already in the module-level dictionary
cache renders its text on the first render with `loading` false, and a language switch
keeps the words on screen with `loading` staying false until the new dictionary arrives.
Inside the window, `t(key)` finds nothing, logs
`[useScreenTranslations] Missing translation key: <key>` and returns the KEY as its value -
no throw, no red gate, just raw keys on screen and a warning per call. Two rules keep a
screen out of it:

**1. Gate every `t()`-dependent render path on `loading`.** Return the placeholder branch
first and read `t()` only after it - one early return covers the whole screen:

```tsx
// _blank-mfe/src/screens/home/HomeScreen.tsx, with its skeleton branch shortened
const { t, loading } = useScreenTranslations(languageModules, bridge);
if (loading) return <div className={styles.screen}><Skeleton className={styles.placeholderTitle} /></div>;
```

`styles` is the screen's CSS Module (`HomeScreen.module.css`): it pads the screen and
sizes the placeholder on kit tokens. A screen carries no global utility classes; the
kit's own `@gears-frontx/ui-kit/utilities.css` classes are the one exception, and only
once the package imports that file in its expose module (`src/lifecycle.tsx`), which
delivers it with the package's own compiled CSS; nothing loads it by default. For text
only screen readers should hear, use the kit's `VisuallyHidden` instead of `sr-only`.

**2. Derive translated collections with `useMemo(..., [t])`, never a `useState`
initializer.** `t` is a `useCallback` keyed on the loaded map, so its identity CHANGES when
translations arrive - a `useMemo` on `[t]` recomputes then, while a `useState` initializer
runs once, during the load window, and freezes whatever it captured:

```tsx
// Wrong: computed once, before translations exist - these labels stay raw keys forever.
const [filters] = useState(() => [{ id: 'all', label: t('filter_all') }]);

// Right: recomputed when `t` changes identity as the locale module lands.
const filters = useMemo(() => [{ id: 'all', label: t('filter_all') }], [t]);
```

Module scope is the same defect one level worse: a `const` array built at import time has no
`t` at all. Two scaffolding runs lost a verification walk to this class - one shipped a
filter bar of raw keys, the other a mount that logged a missing-key warning per call - and
both read as "translations broken" while the loader was working correctly.

## Bridge: theme and language

```ts
getProperty(propertyTypeId: string): SharedProperty | undefined;   // SharedProperty: { id: string; value: unknown }
subscribeToProperty(propertyTypeId: string, callback: (value: SharedProperty) => void): () => void;
```

A screen does not call these itself: it reads each property with `useSharedProperty`,
passing its bridge and a fallback. The first render already shows the host's current
value, every publish re-renders the screen, and the subscription ends on unmount. The
host validates each published value against the property's schema before any MFE sees
it, so the fallback's type is all the narrowing needed. `bridge.extDomainId` and
`bridge.extensionId` are plain string properties.

```ts
// Declared in this MFE's own `src/shellContract.ts`, never imported from the shell.
import { FRONTX_SHARED_PROPERTY_THEME, FRONTX_SHARED_PROPERTY_LANGUAGE } from './shellContract';
import { useSharedProperty } from '@gears-frontx/react/mfe';

const theme = useSharedProperty(FRONTX_SHARED_PROPERTY_THEME, { bridge, fallback: 'default' });
const language = useSharedProperty(FRONTX_SHARED_PROPERTY_LANGUAGE, { bridge, fallback: 'en' });
```

## Screen skeleton (edit, do not re-derive)

Copy this shape and edit the names. Every signature in it is the one the packages
declare at this revision; re-deriving them costs a red gate cycle each.

```tsx
import React, { useState } from 'react';  // the default import is what puts React.FormEvent in scope
import { apiRegistry, useApiMutation, useApiQuery, useAppSelector } from '@gears-frontx/react';
import { Field, FieldLabel, Input } from '@gears-frontx/ui-kit';  // the kit field and its label: what the design check maps a text input and a label to
import { Button } from '../../components/ui/button';  // the package's own components, not an ecosystem import
import { Card, CardContent } from '../../components/ui/card';
import { BillingApiService } from '../../api/BillingApiService';
import type { GetStatusResponse } from '../../api/types';
import { requestSave } from '../../actions/homeActions';
import styles from './HomeScreen.module.css';  // screen-local layout on kit tokens

export const HomeScreen = () => {
  const service = apiRegistry.getService(BillingApiService);
  const [name, setName] = useState('');  // uncommitted draft - the ONLY thing useState holds
  // The outcome the screen keeps showing after the mutation settles is client-owned.
  const status = useAppSelector((state) => state['billing/home']?.status);

  const { data, isLoading, isError, error } = useApiQuery(service.getStatus);  // TData from the descriptor - narrow, never cast

  // ApiMutationResult has exactly: mutate, mutateAsync, isPending, error, data, reset.
  const { mutateAsync, isPending } = useApiMutation<GetStatusResponse, Error, { name: string }, { snapshot?: GetStatusResponse }>({
    endpoint: service.saveName,
    // MutationCallbackContext ({ queryCache }) is always the LAST argument.
    onMutate: async (_variables, { queryCache }) => {
      await queryCache.cancel(service.getStatus);
      return { snapshot: queryCache.get<GetStatusResponse>(service.getStatus) };
    },
    onError: (_error, _variables, context, { queryCache }) => {
      if (context?.snapshot) queryCache.set(service.getStatus, context.snapshot);
    },
    onSettled: async (_data, _error, _variables, _context, { queryCache }) => {
      await queryCache.invalidate(service.getStatus);
    },
  });

  if (isLoading) return <div role="status" aria-busy="true" data-testid="screen-loading" />;
  if (isError) return <p data-testid="screen-status-error">{error?.message}</p>;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    await mutateAsync({ name });
    requestSave(name);  // the action emits, the effect dispatches, the slice keeps the outcome
  };

  return (
    <Card>
      <CardContent className={styles.content}>
        <form onSubmit={onSubmit}>
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input
              id="name"
              required
              value={name}
              onValueChange={setName}
              data-testid="screen-name-input"
            />
          </Field>
          <Button type="submit" disabled={isPending} data-testid="screen-submit">Save</Button>
        </form>
        <p data-testid="screen-status">{status ?? data?.message}</p>
      </CardContent>
    </Card>
  );
};
```

The one class the skeleton names lives in the screen's own `HomeScreen.module.css`, on the
same kit tokens the shipped `_blank-mfe` module uses; a copied screen declares every class
it names:

```css
.content {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
```

The components under `src/components/ui/` belong to the MFE package that ships them,
so a screen imports them by relative path and no ecosystem package declares them. What
a solution puts there is its own decision - swapping them for a component library is a
package-level change, and only the imports in this block move with it.
