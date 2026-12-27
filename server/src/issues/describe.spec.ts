import { describe, expect, it } from 'vitest';
import type { ChargeFinding, Decision } from '../audit/types.js';
import { describeShort } from './describe.js';

const finding = (name: string, differenceCents: number, status: ChargeFinding['status'] = 'OPEN'): ChargeFinding => ({
  type: 'FUEL_WRONG', name, agreedCents: 1000, billedCents: 1000 + differenceCents, differenceCents, cause: null, source: { billId: 'b', text: '' }, status,
});

describe('the short label of a bill', () => {
  it.each<[Decision | null, ChargeFinding[], string, string, string]>([
    [{ action: 'DISPUTE', needsApproval: true, overchargeCents: 9856 }, [finding('Fuel', 7356), finding('Detention', 2500), finding('Tolls', 3, 'RECORDED')], '$98.56 too much', 'RED', 'Wrong amount: Fuel, Detention'],
    [{ action: 'ASK_PERSON', reason: 'CHARGE_TOO_LOW' }, [finding('Trip price', -9000)], '$90.00 too little', 'AMBER', 'Wrong amount: Trip price'],
    [{ action: 'ASK_PERSON', reason: 'CHARGE_TOO_LOW' }, [finding('Trip price', -9000), finding('Fuel', 50)], 'Charged too little', 'AMBER', 'Wrong amount: Trip price, Fuel'],
    [{ action: 'ASK_PERSON', reason: 'TOTAL_DOES_NOT_ADD_UP' }, [], 'Does not add up', 'AMBER', 'They sent a bill whose charges do not add up to the total'],
    [{ action: 'ASK_SHIPPING_STAFF', reason: 'LOAD_NOT_FOUND' }, [], 'Load not in records', 'AMBER', 'Ask your shipping staff if they booked it'],
    [{ action: 'OK_TO_PAY' }, [finding('Fuel', 3, 'RECORDED')], 'OK to pay', 'GRAY', 'Tiny difference ignored'],
    [{ action: 'OK_TO_PAY' }, [], 'OK to pay', 'GRAY', 'Everything matches'],
    [null, [], 'New bill', 'GRAY', 'Checking the bill'],
  ])('%j', (decision, findings, text, tone, reason) => {
    expect(describeShort(decision, findings)).toEqual({ text, tone, reason });
  });
});
