/**
 * Marker raised by the `gridlife._assert_wallet_nonnegative` trigger when a
 * transaction change would push a wallet balance below zero.
 */
export const WALLET_NEGATIVE_MARKER = 'GRIDLIFE_WALLET_NEGATIVE';

/** Returns the user-facing message if `error` is the wallet guard, else null. */
export function walletNegativeMessage(error: unknown): string | null {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String(error.message)
        : '';
  const index = message.indexOf(WALLET_NEGATIVE_MARKER);
  if (index === -1) {
    return null;
  }
  const rest = message
    .slice(index + WALLET_NEGATIVE_MARKER.length)
    .replace(/^:\s*/, '');
  // Prisma appends the HINT line and driver details after the message.
  return rest.split(/[\n`"\\]/)[0].trim();
}

export function isWalletNegativeError(error: unknown): boolean {
  return walletNegativeMessage(error) !== null;
}
