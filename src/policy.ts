export const modes = {
  all:      { icon: "eye-closed", en: "Hide all", zh: "全部隐藏" },
  private:  { icon: "eye-off", en: "Hide private notes and marked text", zh: "只隐藏私密笔记和标记内容" },
  headings: { icon: "glasses", en: "Show headings only", zh: "只显示标题" },
  clear:    { icon: "eye", en: "Reveal all", zh: "全部显示" },
} as const;
export type Mode = keyof typeof modes;
export type Settings = {
  startup: Mode;
  folders: string;
  tags: string;
  seconds: number;
  strength: number;
  hover: boolean;
  caret: boolean;
  live: boolean;
  gesture: "hover" | "double";
  maskStrength: number;
  duration: number;
};

export const defaults: Settings = {
  startup: "private", folders: "", tags: "#private", seconds: 0,
  strength: 5, hover: true, caret: false, live: true,
  gesture: "hover", maskStrength: 8, duration: 200,
};

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(modes, value);
}

function clamp(value: unknown, fallback: number, min: number, max: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function readSettings(input: unknown): Settings {
  const raw: Partial<Record<keyof Settings, unknown>> =
    typeof input === "object" && input !== null ? input : {};
  const bool = (key: "hover" | "caret" | "live") =>
    typeof raw[key] === "boolean" ? raw[key] : defaults[key];
  return {
    startup: isMode(raw.startup) ? raw.startup : defaults.startup,
    gesture: raw.gesture === "double" ? "double" : "hover",
    tags: typeof raw.tags === "string" ? raw.tags : defaults.tags,
    folders: typeof raw.folders === "string" ? raw.folders : defaults.folders,
    seconds: clamp(raw.seconds, defaults.seconds, 0, 86400),
    strength: clamp(raw.strength, defaults.strength, 1, 24),
    maskStrength: clamp(raw.maskStrength, defaults.maskStrength, 1, 20),
    duration: clamp(raw.duration, defaults.duration, 0, 500),
    hover: bool("hover"), caret: bool("caret"), live: bool("live"),
  };
}

function splitList(input: string): string[] {
  return input.split(/[,，\n]/).map(item => item.trim()).filter(Boolean);
}

function tagName(value: string) {
  return value.replace(/^#/, "").toLowerCase();
}

export class PrivateNotes {
  private readonly folders: string[];
  private readonly tags: Set<string>;

  constructor(settings: Pick<Settings, "folders" | "tags">) {
    this.folders = splitList(settings.folders)
      .map(folder => folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""))
      .filter(Boolean);
    this.tags = new Set(splitList(settings.tags).map(tagName).filter(Boolean));
  }

  inFolder(path: string): boolean {
    return this.folders.some(folder => path === folder || path.startsWith(folder + "/"));
  }

  matches(path: string, tags: string[] | null): boolean {
    return this.inFolder(path) || !!tags?.some(tag => this.tags.has(tagName(tag)));
  }
}
