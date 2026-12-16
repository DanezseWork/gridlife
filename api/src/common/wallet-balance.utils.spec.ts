import { walletNegativeMessage } from './wallet-balance.utils';

describe('walletNegativeMessage', () => {
  it('extracts the message from raw-query and model-query error shapes', () => {
    const raw = new Error(
      'Raw query failed. Code: `23514`. Message: `ERROR: GRIDLIFE_WALLET_NEGATIVE: Not enough in GCash. This would leave it at -100.00.\nHINT: Log the income first.`',
    );
    const model = new Error(
      'Error occurred during query execution: ConnectorError(... message: "GRIDLIFE_WALLET_NEGATIVE: Not enough in GCash. This would leave it at -100.00.", severity: "ERROR" ...)',
    );
    const expected = 'Not enough in GCash. This would leave it at -100.00.';
    expect(walletNegativeMessage(raw)).toBe(expected);
    expect(walletNegativeMessage(model)).toBe(expected);
  });

  it('returns null for unrelated errors', () => {
    expect(walletNegativeMessage(new Error('boom'))).toBeNull();
    expect(walletNegativeMessage(null)).toBeNull();
  });
});
