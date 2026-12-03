/**
 * The exposed module name a fixture entry id stands for: the id's name token
 * (`...mfe.<name>.v1`) as `./<name>`. A fixture handler renders it where the
 * entry used to carry its own `exposedModule`; an entry is a pure GTS entity
 * now, so the name is read from the id.
 */
export function exposedModuleOf(entryId: string): string {
  return `./${entryId.split('.').slice(-2, -1)[0]}`;
}
