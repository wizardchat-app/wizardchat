import { forwardRef } from 'react';
import {
  ArrowBendDownRightIcon as PhArrowBendDownRight,
  ArrowBendUpLeftIcon as PhArrowBendUpLeft,
  ArrowBendUpRightIcon as PhArrowBendUpRight,
  ArrowLeftIcon as PhArrowLeft,
  ArrowRightIcon as PhArrowRight,
  ArrowSquareInIcon as PhArrowSquareIn,
  ArrowSquareOutIcon as PhArrowSquareOut,
  CaretDoubleLeftIcon as PhCaretDoubleLeft,
  CaretDoubleRightIcon as PhCaretDoubleRight,
  CaretLeftIcon as PhCaretLeft,
  CaretRightIcon as PhCaretRight,
  ListBulletsIcon as PhListBullets,
  ListNumbersIcon as PhListNumbers,
  PaperPlaneRightIcon as PhPaperPlaneRight,
  PaperPlaneTiltIcon as PhPaperPlaneTilt,
  SignInIcon as PhSignIn,
  SignOutIcon as PhSignOut,
  type Icon,
  type IconProps,
} from '@phosphor-icons/react';
import { mirrorRtl } from '@/theme/direction.css';

function mirrored(Base: Icon): Icon {
  const Mirrored = forwardRef<SVGSVGElement, IconProps>(({ className, ...props }, ref) => (
    <Base ref={ref} className={className ? `${mirrorRtl} ${className}` : mirrorRtl} {...props} />
  ));
  Mirrored.displayName = `Mirrored(${Base.displayName ?? 'Icon'})`;
  return Mirrored as Icon;
}

export const ArrowBendDownRightIcon = mirrored(PhArrowBendDownRight);
export const ArrowBendUpLeftIcon = mirrored(PhArrowBendUpLeft);
export const ArrowBendUpRightIcon = mirrored(PhArrowBendUpRight);
export const ArrowLeftIcon = mirrored(PhArrowLeft);
export const ArrowRightIcon = mirrored(PhArrowRight);
export const ArrowSquareInIcon = mirrored(PhArrowSquareIn);
export const ArrowSquareOutIcon = mirrored(PhArrowSquareOut);
export const CaretDoubleLeftIcon = mirrored(PhCaretDoubleLeft);
export const CaretDoubleRightIcon = mirrored(PhCaretDoubleRight);
export const CaretLeftIcon = mirrored(PhCaretLeft);
export const CaretRightIcon = mirrored(PhCaretRight);
export const ListBulletsIcon = mirrored(PhListBullets);
export const ListNumbersIcon = mirrored(PhListNumbers);
export const PaperPlaneRightIcon = mirrored(PhPaperPlaneRight);
export const PaperPlaneTiltIcon = mirrored(PhPaperPlaneTilt);
export const SignInIcon = mirrored(PhSignIn);
export const SignOutIcon = mirrored(PhSignOut);
