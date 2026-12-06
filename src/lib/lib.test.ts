import { describe, expect, it } from 'vitest';
import { errorText, toAppError } from './errors';
import { docNo, isWholeUnit, NEXT_ORDER_STATUS, qty } from './format';
import { parseCsv, parseCsvObjects, toCsv } from './csv';
import { linesToPayload, validateLines } from '@/components/ItemsEditor';
import type { Product } from '@/types/db';

describe('errors', () => {
  it('maps RPC codes with detail', () => {
    expect(errorText({ message: 'INSUFFICIENT_STOCK', details: 'PVC 40-PT005: 2 available', code: 'P0001' })).toBe(
      'Not enough stock — PVC 40-PT005: 2 available',
    );
    expect(toAppError({ message: 'NOT_ALLOWED', code: 'P0001' }).message).toBe("You don't have access to do that");
  });
  it('maps network, auth, postgres codes', () => {
    expect(toAppError(new TypeError('Failed to fetch')).code).toBe('NETWORK');
    expect(toAppError({ message: 'JWT expired', code: 'PGRST301' }).code).toBe('AUTH');
    expect(toAppError({ message: 'duplicate key value violates unique constraint "products_sku_key"', code: '23505' }).detail).toBe('That SKU is already used.');
    expect(toAppError({ message: 'new row violates row-level security policy', code: '42501' }).message).toBe("You don't have access to do that");
  });
  it('never returns empty text for junk', () => {
    expect(errorText(undefined)).toBe('Something went wrong');
    expect(errorText(null)).toBe('Something went wrong');
    expect(errorText('x')).toBeTruthy();
  });
});

describe('format', () => {
  it('formats doc numbers and quantities', () => {
    expect(docNo('SO', 7)).toBe('SO-00007');
    expect(qty(1500, 'kg')).toBe('1,500 kg');
    expect(qty(2.5, 'lm')).toBe('2.5 lin. m');
    expect(isWholeUnit('pc')).toBe(true);
    expect(isWholeUnit('kg')).toBe(false);
  });
  it('final order statuses have no next step', () => {
    expect(NEXT_ORDER_STATUS.released).toEqual([]);
    expect(NEXT_ORDER_STATUS.cancelled).toEqual([]);
    expect(NEXT_ORDER_STATUS.pending).not.toContain('released');
  });
});

describe('csv', () => {
  it('parses quotes, commas, CRLF, BOM', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","he said ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
    expect(parseCsvObjects('SKU,Unit Price\nA1, 5 \n\n')).toEqual([{ sku: 'A1', unit_price: '5' }]);
  });
  it('round-trips and blocks formula injection', () => {
    const out = toCsv(['a', 'b'], [['=HYPERLINK("x")', -5], ['a,b', null]]);
    expect(out).toBe(`a,b\r\n"'=HYPERLINK(""x"")",-5\r\n"a,b",`);
  });
});

describe('line items', () => {
  const p = (id: string, unit: Product['unit']) => ({ id, unit, is_active: true }) as Product;
  const products = [p('a', 'pc'), p('b', 'kg')];
  it('requires at least one item', () => {
    expect(validateLines([{ key: '1', product_id: '', qty: '' }], products)).toEqual({ _form: 'Add at least one item' });
  });
  it('flags bad qty and decimals on whole units', () => {
    const e = validateLines(
      [
        { key: '1', product_id: 'a', qty: '1.5' },
        { key: '2', product_id: 'b', qty: '1.5' },
        { key: '3', product_id: 'b', qty: '0' },
        { key: '4', product_id: '', qty: '3' },
      ],
      products,
    );
    expect(e).toEqual({ '1': 'Whole pcs only', '3': 'Enter a quantity', '4': 'Pick a product' });
  });
  it('builds payload, skipping blank lines', () => {
    expect(
      linesToPayload(
        [
          { key: '1', product_id: 'a', qty: '2', unit_price: '700' },
          { key: '2', product_id: '', qty: '' },
        ],
        true,
      ),
    ).toEqual([{ product_id: 'a', qty: 2, unit_price: 700 }]);
  });
});
