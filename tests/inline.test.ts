import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { findMasks, inProtectedBlock, planMasks } from "../src/mask";
import { maskReadingView } from "../src/reader";

function transform(input: string, from = 0, to = input.split("\n").at(-1)!.length) {
  const rows = input.split("\n");
  const plan = planMasks(rows, from, to);
  if (!("changes" in plan)) throw new Error(plan.action);
  for (const { line, from, to, text } of plan.changes) {
    const original = rows[line];
    rows[line] = original.slice(0, from) + text + original.slice(to);
  }
  return rows.join("\n");
}

function contents(line: string) {
  return findMasks(line).map(({ from, to }) => line.slice(from + 2, to - 2));
}

test("partial selections, cursor removal and exact round trips use UTF-16 offsets", () => {
  const original = "今天📞小明，下午开会。";
  const masked = transform(original, 2, 6);
  assert.equal(masked, "今天++📞小明++，下午开会。");
  assert.equal(transform(masked, 6, 6), original);
  assert.equal(transform(masked, 4, 8), original);
  assert.equal(transform(masked, 2, 10), original);
  assert.equal(planMasks([masked], 1, 1).action, "empty");
});

test("preserve blank lines, wrapping whitespace and structural Markdown prefixes", () => {
  const example = "  # 标题\n\n> - [x] 私人事项  \n  \n12. 联系 [[小明]]\n![[票.png]]";
  const masked = transform(example);
  assert.equal(masked, "  # ++标题++\n\n> - [x] ++私人事项++  \n  \n12. ++联系 [[小明]]++\n++![[票.png]]++");
  assert.equal(transform(masked), example);
  assert.equal(transform("名字 张三\n\n李四 备注", 3, 2), "名字 ++张三++\n\n++李四++ 备注");
});

test("C++, escaped delimiters, inline code, adjacent masks and images", () => {
  assert.deepEqual(contents("C++，学 C++ 后再看 ++笔记++ 或 ++图片++。"), ["笔记", "图片"]);
  assert.deepEqual(contents("C++和C++，++A++++B++"), ["A", "B"]);
  assert.deepEqual(contents("++C++ and ++B++"), ["C", "B"]);
  assert.deepEqual(contents("++C++ 教程++"), ["C++ 教程"]);
  assert.deepEqual(contents("++C++教程++。"), ["C++教程"]);
  assert.deepEqual(contents("++C++++。"), ["C++"]);
  assert.deepEqual(contents("\\++跳过\\++ `++跳过++` ++![[票.png]]++"), ["![[票.png]]"]);
  assert.deepEqual(contents("++`inline`++ ++![x](test.png)++"), ["`inline`", "![x](test.png)"]);
  assert.deepEqual(contents("Incomplete ++text"), []);
});

test("ambiguous edits are rejected as a unit", () => {
  assert.equal(planMasks(["++名字++", "备注"], 0, 2).action, "ambiguous");
  assert.equal(planMasks(["开头 ++名字++"], 0, 8).action, "ambiguous");
  assert.equal(planMasks(["++A++ ++B++"], 2, 10).action, "ambiguous");
  assert.equal(planMasks(["`代码`"], 1, 3).action, "ambiguous");
  assert.equal(planMasks([" ", "", "  "], 0, 2).action, "empty");
});

test("never insert markers into link targets or split image embeds", () => {
  for (const source of ["[[保密|标题]]", "![[车票.png]]", "[地址](https://host/a(b)c)", "![x](img.png)"]) {
    assert.equal(planMasks([source], 2, source.length - 1).action, "ambiguous");
    assert.equal(planMasks([source], 0, source.length - 1).action, "ambiguous");
    assert.equal(transform(source), "++" + source + "++");
    assert.equal(transform(transform(source)), source);
  }
  assert.equal(planMasks(["[a](foo(bar)baz)"], 12, 14).action, "ambiguous");
  assert.equal(transform("[x](url) name", 9, 13), "[x](url) ++name++");
});

test("skip YAML, Markdown fences, and quoted fences", () => {
  const lines = ["---", "tags: [x]", "---", "text", "```js", "x", "```", "> ~~~", "> y", "> ~~~", "ok"];
  const check = (first: number, last = first) => inProtectedBlock(i => lines[i], first, last);
  assert.equal(check(0), true);
  assert.equal(check(1, 2), true);
  assert.equal(check(3), false);
  assert.equal(check(3, 5), true);
  assert.equal(check(5), true);
  assert.equal(check(8), true);
  assert.equal(check(10), false);
});

test("reading mode preserves formatting, actual link and image nodes, and literal code", t => {
  const { window } = new JSDOM(
    "<p>++A++ and ++<strong>私</strong><a href='#x'>密</a> 资料++!</p>" +
    "<p>++<span class='internal-embed'><img></span>++</p>" +
    "<pre>++fenced++</pre><p><code>++literal++</code></p>" +
    "<p>++not paired</p><p>with this++</p>"
  );
  t.after(() => window.close());
  const { body } = window.document;
  globalThis.createSpan = () => window.document.createElement("span");
  t.after(() => { delete globalThis.createSpan; });
  const link = body.querySelector("a");
  const img = body.querySelector("img");
  const before = body.textContent;
  maskReadingView(body);
  maskReadingView(body);
  assert.equal(body.textContent, before);
  assert.equal(link, body.querySelector("a"));
  assert.equal(img, body.querySelector("img"));
  const fragments = [...body.querySelectorAll<HTMLElement>(".pl-mask")];
  assert.deepEqual(fragments.map(e => e.textContent), ["A", "私", "密", " 资料", ""]);
  assert.equal(new Set(fragments.map(el => el.dataset.plId)).size, 3);
  assert.equal(body.querySelectorAll(".pl-delimiter").length, 6);
  assert.equal(body.querySelectorAll(".pl-mask img").length, 1);
});
