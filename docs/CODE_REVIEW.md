# Inkdown 代码与架构审查

审查日期：2026-12-02。

后续改造已覆盖 R1–R6 的复现。列表项保留独立块，渲染和 DOCX 共用 Markdown 解析器，粘贴和图片使用带选区的编辑上下文，查找替换与工作区搜索使用原文偏移。原始审查记录保留在下方。R7 的文件身份和 R8 的原子保存仍待文件仓储改造。尚不能验证源范围的投影仍会走整篇兼容转换。

本轮审查覆盖主进程与 IPC、文档打开/保存/恢复、可视编辑与源码事务、列表/表格/光标、粘贴、渲染/导出、搜索、大纲、主题及安装配置。结合静态走查、现有核心测试和隔离 Electron 复现。没有修改业务代码、升级依赖或重新编译安装包。

结论：源码权威、投影版本检查、保存序列化和异步恢复已经有独立边界，应继续保留。主要缺口是 Markdown 语义、编辑目标和文件身份尚未形成一致的公共模型。现有模块拆分没有消除这些边界之间的假设冲突，继续按截图增加处理分支会使维护成本上升。

## 已确认的问题

### R1 — P1：列表归一化改变源顺序，首次编辑会把错误顺序提交到源码

- 位置：[markdown-input.js](../src/renderer/core/markdown-input.js#L127)，`listItemContent()`；[visual-source-transactions.mjs](../src/renderer/core/visual-source-transactions.mjs#L25)，投影基线验证。
- 有效输入：父列表项包含“前段落 → 子列表 → 后段落”。
- 当前实现排除子列表后，把其余节点合并到同一个 `data-list-content`，并放到第一个子列表之前。因此后段落在显示时已经移到子列表前面；随后编辑该列表，会通过整个列表块的 codec 转换提交错误顺序。
- 源码运行与打包程序均复现：`PARENT_INTRO → CHILD_ONLY → AFTER_CHILD` 变成 `PARENT_INTRO → AFTER_CHILD → CHILD_ONLY`。
- 架构处理：列表项应拥有有序块序列，段落和子列表都是序列中的成员。投影归一化只能增加编辑标记，不能重排语义块。当前“顶层数量/标签一致”的验证不能证明列表内部语义一致。
- 验收：嵌套列表前后均有段落、引用、代码或多个子列表时，投影与 Enter/Tab/Backspace/撤销/重投影均保留源码前序顺序。

### R2 — P1：离开表格后，多行粘贴仍可能覆盖旧表格

- 位置：[table-editing-model.js](../src/renderer/core/table-editing-model.js#L207)，`pasteMatrix()` 调用 `context(null, true)`；[markdown-input.js](../src/renderer/core/markdown-input.js#L505)，粘贴入口优先调用矩阵粘贴。
- `activeCell` 是供工具栏保留的旧单元格。选区移动到普通段落后，它仍然连接在 DOM 中，因此 `allowRemembered` 分支会将其当作当前编辑目标。
- 源码运行与打包程序均复现：操作表格，再点击 `OUTSIDE_PARAGRAPH`，粘贴两行文字；段落不变，旧表格的内容变成 `ROW_A / ROW_B`。
- 架构处理：区分“当前选区目标”和“工具栏显式目标”。键盘/粘贴必须使用当前选区；工具栏保存的目标须绑定文档、投影和具体操作，不应作为通用回退。
- 验收：表格到段落、表格到代码、不同表格间、切换模式/标签后的粘贴均只修改当前有效目标。

### R3 — P1：全局语法预处理会改坏未编辑的代码块

- 位置：[markdown-render-service.js](../src/services/markdown-render-service.js#L37)，在 `marked.parse()` 之前全局替换脚注、数学和高亮语法。
- 围栏代码中的 `x == 1 && y == 2` 被变成字面 `<mark>` 文本；代码中的 `[^code]: KEEP_CODE_LINE` 被移到代码块外的脚注区。
