# Design system

Colours live in `src/theme/global.css` (light and dark) and `src/theme/colors.ts`; sizes in `tailwind.config.js`. Screens use the
names below, never raw colour values.

| Token | Light | Use |
|---|---|---|
| `primary` | #183D32 | main buttons, chosen chips, budget card |
| `accent` | #367B58 | links, icons, charts, progress |
| `leaf` | #8FBF8A | highlights on dark green |
| `tint` | pale green | secondary buttons, icon tiles |
| `bg` / `surface` | #F4F4E9 / white | page / cards |
| `ink` | #1E2923 | text |
| `muted` | #5C6860 | secondary text |
| `faint` | #78847B | placeholders and decoration |
| `warn` / `danger` / `success` | #E6A23C / #D85B55 / #4B9668 | states, always with an icon or words |

`muted` is darker than the #78847B in the brief because that grey is hard to read at small sizes on ivory. The brief's grey is kept as `faint`.

**Type.** Inter 400–700, 13 to 40 px, follows the phone's text size. Sinhala uses the phone's own font.

**Shape and touch.** Cards 20 px, fields and buttons 14 px, chips fully round. Everything tappable is at least 44 px high; main buttons 54 px.

**Motion.** All presets are in `src/animations/presets.ts`. Entering and leaving animations go through `calm()`, which leaves them out when the
phone asks for reduced motion. Nothing moves continuously except the scanner line, loading placeholders and the microphone while it listens.

**Charts.** One series, one green, zero baseline. Tap or slide for exact values. Shares are ranked bars, not pies.

**Components** (`src/components`): Screen, Text, PrimaryButton, SecondaryButton, DangerButton, TextButton, IconButton, Press, TextField,
PasswordField, SearchBar, FilterChips, QuantitySelector, OptionField, DatePicker, Calendar, ListRow, ToggleRow, InventoryCard, ProductCard, ExpiryCard,
ExpenseCard, BudgetCard, ProgressIndicator, AnimatedCounter, BarChart, ShareBars, SwipeRow, BottomSheet, EmptyState, LoadingSkeleton,
SuccessAnimation, ZoomableImage, SyncBanner, NotificationBadge, TabBar, Avatar.
