// Path helpers the canvas needs; the host owns the real paths (home if it), these only format them for people and
// resolve card material next to the space file. No file system access.

/** `~/...` for a path under the user's home. */
export function tildify(path: string, home: string): string {
  if (!path || !home) return path;
  if (path === home) return "~";
  return path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
}

/** The folder a path lives in. */
export function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

/** A path written in a card (picture `src`, code `path`): relative ones are next to the space file. */
export function beside(spacePath: string, ref: string): string {
  if (ref.startsWith("/") || ref.startsWith("~")) return ref;
  return `${dirOf(spacePath)}/${ref}`;
}
