---
name: Pi UI Hub
description: A bilingual technical journal for reading Pi briefings and making decisions.
colors:
  primary: "#2155a1"
  on-primary: "#f9fbff"
  paper: "#f9fafc"
  surface: "#eef2f7"
  ink: "#182637"
  muted: "#546477"
  rule: "#c9d2df"
  pending: "#8b4b18"
  success: "#216447"
  error: "#a12e39"
  dark-primary: "#a4c8ff"
  dark-on-primary: "#142438"
  dark-paper: "#151c25"
  dark-surface: "#202c3b"
  dark-ink: "#e6edf7"
  dark-muted: "#afbed1"
  dark-rule: "#415064"
  dark-pending: "#f1bc88"
  dark-success: "#88d5b3"
  dark-error: "#ffadb4"
typography:
  headline:
    fontFamily: "Charter, Georgia, 'Songti SC', 'Noto Serif CJK SC', serif"
    fontSize: "2.375rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  body:
    fontFamily: "system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.72
  lede:
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.72
  label:
    fontSize: "0.875rem"
    lineHeight: 1.55
rounded:
  badge: "0.25rem"
  control: "0.375rem"
  inset: "0.75rem"
spacing:
  small: "0.5rem"
  normal: "1rem"
  section: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    padding: "0.62rem 1rem"
  button-secondary:
    textColor: "{colors.primary}"
    rounded: "{rounded.control}"
    padding: "0.62rem 1rem"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
---

# Pi UI Hub design system

## Overview

The technical journal is the model. A returning reader can skim headlines and recover the argument in a single column. A quiet running head and thin rules hold the page together across the boundary between the host and authored HTML.

Read mode governs briefings and decision framing. Operate mode governs inbox triage and the decision controls. Preserve the reader's place when evidence opens or a draft changes.

- Bilingual serif headlines and sans-serif prose
- One continuous reading surface
- Inline evidence and visible choices

## Colors

The same memo may be read on a phone in daylight or beside a dim terminal at night. Follow the device color scheme throughout the host and sandbox. Cool paper and blue-black ink reverse to a deep slate field and pale text. Reserve blue for links, selections, focus and actions. Use red for pending decisions and errors, blue for unread briefs and green for completed steps. Name the state in text.

## Typography

Use installed faces throughout. Charter and Songti give headlines weight across Latin and Chinese scripts. System sans carries prose, labels and controls. Reserve the system monospace for code and identifiers. Use tabular numerals for easy comparison.

The opening paragraph is one step larger and heavier than the body. On narrow screens, use 1.875rem headlines, 1.1875rem openings and 1.0625rem body text. Retain the same generous leading in both languages.

## Layout

Use a two-column sheet up to 80rem wide. Reserve the left rail for project navigation or the live roadmap. Align the headline, prose, tables, controls and footer on the same edges. Wide comparisons scroll within the column. Below 52rem, fold the rail above the reading column. Wrap labels and timestamps, allow long excerpts to expand and keep the full source accessible.

## Elevation & Depth

Keep the sheet flat. Use a single rule between sections and a faint tint on code and selected rows. The host and frame share the same ground with no shadows or visible frame border.

## Shapes

Square page edges and precise rules define the reading column. Use slightly rounded controls, tighter status labels and a softer edge for occasional insets.

## Components

- **Digest.** A headline opens the card. The source, summary disclosure and archive controls remain separate. Set the headline alongside the status, then the excerpt and source. Underline the headline on focus or hover.
- **Navigation.** Keep the return link, project name, role and timestamp in one running head. Disclose full provenance and the static snapshot after the article.
- **Evidence.** Use native disclosure with a descriptive label. Let changes in height move the footer in place. Honor reduced motion.
- **Choices and fields.** Use labeled native controls with 44px minimum row height. A selected row gains a blue outline and a tint. Keep the checked indicator. Expose draft values as readable pairs and nested payloads as expandable JSON.
- **Buttons.** Fill the primary submission action. Use an outline for dismissal and marking a brief read. Keep keyboard focus visible with a 2px ring, and disable actions while a submission is pending.

## Do's and Don'ts

- Do lead with the conclusion and explain the turning point.
- Do introduce a comparison through the question it answers.
- Don't use an opening grid of status metrics or nested cards.
- Don't put session IDs, command output or JSON ahead of the argument.
