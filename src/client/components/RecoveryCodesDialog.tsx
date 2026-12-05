import { Check, Copy, Download, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface RecoveryCodesDialogProps {
  codes: string[] | null;
  onAcknowledge: () => void;
}

export function RecoveryCodesDialog({ codes, onAcknowledge }: RecoveryCodesDialogProps) {
  const [copied, setCopied] = useState(false);

  if (!codes || codes.length === 0) {
    return null;
  }

  async function handleCopy(): Promise<void> {
    if (!codes) {
      return;
    }
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; Download remains available.
    }
  }

  function handleDownload(): void {
    if (!codes) {
      return;
    }
    const content = [
      "Helium Recovery Codes",
      "Each code can only be used once if you lose your passkey.",
      "",
      ...codes,
      "",
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "helium-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Dialog open={true} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="size-5 shrink-0 text-primary" />
            <div>
              <DialogTitle>Save your recovery codes</DialogTitle>
              <DialogDescription className="mt-1">
                Shown once. Keep these safe in case you lose your passkey.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div
          className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/40 p-3 font-mono text-xs"
          data-testid="recovery-codes-list"
        >
          {codes.map((code) => (
            <div key={code} className="rounded bg-background/70 px-2 py-1.5 text-center select-all">
              {code}
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" className="flex-1" onClick={handleCopy}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={handleDownload}
          >
            <Download className="size-3.5" />
            Download
          </Button>
        </div>

        <DialogFooter>
          <Button type="button" className="w-full" onClick={onAcknowledge}>
            I&apos;ve saved these codes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
