// Form fields (design-system.md): labels always visible above the field, help text below, errors
// in danger-700 with an icon, at least 44px tall. Server field errors are passed in as `errors`.
import type { ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import {
  Checkbox as AriaCheckbox,
  FieldError,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Radio,
  RadioGroup as AriaRadioGroup,
  Select as AriaSelect,
  SelectValue,
  Button as AriaButton,
  Switch as AriaSwitch,
  Text,
  TextArea as AriaTextArea,
  TextField as AriaTextField,
  type CheckboxProps,
  type Key,
  type SwitchProps,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from './cn.ts';

export const inputClass =
  'w-full min-h-11 rounded-input border border-ink-500 bg-ivory-50 px-3 py-2 text-base text-ink-900 placeholder:text-ink-500 outline-none transition-colors data-focused:border-amber-700 data-focused:outline-2 data-focused:outline-offset-1 data-focused:outline-amber-700 data-invalid:border-danger-700 data-disabled:opacity-60';

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <span className="mt-1 flex items-start gap-1.5 text-sm text-danger-700">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

interface FieldBase {
  label: ReactNode;
  description?: ReactNode;
  errors?: readonly string[] | undefined;
  className?: string;
}

export interface TextFieldProps extends Omit<AriaTextFieldProps, 'className' | 'children'>, FieldBase {
  placeholder?: string;
  inputClassName?: string;
}

export function TextField({ label, description, errors, className, placeholder, inputClassName, ...props }: TextFieldProps) {
  const invalid = !!errors?.length;
  return (
    <AriaTextField {...props} isInvalid={invalid || !!props.isInvalid} className={cn('flex flex-col gap-1', className)}>
      <Label className="text-sm font-semibold text-ink-900">{label}</Label>
      <Input {...(placeholder !== undefined ? { placeholder } : {})} className={cn(inputClass, inputClassName)} />
      {description && !invalid && (
        <Text slot="description" className="text-sm text-ink-700">
          {description}
        </Text>
      )}
      {invalid ? <FieldError className="contents">{errors?.map((e) => <ErrorLine key={e}>{e}</ErrorLine>)}</FieldError> : null}
    </AriaTextField>
  );
}

export function TextAreaField({ label, description, errors, className, placeholder, rows = 6, inputClassName, ...props }: TextFieldProps & { rows?: number }) {
  const invalid = !!errors?.length;
  return (
    <AriaTextField {...props} isInvalid={invalid || !!props.isInvalid} className={cn('flex flex-col gap-1', className)}>
      <Label className="text-sm font-semibold text-ink-900">{label}</Label>
      <AriaTextArea rows={rows} {...(placeholder !== undefined ? { placeholder } : {})} className={cn(inputClass, 'leading-relaxed', inputClassName)} />
      {description && !invalid && (
        <Text slot="description" className="text-sm text-ink-700">
          {description}
        </Text>
      )}
      {invalid ? <FieldError className="contents">{errors?.map((e) => <ErrorLine key={e}>{e}</ErrorLine>)}</FieldError> : null}
    </AriaTextField>
  );
}

export interface SelectOption {
  id: string;
  label: string;
}

export function SelectField({
  label,
  description,
  errors,
  className,
  options,
  value,
  onChange,
  placeholder = 'Choose…',
  isDisabled,
}: FieldBase & { options: readonly SelectOption[]; value: string | null; onChange: (value: string) => void; placeholder?: string; isDisabled?: boolean }) {
  const invalid = !!errors?.length;
  return (
    <AriaSelect
      selectedKey={value}
      onSelectionChange={(k: Key | null) => {
        if (k !== null) onChange(String(k));
      }}
      isInvalid={invalid}
      {...(isDisabled !== undefined ? { isDisabled } : {})}
      placeholder={placeholder}
      className={cn('flex flex-col gap-1', className)}
    >
      <Label className="text-sm font-semibold text-ink-900">{label}</Label>
      <AriaButton className={cn(inputClass, 'flex items-center justify-between gap-2 text-left data-focus-visible:outline-2 data-focus-visible:outline-amber-700')}>
        <SelectValue className="truncate data-placeholder:text-ink-500" />
        <ChevronDown aria-hidden="true" className="size-5 text-ink-700" />
      </AriaButton>
      {description && !invalid && (
        <Text slot="description" className="text-sm text-ink-700">
          {description}
        </Text>
      )}
      {invalid ? errors?.map((e) => <ErrorLine key={e}>{e}</ErrorLine>) : null}
      <Popover className="min-w-(--trigger-width) rounded-card border border-parchment-300 bg-ivory-50 shadow-lifted">
        <ListBox className="max-h-80 overflow-auto p-1 outline-none">
          {options.map((o) => (
            <ListBoxItem
              key={o.id}
              id={o.id}
              textValue={o.label}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-input px-3 text-base text-ink-900 outline-none data-focused:bg-parchment-200 data-selected:font-semibold"
            >
              {({ isSelected }) => (
                <>
                  <span>{o.label}</span>
                  {isSelected && <Check aria-hidden="true" className="size-4 text-amber-700" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}

export function Checkbox({ children, className, ...props }: Omit<CheckboxProps, 'children' | 'className'> & { children: ReactNode; className?: string }) {
  return (
    <AriaCheckbox {...props} className={cn('group flex min-h-11 cursor-pointer items-start gap-3 text-base text-ink-900 outline-none', className)}>
      {({ isSelected, isFocusVisible, isInvalid }) => (
        <>
          <span
            aria-hidden="true"
            className={cn(
              'mt-1 flex size-6 shrink-0 items-center justify-center rounded-[4px] border-2 transition-colors',
              isSelected ? 'border-amber-700 bg-amber-700 text-ivory-50' : 'border-ink-500 bg-ivory-50',
              isInvalid && 'border-danger-700',
              isFocusVisible && 'outline-2 outline-offset-2 outline-amber-700',
            )}
          >
            {isSelected && <Check className="size-4" strokeWidth={3} />}
          </span>
          <span className="leading-snug">{children}</span>
        </>
      )}
    </AriaCheckbox>
  );
}

export function Switch({ children, className, ...props }: Omit<SwitchProps, 'children' | 'className'> & { children: ReactNode; className?: string }) {
  return (
    <AriaSwitch {...props} className={cn('group flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink-900 outline-none data-disabled:cursor-not-allowed data-disabled:opacity-60', className)}>
      {({ isSelected, isFocusVisible }) => (
        <>
          <span
            aria-hidden="true"
            className={cn('relative inline-flex h-7 w-12 shrink-0 rounded-full border-2 transition-colors', isSelected ? 'border-amber-700 bg-amber-700' : 'border-ink-500 bg-parchment-200', isFocusVisible && 'outline-2 outline-offset-2 outline-amber-700')}
          >
            <span className={cn('absolute top-0.5 size-5 rounded-full bg-ivory-50 shadow transition-transform', isSelected ? 'translate-x-5' : 'translate-x-0.5')} />
          </span>
          <span>{children}</span>
        </>
      )}
    </AriaSwitch>
  );
}

export function RadioGroup({
  label,
  options,
  value,
  onChange,
  className,
  orientation = 'vertical',
}: {
  label: ReactNode;
  options: readonly { id: string; label: ReactNode; description?: ReactNode }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  orientation?: 'vertical' | 'horizontal';
}) {
  return (
    <AriaRadioGroup value={value} onChange={onChange} orientation={orientation} className={cn('flex flex-col gap-2', className)}>
      <Label className="text-sm font-semibold text-ink-900">{label}</Label>
      <div className={cn('flex gap-2', orientation === 'vertical' ? 'flex-col' : 'flex-wrap')}>
        {options.map((o) => (
          <Radio
            key={o.id}
            value={o.id}
            className="group flex min-h-11 cursor-pointer items-start gap-3 rounded-input border border-parchment-300 bg-ivory-50 px-3 py-2 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700 data-selected:border-amber-700 data-selected:bg-parchment-100"
          >
            {({ isSelected }) => (
              <>
                <span aria-hidden="true" className={cn('mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2', isSelected ? 'border-amber-700' : 'border-ink-500')}>
                  {isSelected && <span className="size-2.5 rounded-full bg-amber-700" />}
                </span>
                <span>
                  <span className="block font-semibold text-ink-900">{o.label}</span>
                  {o.description && <span className="block text-sm text-ink-700">{o.description}</span>}
                </span>
              </>
            )}
          </Radio>
        ))}
      </div>
    </AriaRadioGroup>
  );
}

/** Focuses the first field with an error after a failed save (Req 6.3). */
export function focusFirstInvalid(container: HTMLElement | null): void {
  requestAnimationFrame(() => {
    const el = container?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid] input, [data-invalid] textarea, [data-invalid] button');
    el?.focus();
  });
}
