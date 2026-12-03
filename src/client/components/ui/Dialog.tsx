// Modal dialogs (design-system.md: state the consequence in plain words; destructive confirmations
// name the item). React Aria traps focus, closes on Escape and restores focus afterwards.
import type { ReactNode } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { X } from 'lucide-react';
import { Button, IconButton } from './Button.tsx';
import { cn } from './cn.ts';

export interface ModalDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  role?: 'dialog' | 'alertdialog';
  size?: 'md' | 'lg';
  isDismissable?: boolean;
}

export function ModalDialog({ isOpen, onOpenChange, title, children, role = 'dialog', size = 'md', isDismissable = true }: ModalDialogProps) {
  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable && role === 'dialog'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-midnight-950/60 p-0 sm:items-center sm:p-6 data-entering:animate-[fade-in_150ms_ease-out]"
    >
      <Modal className={cn('max-h-[92dvh] w-full overflow-auto rounded-t-card bg-ivory-50 shadow-lifted outline-none sm:rounded-card', size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <Dialog role={role} className="relative p-6 outline-none sm:p-8">
          {({ close }) => (
            <>
              <div className="mb-4 flex items-start justify-between gap-4">
                <Heading slot="title" className="font-display text-xl text-ink-900">
                  {title}
                </Heading>
                {role === 'dialog' && <IconButton label="Close" icon={<X className="size-5" />} onPress={close} variant="plain" className="-mr-2 -mt-2 text-ink-700" />}
              </div>
              {children}
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export interface ConfirmDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
  isPending?: boolean;
}

export function ConfirmDialog({ isOpen, onOpenChange, title, children, confirmLabel, onConfirm, destructive = false, isPending = false }: ConfirmDialogProps) {
  return (
    <ModalDialog isOpen={isOpen} onOpenChange={onOpenChange} title={title} role="alertdialog">
      <div className="space-y-4 text-base text-ink-700">{children}</div>
      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="secondary" onPress={() => onOpenChange(false)}>
          Cancel
        </Button>
        {/* Focus starts on Cancel, the safe choice, when the dialog opens. */}
        <Button variant={destructive ? 'destructive' : 'primary'} onPress={onConfirm} isDisabled={isPending}>
          {isPending ? 'Working…' : confirmLabel}
        </Button>
      </div>
    </ModalDialog>
  );
}
