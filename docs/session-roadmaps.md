# Session roadmaps and the inbox

A returning reader should be able to answer three questions from any card. What goal does this serve? What has changed since the last decision? Who acts next?

## Ownership

Pi supplies the current session ID, name, working directory and sanitized Git origin. `ui_task` always acts on that session. A new session starts empty, even in the same directory. On a handoff the agent checks the work, then calls `set` in its new session. Resuming a session reads its existing roadmap. Shutdown, reload and compaction leave it intact.

The daemon owns one current roadmap per session. It also owns cards and delivery receipts. A roadmap can exist before the first card. A card can exist without a roadmap. Project navigation groups sessions by normalized origin, falling back to the full working directory. The grouping key never routes a reply, grants access or selects a task for mutation.

| Operation | Effect |
| --- | --- |
| `ui_task get` | Read this session's current goal, plan, activity, constraints and request for input. |
| `ui_task set` | Describe the goal and plan for the current session. |
| `ui_task update` | Reconcile steps and activity with observed progress. Preserve fields the agent did not change. |
| `ui_task complete` | Record completion. Move eligible messages to the archive. |
| `present_ui` | Publish or revise a briefing or decision. Preserve the existing session and card routing contract. |

Progress updates are quiet. A pending decision contributes to the red count even while the agent continues other work. A briefing contributes to the blue count until read. `need_you` describes an actual dependency on the reader. Submitting a request for more work resolves the message and leaves the task in progress.

## History and recovery

The inbox lists outstanding messages. Active roadmaps are discoverable without publishing a card. History and archive pages show bounded slices. A decision links its answer to the version the reader saw, including the context at publication when available. The current roadmap remains visible separately. Older records with no captured context show only the facts available.

A card can enter the archive after it has been processed and its reply has been delivered. Apply the same rule at completion, read, close, acknowledgment and manual archive. Restoring a card preserves its handled status. Republishing starts a fresh revision at its existing URL. A late acknowledgment cannot resolve the newer revision. No archive action discards content or changes delivery ownership.

## Storage choice

Keep the existing JSON files and atomic renames as the durable store. Small, rebuildable indexes can omit HTML, script, initial state and submitted payloads. Derive them on first use for older records and repair missing or stale entries from the original files. A warm restart reads metadata and outstanding deliveries. The detail reader loads only the requested content. The public event stream signals invalidation without sending replies. Task writes use the local management key.

A Pi session log alone would make offline history and acknowledgment recovery depend on a live client. Moving all data to SQLite would support transactional changes but require a coordinated import and rollback path for existing directories. The daemon already serializes writes and reconciles committed revisions after a crash. Keeping that boundary preserves the existing on-disk recovery path.

## Presentation

On wide screens the left column switches from project navigation to the current session's roadmap. On phones a compact goal and current step lead to the full plan. Titles, prose, comparison tables, choices and submission controls share one column. Wide comparisons scroll inside the column. Full text remains reachable without hovering. Live updates preserve the selected view, expanded content and any decision in progress.
