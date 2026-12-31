import { useTranslation } from 'react-i18next';
import { Input } from '@/app/components/Input';
import { passwordStrength } from '@/util/password';
import * as css from '@/app/features/setup/Setup.css';

export const MIN_PASSWORD_LENGTH = 8;

const STRENGTH_BARS = { weak: 1, okay: 2, strong: 3 } as const;
const STRENGTH_CLASS = {
  weak: css.strengthBarWeak,
  okay: css.strengthBarOkay,
  strong: css.strengthBarStrong,
} as const;

export function NewPasswordInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const longEnough = value.length >= MIN_PASSWORD_LENGTH;
  const strength = passwordStrength(value);
  return (
    <>
      <Input
        type="password"
        placeholder={t('auth.password')}
        aria-label={t('auth.password')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="new-password"
        showPasswordToggle
        helperText={longEnough ? undefined : t('auth.passwordTooShort')}
      />
      {longEnough && (
        <div className={css.strength} aria-live="polite">
          <div className={css.strengthBars}>
            {[1, 2, 3].map((i) => (
              <span
                key={i}
                className={
                  i <= STRENGTH_BARS[strength] ? STRENGTH_CLASS[strength] : css.strengthBar
                }
              />
            ))}
          </div>
          <span>{t(`auth.passwordStrength.${strength}`)}</span>
        </div>
      )}
    </>
  );
}
