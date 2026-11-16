// What the canvas sheets and the study mode need from the panel that owns the open space.
import type { Diag, Doc, Layout, Model, NodeStmt, Op, Pos } from "../spacedoc";
import type { Hit, SpaceView, Tool } from "./spaceview";

export interface PanelApi {
  readonly path: string;
  readonly doc: Doc;
  readonly model: Model;
  readonly layout: Layout;
  readonly view: SpaceView | null;
  readonly errors: Diag[];
  /** The text last read from or written to the PC (the source sheet shows it when the file has errors). */
  readonly serverText: string;
  /** The user's home folder, for `~` paths. */
  homeDir(): string;
  /** The path as people read it (`~/spaces/...`). */
  displayPath(): string;
  /** Error text for a failed host request. */
  errorText(e: unknown): string;
  /** Stores a picture next to the space (a sketch answer); `src` comes back relative to the space. */
  saveAsset(name: string, data: string): Promise<{ src: string }>;
  readonly pending: Op[];
  readonly dirtyPos: Set<string>;
  readonly dirtyEdges: Set<string>;
  /** The line style was changed here and is not saved yet. */
  routingDirty: boolean;
  /** The kind last added, offered first in the next "New node" sheet. */
  lastKind: string;
  edit(ops: Op[], select?: Hit): boolean;
  setSel(hits: Hit[]): void;
  setLinking(from: string | null): void;
  selection(): NonNullable<Hit>[];
  /** A card's path (picture `src`, code `path`), resolved next to the space file. */
  resolvePath(p: string): string;
  layoutSoon(): void;
  persistSoon(): void;
  copyText(text: string): void;
  reload(full?: boolean): void;
  close(): void;
  ask(text: string): void;
  draft(text: string): void;
  toggleChat(open: boolean, focus?: boolean): void;
  isStudy(): boolean;
  subject(): NodeStmt | undefined;
  closeInline(): void;
  /** The pen, with the strokes drawn so far remembered: an answer can be sketched. */
  beginSketch(id: string): void;
  setTool(tool: Tool): void;
  pickPicture(at?: Pos, id?: string): void;
  deleteSpace(): Promise<void>;
  tidy(): Promise<void>;
}
