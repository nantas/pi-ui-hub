# Pi UI Hub

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users and purpose

A Pi user returning to engineering or game-design work after time away needs to know what changed, why it matters and what still needs a decision. A briefing should stand in for the best answer in the session, including the reasoning that would otherwise be scattered through terminal history. A decision lets the reader test assumptions and send a choice back to the session that asked.

## Operating context

Several Pi sessions on one machine share an inbox. Each session can maintain a live roadmap without publishing a card. Project filters group sessions with the same Git origin. Completed work remains accessible in the archive. A person may read it on a laptop or phone over a trusted network. `present_ui` publishes or revises a card at a stable URL. Pi continues working. The Markdown summary remains in session history and can be read without a running interactive view.

## Product principles

- Lead with the conclusion or recommended choice. Explain the turning point in connected prose. Keep verification available for people checking the work.
- Reading is the primary task for briefs and for the explanation that precedes a decision. Marking a brief read is silent.
- Triage and decision controls are operational tasks. Make outstanding requests easy to identify and show the draft before the reader submits it. Dismissal conveys no approval.
- Respect the reader's language. Preserve mixed Chinese and English text, meaningful units and precise technical names.

## Capabilities and constraints

The inbox and card contents are visible to anyone who can reach the HTTP listener. Keep secrets out. Authored content runs in an isolated, offline iframe. A draft stays in the browser until submission. A submitted snapshot can wake the owning session or wait for its return. Delivery does not imply that Pi has finished acting on a choice.
