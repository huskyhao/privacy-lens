import { PluginSettingTab, type SettingDefinitionItem } from "obsidian";
import type PrivacyLens from "./main";
import { modes, type Settings } from "./policy";

export class LensSettings extends PluginSettingTab {
  constructor(private readonly lens: PrivacyLens) {
    super(lens.app, lens);
  }

  override async setControlValue(key: string, value: unknown) {
    await this.lens.changeSettings({ ...this.lens.settings, [key]: value });
  }

  override getSettingDefinitions(): SettingDefinitionItem<keyof Settings>[] {
    const tr = (en: string, zh: string) => this.lens.zh ? zh : en;
    const options = Object.fromEntries(Object.entries(modes).map(([id, m]) => [id, tr(m.en, m.zh)]));
    return [
      {
        type: "group", heading: tr("Screen privacy", "全局隐私"),
        items: [
          {
            name: tr("Startup mode", "启动模式"),
            desc: tr("Use the ribbon to switch modes for this session.", "使用左侧按钮切换本次会话的显示模式。"),
            control: { type: "dropdown", key: "startup", options },
          },
          {
            name: tr("Private tags", "私密标签"),
            desc: tr("Separate tags with commas. Applies to the entire note, including notes with tags in properties.",
              "多个标签用逗号分隔。正文或属性中包含这些标签时，整篇笔记都会隐藏。"),
            control: { type: "text", key: "tags", placeholder: "#private, #journal" },
          },
          {
            name: tr("Private folders", "私密文件夹"),
            desc: tr("Enter vault paths separated by commas. Includes all subfolders.",
              "输入相对于仓库根目录的路径，用逗号分隔，包含所有子文件夹。"),
            control: { type: "text", key: "folders", placeholder: tr("Personal, Work/Clients", "日记, 工作/客户") },
          },
          {
            name: tr("Hide all after inactivity", "空闲后全部隐藏"),
            desc: tr("Seconds without input. Set to 0 to disable.", "单位为秒，设为 0 即关闭。"),
            control: { type: "number", key: "seconds", min: 0, max: 86400, step: 1 },
          },
          {
            name: tr("Screen blur", "全局模糊强度"),
            control: { type: "slider", key: "strength", min: 1, max: 24, step: 1, displayFormat: n => n + " px" },
          },
          {
            name: tr("Reveal on hover", "悬停显示"),
            desc: tr("Temporarily reveal the line, block, or pane under the pointer.",
              "临时显示鼠标所在的行、内容块或窗格。"),
            control: { type: "toggle", key: "hover" },
          },
          {
            name: tr("Reveal the active line", "显示光标所在行"),
            desc: tr("While typing, reveal the current line in the focused editor.",
              "编辑时，临时显示当前编辑器中光标所在的行。"),
            control: { type: "toggle", key: "caret" },
          },
        ],
      },
      {
        type: "group", heading: tr("Selected text and images", "选中文字和图片"),
        items: [
          {
            name: tr("Mask in live preview", "在实时预览中模糊"),
            desc: tr("Select text and right-click to hide it. The file still contains the original text between ++ markers.",
              "选中文字，右键选择隐藏。文件中仍保留用 ++ 包裹的原文。"),
            control: { type: "toggle", key: "live" },
          },
          {
            name: tr("Temporarily reveal a selection", "临时查看局部内容"),
            control: { type: "dropdown", key: "gesture", options: {
              hover: tr("Hover", "悬停"), double: tr("Double-click", "双击"),
            } },
          },
          {
            name: tr("Selection blur", "局部模糊强度"),
            control: { type: "slider", key: "maskStrength", min: 1, max: 20, step: 1, displayFormat: n => n + " px" },
          },
          {
            name: tr("Double-click reveal duration", "双击显示动画时长"),
            desc: tr("Hover always reveals the selection instantly.", "鼠标悬停时始终立即显示。"),
            control: { type: "slider", key: "duration", min: 0, max: 500, step: 25, displayFormat: n => n + " ms" },
          },
        ],
      },
    ];
  }
}
