import {
  AlertCircle,
  Check,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  Table2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Account } from "../../shared/accounts.ts";
import {
  buildExportFilename,
  type ExportFilterSummary,
  type ExportFormat,
  formatTransactionsExport,
} from "../../shared/exportTransactions.ts";
import type { Category, Transaction } from "../../shared/transactions.ts";

export type ExportScope = "visible" | "all";

export interface ExportFetchProgress {
  count: number;
  pagesFetched: number;
}

export interface ExportFetchResult {
  transactions: Transaction[];
  truncated: boolean;
}

export interface ExportTransactionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  visibleTransactions: readonly Transaction[];
  hasMore: boolean;
  hasDateRange: boolean;
  selectedAccount?: Account;
  accountById: ReadonlyMap<string, Account>;
  categoryById: ReadonlyMap<string, Category>;
  filters: ExportFilterSummary;
  onFetchAllMatching: (
    onProgress: (progress: ExportFetchProgress) => void,
    signal: AbortSignal,
  ) => Promise<ExportFetchResult>;
}

const FORMAT_OPTIONS: ReadonlyArray<{
  id: ExportFormat;
  label: string;
  buttonLabel: string;
  description: string;
  icon: typeof FileSpreadsheet;
}> = [
  {
    id: "csv",
    label: "CSV",
    buttonLabel: "CSV",
    description: "Universal spreadsheets",
    icon: FileSpreadsheet,
  },
  {
    id: "xlsx",
    label: "Excel (.xlsx)",
    buttonLabel: "Excel",
    description: "Typed workbook & currency",
    icon: Table2,
  },
  {
    id: "json",
    label: "JSON",
    buttonLabel: "JSON",
    description: "Full structured data",
    icon: FileJson,
  },
  {
    id: "parquet",
    label: "Parquet",
    buttonLabel: "Parquet",
    description: "DuckDB, Polars, Pandas",
    icon: Database,
  },
  {
    id: "ofx",
    label: "OFX",
    buttonLabel: "OFX",
    description: "Xero, Actual, GnuCash, YNAB",
    icon: FileText,
  },
  {
    id: "qif",
    label: "QIF",
    buttonLabel: "QIF",
    description: "Quicken, Banktivity, Ledger",
    icon: FileText,
  },
];

function triggerBrowserDownload(content: BlobPart, mimeType: string, filename: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportTransactionsDialog({
  open,
  onOpenChange,
  visibleTransactions,
  hasMore,
  hasDateRange,
  selectedAccount,
  accountById,
  categoryById,
  filters,
  onFetchAllMatching,
}: ExportTransactionsDialogProps) {
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [scope, setScope] = useState<ExportScope>(hasDateRange && hasMore ? "all" : "visible");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportFetchProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [truncatedNotice, setTruncatedNotice] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setScope(hasDateRange && hasMore ? "all" : "visible");
      setError(null);
      setTruncatedNotice(null);
      setProgress(null);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setExporting(false);
    }
  }, [open, hasDateRange, hasMore]);

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
    onOpenChange(nextOpen);
  }

  async function handleExport(): Promise<void> {
    setError(null);
    setTruncatedNotice(null);
    setExporting(true);

    let transactionsToExport: readonly Transaction[] = visibleTransactions;
    let truncated = false;

    try {
      if (scope === "all" && hasMore) {
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setProgress({ count: visibleTransactions.length, pagesFetched: 0 });

        try {
          const result = await onFetchAllMatching((nextProgress) => {
            setProgress(nextProgress);
          }, controller.signal);
          transactionsToExport = result.transactions;
          truncated = result.truncated;
        } finally {
          abortControllerRef.current = null;
        }
      }

      const artifact = await formatTransactionsExport(format, {
        transactions: transactionsToExport,
        accountById,
        categoryById,
        selectedAccount,
        filters,
        truncated,
      });

      const filename = buildExportFilename(format, {
        accountName: selectedAccount?.displayName ?? null,
        sinceDate: filters.sinceDate,
        untilDate: filters.untilDate,
      });

      triggerBrowserDownload(artifact.content, artifact.mimeType, filename);

      if (truncated) {
        setTruncatedNotice(
          `Downloaded ${transactionsToExport.length} transactions (page cap reached). Narrow your date range to export older records.`,
        );
        setProgress(null);
        return;
      }

      onOpenChange(false);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setProgress(null);
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to export transactions.");
      setProgress(null);
    } finally {
      setExporting(false);
    }
  }

  const dateRangeLabel =
    filters.sinceDate && filters.untilDate
      ? `${filters.sinceDate} to ${filters.untilDate}`
      : filters.sinceDate
        ? `From ${filters.sinceDate}`
        : filters.untilDate
          ? `Until ${filters.untilDate}`
          : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export transactions</DialogTitle>
          <DialogDescription>
            Download your current activity view in a spreadsheet, backup, or accounting format.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-muted-foreground">Format</legend>
            <div className="grid grid-cols-2 gap-2">
              {FORMAT_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = format === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors focus-within:ring-2 focus-within:ring-ring ${
                      exporting ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                    } ${
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-card hover:bg-muted/50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="export-format"
                      value={option.id}
                      checked={selected}
                      disabled={exporting}
                      onChange={() => setFormat(option.id)}
                      className="sr-only"
                    />
                    <Icon
                      className={`mt-0.5 size-4 shrink-0 ${
                        selected ? "text-primary" : "text-muted-foreground"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm leading-tight font-medium">
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-tight text-muted-foreground">
                        {option.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-muted-foreground">
              Records to include
            </legend>
            {hasMore ? (
              <div className="grid gap-2">
                <label
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-within:ring-2 focus-within:ring-ring ${
                    exporting ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                  } ${
                    scope === "visible"
                      ? "border-primary bg-primary/10"
                      : "border-border bg-card hover:bg-muted/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="export-scope"
                    value="visible"
                    checked={scope === "visible"}
                    disabled={exporting}
                    onChange={() => setScope("visible")}
                    className="sr-only"
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      Visible results ({visibleTransactions.length})
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Export only the rows currently loaded in the feed.
                    </span>
                  </span>
                  {scope === "visible" && (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  )}
                </label>

                <label
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-within:ring-2 focus-within:ring-ring ${
                    exporting ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                  } ${
                    scope === "all"
                      ? "border-primary bg-primary/10"
                      : "border-border bg-card hover:bg-muted/50"
                  }`}
                >
                  <input
                    type="radio"
                    name="export-scope"
                    value="all"
                    checked={scope === "all"}
                    disabled={exporting}
                    onChange={() => setScope("all")}
                    className="sr-only"
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium">All matching transactions</span>
                      {dateRangeLabel && (
                        <Badge variant="secondary" className="text-[10px]">
                          {dateRangeLabel}
                        </Badge>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Fetch all remaining pages matching your active filters before downloading.
                    </span>
                  </span>
                  {scope === "all" && (
                    <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  )}
                </label>
              </div>
            ) : (
              <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                All {visibleTransactions.length}{" "}
                {visibleTransactions.length === 1
                  ? "matching transaction is"
                  : "matching transactions are"}{" "}
                already loaded and ready to download.
              </p>
            )}
          </fieldset>

          {exporting && progress && (
            <output className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
              <span>
                Fetching matching transactions… {progress.count} collected
                {progress.pagesFetched > 0
                  ? ` (${progress.pagesFetched} extra ${progress.pagesFetched === 1 ? "page" : "pages"})`
                  : ""}
              </span>
            </output>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {truncatedNotice && (
            <div
              role="status"
              className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground"
            >
              {truncatedNotice}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            {exporting ? "Cancel" : "Close"}
          </Button>
          <Button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting || (scope === "visible" && visibleTransactions.length === 0)}
          >
            {exporting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Exporting…
              </>
            ) : (
              <>
                <Download className="size-3.5" />
                Download{" "}
                {FORMAT_OPTIONS.find((opt) => opt.id === format)?.buttonLabel ??
                  format.toUpperCase()}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
