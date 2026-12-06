import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { findNotebook, isDirectory, listPages, newPageName, openNotebook, pageFromPath, pagesByTag, resolveAsset, resolveTarget } from "./notebook.ts";

let story: string;
let root: string;

beforeEach(() => {
  story = mkdtempSync(join(tmpdir(), "quoll-"));
  root = join(story, "notebook");
  mkdirSync(join(root, "design", "shots"), { recursive: true });
  mkdirSync(join(story, "repo", "src"), { recursive: true });
  writeFileSync(join(root, "index.md"), "# Index");
  writeFileSync(join(root, "design", "plan.md"), "# Plan");
  writeFileSync(join(root, "design", "shots", "login.png"), "");
});

afterEach(() => rmSync(story, { recursive: true, force: true }));

describe("findNotebook", () => {
  test("with a notebook root and no focus, uses the whole root", () => {
    const notes = join(story, "notes");
    expect(findNotebook(join(story, "work", "stories", "sc-1"), notes)).toBe(notes);
  });

  test("focuses on a named notebook, or the start directory's name", () => {
    const notes = join(story, "notes");
    expect(findNotebook(story, notes, "sc-1")).toBe(join(notes, "sc-1"));
    expect(findNotebook(join(story, "work", "stories", "sc-1241"), notes, true)).toBe(join(notes, "sc-1241"));
    expect(findNotebook(join(story, "work", "acme", "merlot"), notes, true)).toBe(join(notes, "merlot"));
  });

  test("focuses on the nearest directory up the tree that already has a notebook, such as a story from a worktree inside it", () => {
    const notes = join(story, "notes");
    mkdirSync(join(notes, "sc-1241"), { recursive: true });
    expect(findNotebook(join(story, "work", "stories", "sc-1241", "froggy-tokyo"), notes, true)).toBe(join(notes, "sc-1241"));
    mkdirSync(join(notes, "froggy-tokyo"));
    expect(findNotebook(join(story, "work", "stories", "sc-1241", "froggy-tokyo"), notes, true)).toBe(join(notes, "froggy-tokyo"));
    expect(findNotebook(join(story, "work", "stories", "sc-9", "merlot"), notes, true)).toBe(join(notes, "merlot"));
  });

  test("refuses names that would leave the notebook root", () => {
    const notes = join(story, "notes");
    for (const name of ["", ".", "..", "a/b"]) expect(() => findNotebook(story, notes, name)).toThrow();
    expect(() => findNotebook("/", notes, true)).toThrow();
  });

  test("recognises the root through a symlink", () => {
    const notes = join(story, "notes");
    mkdirSync(notes);
    symlinkSync(notes, join(story, "linked"));
    expect(findNotebook(story, join(story, "linked"), "sc-1")).toBe(join(notes, "sc-1"));
  });

  test("expands ~ in the root", () => {
    expect(findNotebook(story, "~/notes-quoll-test", "sc-1")).toBe(join(homedir(), "notes-quoll-test", "sc-1"));
  });
});

describe("openNotebook", () => {
  test("creates a missing notebook inside the notebook root", () => {
    const notes = join(story, "notes");
    expect(openNotebook(join(notes, "sc-1"), [notes])).toBe(join(notes, "sc-1"));
    expect(isDirectory(join(notes, "sc-1"))).toBe(true);
  });

  test("creates a missing notebook reached through a symlink to the notebook root", () => {
    const notes = join(story, "notes");
    mkdirSync(notes);
    symlinkSync(notes, join(story, "linked"));
    expect(openNotebook(join(story, "linked", "sc-1"), [notes])).toBe(join(notes, "sc-1"));
  });

  test("creates nothing outside the notebook root", () => {
    expect(openNotebook(story, [join(story, "notes")])).toBe(story);
    expect(() => openNotebook(join(story, "missing"), [join(story, "notes")])).toThrow();
    expect(isDirectory(join(story, "missing"))).toBe(false);
  });
});

describe("resolveTarget", () => {
  test("resolves relative paths, paths from the root, and bare page names", () => {
    expect(resolveTarget(root, "index.md", "design/plan")).toEqual({ page: "design/plan.md" });
    expect(resolveTarget(root, "design/plan.md", "../index.md")).toEqual({ page: "index.md" });
    expect(resolveTarget(root, "index.md", "Plan#Rollout")).toEqual({ page: "design/plan.md", anchor: "Rollout" });
    expect(resolveTarget(root, "design/plan.md", "#Steps")).toEqual({ page: "design/plan.md", anchor: "Steps" });
  });

  test("refuses missing pages, external links, and paths outside the notebook", () => {
    expect(resolveTarget(root, "index.md", "nope")).toBeUndefined();
    expect(resolveTarget(root, "index.md", "https://example.test")).toBeUndefined();
    expect(resolveTarget(root, "index.md", "../repo/src")).toBeUndefined();
    expect(resolveTarget(root, "index.md", "design/shots/login.png")).toBeUndefined();
  });
});

test("resolveAsset finds images relative to the page or by name", () => {
  expect(resolveAsset(root, "design/plan.md", "shots/login.png")).toBe(join(root, "design", "shots", "login.png"));
  expect(resolveAsset(root, "index.md", "login.png")).toBe(join(root, "design", "shots", "login.png"));
  expect(resolveAsset(root, "index.md", "missing.png")).toBeUndefined();
});

test("listPages lists markdown pages and pageFromPath maps files into the notebook", () => {
  expect(listPages(root).map((page) => page.path).sort()).toEqual(["design/plan.md", "index.md"]);
  expect(pageFromPath(root, story, "notebook/design/plan.md")).toBe("design/plan.md");
  expect(pageFromPath(root, story, "repo/x.md")).toBeUndefined();
});

describe("pagesByTag", () => {
  test("groups pages under each frontmatter tag, sorted by tag and path", () => {
    writeFileSync(join(root, "index.md"), "---\ntags: [overview, design]\n---\n# Index");
    writeFileSync(join(root, "design", "plan.md"), "---\ntags:\n  - design\n---\n# Plan");
    expect([...pagesByTag(root)]).toEqual([
      ["design", ["design/plan.md", "index.md"]],
      ["overview", ["index.md"]],
    ]);
  });
});

describe("newPageName", () => {
  test("adds .md once and keeps folders", () => {
    expect(newPageName(" design/rollout ")).toBe("design/rollout.md");
    expect(newPageName("notes.md")).toBe("notes.md");
    expect(newPageName("a/../b")).toBe("b.md");
  });

  test("refuses names outside the notebook, hidden ones, and blanks", () => {
    for (const name of ["", "  ", ".md", "../escape", "/etc/passwd", ".hidden", "design/", "a/.git/x"]) expect(newPageName(name)).toBeUndefined();
  });
});
