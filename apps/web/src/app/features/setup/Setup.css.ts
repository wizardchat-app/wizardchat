import { globalStyle, style } from '@vanilla-extract/css';
import { SPACES_LIST_WIDTH } from '@/app/pages/client/SpacesList.css';
import { uiSize } from '@/theme/uiDensity';
import { vars } from '@/theme/vars.css';
import { fast } from '@/theme/animations.css';
import { TITLE_BAR_HEIGHT } from '@/app/components/TitleBar/TitleBar.css';

const SHORT = '(max-height: 820px)';

export const page = style({
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '24px',
  padding: '24px',
  backgroundColor: vars.color.bgPrimary,
  selectors: {
    'html.desktop &': { paddingTop: `${24 + TITLE_BAR_HEIGHT}px` },
  },
});

export const pageOverApp = style([
  page,
  { position: 'fixed', inset: 0, zIndex: 7500, overflowY: 'auto' },
]);

/** A fixed distance from the top, so the logo stays in place when a step is taller */
export const main = style({
  width: '100%',
  maxWidth: '360px',
  flexShrink: 0,
  marginTop: '10vh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '28px',
  '@media': {
    [SHORT]: { marginTop: 0, gap: '20px' },
    '(max-width: 680px)': { marginTop: 0 },
  },
});

export const brand = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '4px',
  textAlign: 'center',
});

globalStyle(`${brand} svg`, { '@media': { [SHORT]: { width: '56px', height: '56px' } } });

export const brandName = style({
  marginTop: '8px',
  fontSize: vars.font.size.xxl,
  fontWeight: 700,
  color: vars.color.textPrimary,
});

export const tagline = style({ fontSize: vars.font.size.md, color: vars.color.textMuted });

export const steps = style({
  width: '100%',
  margin: 0,
  padding: 0,
  listStyle: 'none',
  display: 'flex',
  gap: '8px',
});

export const step = style({
  flex: 1,
  height: '4px',
  borderRadius: vars.radius.full,
  backgroundColor: vars.color.border,
  transition: `background-color ${fast}`,
});

export const stepReached = style([step, { backgroundColor: vars.color.accent }]);

export const pageEnd = style({
  maxWidth: '100%',
  marginTop: 'auto',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px 20px',
});

export const signedInAs = style({
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const content = style({
  width: '100%',
  maxWidth: '360px',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
});

export const title = style({
  margin: 0,
  fontSize: vars.font.size.xl,
  fontWeight: 700,
  color: vars.color.textPrimary,
  outline: 'none',
});

export const text = style({
  margin: 0,
  fontSize: vars.font.size.md,
  lineHeight: 1.5,
  color: vars.color.textMuted,
});

export const error = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  lineHeight: 1.5,
  color: vars.color.error,
});

export const success = style([error, { color: vars.color.success }]);

export const row = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '4px 12px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const link = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: 0,
  border: 'none',
  borderRadius: vars.radius.xs,
  background: 'none',
  font: 'inherit',
  fontSize: vars.font.size.sm,
  color: vars.color.link,
  textDecoration: 'none',
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '2px' },
});

/** Looks like text, not like a link: it stays on this page */
export const action = style([link, { fontWeight: 600, color: vars.color.textPrimary }]);

export const back = style([action, { alignSelf: 'flex-start' }]);

export const serverName = style({
  fontSize: vars.font.size.md,
  color: vars.color.textPrimary,
  overflowWrap: 'anywhere',
});

export const options = style({ display: 'flex', flexDirection: 'column', gap: '10px' });

export const option = style({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: '14px',
  padding: '12px 14px',
  textAlign: 'start',
  font: 'inherit',
  fontSize: vars.font.size.md,
  color: vars.color.textPrimary,
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  cursor: 'pointer',
  transition: `background-color ${fast}, border-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgTertiary },
  ':focus-visible': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '2px' },
  ':disabled': { opacity: 0.5, cursor: 'not-allowed' },
});

export const optionIcon = style({ flexShrink: 0, color: vars.color.accent });
export const optionText = style({ flex: 1, minWidth: 0, overflowWrap: 'anywhere' });

export const optionHint = style({
  display: 'block',
  marginTop: '2px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const form = style({ display: 'flex', flexDirection: 'column', gap: '14px' });

export const divider = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  '::before': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
  '::after': { content: '""', flex: 1, height: '1px', backgroundColor: vars.color.border },
});

export const idpIcon = style({ width: '18px', height: '18px', objectFit: 'contain' });

export const waiting = style({
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  minHeight: '56px',
  fontSize: vars.font.size.md,
  color: vars.color.textMuted,
});

export const strength = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  marginTop: '-6px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const strengthBars = style({ display: 'flex', gap: '4px', flex: 1 });

export const strengthBar = style({
  flex: 1,
  height: '4px',
  borderRadius: vars.radius.xs,
  backgroundColor: vars.color.border,
  transition: `background-color ${fast}`,
});

export const strengthBarWeak = style([strengthBar, { backgroundColor: vars.color.error }]);
export const strengthBarOkay = style([strengthBar, { backgroundColor: vars.color.warning }]);
export const strengthBarStrong = style([strengthBar, { backgroundColor: vars.color.success }]);

export const recoveryKey = style({
  padding: '18px 16px',
  fontFamily: 'monospace',
  fontSize: vars.font.size.lg,
  lineHeight: 1.7,
  textAlign: 'center',
  overflowWrap: 'anywhere',
  userSelect: 'all',
  color: vars.color.textPrimary,
  backgroundColor: vars.color.bgInput,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
});

export const keyInput = style({ fontFamily: 'monospace' });

export const pair = style({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' });

export const emojis = style({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: '16px 8px',
  padding: '8px 0',
});

export const emoji = style({
  width: '78px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '6px',
  fontSize: vars.font.size.xs,
  textAlign: 'center',
  color: vars.color.textMuted,
});

export const emojiSymbol = style({ fontSize: vars.font.size.display, lineHeight: 1 });

export const footer = style({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: '6px 20px',
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const footerLink = style({
  color: vars.color.textMuted,
  textDecoration: 'none',
  ':hover': { color: vars.color.textPrimary },
});

export const looks = style({ display: 'flex', flexDirection: 'column', gap: '12px' });

export const lookInput = style({
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
});

const look = style({
  position: 'relative',
  minWidth: 0,
  color: vars.color.textPrimary,
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  cursor: 'pointer',
  transition: `background-color ${fast}, border-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgTertiary },
  selectors: {
    '&:has(:checked)': { borderColor: vars.color.accent },
    '&:has(:focus-visible)': { outline: `2px solid ${vars.color.accent}`, outlineOffset: '2px' },
  },
});

export const lookCard = style([
  look,
  { display: 'flex', flexDirection: 'column', gap: '4px', padding: '10px' },
]);

export const lookKeep = style([
  look,
  { display: 'flex', alignItems: 'center', gap: '16px', padding: '20px 16px' },
]);

export const lookPills = style({ display: 'flex', gap: '6px' });

export const lookPill = style([
  look,
  { padding: '3px 10px', fontSize: vars.font.size.sm, borderRadius: vars.radius.full },
]);

export const lookName = style({ fontSize: vars.font.size.md, fontWeight: 600 });

export const lookNote = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  lineHeight: 1.4,
  color: vars.color.textMuted,
});

export const preview = style({
  height: '134px',
  marginBottom: '6px',
  overflow: 'hidden',
  backgroundColor: vars.color.bgPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.sm,
});

export const previewApp = style({ zoom: 0.6, height: '100%', display: 'flex' });

export const previewRail = style({
  width: `${SPACES_LIST_WIDTH}px`,
  flexShrink: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: uiSize('spaceGap'),
  paddingTop: '8px',
  borderInlineEnd: `1px solid ${vars.color.border}`,
});

export const previewList = style({ flex: 1, minWidth: 0 });
export const previewRows = style({ paddingTop: '4px' });

export const box = style({
  padding: '4px 16px',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
});
