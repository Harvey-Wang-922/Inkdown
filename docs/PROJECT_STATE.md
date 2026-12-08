# Inkdown project state

Updated: 2026-12-02

This document records development state and limitations, not application version numbers or version-numbered release history. Runtime release metadata remains in package.json; exact artifact paths and hashes belong in the actual build handoff.

## Build status

- The latest requested rebuild completed from current source. Earlier batch directory clearing was rejected before running; it was not retried or bypassed. The rebuild generated its target installer without clearing unrelated historical artifacts.
- Existing custom.css and markdown-style.json were independently backed up under .build-backups/, restored after building and verified byte-identical after regression runs.
- Twelve core suites, 84 script syntax checks and all seventeen source and packaged CDP suites passed for the content-integrity rebuild. Real source and packaged DOCX/PDF checks, packaged resources, 54 runtime files matching the source and hardened Electron fuses were verified. Dependency versions match the preceding audited build. The affected build-only packages remain absent from the ASAR.
- The [architecture review](CODE_REVIEW.md) identified seven reproducible defects and one save-integrity risk. The subsequent content-integrity work addresses ordered list blocks, stale table paste targets, stale selection during paste, fenced-code corruption, DOCX nested-block omissions and Unicode replacement offsets. File alias identity and atomic original-file replacement remain open.
- An initial complete source pass timed out after the list-keyboard suite. The standalone list-layout run and the subsequent complete source run passed. The list-layout test now reports the specific CDP command if it times out. Windows sandbox restrictions prevented the isolated Electron launch and the export test's junction creation under default permissions. The required native checks ran with sandbox approval.
- During caret-boundary verification, a complete source run timed out in the menu suite without diagnostics. Its unchanged isolated rerun and a subsequent complete source run passed, followed by the complete packaged run. The timeout cause remains unestablished; no timeout or assertion was relaxed. New regressions also caught transient-codec whitespace and existing-text movement during landing-point placement; those behaviors were corrected before the final successful runs.
- A historical source list run failed its tab reprojection assertion; isolated and full fresh-profile reruns passed unchanged. No assertions or thresholds were relaxed; the cause remains unestablished. The latest history/dependency rebuild passed complete source and packaged suites without that failure.
- The installer is unsigned. No signing certificate/provider or internal scanner verdict was supplied; enterprise approval is unknown. Final artifact details and hash are reported in the build handoff, not numbered in this document.
- These checks verify this build only, not every future rebuild. Run the release checklist again for any subsequent artifact.
- Theme synchronization now couples the last requested body palette/root color-scheme with trusted native Electron theme updates. Dark scrollbars and native form controls no longer retain the light scheme; highlight variables follow each palette. Explicit sepia uses light native controls, and system events do not override explicit preferences. No OS-wide theme or user CSS file is modified.
- Theme tests verified dark/light/sepia/system transitions, rapid request ordering, invalid IPC rejection and unchanged document HTML/source. Source and packaged client screenshots were visually inspected. Native caption pixels and actual OS accessibility/theme transitions were not captured end-to-end; native window decoration remains platform-managed.
- Two source paste/redo runs failed with no paragraph anchor at the fixed-delay check. Additional diagnostics were added without changing editing code or assertions; an isolated rerun, full fresh-profile source run and full packaged run passed. The underlying cause remains unestablished and is not claimed fixed by theme changes.
- History coalescing now requires touching/overlapping source changes within the typing interval. Rapid edits in distant paragraphs form separate undo steps in both editor modes; adjacent input and deletion still coalesce. Explicit recording/undo/redo ends the group, and obsolete timer callbacks cannot clear a newer group. Pure timer regressions and native input/undo/redo verified these boundaries without relaxing the typing interval.
- Dependency maintenance applied same-major runtime/sanitizer patches and transitive security patches; the sanitizer no longer requires deepmerge. Full and production audits reported zero known advisories without ignore rules. Official checksum-verified Electron runtime preparation is now an explicit setup command and runs before start/build.
- During dependency preparation an initial source run timed out, and a later launch found the newly installed Electron package lacked its executable. After completing verified runtime preparation, the full source suite passed. This was not treated as an editor fix. Complete packaged suites and real packaged PDF/DOCX checks then passed; user configurations remained byte-identical.
- Current search-cache verification reproduced an old directory enumeration overwriting a newer catalog after invalidation. Publication and error cleanup now require request-entry identity. Deterministic regressions cover late success, late failure, explicit priming, global invalidation and normal failure/retry; overlapping queries still share the current enumeration. Old callers retain their own result/error, with renderer query/navigation cancellation unchanged.
- After the catalog repair, all eleven core suites, 70 syntax checks and twelve source/packaged CDP suites passed. Real source/packaged PDF and DOCX checks, actual packaged resources, 46-file runtime/ASAR parity and hardened fuses were verified. The final task-list diagnostics also passed a targeted source rerun; custom CSS/JSON hashes match the pre-build backup. Production/full audit results are stated separately below.
- The current production audit reports zero known advisories; the full audit reports two moderate minimatch advisories, a high tar advisory and a critical cross-spawn advisory in development-only build-tool chains. No dependency upgrades or ignore rules were added by the list projection change. See SECURITY_REVIEW.md. Earlier clean-audit results below are historical, not the current full-audit status.
- In the current packaged run, task-list projection retained checkboxes/canonical structure but the test's inserted exclamation mark was absent. Input-state/execCommand diagnostics were added without changing production editing code, waits or assertions; the isolated packaged list suite and complete fresh-profile packaged run then passed. This failure's cause remains unestablished, not fixed by the directory-cache repair.
- Fluid visual/source layout replaces the former default centered reading column, keeping 20–32px horizontal gutters and an explicit fixed-width preference. Legacy nondefault custom widths retain fixed layout. Long table tokens wrap within cells; Markdown and user CSS are unchanged. A new CDP regression first reproduced a 395px left gap, then verified wide/medium/narrow layouts and source preservation. An initial top-padding reduction failed the existing search reveal assertion; original top padding was restored and the unchanged assertion then passed in the full source suite.
- The layout rebuild passed complete source and packaged suites, including the new viewport/settings/table regression. Both layout screenshots were visually inspected. Actual ASAR contents exclude cross-spawn and minimatch; the reported build-only dependency findings do not ship in the application archive. This does not replace signing or internal scanner approval.
- External backing-file refresh now uses bounded metadata checks and guarded rereads. Clean documents update without reopening; dirty documents retain their source and offer explicit reload/save-as. Ordinary saves check the disk baseline and confirm conflicting overwrites. Own-save notifications retain undo history, and unavailable-file content is included in private recovery. Native regressions cover writes, atomic replacement, background tabs, dirty/save protection, deletion/recreation, source/visual views and caret/viewport/focus preservation.
- The previous nearest-list-row strategy still moved a whitespace caret to another text row; its old tests explicitly accepted that movement. It has been replaced by a shared source-neutral editable paragraph boundary, with native caret landing in available block whitespace. Pure clicks do not move existing text or change source. Actual input promotes the landing paragraph through the existing source/history transaction. Source and packaged native checks cover 40 nested-gap clicks, parent/child and sibling boundaries, ordinary paragraphs, quotes, composition, Enter continuation order, wrapped-row side hits, drag selection and exact undo. Code/table internals and sub-line typographic leading retain native behavior; general source/AST mapping remains debt.

## Implemented boundaries

- doc.content is authoritative Markdown for saving, history, recovery and export. No untouched DOM serialization is performed during tab/mode switching or saving.
- Ordinary visual projections have verified top-level source spans. Changed blocks patch source while preserving untouched neighboring bytes; detached partial paste uses the same boundary.
- EditorProjectionController owns installation, normalization, span capture and view activation. ProjectionCoordinator binds epoch, document id, source revision and editor mode, including stale success/error/cleanup protection.
- History stores source-only strings and groups nearby source changes rather than every edit within one timer window. Transient block-relative caret and pane/textarea scroll restoration prevent unconditional document-end placement during undo/redo.
- Source editing, list/table semantics, normal opening, manual save serialization and bounded session restoration have dedicated models/coordinators.
- Recovery uses debounced, ordered atomic IndexedDB writes and conditional legacy migration. Normal close waits for startup restoration and final recovery writing; stale close acknowledgements are rejected.
- Document file saving remains manual-only. Removed autosave and typewriter settings cannot be re-enabled by loading old preferences.
- Find/search models own match navigation and stale-result cancellation. Workspace search targets saved files and validates content before opening exact source offsets.
- Search directory catalog requests own their cache entry; invalidation or replacement prevents obsolete success/error from publishing or deleting the newer cache.
- File menu Open Recent dynamically reuses the welcome-screen recent metadata, with bounded/deduplicated entries, full-path tooltips, submenu keyboard navigation, empty/malformed storage handling and viewport boundaries. Opening uses the normal guarded transaction and existing-tab reuse; missing files report failure without changing documents. Clearing recent records never deletes files, tabs or recovery.
- Floating controls are editor-bounded, centered on visible anchors, hidden offscreen and mutually exclusive for table caret versus expanded text selection.
- Shared codec configuration and render/sanitization services separate conversion rules from process/UI orchestration.

## Installation, resources and security

- Assisted NSIS preserves installation-directory selection and explicit optional Markdown association. Installation does not open Windows Settings automatically, bypass UserChoice or kill every application process.
- Packaging retains English and both Chinese locale packs. Development tooling/fixtures, maps/types and confirmed unused duplicate browser builds are excluded.
- Runtime entry points, licenses, ICU, graphics/software-rendering compatibility and Word/PDF support are retained.
- Custom configuration creation uses wx semantics; rebuilds preserve and restore existing configuration byte-for-byte.
- Export automatically embeds only verified in-directory raster images within bounded sizes. PDF blocks unrelated file/network requests and cleans its temporary HTML.
- Renderer/export CSP, sandbox/isolation, permission denial, navigation constraints and packaged fuses are enforced and regression-tested.
- Source and packaged resource checks do not establish antivirus clearance or lossless conversion for every possible document.

## AI development configuration

- Root AGENTS.md is canonical. Renderer core, tests and build have local contributor guidance; docs/ai contains directory/workflow and task/handoff templates.
- .codex/config.toml sets only the project instruction-read budget. It does not override models, providers, credentials, trust, sandbox, approvals, external services or hooks.
- .gitignore excludes generated outputs, isolated test data, private task notes and credential/signing material without deleting them.
- Contributor guides under src are excluded from runtime packaging. AI configuration is development-only, not an in-application model integration.
- Config parsing, local links, instruction-chain size and project/core tests were checked. Client trust/config loading was not end-to-end verified; check it in a new trusted session.

## Verification evidence and limits

- Recent-file menu changes passed all eleven core suites and twelve source/packaged CDP suites, including dynamic entries, text-only names, existing-tab reuse, missing-file feedback and clear/empty behavior. Syntax, both audits, packaged resource policy, 44-file source/ASAR parity, fuses, real DOCX/PDF checks and unchanged user configurations were verified. The installer remains unsigned; no new general source/AST preservation claim is made.

- Completed source/packaged checks include startup/native input, nested lists, tables, search, clipboard, undo/redo viewport, manual saves, recovery close/restart and shell-open behavior.
- Eleven core suites, script syntax checks, both dependency audits, DOCX roundtrip, real PDF security, resource policy, source/ASAR parity and fuses were previously verified. These results are time- and artifact-specific, not perpetual guarantees.
- Some runs observed fixed-delay/native input failures; isolated and complete fresh-profile reruns passed unchanged. Causes were not established and thresholds were not relaxed. Test readiness/focus timing remains debt.
- Documentation and AI-guide-only changes do not require an installer rebuild. Such checks must not be reported as a new packaged release verification.

## Remaining architectural work

1. Extend source-range coverage beyond ordinary top-level blocks. Custom/raw/reference projections still use whole-DOM compatibility conversion; a changed large list/table still converts the full block.
2. Replace linear document fingerprint scans with trustworthy dirty-block tracking; implement general source/AST caret mapping.
3. Add input-intent handling during large async projections; input attempted during loading is not yet queued.
4. Further separate substantial UI/session/command orchestration from app.js.
5. Budget recovery snapshot/structured-clone CPU costs. Forced termination or unexpected OS shutdown can still lose recent private recovery data.
6. Introduce main-issued filesystem capabilities; trusted path-based IPC is not a capability boundary against a compromised renderer.
7. Map arbitrary source search locations back into visual projections and support exported custom styles.
8. Generate shortcut documentation from the canonical command registry.
9. History grouping currently computes a linear minimal source difference. Repeated identical text can make the inferred edit range ambiguous; it is not a general source/caret mapping or input-intent model.

The full architecture and verification commands remain in docs/ARCHITECTURE.md and AGENTS.md. Existing source-mapping, conversion and storage limitations must not be described as entirely solved.
