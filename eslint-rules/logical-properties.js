const RENAMES = {
  marginLeft: 'marginInlineStart',
  marginRight: 'marginInlineEnd',
  paddingLeft: 'paddingInlineStart',
  paddingRight: 'paddingInlineEnd',
  scrollMarginLeft: 'scrollMarginInlineStart',
  scrollMarginRight: 'scrollMarginInlineEnd',
  scrollPaddingLeft: 'scrollPaddingInlineStart',
  scrollPaddingRight: 'scrollPaddingInlineEnd',
  borderLeft: 'borderInlineStart',
  borderRight: 'borderInlineEnd',
  borderLeftColor: 'borderInlineStartColor',
  borderRightColor: 'borderInlineEndColor',
  borderLeftStyle: 'borderInlineStartStyle',
  borderRightStyle: 'borderInlineEndStyle',
  borderLeftWidth: 'borderInlineStartWidth',
  borderRightWidth: 'borderInlineEndWidth',
  borderTopLeftRadius: 'borderStartStartRadius',
  borderTopRightRadius: 'borderStartEndRadius',
  borderBottomLeftRadius: 'borderEndStartRadius',
  borderBottomRightRadius: 'borderEndEndRadius',
  left: 'insetInlineStart',
  right: 'insetInlineEnd',
};

const VALUE_RENAMES = {
  textAlign: { left: 'start', right: 'end' },
  float: { left: 'inline-start', right: 'inline-end' },
  clear: { left: 'inline-start', right: 'inline-end' },
};

const FOUR_SIDED = new Set([
  'margin',
  'padding',
  'inset',
  'borderWidth',
  'borderColor',
  'borderStyle',
  'scrollMargin',
  'scrollPadding',
]);
const MENTIONS_SIDE = new Set([
  'transformOrigin',
  'backgroundPosition',
  'objectPosition',
  'perspectiveOrigin',
]);

const keyName = (prop) =>
  prop.key.type === 'Identifier'
    ? prop.key.name
    : prop.key.type === 'Literal'
      ? String(prop.key.value)
      : null;

const stringValue = (node) =>
  node.type === 'Literal' && typeof node.value === 'string'
    ? node.value
    : node.type === 'TemplateLiteral' && node.expressions.length === 0
      ? node.quasis[0].value.cooked
      : null;

const tokens = (value) => value.trim().split(/\s+(?![^(]*\))/);

function insideDirSelector(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (n.type === 'Property' && /\[dir=|:dir\(/.test(keyName(n) ?? '')) return true;
  }
  return false;
}

function asymmetric(name, value) {
  const t = tokens(value.replace(/\s*!important$/, ''));
  if (name === 'borderRadius') {
    if (t.includes('/')) return true;
    if (t.length === 2) return t[0] !== t[1];
    if (t.length === 3) return t[0] !== t[1] || t[1] !== t[2];
    if (t.length === 4) return t[0] !== t[1] || t[2] !== t[3];
    return false;
  }
  return t.length === 4 && t[1] !== t[3];
}

export default {
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: {
      description:
        'Use logical (start/end) style properties so layouts mirror in right-to-left languages',
    },
    messages: {
      rename:
        "Use '{{to}}' instead of '{{from}}' so the layout mirrors in right-to-left languages.",
      value:
        "Use {{key}}: '{{to}}' instead of '{{from}}' so the layout mirrors in right-to-left languages.",
      shorthand:
        "'{{key}}' gives left and right different values; use the Block/Inline longhands (e.g. {{key}}Block + {{key}}InlineStart/End).",
      translate:
        "translateX() moves the wrong way in right-to-left languages; use flipX() from '@/theme/direction'.",
      side: "'{{key}}' mentions left/right; mirror it for right-to-left or use a direction-neutral value.",
    },
  },
  create(context) {
    return {
      Property(node) {
        if (node.computed || node.parent.type !== 'ObjectExpression') return;
        const name = keyName(node);
        if (!name || insideDirSelector(node)) return;
        const value = stringValue(node.value);

        if (Object.hasOwn(RENAMES, name)) {
          if ((name === 'left' || name === 'right') && value === '50%') return;
          const to = RENAMES[name];
          context.report({
            node: node.key,
            messageId: 'rename',
            data: { from: name, to },
            fix: (fixer) => fixer.replaceText(node.key, to),
          });
          return;
        }

        if (value == null) return;

        const valueMap = VALUE_RENAMES[name];
        if (valueMap && Object.hasOwn(valueMap, value)) {
          context.report({
            node: node.value,
            messageId: 'value',
            data: { key: name, from: value, to: valueMap[value] },
            fix: (fixer) => fixer.replaceText(node.value, `'${valueMap[value]}'`),
          });
          return;
        }

        if (
          (FOUR_SIDED.has(name) || name === 'borderRadius') &&
          !value.includes('safe-area-inset') &&
          asymmetric(name, value)
        ) {
          context.report({ node: node.value, messageId: 'shorthand', data: { key: name } });
          return;
        }

        if (MENTIONS_SIDE.has(name) && /\b(left|right)\b/.test(value)) {
          context.report({ node: node.value, messageId: 'side', data: { key: name } });
          return;
        }

        if (name === 'transform' && /translateX\((?!\s*(-50%|0(px)?)\s*\))/.test(value)) {
          context.report({ node: node.value, messageId: 'translate' });
        }
      },
    };
  },
};
