import { style } from '@vanilla-extract/css';
import { vars } from '@/theme/vars.css';
import { scaleIn, fast } from '@/theme/animations.css';

export const overlay = style({
  position: 'fixed',
  inset: 0,
  zIndex: 7500,
});

export const popup = style({
  position: 'fixed',
  zIndex: 7501,
  width: '280px',
  backgroundColor: vars.color.bgSecondary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
  animation: `${scaleIn} ${fast} ease`,
  display: 'flex',
  flexDirection: 'column',
  padding: '20px',
  gap: '14px',
  maxHeight: 'calc(100vh - 32px)',
  overflowY: 'auto',
  overflowX: 'hidden',
});

export const coverWrap = style({
  margin: '-20px -20px 0',
  position: 'relative',
  height: '100px',
  flexShrink: 0,
});

export const coverMenuBtn = style({
  position: 'absolute',
  top: '8px',
  insetInlineEnd: '8px',
  zIndex: 1,
  width: '26px',
  height: '26px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 'none',
  borderRadius: '50%',
  backgroundColor: 'rgba(0,0,0,0.5)',
  color: '#fff',
  cursor: 'pointer',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: 'rgba(0,0,0,0.7)' },
});

export const cover = style({
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'cover',
  display: 'block',
  pointerEvents: 'none',
});

export const coverFallback = style({
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
});

export const coverNeutral = style({
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  backgroundColor: vars.color.bgTertiary,
});

export const topRow = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '4px',
  marginTop: '-30px',
  position: 'relative',
  zIndex: 1,
});

export const avatarRow = style({
  display: 'flex',
  flexDirection: 'row',
  alignItems: 'center',
  gap: '4px',
  width: '100%',
});

export const avatarWrap = style({
  cursor: 'pointer',
  borderRadius: '50%',
  lineHeight: 0,
  flexShrink: 0,
  backgroundColor: vars.color.bgSecondary,
  padding: '3px',
});

export const nameSection = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '2px',
  minWidth: 0,
  maxWidth: '100%',
});

export const displayName = style({
  fontSize: vars.font.size.lg,
  fontWeight: 700,
  color: vars.color.textPrimary,
  wordBreak: 'break-word',
  lineHeight: 1.3,
});

export const displayNameRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  minWidth: 0,
});

export const verifiedBadge = style({
  flexShrink: 0,
  color: vars.color.accent,
});

export const userIdRow = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '4px',
});

export const userId = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  fontFamily: 'monospace',
  wordBreak: 'break-all',
  lineHeight: 1.3,
});

export const pronouns = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textPrimary,
  lineHeight: 1.3,
  overflowWrap: 'anywhere',
});

export const infoRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  fontSize: vars.font.size.sm,
});

export const infoIcon = style({
  display: 'flex',
  alignItems: 'center',
  color: vars.color.textMuted,
  flexShrink: 0,
});

export const infoValue = style({
  color: vars.color.textPrimary,
  fontWeight: 500,
  marginInlineEnd: 'auto',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const roleBadge = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  paddingBlock: '2px',
  paddingInline: '6px 8px',
  borderRadius: vars.radius.sm,
  textTransform: 'capitalize',
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  backgroundColor: vars.color.bgTertiary,
  border: `1px solid ${vars.color.border}`,
  color: vars.color.textPrimary,
});

export const roleDot = style({
  width: '12px',
  height: '12px',
  borderRadius: '50%',
  flexShrink: 0,
});

export const roleAdminDot = style([roleDot, { backgroundColor: 'var(--wz-color-role-admin)' }]);
export const roleModeratorDot = style([
  roleDot,
  { backgroundColor: 'var(--wz-color-role-moderator)' },
]);
export const roleMemberDot = style([roleDot, { backgroundColor: 'var(--wz-color-role-member)' }]);
export const roleFounderDot = style([roleDot, { backgroundColor: 'var(--wz-color-role-founder)' }]);

export const roleAdmin = style([roleBadge]);
export const roleModerator = style([roleBadge]);
export const roleMember = style([roleBadge]);
export const roleFounder = style([roleBadge]);

export const modActions = style({
  display: 'flex',
  gap: '8px',
});

export const modActionBtn = style({
  flex: 1,
});

export const primaryRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
});

export const primaryBtn = style({
  flex: 1,
});

export const hiddenInput = style({
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
});

export const statusSlot = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  alignSelf: 'flex-end',
  marginBottom: '6px',
  paddingInlineStart: '2px',
  paddingInlineEnd: '4px',
});

export const status = style({
  position: 'relative',
  display: 'flex',
  minWidth: 0,
  maxWidth: '100%',
  padding: '6px 12px',
  border: `1px solid ${vars.color.border}`,
  borderStartStartRadius: '10px',
  borderStartEndRadius: '16px',
  borderEndEndRadius: '16px',
  borderEndStartRadius: '10px',
  backgroundColor: vars.color.bgSecondary,
  fontSize: vars.font.size.sm,
  lineHeight: 1.35,
  color: vars.color.textPrimary,
  '::before': {
    content: '""',
    position: 'absolute',
    insetInlineStart: '-4px',
    top: '50%',
    width: '7px',
    height: '7px',
    backgroundColor: vars.color.bgSecondary,
    borderInlineStart: `1px solid ${vars.color.border}`,
    borderBottom: `1px solid ${vars.color.border}`,
    transform: 'translateY(-50%) rotate(45deg)',
  },
});

export const statusButton = style([
  status,
  {
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
  },
]);

export const statusButtonEmpty = style([
  statusButton,
  {
    alignItems: 'center',
    gap: '6px',
    color: vars.color.textMuted,
    fontStyle: 'italic',
  },
]);

export const statusBig = style({
  fontSize: vars.font.size.xxl,
  lineHeight: 1.1,
  padding: '4px 12px',
});

export const statusText = style({
  minWidth: 0,
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  overflowWrap: 'anywhere',
});

export const accountSwitcherSlot = style({});

export const mutual = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
});

export const mutualToggle = style([
  infoRow,
  {
    width: '100%',
    padding: '8px 10px',
    borderRadius: vars.radius.md,
    border: `1px solid ${vars.color.border}`,
    backgroundColor: vars.color.bgTertiary,
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    transition: `background-color ${fast}`,
    ':hover': { backgroundColor: vars.color.bgHover },
  },
]);

export const mutualCaret = style({
  color: vars.color.textMuted,
  flexShrink: 0,
  transition: `transform ${fast}`,
});

export const mutualCaretOpen = style([mutualCaret, { transform: 'rotate(180deg)' }]);

export const mutualList = style({
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '180px',
  overflowY: 'auto',
});

export const mutualGroup = style({
  display: 'flex',
  flexDirection: 'column',
});

export const mutualHeading = style({
  padding: '6px 6px 2px',
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  color: vars.color.textMuted,
});

export const mutualItem = style({
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  width: '100%',
  padding: '5px 6px',
  borderRadius: vars.radius.sm,
  border: 'none',
  background: 'none',
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  fontSize: vars.font.size.sm,
  textAlign: 'start',
  cursor: 'pointer',
  ':hover': { backgroundColor: vars.color.bgHover },
});

export const mutualName = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const ownMenu = style({
  display: 'flex',
  flexDirection: 'column',
  borderRadius: vars.radius.md,
  border: `1px solid ${vars.color.border}`,
  backgroundColor: vars.color.bgSecondary,
  overflow: 'hidden',
});

export const ownMenuItem = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  width: '100%',
  padding: '8px 10px',
  border: 'none',
  background: 'none',
  color: vars.color.textPrimary,
  fontFamily: 'inherit',
  fontSize: vars.font.size.md,
  fontWeight: 600,
  textAlign: 'start',
  cursor: 'pointer',
  transition: `background-color ${fast}`,
  ':hover': { backgroundColor: vars.color.bgHover },
  selectors: {
    '& + &': { borderTop: `1px solid ${vars.color.border}` },
  },
});

export const ownMenuIcon = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '18px',
  flexShrink: 0,
  color: vars.color.textMuted,
});

export const ownMenuLabel = style({
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const ownMenuHint = style({
  flexShrink: 0,
  fontSize: vars.font.size.sm,
  fontWeight: 500,
  color: vars.color.textMuted,
});

export const ownMenuCaret = style({
  flexShrink: 0,
  color: vars.color.textMuted,
});
