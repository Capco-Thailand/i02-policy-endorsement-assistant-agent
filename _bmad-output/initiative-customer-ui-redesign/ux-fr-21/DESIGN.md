---
name: FR-21 repeat endorsement requests
description: Visual contract for comparison sources and replacement review.
status: final
updated: 2026-12-03
sources:
  - docs/tickets/fr-21-repeat-endorsement-requests.md
colors:
  foreground: 'var(--foreground)'
  muted: 'var(--muted)'
  border: 'var(--border)'
  primary: 'var(--primary)'
  warning-foreground: 'var(--warning-foreground)'
typography:
  body:
    fontFamily: 'Public Sans'
rounded:
  control: 'var(--radius)'
spacing:
  page-desktop: '28px'
  page-mobile: '16px'
  section: '24px'
components:
  comparison-source:
    background: '{colors.muted}'
    foreground: '{colors.foreground}'
    link: '{colors.primary}'
  comparison-row:
    border: '{colors.border}'
  status-label:
    foreground: '{colors.warning-foreground}'
---

# FR-21 visual contract

## Brand & Style

Extend the [FR-17 request](../ux-fr-17/DESIGN.md) and [FR-15 proposal](../ux-fr-15/DESIGN.md) layouts with the existing shadcn preset `b51GFh7y6`, Base UI, and Public Sans. The customer accepted these FR-21 layouts on 2026-12-03.

## Colors

Use the inherited semantic theme. The comparison source uses {colors.muted} and the source link uses {colors.primary} with an underline. Text identifies every workflow state. Verify contrast using the running theme in light and dark modes.

## Typography

Keep the inherited heading hierarchy. Give the source value the same weight as its paired requested value. Use tabular numerals for costs and show each amount with its currency and period.

## Layout & Spacing

- The [request mockup](../../../design/page/fr-21-request.html) places the comparison source above the editable fields. Replacement adds a link to the pending proposal before the form.
- The [proposal mockup](../../../design/page/fr-21-proposal-review.html) shows the proposal state, non-binding notice, comparison source, quote, and field comparison before the actions. Replacement preview uses the same structure and names the pending proposal beside the confirmation action.
- Use one reading column, {spacing.page-desktop} outer padding, and {spacing.section} section spacing. At 320px use {spacing.page-mobile} outer padding and stack each field’s values and action buttons in reading order.

## Components

| Component         | Presentation                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comparison source | A compact {components.comparison-source.background} panel with a value, source label, and proposal link when an approval supplies the value.                                |
| Field comparison  | Rows separated by {components.comparison-row.border}. Place each source value and requested value next to the field label and stack them within that row on narrow screens. |
| Proposal state    | Short text labels such as “Pending your decision,” “Replacement preview,” and “Replaced.” Place any next step alongside the state or in the action area.                    |
| Confirmation      | Primary “Replace pending proposal” action and secondary “Keep pending proposal” action. Both use {rounded.control}.                                                         |
