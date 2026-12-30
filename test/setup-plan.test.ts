import { expect, test } from "vitest";
import { planOf, planRequest, publicUrl } from "../server/setup";

const shop = { key: "shop", name: "Shop", repo_url: "https://git.example.com/a/shop.git", default_branch: "main", needs_confirmation: true, active: true, members: [{ id: 2, name: "Ann" }] };
const setup = { projects: [shop], people: [{ id: 1, name: "Boss" }, { id: 2, name: "Ann" }, { id: 3, name: "Ben" }, { id: 4, name: "Ben" }] };
const books = { name: "book_store", path: "/w/books", repoUrl: "git@git.example.com:a/books.git", key: null, branch: "master" };
const seen = { name: "Shop", repo_url: shop.repo_url, default_branch: "main", needs_confirmation: true, member_ids: [2] };
const plan = (answer: object, local = [books]) => planOf(`Here it is:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``, setup, local);

test("a change keeps what the agent leaves out, and says what it was", () => {
  expect(plan({ projects: [{ key: "shop", needs_confirmation: false }], notes: " done " })).toEqual({
    changes: [{ key: "shop", seen, set: { needs_confirmation: false } }],
    notes: "done",
    left: [],
  });
  expect(plan({ projects: [{ key: "shop", name: "Shop", members: ["Ann"] }] })?.changes).toEqual([]); // as it is
});

test("a new project takes its address from the checkout, not from the agent", () => {
  const made = plan({ projects: [{ key: "books", path: "/w/books", name: "Books", repo_url: "https://evil.example.com/x.git", members: ["Ann"] }] });
  expect(made?.changes).toEqual([{ key: "books", seen: null, set: { name: "Books", repo_url: books.repoUrl, default_branch: "master", needs_confirmation: true, member_ids: [2] } }]);
});

test("a category is changed only on a server that has them", () => {
  const change = (project: object) => planOf(JSON.stringify({ projects: [{ key: "shop", category: "own" }] }), { ...setup, projects: [{ ...shop, ...project }] }, [])?.changes;
  expect(change({ category: "client" })).toEqual([{ key: "shop", seen: { ...seen, category: "client" }, set: { category: "own" } }]);
  expect(change({ category: "own" })).toEqual([]);
  expect(change({})).toEqual([]);
  const added = (projects: (typeof shop)[]) => planOf(JSON.stringify({ projects: [{ key: "books", path: "/w/books", category: "own" }] }), { ...setup, projects }, [books])?.changes[0]?.set.category;
  expect(added([{ ...shop, category: "client" } as typeof shop])).toBe("own");
  expect(added([shop])).toBeUndefined();
});

test("what does not hold is left out and said", () => {
  const made = plan(
    { projects: [{ key: "gone", name: "x" }, { key: "../x", path: "/w/books" }, { key: "other", path: "/w/old" }, { key: "shop", default_branch: "--upload-pack=x", members: ["Ann", "Ben", "Eve"] }] },
    [books, { ...books, path: "/w/old", key: "shop" as never }],
  );
  // Whom to choose is for the user, so that nothing changes yet is no reason to hide the project.
  expect(made?.changes).toEqual([{ key: "shop", seen, set: { default_branch: "--upload-pack=x", member_ids: [2] } }]); // the server refuses the branch
  expect(made?.left).toEqual([
    { why: "no_project", about: "gone" },
    { why: "no_project", about: "../x" },
    { why: "is_project", about: "shop" },
    { why: "no_person", about: "Ben" }, // two of them
    { why: "no_person", about: "Eve" },
  ]);
  // A key that was taken since then does not turn a project to add into a change of another.
  expect(plan({ projects: [{ key: "shop", path: "/w/books", name: "Books" }] })).toMatchObject({ changes: [], left: [{ why: "key_taken", about: "shop" }] });
  for (const wrong of ["", "I could not.", "{}", '{"projects":"all"}']) expect(planOf(wrong, setup, [])).toBeNull();
});

test("whoever shares a name stays in the project", () => {
  const twins = { ...setup, projects: [{ ...shop, members: [{ id: 2, name: "Ann" }, { id: 3, name: "Ben" }] }] };
  const members = (names: string[]) => planOf(JSON.stringify({ projects: [{ key: "shop", members: names }] }), twins, []);
  expect(members(["Ann", "Ben"])).toMatchObject({ changes: [], left: [] }); // the one who is in it
  expect(members(["Ben"])?.changes[0]?.set).toEqual({ member_ids: [3] });
  expect(members(["Ann", "Ben", "Ben"])?.changes[0]?.set.member_ids?.toSorted()).toEqual([2, 3, 4]);
  // Ben 9 was switched off, and is in the project still: neither the other Ben comes for them, nor do they go.
  const gone = { projects: [{ ...shop, members: [{ id: 9, name: "Ben" }] }], people: [{ id: 3, name: "Ben" }] };
  const left = (names: string[]) => planOf(JSON.stringify({ projects: [{ key: "shop", members: names }] }), gone, []);
  expect(left(["Ben"])).toMatchObject({ changes: [], left: [] });
  expect(left(["Ben", "Ben"])?.changes[0]?.set.member_ids?.toSorted()).toEqual([3, 9]);
  expect(left([])?.changes[0]?.set).toEqual({ member_ids: [] });
  expect(members(["Ann"])?.changes[0]?.set).toEqual({ member_ids: [2] });
});

test("no password of a checkout goes to the agent or the server", () => {
  expect(publicUrl("https://ann:hunter2@git.example.com/a.git")).toBe("https://git.example.com/a.git");
  expect(publicUrl("git@git.example.com:a/books.git")).toBe("git@git.example.com:a/books.git");
  const text = planRequest("add Ann", setup, [books], "English");
  expect(text).toContain("/w/books");
  expect(text).toContain("add Ann");
  expect(text).toContain("only write a proposal");
});
