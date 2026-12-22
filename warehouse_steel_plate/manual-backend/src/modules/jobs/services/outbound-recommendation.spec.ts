import { selectOutboundTrays } from './outbound-recommendation.js';

describe('whole-tray outbound suggestions', () => {
  const tray = (id: string, sheets: number, tower = 'M1', order = 1, depth = 1) =>
    ({ id, sheets, tower, order, depth });

  it('offers either the fewest trays or the smallest trays first', () => {
    const stock = [tray('55', 55), tray('50', 50), tray('12', 12)];
    expect(selectOutboundTrays(stock, 100, 'FEWEST').map((item) => item.id)).toEqual(['55', '50']);
    expect(selectOutboundTrays(stock, 100, 'CONSOLIDATE').map((item) => item.id)).toEqual(['12', '50', '55']);
  });

  it('minimizes excess among equally small sets and picks an exact single tray first', () => {
    const stock = [tray('a', 70), tray('b', 48), tray('c', 52)];
    expect(selectOutboundTrays(stock, 100, 'FEWEST').map((item) => item.id)).toEqual(['c', 'b']);
    expect(selectOutboundTrays([...stock, tray('d', 100)], 100, 'FEWEST').map((item) => item.id))
      .toEqual(['d']);
  });

  it('prefers a single module and runs near trays before deep trays', () => {
    const stock = [tray('split', 90), tray('deep', 55, 'M2', 2, 2), tray('near', 50, 'M2', 2)];
    expect(selectOutboundTrays(stock, 100, 'FEWEST').map((item) => item.id)).toEqual(['near', 'deep']);
    expect(selectOutboundTrays(stock, 200, 'FEWEST')).toEqual([]);
  });

  it('only selects a deep tray without buffer together with its near tray', () => {
    const stock = [tray('near', 12), { ...tray('deep', 100, 'M1', 1, 2), requires: 'near' }, tray('other', 105)];
    expect(selectOutboundTrays(stock, 100, 'FEWEST').map((item) => item.id)).toEqual(['other']);
    expect(selectOutboundTrays(stock.slice(0, 2), 100, 'FEWEST').map((item) => item.id)).toEqual(['near', 'deep']);
  });
});
