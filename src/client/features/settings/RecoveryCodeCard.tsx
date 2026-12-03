// Shows a recovery code once, with copy and print actions (Req 3.1).
import { useState } from 'react';
import { Copy, Printer } from 'lucide-react';
import { Button } from '../../components/ui/Button.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';

export function RecoveryCodeCard({ code }: { code: string }) {
  const { announce } = useAnnouncer();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      announce('Recovery code copied.');
    } catch {
      announce('Copying didn’t work. Select the code and copy it by hand.');
    }
  };
  const print = () => {
    const w = window.open('', '_blank', 'width=600,height=400');
    if (!w) return;
    w.document.title = 'Echoes recovery code';
    const pre = w.document.createElement('pre');
    pre.style.font = '24px monospace';
    pre.textContent = `Echoes recovery code\n\n${code}\n\nKeep this somewhere safe. It lets you set a new password if you forget yours.`;
    w.document.body.appendChild(pre);
    w.print();
  };
  return (
    <div className="rounded-card border-2 border-dashed border-amber-700 bg-chapter-amber p-5">
      <p className="text-sm font-semibold text-ink-900">Your recovery code</p>
      <p className="mt-2 select-all break-all font-mono text-xl tracking-wider text-ink-900" aria-label={`Recovery code: ${code.split('').join(' ')}`}>
        {code}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="secondary" onPress={() => void copy()} icon={<Copy aria-hidden="true" className="size-4" />}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="secondary" onPress={print} icon={<Printer aria-hidden="true" className="size-4" />}>
          Print
        </Button>
      </div>
      <p className="mt-3 text-sm text-ink-700">Echoes never shows this code again. Write it down or print it, and keep it with your important papers.</p>
    </div>
  );
}
