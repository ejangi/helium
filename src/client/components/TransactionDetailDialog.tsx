import {
  ArrowLeftRight,
  Clock,
  CreditCard,
  FileText,
  Globe,
  MessageSquare,
  Sparkles,
  Tag as TagIcon,
  User,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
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
  type Category,
  formatCardPurchaseMethod,
  formatSafeMoney,
  formatSignedMoney,
  type Transaction,
} from "../../shared/transactions.ts";

export interface TransactionDetailDialogProps {
  transaction: Transaction | null;
  onClose: () => void;
  accountById: ReadonlyMap<string, Account>;
  categoryById: ReadonlyMap<string, Category>;
}

function formatFullTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function DetailRow({ icon, label, value }: { icon?: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
        {icon}
        {label}
      </span>
      <div className="min-w-0 text-right font-medium text-foreground">{value}</div>
    </div>
  );
}

export function TransactionDetailDialog({
  transaction,
  onClose,
  accountById,
  categoryById,
}: TransactionDetailDialogProps) {
  if (!transaction) {
    return null;
  }

  const account = accountById.get(transaction.accountId);
  const transferAccount = transaction.transferAccountId
    ? accountById.get(transaction.transferAccountId)
    : undefined;
  const category = transaction.categoryId ? categoryById.get(transaction.categoryId) : undefined;
  const parentCategory = transaction.parentCategoryId
    ? categoryById.get(transaction.parentCategoryId)
    : undefined;

  const isPositive = transaction.amount.valueInBaseUnits > 0;
  const isHeld = transaction.status === "HELD";

  const categoryLabel = category
    ? parentCategory && parentCategory.id !== category.id
      ? `${parentCategory.name} › ${category.name}`
      : category.name
    : transaction.categoryId;

  const cardMethodText = transaction.cardPurchaseMethod
    ? [
        formatCardPurchaseMethod(transaction.cardPurchaseMethod.method),
        transaction.cardPurchaseMethod.cardNumberSuffix
          ? `•••• ${transaction.cardPurchaseMethod.cardNumberSuffix}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <Dialog
      open={Boolean(transaction)}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="space-y-3 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={isHeld ? "outline" : "secondary"}>
              {isHeld ? "Pending" : "Settled"}
            </Badge>
            {transaction.transactionType && (
              <Badge variant="secondary">{transaction.transactionType}</Badge>
            )}
            {transaction.transferAccountId && <Badge variant="secondary">Transfer</Badge>}
          </div>

          <div className="space-y-1">
            <p
              className={`text-3xl font-semibold tracking-tight tabular-nums ${
                isPositive ? "text-emerald-600 dark:text-chart-5" : "text-foreground"
              }`}
            >
              {formatSignedMoney(
                transaction.amount.valueInBaseUnits,
                transaction.amount.currencyCode,
              )}
            </p>
            {transaction.foreignAmount && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Globe className="size-3.5" aria-hidden="true" />
                {formatSignedMoney(
                  transaction.foreignAmount.valueInBaseUnits,
                  transaction.foreignAmount.currencyCode,
                )}{" "}
                ({transaction.foreignAmount.currencyCode})
              </p>
            )}
          </div>

          <div className="space-y-0.5">
            <DialogTitle className="text-lg leading-snug">{transaction.description}</DialogTitle>
            <DialogDescription>{formatFullTimestamp(transaction.createdAt)}</DialogDescription>
          </div>
        </DialogHeader>

        <div className="divide-y divide-border border-y">
          <DetailRow
            icon={<Wallet className="size-3.5" aria-hidden="true" />}
            label="Account"
            value={
              <span className="inline-flex items-center gap-1.5">
                <span>{account?.displayName ?? transaction.accountId}</span>
                {account?.ownershipType === "JOINT" && (
                  <Badge variant="secondary" className="text-[10px]">
                    2Up
                  </Badge>
                )}
              </span>
            }
          />

          {transaction.transferAccountId && (
            <DetailRow
              icon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
              label="Transfer account"
              value={transferAccount?.displayName ?? transaction.transferAccountId}
            />
          )}

          {transaction.performingCustomer && (
            <DetailRow
              icon={<User className="size-3.5" aria-hidden="true" />}
              label="Performed by"
              value={transaction.performingCustomer}
            />
          )}

          {(categoryLabel || transaction.isCategorizable) && (
            <DetailRow
              icon={<TagIcon className="size-3.5" aria-hidden="true" />}
              label="Category"
              value={
                categoryLabel ? (
                  <span>{categoryLabel}</span>
                ) : (
                  <span className="text-muted-foreground">Uncategorised</span>
                )
              }
            />
          )}

          {transaction.tagIds.length > 0 && (
            <DetailRow
              icon={<TagIcon className="size-3.5" aria-hidden="true" />}
              label="Tags"
              value={
                <div className="flex flex-wrap justify-end gap-1.5">
                  {transaction.tagIds.map((tagId) => (
                    <Badge key={tagId} variant="secondary">
                      #{tagId}
                    </Badge>
                  ))}
                </div>
              }
            />
          )}

          {cardMethodText && (
            <DetailRow
              icon={<CreditCard className="size-3.5" aria-hidden="true" />}
              label="Payment method"
              value={cardMethodText}
            />
          )}

          {transaction.roundUp && (
            <DetailRow
              icon={<Sparkles className="size-3.5" aria-hidden="true" />}
              label="Round Up"
              value={
                <span className="tabular-nums">
                  {formatSafeMoney(
                    Math.abs(transaction.roundUp.amount.valueInBaseUnits),
                    transaction.roundUp.amount.currencyCode,
                  )}
                  {transaction.roundUp.boostPortion && (
                    <span className="ml-1 text-xs text-muted-foreground">
                      (incl.{" "}
                      {formatSafeMoney(
                        Math.abs(transaction.roundUp.boostPortion.valueInBaseUnits),
                        transaction.roundUp.boostPortion.currencyCode,
                      )}{" "}
                      boost)
                    </span>
                  )}
                </span>
              }
            />
          )}

          {transaction.cashback && (
            <DetailRow
              icon={<Sparkles className="size-3.5" aria-hidden="true" />}
              label="Cashback"
              value={
                <span className="tabular-nums">
                  +
                  {formatSafeMoney(
                    transaction.cashback.amount.valueInBaseUnits,
                    transaction.cashback.amount.currencyCode,
                  )}
                  {transaction.cashback.description && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {transaction.cashback.description}
                    </span>
                  )}
                </span>
              }
            />
          )}

          {transaction.holdInfo && (
            <DetailRow
              icon={<Clock className="size-3.5" aria-hidden="true" />}
              label="Original hold"
              value={
                <span className="tabular-nums">
                  {formatSignedMoney(
                    transaction.holdInfo.amount.valueInBaseUnits,
                    transaction.holdInfo.amount.currencyCode,
                  )}
                  {transaction.holdInfo.foreignAmount && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {formatSignedMoney(
                        transaction.holdInfo.foreignAmount.valueInBaseUnits,
                        transaction.holdInfo.foreignAmount.currencyCode,
                      )}{" "}
                      ({transaction.holdInfo.foreignAmount.currencyCode})
                    </span>
                  )}
                </span>
              }
            />
          )}

          {transaction.settledAt && (
            <DetailRow
              icon={<Clock className="size-3.5" aria-hidden="true" />}
              label="Settled"
              value={formatFullTimestamp(transaction.settledAt)}
            />
          )}
        </div>

        {(transaction.message || transaction.note || transaction.rawText) && (
          <div className="space-y-3">
            {transaction.message && (
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  Message
                </p>
                <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm">{transaction.message}</p>
              </div>
            )}

            {transaction.note && (
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <FileText className="size-3.5" aria-hidden="true" />
                  Note
                </p>
                <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm">{transaction.note}</p>
              </div>
            )}

            {transaction.rawText && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Raw bank text</p>
                <p className="rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs break-all text-muted-foreground">
                  {transaction.rawText}
                </p>
              </div>
            )}
          </div>
        )}

        <p className="truncate font-mono text-[11px] text-muted-foreground/80">
          ID: {transaction.id}
        </p>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
