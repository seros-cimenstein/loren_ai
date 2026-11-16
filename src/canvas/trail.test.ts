// The breadcrumb trail of sub-spaces (docs/PROJECT.md "Veri" and "Akışlar 7"): a cycle returns to the level it
// points at instead of pushing the same file twice.
import { describe, expect, test } from "bun:test";
import { crumbTitle, dropCrumb, openCrumb, parentsOf, pushCrumb, retitleCrumb } from "./trail";

const a = "/home/me/spaces/proj/auth.space";
const b = "/home/me/spaces/proj/auth/api.space";
const c = "/home/me/spaces/proj/auth/api/handler.space";

describe("trail", () => {
  test("a new file is pushed on top", () => {
    const one = pushCrumb([], a);
    expect(one.map((x) => x.path)).toEqual([a]);
    expect(pushCrumb(one, b).map((x) => x.path)).toEqual([a, b]);
  });

  test("opening a file already in the trail returns to that level", () => {
    // A → B → A is allowed: no duplicate, and nothing below is left over
    const back = pushCrumb(pushCrumb(pushCrumb([], a), b), a);
    expect(back.map((x) => x.path)).toEqual([a]);
    // A → B → C then B: the deeper level is dropped
    const up = pushCrumb(pushCrumb(pushCrumb(pushCrumb([], a), b), c), b);
    expect(up.map((x) => x.path)).toEqual([a, b]);
  });

  test("parents are the outer levels, outermost first", () => {
    const stack = pushCrumb(pushCrumb(pushCrumb([], a, "Auth"), b, "API"), c, "Handler");
    expect(parentsOf(stack)).toEqual([a, b]);
    expect(parentsOf([{ path: a, title: "Auth" }])).toEqual([]);
  });

  test("a file opened from the host starts a new trail, unless it is already in the trail", () => {
    const stack = pushCrumb(pushCrumb(pushCrumb([], a, "Auth"), b, "API"), c, "Handler");
    // a file the trail never walked: no parent to go back through
    expect(openCrumb(stack, "/home/me/other.space")).toEqual([{ path: "/home/me/other.space", title: "other" }]);
    // a file of the trail: back to its level, deeper levels dropped
    expect(openCrumb(stack, b)).toEqual([
      { path: a, title: "Auth" },
      { path: b, title: "API" },
    ]);
    expect(openCrumb(stack, a)).toEqual([{ path: a, title: "Auth" }]);
  });

  test("a deleted level drops out of the trail; the outermost level closes the canvas", () => {
    const stack = pushCrumb(pushCrumb(pushCrumb([], a, "Auth"), b, "API"), c, "Handler");
    // the deleted file is the deepest level: the parent's level stays, the deleted one and anything below are gone
    expect(dropCrumb(stack, c)).toEqual([
      { path: a, title: "Auth" },
      { path: b, title: "API" },
    ]);
    expect(dropCrumb(stack, b)).toEqual([{ path: a, title: "Auth" }]);
    // no level above the outermost space (and a file that is not in the trail): the canvas closes as before
    expect(dropCrumb(stack, a)).toBeNull();
    expect(dropCrumb([{ path: a, title: "Auth" }], a)).toBeNull();
    expect(dropCrumb(stack, "/home/me/other.space")).toBeNull();
  });

  test("titles come from the file name until the space says its own", () => {
    expect(crumbTitle("/x/auth/api.space")).toBe("api");
    const stack = retitleCrumb(pushCrumb([], b), b, "API layer");
    expect(stack[0].title).toBe("API layer");
    expect(retitleCrumb([], b, "x")).toEqual([]);
  });
});
