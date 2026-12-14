# Referral Exchange — Design System v1.0

## Direction
A cohesive SaaS marketplace interface: near-black / deep navy foundations, restrained surfaces, crisp borders, and a single blue brand accent. Dark and light themes share the same brand identity. Avoid purple accents and avoid mixing unrelated visual systems.

## Typography
- UI and display: **Manrope**, weights 400, 500, 600, 700, 800.
- Technical metadata, IDs, compact labels: **JetBrains Mono**, weights 400, 500, 600, 700.
- Use monospace sparingly; body copy and controls remain Manrope.

## Brand palette
| Token | Value | Use |
|---|---|---|
| Brand | `#0C3ABF` | Primary actions, active navigation |
| Brand hover | `#2456D8` | Hover / emphasized interaction |
| Lookscout charcoal | `#040404` | Visual reference / deepest neutral |
| Slate neutral | `#47514F` | Muted structural neutral |
| Warm neutral | `#9E6B43` | Warning / restrained warm signal |
| Light neutral | `#EFF0F0` | Primary light text |
| Mid neutral | `#A4A4A2` | Secondary text |

## Semantic tokens

### Dark
- App background: `#080D16`
- Elevated background: `#0D1420`
- Surface: `#111B2A`
- Raised surface: `#172337`
- Input surface: `#0A1220`
- Border: `#26364D`
- Strong border: `#385477`
- Text: `#EFF0F0`
- Muted text: `#A4A4A2`
- Subtle text: `#75849A`

### Light
- App background: `#F4F6F9`
- Elevated / surface: `#FFFFFF`
- Raised surface: `#EEF2F7`
- Input surface: `#FFFFFF`
- Border: `#D9E1EC`
- Strong border: `#B8C7D9`
- Text: `#172338`
- Muted text: `#52647B`
- Subtle text: `#6E7F93`

### Status
- Success: `#39A77B` / dark background `#10291F`
- Warning: `#B77C4E` / dark background `#2A1D15`
- Danger: `#D66B78` / dark background `#301820`

## Shape and elevation
- Radius: 8px (small), 12px (default), 16px (large), 20px (hero).
- Use subtle borders before shadows. Reserve elevation shadows for overlays and floating surfaces.
- Cards should have consistent padding and alignment; avoid excessive gradients and glowing borders.

## Component rules
- Primary button: brand blue with white text.
- Secondary button: transparent / surface with neutral border.
- Active navigation and selected filters: blue, never green or purple.
- Inputs: solid surface, visible border, clear focus ring.
- Cards: consistent surface, border and radius across catalog, exchange, dashboard and profile.
- Status colors are semantic and must not be used as brand accents.
- Focus states must remain visible in both themes.
- Keep technical labels, timestamps and IDs in JetBrains Mono.

## Implementation
Tokens and component overrides live in `packages/auth-smoke-test/src/design-system.css`, loaded after `marketplace.jsx` in `main.jsx`. The layer is intentionally CSS-only and does not change API, authentication, database or business logic.
