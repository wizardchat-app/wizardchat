import { style } from '@vanilla-extract/css';
import { laneOutset } from '@/theme/scrollbar';
import { vars } from '@/theme/vars.css';

export const dialog = style({
  position: 'relative',
});

export const dialogBody = style({
  selectors: {
    '&&': {
      paddingTop: '28px',
    },
  },
});

export const closeButton = style({
  position: 'absolute',
  top: '12px',
  insetInlineEnd: '12px',
  zIndex: 1,
});

export const header = style({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  gap: '8px',
  minWidth: 0,
});

export const name = style({
  fontSize: vars.font.size.xl,
  fontWeight: 700,
  color: vars.color.textPrimary,
  margin: '4px 0 0',
  maxWidth: '100%',
  overflowWrap: 'anywhere',
});

export const alias = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  maxWidth: '100%',
  overflowWrap: 'anywhere',
  userSelect: 'text',
});

export const chips = style({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: '6px',
});

export const chip = style({
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  padding: '2px 8px',
  borderRadius: vars.radius.full,
  backgroundColor: vars.color.bgTertiary,
  color: vars.color.textMuted,
});

export const chipAccent = style([
  chip,
  {
    backgroundColor: `${vars.color.accent}20`,
    color: vars.color.accent,
  },
]);

export const memberCount = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const inviter = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textPrimary,
  textAlign: 'center',
  overflowWrap: 'anywhere',
});

export const inviterId = style({
  color: vars.color.textMuted,
  userSelect: 'text',
});

export const noMutualRooms = style({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  fontSize: vars.font.size.xs,
  fontWeight: 500,
  color: vars.color.warning,
});

export const inviteMessage = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
  marginTop: '12px',
  padding: '12px',
  borderRadius: vars.radius.lg,
  backgroundColor: vars.color.bgTertiary,
});

export const inviteMessageLabel = style({
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  color: vars.color.textMuted,
});

export const inviteMessageText = style({
  margin: 0,
  fontSize: vars.font.size.sm,
  color: vars.color.textPrimary,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  display: '-webkit-box',
  WebkitLineClamp: 5,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  userSelect: 'text',
});

export const topic = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textPrimary,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  maxHeight: '160px',
  overflowY: 'auto',
  userSelect: 'text',
  margin: 0,
  ...laneOutset,
});

export const notice = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
  textAlign: 'center',
  margin: 0,
});

export const sectionTitle = style({
  fontSize: vars.font.size.xs,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: vars.color.textMuted,
  margin: '4px 0 0',
});

export const childList = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  margin: 0,
  padding: 0,
  listStyle: 'none',
});

export const childRow = style({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  padding: '6px 4px',
  minWidth: 0,
});

export const childInfo = style({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
});

export const childName = style({
  fontSize: vars.font.size.sm,
  fontWeight: 600,
  color: vars.color.textPrimary,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

export const childMeta = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
});

export const joinedLabel = style({
  fontSize: vars.font.size.xs,
  fontWeight: 600,
  color: vars.color.success,
  flexShrink: 0,
});

export const actions = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
  width: '100%',
});

export const hint = style({
  fontSize: vars.font.size.xs,
  color: vars.color.textMuted,
  textAlign: 'center',
  margin: 0,
});

export const loading = style({
  display: 'flex',
  justifyContent: 'center',
  padding: '40px 0',
});

export const page = style({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  display: 'flex',
  justifyContent: 'center',
  padding: '48px 24px',
});

export const pageCard = style({
  width: '100%',
  maxWidth: '460px',
  display: 'flex',
  flexDirection: 'column',
  gap: '14px',
  alignSelf: 'flex-start',
});

export const declineOptions = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
});

export const declineOption = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '16px',
});

export const declineOptionText = style({
  display: 'flex',
  flexDirection: 'column',
  gap: '2px',
  minWidth: 0,
});

export const declineOptionTitle = style({
  fontSize: vars.font.size.md,
  fontWeight: 600,
  color: vars.color.textPrimary,
});

export const declineOptionDesc = style({
  fontSize: vars.font.size.sm,
  color: vars.color.textMuted,
});

export const reasonInput = style({
  width: '100%',
  boxSizing: 'border-box',
  resize: 'none',
  padding: '10px 12px',
  backgroundColor: vars.color.bgInput,
  color: vars.color.textPrimary,
  border: `1px solid ${vars.color.border}`,
  borderRadius: vars.radius.md,
  outline: 'none',
  fontSize: vars.font.size.md,
  lineHeight: '1.5',
  fontFamily: 'inherit',
  '::placeholder': { color: vars.color.textMuted },
  ':focus': {
    borderColor: vars.color.accent,
  },
});

export const declineFooter = style({
  display: 'flex',
  justifyContent: 'flex-end',
  gap: '8px',
  marginTop: '20px',
});
