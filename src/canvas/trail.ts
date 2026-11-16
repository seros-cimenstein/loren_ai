// The trail of spaces the canvas walked into (docs/PROJECT.md "Veri": "alt alan bağı"): breadcrumbs show it at the
// top of the canvas, Back goes up one level, and a file already in the trail returns to that level (A → B → A is
// allowed). Pure string work so it can be tested without a DOM.

/** One level of the trail: a `.space` file and how it is shown in the breadcrumb. */
export interface Crumb {
  path: string;
  title: string;
}

/** A breadcrumb title: the space's own title when it has one, else the file name without `.space`. */
export function crumbTitle(path: string, title = ""): string {
  const t = title.trim();
  if (t) return t;
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.space$/, "");
  return name || path;
}

/**
 * Adds `path` to the trail. A path already in it returns to that level (the cycle rule), so opening A → B → A
 * leaves just A; a new path is pushed on top.
 */
export function pushCrumb(stack: readonly Crumb[], path: string, title = ""): Crumb[] {
  const i = stack.findIndex((c) => c.path === path);
  const crumb = { path, title: crumbTitle(path, title) };
  if (i >= 0) return [...stack.slice(0, i), crumb];
  return [...stack, crumb];
}

/**
 * A host opens `path` (`SpaceHandle.open`, a `.space` file from Files or a code card): a new trail starts at it,
 * or, when the trail already has it, the trail goes back to that level and drops the levels below.
 */
export function openCrumb(stack: readonly Crumb[], path: string): Crumb[] {
  const i = stack.findIndex((c) => c.path === path);
  return i >= 0 ? stack.slice(0, i + 1) : [{ path, title: crumbTitle(path) }];
}

/**
 * The trail after the file of `path` was deleted (docs/PROJECT.md "Akışlar 7": a space deleted while you are inside
 * it): the level above it, with the deleted level and everything below dropped. `null` when it had no level above
 * (the outermost space), where the canvas closes as before.
 */
export function dropCrumb(stack: readonly Crumb[], path: string): Crumb[] | null {
  const i = stack.findIndex((c) => c.path === path);
  return i > 0 ? stack.slice(0, i) : null;
}

/** Replaces the title of the level for `path` (once its file says what it is called). */
export function retitleCrumb(stack: readonly Crumb[], path: string, title: string): Crumb[] {
  const i = stack.findIndex((c) => c.path === path);
  if (i < 0) return [...stack];
  const next = [...stack];
  next[i] = { path, title: crumbTitle(path, title) };
  return next;
}

/** The parent files of the current space, outermost first (what a message to the agent names). */
export function parentsOf(stack: readonly Crumb[]): string[] {
  return stack.slice(0, -1).map((c) => c.path);
}
