// Buttons and links styled as buttons (design-system.md: primary, secondary, quiet, destructive;
// at least 44px tall; visible focus ring). Built on React Aria for keyboard and press handling.
import type { ReactNode } from 'react';
import { Button as AriaButton, Link as AriaLink, type ButtonProps as AriaButtonProps, type LinkProps as AriaLinkProps } from 'react-aria-components';
import { cn } from './cn.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive' | 'dark' | 'onDark' | 'plain';
type Size = 'md' | 'sm' | 'lg';

// Tailwind's `hover:` only applies on devices that can hover, so it is safe next to `data-hovered:`.
const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-amber-700 text-ivory-50 shadow-soft data-hovered:bg-[#7a4f10] hover:bg-[#7a4f10] data-pressed:bg-[#6b450e]',
  secondary: 'bg-parchment-100 text-ink-900 border border-ink-500 data-hovered:bg-parchment-200 hover:bg-parchment-200',
  quiet: 'text-amber-700 underline-offset-4 data-hovered:underline data-hovered:bg-parchment-100 hover:underline hover:bg-parchment-100',
  destructive: 'bg-danger-700 text-ivory-50 data-hovered:bg-[#842525] hover:bg-[#842525]',
  dark: 'bg-amber-400 text-midnight-950 data-hovered:bg-gold-300 hover:bg-gold-300',
  onDark: 'border border-mist-300 text-ivory-100 data-hovered:bg-midnight-800 hover:bg-midnight-800',
  plain: 'text-current data-hovered:bg-black/10 hover:bg-black/10',
};
const SIZES: Record<Size, string> = {
  sm: 'min-h-11 px-3 text-sm',
  md: 'min-h-11 px-5 text-base',
  lg: 'min-h-14 px-7 text-lg',
};
// Native `:focus-visible` and `:disabled` variants are included so plain <a> and <button> elements
// styled with this class keep the focus ring (React Aria sets the data- attributes instead).
const ON_DARK: readonly ButtonVariant[] = ['dark', 'onDark'];
export const buttonClass = (variant: ButtonVariant = 'primary', size: Size = 'md', extra?: string) =>
  cn(
    'inline-flex items-center justify-center gap-2 rounded-input font-semibold transition-colors duration-150 ease-gentle',
    'outline-none data-focus-visible:outline-2 data-focus-visible:outline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2',
    ON_DARK.includes(variant) ? 'data-focus-visible:outline-gold-300 focus-visible:outline-gold-300' : 'data-focus-visible:outline-amber-700 focus-visible:outline-amber-700',
    'data-disabled:cursor-not-allowed data-disabled:opacity-55 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer select-none',
    VARIANTS[variant],
    SIZES[size],
    extra,
  );

export interface ButtonProps extends Omit<AriaButtonProps, 'className' | 'children'> {
  variant?: ButtonVariant;
  size?: Size;
  className?: string;
  children?: ReactNode;
  icon?: ReactNode;
}

export function Button({ variant = 'primary', size = 'md', className, icon, children, ...props }: ButtonProps) {
  return (
    <AriaButton {...props} className={buttonClass(variant, size, className)}>
      {icon}
      {children}
    </AriaButton>
  );
}

export interface ButtonLinkProps extends Omit<AriaLinkProps, 'className' | 'children'> {
  variant?: ButtonVariant;
  size?: Size;
  className?: string;
  children?: ReactNode;
  icon?: ReactNode;
}

/** A link that looks like a button; navigates through the router (RouterProvider in App). */
export function ButtonLink({ variant = 'primary', size = 'md', className, icon, children, ...props }: ButtonLinkProps) {
  return (
    <AriaLink {...props} className={buttonClass(variant, size, cn('no-underline', className))}>
      {icon}
      {children}
    </AriaLink>
  );
}

/** An icon-only button; `label` becomes its accessible name and tooltip. */
export function IconButton({ label, icon, variant = 'quiet', className, ...props }: Omit<ButtonProps, 'children'> & { label: string; icon: ReactNode }) {
  return (
    <AriaButton {...props} aria-label={label} className={buttonClass(variant, 'sm', cn('min-w-11 px-0 no-underline data-hovered:no-underline', className))}>
      <span aria-hidden="true">{icon}</span>
    </AriaButton>
  );
}

export function TextLink({ className, ...props }: AriaLinkProps & { className?: string }) {
  return (
    <AriaLink
      {...props}
      className={cn('rounded-sm text-amber-700 underline underline-offset-4 outline-none data-focus-visible:outline-2 data-focus-visible:outline-offset-2 data-focus-visible:outline-amber-700 data-hovered:text-ink-900 cursor-pointer', className)}
    />
  );
}
