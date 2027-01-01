import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateNotes, defaults, readSettings } from "../src/policy";

test("default masks tagged notes, never the vault root", () => {
  const rules = new PrivateNotes(defaults);
  assert.equal(rules.matches("journal.md", ["#private"]), true);
  assert.equal(rules.matches("journal.md", ["#Private"]), true);
  assert.equal(rules.matches("journal.md", ["#private-other"]), false);
  assert.equal(rules.matches("public.md", null), false);
});

test("folders respect path boundaries, nested paths, Chinese commas and unrelated tags", () => {
  const rules = new PrivateNotes({
    folders: "  Inbox/Secret/, 医院记录，/Home\\Diary/ ",
    tags: "  家人, #secret, ",
  });
  assert.equal(rules.matches("Inbox/Secret/sub/i.md", ["#work"]), true);
  assert.equal(rules.matches("Inbox/Secrets/i.md", null), false);
  assert.equal(rules.matches("Home/Diary/e.md", []), true);
  assert.equal(rules.matches("医院记录/2027/image.jpg", null), true);
  assert.equal(rules.matches("meeting.md", ["#家人"]), true);
  assert.equal(rules.matches("meeting.md", ["secret"]), true);
  assert.equal(rules.matches("meeting.md", ["#family"]), false);
});

test("invalid saved settings are normalized safely", () => {
  assert.deepEqual(readSettings(null), defaults);
  assert.deepEqual(readSettings({ startup: "constructor", tags: 1, seconds: -3 }), defaults);
  const settings = readSettings({ startup: "headings", live: false, gesture: "double", duration: 999, maskStrength: 0 });
  assert.equal(settings.startup, "headings");
  assert.equal(settings.live, false);
  assert.equal(settings.gesture, "double");
  assert.equal(settings.duration, 500);
  assert.equal(settings.maskStrength, 1);
});
